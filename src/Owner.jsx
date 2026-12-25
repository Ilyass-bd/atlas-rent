import { useCallback, useEffect, useState } from 'react'
import config from '../site.config.json'
import { addDays, taken, today, whatsappUrl } from '../shared/rules.js'
import { dayCount, locales, money, shortDate } from './i18n.js'

const savedKey = () => { try { return sessionStorage.getItem('rent-key') ?? '' } catch { return '' } }

export default function Owner({ t, lang, tools }) {
  const [key, setKey] = useState(savedKey)
  const [typed, setTyped] = useState('')
  const [list, setList] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('') // which part of the page asked for days already taken
  const [week, setWeek] = useState(0)
  const [blocking, setBlocking] = useState({ car: config.cars[0].id, from: '', to: '', message: '' })
  const now = today(config)
  const carName = (id) => config.cars.find((c) => c.id === id)?.name[lang] ?? id

  const api = useCallback((path, options) => fetch(`/api/owner/${path}`, { ...options, headers: { Authorization: `Bearer ${key}` } }), [key])
  const load = useCallback(async () => {
    if (!key) return
    try {
      const reply = await api('rentals')
      if (reply.status === 401) { setKey(''); setError(t.wrong); return }
      if (!reply.ok) throw new Error()
      setList(await reply.json())
      setError('')
      try { sessionStorage.setItem('rent-key', key) } catch { /* ignore */ }
    } catch { setError(t.loadError) }
  }, [api, key, t])
  useEffect(() => { load(); const timer = setInterval(load, 20000); return () => clearInterval(timer) }, [load])

  async function change(path, options) {
    setNotice('')
    const where = path === 'blocks' ? 'block' : 'requests'
    try {
      const reply = await api(path, options)
      if (reply.status === 409) setNotice(where)
      else if (!reply.ok) throw new Error()
      await load()
      return reply.ok
    } catch { setError(t.loadError) }
  }
  const answer = (r, status) => change(`rentals/${r.id}`, { method: 'PATCH', body: JSON.stringify({ status }) })

  async function addBlock(e) {
    e.preventDefault()
    if (await change('blocks', { method: 'POST', body: JSON.stringify(blocking) })) setBlocking({ ...blocking, from: '', to: '', message: '' })
  }

  if (!key) return (
    <main className="wrap signin">
      {tools}
      <h1>{t.owner}</h1>
      <form className="card panel" onSubmit={(e) => { e.preventDefault(); setError(''); setKey(typed) }}>
        <label>{t.password}<input type="password" autoComplete="current-password" value={typed} onChange={(e) => setTyped(e.target.value)} required /></label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="button">{t.signIn}</button>
      </form>
      <p><a href="#">{t.site}</a></p>
    </main>
  )

  const all = list ?? []
  const waiting = all.filter((r) => r.status === 'new' && r.to > now).sort((a, b) => a.from.localeCompare(b.from))
  const upcoming = all.filter((r) => r.status === 'confirmed' && r.to > now).sort((a, b) => a.from.localeCompare(b.from))
  const dates = Array.from({ length: 7 }, (_, i) => addDays(now, week * 7 + i))
  const on = (rows, car, date) => taken(rows, car, date, addDays(date, 1))
  // Arabic day names are whole words, too wide for seven columns on a phone.
  const letter = new Intl.DateTimeFormat(locales[lang], { weekday: lang === 'ar' ? 'narrow' : 'short', timeZone: 'UTC' })

  return (
    <main className="wrap owner">
      <div className="ownerhead">
        <a href="#">{t.site}</a>
        <button className="link" onClick={() => { try { sessionStorage.removeItem('rent-key') } catch { /* ignore */ } setKey(''); setList(null); setTyped('') }}>{t.signOut}</button>
        {tools}
      </div>
      {error && <p className="error" role="alert">{error} <button className="link" onClick={load}>{t.retry}</button></p>}
      {!list && !error && <p role="status">{t.loading}</p>}
      {list && <>
        <section aria-labelledby="planning">
          <h1 id="planning">{t.planning}</h1>
          <div className="weeks">
            <button className="button line" disabled={week === 0} onClick={() => setWeek(week - 1)}>{t.earlier}</button>
            <button className="button line" disabled={week === 12} onClick={() => setWeek(week + 1)}>{t.later}</button>
          </div>
          <table>
            <thead><tr><th scope="col">{t.car}</th>{dates.map((d) => <th scope="col" key={d}><small>{letter.format(new Date(`${d}T12:00:00Z`))}</small>{Number(d.slice(8))}</th>)}</tr></thead>
            <tbody>
              {config.cars.map((c) => (
                <tr key={c.id}>
                  <th scope="row">{c.name[lang]}</th>
                  {dates.map((d) => {
                    const state = on(upcoming, c.id, d) ? 'booked' : on(waiting, c.id, d) ? 'waiting' : 'freeDay'
                    return <td key={d}><span className={state}><span className="hidden">{t[state]}</span></span></td>
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="key"><span><i className="freeDay" />{t.freeDay}</span><span><i className="booked" />{t.booked}</span><span><i className="waiting" />{t.waiting}</span></p>
        </section>

        <section aria-labelledby="requests">
          <h2 id="requests">{t.requests} ({waiting.length})</h2>
          {notice === 'requests' && <p className="error" role="alert">{t.clash}</p>}
          {!waiting.length && <p className="muted">{t.noRequests}</p>}
          <ul className="grid">
            {waiting.map((r) => (
              <li key={r.id} className="card panel">
                <div className="summary">
                  <p><strong>{carName(r.car)}</strong><br />{shortDate(r.from, lang)} <span aria-hidden="true">{lang === 'ar' ? '←' : '→'}</span> {shortDate(r.to, lang)}, {dayCount(r.days, lang)}</p>
                  <p className="tag"><strong><bdi>{money(r.total, lang)}</bdi></strong><small>{t.total}</small></p>
                </div>
                <p><bdi>{r.name}</bdi>, {config.places[r.place]?.[lang]}</p>
                {r.message && <blockquote dir="auto">{r.message}</blockquote>}
                <div className="actions">
                  <a className="button line" href={`tel:${r.phone}`} dir="ltr">{r.phone}</a>
                  <a className="button line" href={whatsappUrl(`212${r.phone.slice(1)}`, '')} target="_blank" rel="noreferrer">WhatsApp</a>
                </div>
                <div className="actions">
                  <button className="button" onClick={() => answer(r, 'confirmed')}>{t.confirm}</button>
                  <button className="button line" onClick={() => answer(r, 'cancelled')}>{t.refuse}</button>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="upcoming">
          <h2 id="upcoming">{t.upcoming}</h2>
          {!upcoming.length && <p className="muted">{t.noUpcoming}</p>}
          <ul className="rows">
            {upcoming.map((r) => (
              <li key={r.id}>
                <p><strong>{carName(r.car)}</strong><br />{shortDate(r.from, lang)} <span aria-hidden="true">{lang === 'ar' ? '←' : '→'}</span> {shortDate(r.to, lang)}
                  <br /><span className="muted">{r.blocked ? `${t.blocked}${r.message ? `: ${r.message}` : ''}` : <><bdi>{r.name}</bdi>, <bdi dir="ltr">{r.phone}</bdi></>}</span></p>
                <button className="link" onClick={() => window.confirm(t.confirmCancel.replace('{n}', carName(r.car))) && (r.blocked ? change(`rentals/${r.id}`, { method: 'DELETE' }) : answer(r, 'cancelled'))}>{t.cancel}</button>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="block">
          <h2 id="block">{t.blockTitle}</h2>
          <p className="muted">{t.blockHelp}</p>
          <form className="card panel" onSubmit={addBlock}>
            <label>{t.car}<select value={blocking.car} onChange={(e) => setBlocking({ ...blocking, car: e.target.value })}>{config.cars.map((c) => <option key={c.id} value={c.id}>{c.name[lang]}</option>)}</select></label>
            <div className="pair">
              <label>{t.from}<input type="date" required min={now} value={blocking.from} onChange={(e) => setBlocking({ ...blocking, from: e.target.value })} /></label>
              <label>{t.to}<input type="date" required min={blocking.from ? addDays(blocking.from, 1) : addDays(now, 1)} value={blocking.to} onChange={(e) => setBlocking({ ...blocking, to: e.target.value })} /></label>
            </div>
            <label>{t.note}<input maxLength="100" value={blocking.message} onChange={(e) => setBlocking({ ...blocking, message: e.target.value })} /></label>
            {notice === 'block' && <p className="error" role="alert">{t.clash}</p>}
            <button className="button">{t.blockSend}</button>
          </form>
        </section>
      </>}
    </main>
  )
}
