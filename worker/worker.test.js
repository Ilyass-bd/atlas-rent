// Runs the server against a real SQLite database in memory, shaped like Cloudflare D1.
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { handle } from './index.js'
import config from '../site.config.json' with { type: 'json' }
import { cleanPhone, rentalDays, taken } from '../shared/rules.js'
import { dayCount, strings } from '../src/i18n.js'

function env() {
  const db = new DatabaseSync(':memory:')
  db.exec(readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'))
  const prepare = (sql) => {
    let values = []
    const statement = {
      bind: (...v) => { values = v; return statement },
      first: async () => db.prepare(sql).get(...values) ?? null,
      all: async () => ({ results: db.prepare(sql).all(...values) }),
      run: async () => db.prepare(sql).run(...values),
    }
    return statement
  }
  return { DB: { prepare }, OWNER_KEY: 'test-only-key' }
}

// Friday 25 December 2026, 13:00 in Morocco.
const noon = Date.parse('2026-12-25T12:00:00Z')
const call = (e, method, path, body, key) => handle(new Request(`http://test${path}`, {
  method, body: body && JSON.stringify(body), headers: key ? { Authorization: `Bearer ${key}` } : {},
}), e, noon)
const owner = (e, method, path, body) => call(e, method, `/api/owner/${path}`, body, 'test-only-key')
const entry = { name: 'Test', phone: '+212 6 00 00 00 00', car: 'city-white', from: '2026-12-28', to: '2026-12-31', place: 'airport' }
const other = { ...entry, phone: '0611111111' }
const list = async (e) => (await owner(e, 'GET', 'rentals')).json()
const busy = async (e) => (await call(e, 'GET', '/api/busy')).json()

test('a request blocks nothing until the owner confirms it', async () => {
  const e = env()
  assert.equal((await call(e, 'POST', '/api/requests', entry)).status, 201)
  assert.equal((await call(e, 'POST', '/api/requests', other)).status, 201)
  assert.deepEqual(await busy(e), [])
  const [second, first] = await list(e)
  assert.deepEqual([first.phone, first.days, first.total, first.status], ['0600000000', 3, 750, 'new'])
  assert.equal((await owner(e, 'PATCH', `rentals/${first.id}`, { status: 'confirmed' })).status, 200)
  // Public availability carries no personal details.
  assert.deepEqual(await busy(e), [{ car: 'city-white', from: '2026-12-28', to: '2026-12-31' }])
  // The same days cannot be confirmed or requested twice.
  assert.equal((await owner(e, 'PATCH', `rentals/${second.id}`, { status: 'confirmed' })).status, 409)
  assert.equal((await call(e, 'POST', '/api/requests', { ...other, phone: '0622222222' })).status, 409)
  // The car is free again on the return day.
  assert.equal((await call(e, 'POST', '/api/requests', { ...other, from: '2026-12-31', to: '2027-01-02' })).status, 201)
  await owner(e, 'PATCH', `rentals/${first.id}`, { status: 'cancelled' })
  assert.deepEqual(await busy(e), [])
  assert.equal((await owner(e, 'PATCH', `rentals/${second.id}`, { status: 'confirmed' })).status, 200)
})

test('the owner can block days and free them', async () => {
  const e = env()
  const days = { car: 'suv-city', from: '2026-12-26', to: '2026-12-29', message: 'repair' }
  const made = await owner(e, 'POST', 'blocks', days)
  assert.equal(made.status, 201)
  assert.equal((await owner(e, 'POST', 'blocks', days)).status, 409)
  assert.equal((await owner(e, 'POST', 'blocks', { ...days, to: days.from })).status, 400)
  assert.equal((await busy(e)).length, 1)
  await owner(e, 'DELETE', `rentals/${(await made.json()).id}`)
  assert.deepEqual(await busy(e), [])
})

test('only the owner reads or changes rentals', async () => {
  const e = env()
  assert.equal((await call(e, 'GET', '/api/owner/rentals')).status, 401)
  assert.equal((await call(e, 'GET', '/api/owner/rentals', null, 'wrong')).status, 401)
  assert.equal((await call(e, 'POST', '/api/owner/blocks', { car: 'suv-city' })).status, 401)
  assert.equal((await call({ DB: e.DB }, 'GET', '/api/owner/rentals', null, '')).status, 401)
})

test('bad or repeated requests are refused, robots are ignored', async () => {
  const e = env()
  const bad = await call(e, 'POST', '/api/requests', { name: ' ', phone: '1', car: 'x', from: 'x', place: 'x' })
  assert.deepEqual((await bad.json()).fields, ['car', 'dates', 'name', 'phone', 'place'])
  await call(e, 'POST', '/api/requests', { ...entry, website: 'spam' })
  assert.equal((await list(e)).length, 0)
  for (let i = 0; i < 3; i++) await call(e, 'POST', '/api/requests', entry)
  assert.equal((await call(e, 'POST', '/api/requests', entry)).status, 429)
})

test('dates, phones and day words', () => {
  const days = (from, to) => rentalDays(config, from, to, noon)
  assert.equal(days('2026-12-25', '2026-12-26'), 1)
  assert.equal(days('2026-12-24', '2026-12-26'), 0) // in the past
  assert.equal(days('2026-12-28', '2026-12-28'), 0)
  assert.equal(days('2027-01-01', '2027-02-15'), 0) // too long
  assert.equal(days('2027-02-30', '2027-03-03'), 0) // no such day
  assert.equal(cleanPhone('00212 7-12.34 56 78'), '0712345678')
  assert.equal(taken([{ car: 'a', from: '2026-12-28', to: '2026-12-31' }], 'a', '2026-12-31', '2027-01-02'), false)
  assert.deepEqual([1, 2, 3, 11].map((n) => dayCount(n, 'ar')), ['يوم واحد', 'يومان', '3 أيام', '11 يوما'])
})

test('the settings are complete and every photo exists', () => {
  for (const c of config.cars) {
    assert.ok(existsSync(new URL(`../public${c.photo}`, import.meta.url)), c.id)
    assert.ok(config.gearboxes[c.gearbox] && config.fuels[c.fuel], c.id)
    for (const l of ['fr', 'en', 'ar']) assert.ok(c.name[l], c.id)
  }
  for (const l of ['en', 'ar']) assert.deepEqual(Object.keys(strings[l]), Object.keys(strings.fr))
})
