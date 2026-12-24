const { rateLimit } = require('express-rate-limit')
const { normalizePhone } = require('../utils/phone')

const limiter = (minutes, max, message, extra = {}) => rateLimit({
  windowMs: minutes * 60 * 1000,
  limit: max,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => res.status(429).json({ success: false, message }),
  ...extra
})

// A mill with several phones shares one internet address, so this is generous.
const generalLimiter = limiter(15, 3000, 'Too many requests. Please try again in a few minutes.')

// Password guessing: per address, and per account whatever the address.
const loginAddressLimiter = limiter(15, 60, 'Too many login attempts. Please wait 15 minutes.', {
  skipSuccessfulRequests: true
})
// The address is part of the key, so a stranger can't lock somebody out.
const loginAccountLimiter = limiter(15, 10, 'Too many wrong passwords. Please wait 15 minutes.', {
  skipSuccessfulRequests: true,
  keyGenerator: (req) => {
    const { email, phone } = req.body
    const account = req.user?.id || email || normalizePhone(phone) || 'none'
    return `${req.ip}|${String(account).toLowerCase().slice(0, 100)}`
  }
})
const registerLimiter = limiter(60, 10, 'Too many registrations. Please try again later.')

module.exports = { generalLimiter, loginAddressLimiter, loginAccountLimiter, registerLimiter }
