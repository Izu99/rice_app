/**
 * Normalize a Sri Lankan phone number to a canonical "0XXXXXXXXX" form so
 * that "0771234567", "771234567", and "+94771234567" all compare equal.
 * Without this, duplicate-phone detection misses numbers that differ only
 * by leading zero / country code.
 */
function normalizePhone (phone) {
  if (!phone) return phone

  let digits = String(phone).replace(/\D/g, '')

  if (digits.startsWith('94') && digits.length === 11) {
    digits = `0${digits.slice(2)}`
  } else if (digits.length === 9 && !digits.startsWith('0')) {
    digits = `0${digits}`
  }

  return digits
}

/**
 * Every way the same number may have been stored before numbers were
 * normalized, for finding older records.
 */
function phoneVariants (phone) {
  const local = normalizePhone(phone)
  const variants = new Set([String(phone).trim(), local])
  if (/^0\d{9}$/.test(local)) {
    const bare = local.slice(1)
    variants.add(bare).add(`94${bare}`).add(`+94${bare}`)
  }
  return [...variants].filter(Boolean)
}

/** A checked phone number in its one stored form. */
function readPhone (value, name = 'Phone number', required = true) {
  const { text, AppError } = require('./validate')
  const raw = text(value === undefined || value === null ? value : String(value), name, { max: 30, required })
  if (!raw) return undefined
  const digits = normalizePhone(raw)
  if (!/^\+?[\d\s\-()]+$/.test(raw) || digits.length < 9 || digits.length > 15) {
    throw new AppError(`${name} is not valid`)
  }
  return digits
}

module.exports = { normalizePhone, phoneVariants, readPhone }
