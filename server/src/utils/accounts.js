const mongoose = require('mongoose')
const User = require('../models/User')
const Company = require('../models/Company')
const { AppError, text } = require('./validate')
const { readPhone, phoneVariants } = require('./phone')

const MIN_PASSWORD = 8
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const PLACEHOLDER = /@(no-email\.invalid|temp\.com)$/

// Email is optional but the database needs one per account. ".invalid" can
// never be a real address, so nobody can receive mail or sign in with it.
const placeholderEmail = (phone) => `${phone}@no-email.invalid`
const publicEmail = (email) => (!email || PLACEHOLDER.test(email) ? null : email)

const readEmail = (value, name = 'Email') => {
  const email = text(value, name, { max: 150 })
  if (!email) return undefined
  if (!EMAIL.test(email)) throw new AppError(`${name} is not valid`)
  return email.toLowerCase()
}

const readPassword = (value, name = 'Password') => {
  if (typeof value !== 'string' || !value) throw new AppError(`${name} is required`)
  if (value.length < MIN_PASSWORD) throw new AppError(`${name} must be at least ${MIN_PASSWORD} characters`)
  // bcrypt only reads the first 72 bytes
  if (Buffer.byteLength(value) > 72) throw new AppError(`${name} is too long`)
  return value
}

/** The same account shape for login, profile and refresh. */
const userView = (user) => ({
  id: user._id,
  email: publicEmail(user.email),
  phone: user.phone || null,
  name: user.name,
  role: user.effectiveRole(),
  isActive: user.isActive,
  is_active: user.isActive,
  companyId: user.companyId?._id || null,
  company: user.companyId
    ? { id: user.companyId._id, name: user.companyId.name, status: user.companyId.status }
    : null
})

/** Create a company and its owner together, or neither. */
const createCompanyWithOwner = async (body, { status, createdBy }) => {
  const phone = readPhone(body.phone, 'Company phone')
  const ownerPhone = readPhone(body.ownerPhone, 'Owner phone', false) || phone
  const email = readEmail(body.email)
  const password = readPassword(body.ownerPassword || body.password)
  const registrationNumber = text(body.registrationNumber, 'Registration number', { max: 50 })
  const companyData = {
    name: text(body.name, 'Company name', { max: 100, required: true }),
    ownerName: text(body.ownerName, 'Owner name', { max: 100, required: true }),
    email: email || placeholderEmail(phone),
    phone,
    address: text(body.address, 'Address', { max: 200 }),
    district: text(body.district, 'District', { max: 100 }) || 'Not given',
    status,
    createdBy
  }
  if (registrationNumber) companyData.registrationNumber = registrationNumber

  if (await Company.exists({ phone: { $in: phoneVariants(phone) } })) {
    throw new AppError('A company with this phone number already exists', 409)
  }
  if (email && await Company.exists({ email })) {
    throw new AppError('A company with this email already exists', 409)
  }
  if (registrationNumber && await Company.exists({ registrationNumber })) {
    throw new AppError('A company with this registration number already exists', 409)
  }
  if (await User.exists({ phone: { $in: phoneVariants(ownerPhone) } })) {
    throw new AppError('This owner phone number already has an account', 409)
  }
  if (email && await User.exists({ email })) {
    throw new AppError('This email already has an account', 409)
  }

  const session = await mongoose.startSession()
  try {
    let company, owner
    await session.withTransaction(async () => {
      [company] = await Company.create([companyData], { session });
      [owner] = await User.create([{
        email: email || placeholderEmail(ownerPhone),
        phone: ownerPhone,
        password,
        name: companyData.ownerName,
        role: 'company',
        companyId: company._id
      }], { session })
    })
    return { company, owner }
  } finally {
    await session.endSession()
  }
}

module.exports = {
  EMAIL, publicEmail, placeholderEmail, readEmail, readPassword, userView, createCompanyWithOwner
}
