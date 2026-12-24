const bcrypt = require('bcryptjs')
const { OAuth2Client } = require('google-auth-library')
const User = require('../models/User')
const { action, successResponse } = require('../utils/responseHandler')
const { AppError, text } = require('../utils/validate')
const { phoneVariants } = require('../utils/phone')
const { readEmail, readPassword, userView, createCompanyWithOwner } = require('../utils/accounts')

// The app's own "web client" id. It is public: it is built into every APK.
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID ||
  '816656670559-ucfdqo2gn4h9gst50rtfi9sjlm8428ja.apps.googleusercontent.com'
const google = new OAuth2Client(GOOGLE_CLIENT_ID)

// Compared when the account is unknown, so that a wrong account and a wrong
// password take the same time.
const NOBODY = bcrypt.hashSync('no such account', 12)

const session = (user) => ({
  user: userView(user),
  token: user.generateAuthToken(),
  expiresIn: process.env.JWT_EXPIRE || '24h'
})

const recordLogin = (user) => User.updateOne({ _id: user._id }, { $set: { lastLoginAt: new Date() } })

/** POST /api/auth/login (public) */
exports.login = action('Error logging in', async (req, res) => {
  const email = text(req.body.email, 'Email', { max: 150 })
  const phone = text(req.body.phone, 'Phone number', { max: 30 })
  const password = req.body.password
  if (!email && !phone) throw new AppError('Email or phone number is required')
  if (typeof password !== 'string' || !password) throw new AppError('Password is required')

  const user = await User.findOne(email
    ? { email: email.toLowerCase() }
    : { phone: { $in: phoneVariants(phone) } }
  ).select('+password').populate('companyId', 'name status')

  const matches = await bcrypt.compare(password, user ? user.password : NOBODY)
  if (!user || !matches) throw new AppError('Wrong phone, email or password', 401)

  const blocked = user.loginBlockedReason()
  if (blocked) throw new AppError(blocked, 403)

  await recordLogin(user)
  return successResponse(res, 'Login successful', session(user))
})

/** POST /api/auth/google (public) */
exports.googleLogin = action('Google login failed', async (req, res) => {
  const idToken = text(req.body.idToken, 'Google ID token', { max: 5000, required: true })

  let payload
  try {
    const ticket = await google.verifyIdToken({ idToken, audience: GOOGLE_CLIENT_ID })
    payload = ticket.getPayload()
  } catch (error) {
    console.error('Google token refused:', error.message)
    throw new AppError('Google login could not be checked. Please try again.', 401)
  }
  if (!payload.email || !payload.email_verified) {
    throw new AppError('This Google account has no verified email', 401)
  }

  const user = await User.findOne({ email: payload.email.toLowerCase() }).populate('companyId', 'name status')
  if (!user) throw new AppError('Account not found. Please register first.', 401)
  if (user.googleId && user.googleId !== payload.sub) {
    throw new AppError('This account is linked to another Google account', 401)
  }
  const blocked = user.loginBlockedReason()
  if (blocked) throw new AppError(blocked, 403)

  if (!user.googleId) await User.updateOne({ _id: user._id }, { $set: { googleId: payload.sub } })
  await recordLogin(user)
  return successResponse(res, 'Google login successful', session(user))
})

const currentUser = (req) => User.findById(req.user.id).populate('companyId', 'name status')

/** POST /api/auth/refresh-token: a new token while the present one still works */
exports.refreshToken = action('Error refreshing login', async (req, res) => {
  return successResponse(res, 'Login refreshed', session(await currentUser(req)))
})

/** POST /api/auth/logout: the app forgets its token */
exports.logout = (req, res) => successResponse(res, 'Logged out successfully')

/** GET /api/auth/me */
exports.getMe = action('Error loading your profile', async (req, res) => {
  return successResponse(res, 'User profile retrieved successfully', { user: userView(await currentUser(req)) })
})

/** PUT /api/auth/me */
exports.updateMe = action('Error saving your profile', async (req, res) => {
  const user = await currentUser(req)
  const name = text(req.body.name, 'Name', { max: 100 })
  const email = readEmail(req.body.email)
  if (name) user.name = name
  if (email && email !== user.email) {
    if (await User.exists({ email, _id: { $ne: user._id } })) {
      throw new AppError('This email already has an account', 409)
    }
    user.email = email
    user.googleId = undefined
  }
  await user.save()
  return successResponse(res, 'Profile saved', { user: userView(user) })
})

/** POST /api/auth/register (public): the company waits for approval */
exports.register = action('Error registering company', async (req, res) => {
  const { company } = await createCompanyWithOwner(req.body, { status: 'pending' })
  return successResponse(res, 'Company registered. It can be used after approval.', {
    id: company._id,
    name: company.name,
    ownerName: company.ownerName,
    phone: company.phone,
    address: company.address,
    district: company.district,
    status: company.status,
    createdAt: company.createdAt,
    updatedAt: company.updatedAt
  }, 201)
})

/** POST /api/auth/change-password */
exports.changePassword = action('Error changing password', async (req, res) => {
  const current = req.body.currentPassword || req.body.current_password
  const next = readPassword(req.body.newPassword || req.body.new_password, 'New password')
  if (typeof current !== 'string' || !current) throw new AppError('Current password is required')

  const user = await currentUser(req).select('+password')
  // 400 and not 401: the login itself is fine, so the app must not log out.
  if (!await user.comparePassword(current)) throw new AppError('Current password is incorrect')
  if (current === next) throw new AppError('Choose a password different from the current one')

  user.password = next
  await user.save()
  // Every other device is logged out; this one goes on with the new token.
  return successResponse(res, 'Password changed successfully', session(user))
})
