import { useCallback, useEffect, useState } from 'react'
import config from '../site.config.json'
import { AHEAD_DAYS, addDays, rentalDays, taken, today, whatsappUrl } from '../shared/rules.js'
import { dayCount, money, shortDate, strings } from './i18n.js'
import Request from './Request.jsx'
import Owner from './Owner.jsx'

const languages = { fr: ['FR', 'Français'], en: ['EN', 'English'], ar: ['ع', 'العربية'] }
const read = (key) => { try { return localStorage.getItem(key) } catch { return null } }
const write = (key, value) => { try { localStorage.setItem(key, value) } catch { /* private browsing */ } }
const firstLang = () => [read('rent-lang'), ...navigator.languages].map((c) => c?.slice(0, 2)).find((c) => strings[c]) ?? 'fr'
// With no saved choice, the page follows the phone's light or dark setting.
const firstDark = () => (read('rent-theme') ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')) === 'dark'

export default function App() {
  const [lang, setLang] = useState(firstLang)
  const [dark, setDark] = useState(firstDark)
  const [hash, setHash] = useState(location.hash)
  const first = today(config)
  const [from, setFrom] = useState(() => addDays(first, 1))
  const [to, setTo] = useState(() => addDays(first, 4))
  const [busy, setBusy] = useState([])
  const [unknown, setUnknown] = useState(false)
  const [car, setCar] = useState(null)
  const t = strings[lang]
  const days = rentalDays(config, from, to)

  const loadBusy = useCallback(async () => {
    try {
      const reply = await fetch('/api/busy')
      if (!reply.ok) throw new Error()
      setBusy(await reply.json())
      setUnknown(false)
    } catch { setUnknown(true) }
  }, [])

  useEffect(() => {
    const follow = () => { setHash(location.hash); setCar(null) }
    window.addEventListener('hashchange', follow)
    return () => window.removeEventListener('hashchange', follow)
  }, [])
  useEffect(() => { if (hash !== '#/owner') loadBusy() }, [hash, loadBusy])
  useEffect(() => {
    document.documentElement.lang = lang
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr'
    document.title = `${config.name}, ${config.tagline[lang]}`
  }, [lang])
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
    document.documentElement.style.colorScheme = dark ? 'dark' : 'light'
  }, [dark])

  const tools = (
    <div className="tools">
      <div role="group" aria-label={t.language} className="languages">
        {Object.entries(languages).map(([code, [label, full]]) => <button key={code} lang={code} aria-label={full} aria-pressed={lang === code} onClick={() => { setLang(code); write('rent-lang', code) }}>{label}</button>)}
      </div>
      <button className="theme" aria-label={t.darkMode} aria-pressed={dark} onClick={() => { setDark(!dark); write('rent-theme', dark ? 'light' : 'dark') }}>{dark ? '☀' : '☾'}</button>
    </div>
  )

  if (hash === '#/owner') return <Owner t={t} lang={lang} tools={tools} />

  const [brand, ...rest] = config.name.split(' ')
  const freeCount = config.cars.filter((c) => !taken(busy, c.id, from, to)).length
  // Free cars first, then the cheapest.
  const cars = [...config.cars].sort((a, b) => taken(busy, a.id, from, to) - taken(busy, b.id, from, to) || a.price - b.price)

  return (
    <>
      <a className="skip" href="#cars" onClick={(e) => { e.preventDefault(); setCar(null); document.getElementById('cars')?.focus() }}>{t.skip}</a>
      <header className="hero">
        <div className="wrap">
          <div className="top">
            <span className="brand"><img src="/logo.svg" alt="" width="32" height="32" /><bdi><b>{brand}</b> {rest.join(' ')}</bdi></span>
            {tools}
          </div>
          <h1>{t.title} <strong>{t.titleBold}</strong></h1>
          <div className="dates">
            <label>{t.from}
              <input type="date" value={from} min={first} max={addDays(first, AHEAD_DAYS - 1)} aria-describedby={days ? undefined : 'bad-dates'}
                onChange={(e) => { const v = e.target.value; setFrom(v); if (v && v >= to) setTo(addDays(v, 1)) }} />
            </label>
            <label>{t.to}
              <input type="date" value={to} min={from ? addDays(from, 1) : first} max={addDays(first, AHEAD_DAYS)} aria-invalid={!days || undefined} aria-describedby={days ? undefined : 'bad-dates'}
                onChange={(e) => setTo(e.target.value)} />
            </label>
          </div>
          {!days && <p className="badDates" id="bad-dates" role="alert">{t.badDates}</p>}
        </div>
      </header>

      <main className="wrap">
        {car && days ? (
          <Request key={car} t={t} lang={lang} car={config.cars.find((c) => c.id === car)} from={from} to={to} days={days} back={() => { setCar(null); loadBusy() }} />
        ) : (
          <section id="cars" tabIndex={-1} aria-label={t.car}>
            {days > 0 && <p className="count" role="status">{t.free.replace('{n}', freeCount).replace('{m}', cars.length).replace('{d}', dayCount(days, lang))}</p>}
            {unknown && <p className="note" role="status">{t.busyUnknown}</p>}
            <ul className="grid">
              {cars.map((c) => {
                const out = days > 0 && taken(busy, c.id, from, to)
                return (
                  <li key={c.id} className={out ? 'card out' : 'card'}>
                    <img className="photo" src={c.photo} alt="" width="900" height="600" loading="lazy" />
                    <div className="body">
                      <div>
                        <h2>{c.name[lang]}</h2>
                        <p>{[t.seats.replace('{n}', c.seats), config.gearboxes[c.gearbox][lang], config.fuels[c.fuel][lang]].join(lang === 'ar' ? '، ' : ', ')}</p>
                      </div>
                      <p className="tag"><strong><bdi>{money(c.price * (days || 1), lang)}</bdi></strong><small>{t.perDay.replace('{p}', money(c.price, lang))}</small></p>
                    </div>
                    <div className="foot">
                      {days > 0 && <span className={out ? 'state taken' : 'state'}>{out ? t.unavailable : t.available}</span>}
                      <button className="button" disabled={!days || out} onClick={() => { setCar(c.id); window.scrollTo(0, 0) }} aria-label={`${t.choose}: ${c.name[lang]}`}>{t.choose}</button>
                    </div>
                  </li>
                )
              })}
            </ul>
            {days > 0 && <p className="muted">{shortDate(from, lang)} <span aria-hidden="true">{lang === 'ar' ? '←' : '→'}</span> {shortDate(to, lang)}</p>}
          </section>
        )}

        <section className="info">
          <div>
            <h2>{t.needs}</h2>
            <ul>{config.needs.map((n) => <li key={n.en}>{n[lang]}</li>)}</ul>
          </div>
          <div>
            <h2>{t.find}</h2>
            <p>{config.address[lang]}</p>
            <div className="actions">
              <a className="button" href={`tel:${config.phone.replaceAll(' ', '')}`}>{t.call} <bdi dir="ltr">{config.phone}</bdi></a>
              <a className="button line" href={whatsappUrl(config.whatsappNumber, t.hello.replace('{s}', config.name))} target="_blank" rel="noreferrer">{t.ask}</a>
            </div>
          </div>
        </section>
      </main>
      <footer className="wrap"><p>{t.sample}</p><a href="#/owner">{t.owner}</a></footer>
    </>
  )
}
