const User = require('../models/User')
const Company = require('../models/Company')
const { action, successResponse } = require('../utils/responseHandler')
const { AppError, text } = require('../utils/validate')
const { readPhone, phoneVariants } = require('../utils/phone')
const { publicEmail, placeholderEmail, readEmail, readPassword } = require('../utils/accounts')

// The roles an owner may hand out. Never 'company' or 'admin'.
const STAFF_ROLES = ['manager', 'operator', 'viewer']

const view = (u) => ({
  id: u._id,
  name: u.name,
  email: publicEmail(u.email),
  phone: u.phone || null,
  role: u.effectiveRole(),
  isActive: u.isActive,
  lastLoginAt: u.lastLoginAt || null,
  createdAt: u.createdAt
})

const companyId = (req) => {
  if (!req.companyId) throw new AppError('Choose a company first.')
  return req.companyId
}

const readRole = (value) => {
  if (!STAFF_ROLES.includes(value)) throw new AppError('Choose a role: manager, operator or viewer')
  return value
}

const freePhone = async (value, exceptId) => {
  const phone = readPhone(value)
  if (await User.exists({ phone: { $in: phoneVariants(phone) }, _id: { $ne: exceptId } })) {
    throw new AppError('This phone number already has an account', 409)
  }
  return phone
}

const freeEmail = async (value, exceptId) => {
  const email = readEmail(value)
  if (email && await User.exists({ email, _id: { $ne: exceptId } })) {
    throw new AppError('This email already has an account', 409)
  }
  return email
}

/** Only as many active accounts as the company may have. */
const checkRoom = async (id) => {
  const [company, used] = await Promise.all([
    Company.findById(id).select('maxUsers'),
    User.countDocuments({ companyId: id, isActive: true })
  ])
  if (!company) throw new AppError('Company not found', 404)
  if (company.maxUsers && used >= company.maxUsers) {
    throw new AppError(`Your company can have ${company.maxUsers} active accounts. Turn one off, or call support.`, 409)
  }
}

exports.list = action('Error loading users', async (req, res) => {
  const users = await User.find({ companyId: companyId(req) }).sort({ isActive: -1, name: 1 })
  return successResponse(res, 'Company users retrieved successfully', { users: users.map(view) })
})

exports.create = action('Error adding the staff account', async (req, res) => {
  const id = companyId(req)
  const name = text(req.body.name, 'Name', { max: 100, required: true })
  const role = readRole(req.body.role)
  const password = readPassword(req.body.password)
  const phone = await freePhone(req.body.phone)
  const email = await freeEmail(req.body.email)
  await checkRoom(id)
  const user = await User.create({
    name, role, password, phone, email: email || placeholderEmail(phone), companyId: id
  })
  return successResponse(res, 'Staff account added', { user: view(user) }, 201)
})

exports.update = action('Error saving the staff account', async (req, res) => {
  const id = companyId(req)
  const user = await User.findOne({ _id: req.params.id, companyId: id })
  if (!user) throw new AppError('Staff account not found', 404)
  // Owners change their own account in the profile, and cannot lock themselves out here.
  if (!STAFF_ROLES.includes(user.effectiveRole())) throw new AppError('This account cannot be changed here', 403)

  const { body } = req
  if (body.name !== undefined) user.name = text(body.name, 'Name', { max: 100, required: true })
  if (body.role !== undefined) user.role = readRole(body.role)
  if (body.phone !== undefined) {
    const hadPlaceholder = !publicEmail(user.email)
    user.phone = await freePhone(body.phone, user._id)
    if (hadPlaceholder) user.email = placeholderEmail(user.phone)
  }
  if (body.email !== undefined) {
    user.email = await freeEmail(body.email, user._id) || placeholderEmail(user.phone)
  }
  if (body.password) user.password = readPassword(body.password)
  if (body.isActive !== undefined) {
    if (typeof body.isActive !== 'boolean') throw new AppError('isActive must be true or false')
    if (body.isActive && !user.isActive) await checkRoom(id)
    user.isActive = body.isActive
  }
  await user.save()
  return successResponse(res, 'Staff account saved', { user: view(user) })
})
