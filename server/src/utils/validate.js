/**
 * Input checks shared by every controller.
 * Types and ranges are checked here, so an object such as {"$ne": null} or a
 * negative weight never reaches a query or a stock total.
 */
class AppError extends Error {
  constructor (message, statusCode = 400, details = null) {
    super(message)
    this.name = 'AppError'
    this.statusCode = statusCode
    this.details = details
  }
}

const OBJECT_ID = /^[0-9a-fA-F]{24}$/
const isObjectId = (value) => OBJECT_ID.test(String(value || ''))

const num = (value, name, { min = 0, max = 1e12, fallback } = {}) => {
  if ((value === undefined || value === null || value === '') && fallback !== undefined) return fallback
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value
  if (typeof n !== 'number' || !Number.isFinite(n)) throw new AppError(`${name} must be a number`)
  if (n < min) throw new AppError(`${name} cannot be less than ${min}`)
  if (n > max) throw new AppError(`${name} is too large`)
  return n
}

const positive = (value, name) => {
  const n = num(value, name)
  if (n <= 0) throw new AppError(`${name} must be more than 0`)
  return n
}

const wholeNumber = (value, name) => {
  const n = num(value, name, { fallback: 0 })
  if (!Number.isInteger(n)) throw new AppError(`${name} must be a whole number`)
  return n
}

const text = (value, name, { max = 500, required = false } = {}) => {
  if (value === undefined || value === null || value === '') {
    if (required) throw new AppError(`${name} is required`)
    return undefined
  }
  if (typeof value !== 'string') throw new AppError(`${name} must be text`)
  const trimmed = value.trim()
  if (required && !trimmed) throw new AppError(`${name} is required`)
  if (trimmed.length > max) throw new AppError(`${name} is too long`)
  return trimmed
}

/** Money to cents, weight to grams: stops 0.1 + 0.2 leftovers staying as debt. */
const money = (n) => Math.round((n + Number.EPSILON) * 100) / 100
const kilos = (n) => Math.round((n + Number.EPSILON) * 1000) / 1000

const escapeRegex = (value) => String(value).slice(0, 100).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const paging = (query, defaultLimit = 20, maxLimit = 1000) => {
  const whole = (v, d) => {
    const n = parseInt(v, 10)
    return Number.isFinite(n) && n > 0 ? n : d
  }
  const page = Math.min(whole(query.page, 1), 100000)
  const limit = Math.min(whole(query.limit, defaultLimit), maxLimit)
  return { page, limit, skip: (page - 1) * limit }
}

const sorting = (query, allowed, fallback) => {
  const field = allowed.includes(query.sortBy) ? query.sortBy : fallback
  return { [field]: query.sortOrder === 'asc' ? 1 : -1, _id: -1 }
}

module.exports = {
  AppError, isObjectId, num, positive, wholeNumber, text, money, kilos, escapeRegex, paging, sorting
}
