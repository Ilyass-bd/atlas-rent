// The server: a Cloudflare Worker with a D1 (SQLite) database. It only handles /api/*.
import config from '../site.config.json' with { type: 'json' }
import { AHEAD_DAYS, addDays, checkRequest, daysBetween, today } from '../shared/rules.js'

const day = 86_400_000
const json = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
const sha256 = async (value) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))

// Requests stay "new" and block nothing. Only "confirmed" rows make a car unavailable.
const overlapping = `SELECT 1 FROM rentals AS other WHERE other.status = 'confirmed' AND other.car = ? AND other.from_day < ? AND ? < other.to_day`

/** Compares hashes so the answer time does not reveal the password. */
async function isOwner(request, env) {
  if (!env.OWNER_KEY) return false
  const given = (request.headers.get('Authorization') ?? '').replace(/^Bearer /, '')
  const [a, b] = await Promise.all([sha256(given), sha256(env.OWNER_KEY)])
  return a.reduce((diff, byte, i) => diff | (byte ^ b[i]), 0) === 0
}

const readBody = async (request) => {
  const raw = await request.text()
  if (raw.length > 4_000) return null
  try { return JSON.parse(raw) } catch { return null }
}

async function create(request, env, now) {
  const body = await readBody(request)
  // Robots fill the hidden field; they are told all went well and nothing is saved.
  if (body?.website) return json({ ok: true }, 201)
  const { request: entry, errors } = checkRequest(config, body, now)
  if (errors) return json({ error: 'invalid', fields: errors }, 400)

  const recent = await env.DB.prepare('SELECT COUNT(*) AS n FROM rentals WHERE phone = ? AND created_at > ?').bind(entry.phone, now - 600_000).first()
  if (recent.n >= 3) return json({ error: 'too-many' }, 429)
  if (await env.DB.prepare(overlapping).bind(entry.car, entry.to, entry.from).first()) return json({ error: 'taken' }, 409)

  // Personal details are not kept for ever.
  await env.DB.prepare('DELETE FROM rentals WHERE created_at < ?').bind(now - 180 * day).run()
  await env.DB.prepare('INSERT INTO rentals (created_at, status, car, from_day, to_day, phone, data) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(now, 'new', entry.car, entry.from, entry.to, entry.phone, JSON.stringify(entry)).run()
  return json({ ok: true }, 201)
}

/** The owner closes days for a phone booking or a repair. */
async function block(request, env, now) {
  const body = await readBody(request)
  const car = config.cars.find((c) => c.id === body?.car)
  const { from, to } = body ?? {}
  const days = daysBetween(from, to)
  if (!car || !(days >= 1 && days <= AHEAD_DAYS) || addDays(from, 0) !== from || to <= today(config, now)) return json({ error: 'invalid' }, 400)
  const data = JSON.stringify({ blocked: true, message: String(body.message ?? '').trim().slice(0, 100) })
  const row = await env.DB.prepare(`INSERT INTO rentals (created_at, status, car, from_day, to_day, phone, data)
    SELECT ?, 'confirmed', ?, ?, ?, '', ? WHERE NOT EXISTS (${overlapping}) RETURNING id`)
    .bind(now, car.id, from, to, data, car.id, to, from).first()
  return row ? json(row, 201) : json({ error: 'taken' }, 409)
}

async function setStatus(request, env, id) {
  const { status } = await readBody(request) ?? {}
  if (status !== 'confirmed' && status !== 'cancelled') return json({ error: 'invalid' }, 400)
  const found = await env.DB.prepare('SELECT car, from_day, to_day FROM rentals WHERE id = ?').bind(id).first()
  if (!found) return json({ error: 'not-found' }, 404)
  // One statement, so two confirmations at the same moment cannot both take the car.
  const row = status === 'cancelled'
    ? await env.DB.prepare(`UPDATE rentals SET status = 'cancelled' WHERE id = ? RETURNING id, status`).bind(id).first()
    : await env.DB.prepare(`UPDATE rentals SET status = 'confirmed' WHERE id = ? AND NOT EXISTS (${overlapping} AND other.id <> ?) RETURNING id, status`)
      .bind(id, found.car, found.to_day, found.from_day, id).first()
  return row ? json(row) : json({ error: 'taken' }, 409)
}

export async function handle(request, env, now = Date.now()) {
  const { pathname } = new URL(request.url)
  const route = `${request.method} ${pathname}`
  if (route === 'POST /api/requests') return create(request, env, now)
  if (route === 'GET /api/busy') {
    // Public: which cars are out on which days. No names, no phones.
    const { results } = await env.DB.prepare(`SELECT car, from_day AS "from", to_day AS "to" FROM rentals WHERE status = 'confirmed' AND to_day > ?`).bind(today(config, now)).all()
    return json(results)
  }

  if (pathname.startsWith('/api/owner/')) {
    if (!(await isOwner(request, env))) return json({ error: 'password' }, 401)
    if (route === 'GET /api/owner/rentals') {
      const { results } = await env.DB.prepare('SELECT id, status, car, from_day, to_day, data FROM rentals ORDER BY id DESC LIMIT 500').all()
      return json(results.map((r) => ({ ...JSON.parse(r.data), id: r.id, status: r.status, car: r.car, from: r.from_day, to: r.to_day })))
    }
    if (route === 'POST /api/owner/blocks') return block(request, env, now)
    const one = route.match(/^(PATCH|DELETE) \/api\/owner\/rentals\/(\d+)$/)
    if (one?.[1] === 'PATCH') return setStatus(request, env, Number(one[2]))
    if (one) {
      await env.DB.prepare('DELETE FROM rentals WHERE id = ?').bind(Number(one[2])).run()
      return json({ ok: true })
    }
  }
  return json({ error: 'not-found' }, 404)
}

export default { fetch: (request, env) => handle(request, env) }
