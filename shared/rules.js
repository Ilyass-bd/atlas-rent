// Rules used by both the page and the server.
// A rental goes from the pick-up day to the return day. The car is free again on the return day.
export const MAX_DAYS = 30
export const AHEAD_DAYS = 90

/** Moroccan mobile or landline, written 06…, +212 6… or 00212 6…; returns 0XXXXXXXXX or null. */
export function cleanPhone(value) {
  const digits = String(value ?? '').replace(/[\s.()-]/g, '').replace(/^(\+|00)212/, '0')
  return /^0[5-7]\d{8}$/.test(digits) ? digits : null
}

export const addDays = (date, n) => new Date(Date.parse(`${date}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
export const daysBetween = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000)
export const today = (config, now = Date.now()) => new Intl.DateTimeFormat('en-CA', { timeZone: config.timeZone }).format(now)

const isDate = (v) => /^\d{4}-\d\d-\d\d$/.test(v) && !Number.isNaN(Date.parse(`${v}T12:00:00Z`)) && addDays(v, 0) === v

/** How many days a rental lasts, or 0 when the two dates cannot be rented. */
export function rentalDays(config, from, to, now = Date.now()) {
  const first = today(config, now)
  if (!isDate(from) || !isDate(to) || from < first || to > addDays(first, AHEAD_DAYS)) return 0
  const days = daysBetween(from, to)
  return days >= 1 && days <= MAX_DAYS ? days : 0
}

/** True when that car already has a confirmed rental on one of those days. */
export const taken = (busy, car, from, to) => busy.some((b) => b.car === car && from < b.to && b.from < to)

/** A request: { request } when it is complete, otherwise { errors: [field] }. */
export function checkRequest(config, body, now = Date.now()) {
  const car = config.cars.find((c) => c.id === body?.car)
  const days = rentalDays(config, body?.from, body?.to, now)
  const name = String(body?.name ?? '').trim().slice(0, 60)
  const phone = cleanPhone(body?.phone)
  const place = config.places[body?.place] ? body.place : null
  const errors = [!car && 'car', !days && 'dates', !name && 'name', !phone && 'phone', !place && 'place'].filter(Boolean)
  if (errors.length) return { errors }
  // The price is worked out here, never taken from the browser.
  return { request: { car: car.id, from: body.from, to: body.to, days, total: days * car.price, name, phone, place, message: String(body.message ?? '').trim().slice(0, 300) } }
}

export const whatsappUrl = (number, text) => `https://wa.me/${number.replace(/\D/g, '')}?text=${encodeURIComponent(text)}`
