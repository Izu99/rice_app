const { AppError } = require('./validate')

/**
 * The mills are in Sri Lanka (UTC+5:30, no daylight saving) and the server
 * runs in UTC, so "today" must be worked out here and not with setHours().
 */
const TIMEZONE = '+05:30'
const OFFSET_MS = 5.5 * 60 * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/
const HAS_ZONE = /(z|[+-]\d{2}:?\d{2})$/i

/** A time sent without a zone is the phone's own clock: Sri Lanka time. */
const parseDate = (value, name = 'Date') => {
  if (value === undefined || value === null || value === '') return null
  const raw = value instanceof Date ? value.toISOString() : String(value).trim()
  let iso = raw
  if (DATE_ONLY.test(raw)) iso = `${raw}T00:00:00${TIMEZONE}`
  else if (!HAS_ZONE.test(raw)) iso = `${raw}${TIMEZONE}`
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) throw new AppError(`${name} is not a valid date`)
  return date
}

const startOfDay = (date = new Date()) =>
  new Date(Math.floor((date.getTime() + OFFSET_MS) / DAY_MS) * DAY_MS - OFFSET_MS)

const addDays = (date, days) => new Date(date.getTime() + days * DAY_MS)

const startOfMonth = (date = new Date()) => {
  const local = new Date(date.getTime() + OFFSET_MS)
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1) - OFFSET_MS)
}

const monthRange = (year, month) => ({
  start: new Date(Date.UTC(year, month - 1, 1) - OFFSET_MS),
  end: new Date(Date.UTC(year, month, 1) - OFFSET_MS)
})

const localParts = (date = new Date()) => {
  const local = new Date(date.getTime() + OFFSET_MS)
  return { year: local.getUTCFullYear(), month: local.getUTCMonth() + 1, day: local.getUTCDate() }
}

const localDateString = (date = new Date()) =>
  new Date(date.getTime() + OFFSET_MS).toISOString().slice(0, 10)

/**
 * Mongo date condition from startDate/endDate (or start_date/end_date).
 * An end given as a day, or as midnight, includes that whole day.
 */
const rangeFrom = (query) => {
  const start = parseDate(query.startDate || query.start_date, 'Start date')
  const end = parseDate(query.endDate || query.end_date, 'End date')
  if (!start && !end) return null
  const range = {}
  if (start) range.$gte = start
  if (end) {
    if (end.getTime() === startOfDay(end).getTime()) range.$lt = addDays(end, 1)
    else range.$lte = end
  }
  return range
}

module.exports = {
  TIMEZONE, parseDate, startOfDay, startOfMonth, addDays, monthRange, localParts, localDateString, rangeFrom
}
