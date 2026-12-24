const jwt = require('jsonwebtoken')
const User = require('../models/User')
const { errorResponse, handleError } = require('../utils/responseHandler')

/** Reads the bearer token, loads the user and checks they may still log in. */
module.exports = async (req, res, next) => {
  try {
    const [scheme, token] = (req.headers.authorization || '').split(' ')
    if (scheme !== 'Bearer' || !token) {
      return errorResponse(res, 'Access denied. No token provided.', 401)
    }

    let decoded
    try {
      decoded = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] })
    } catch (error) {
      const message = error.name === 'TokenExpiredError'
        ? 'Your login has expired. Please log in again.'
        : 'Invalid token.'
      return errorResponse(res, message, 401)
    }

    const user = await User.findById(String(decoded.id)).populate('companyId', 'name status')
    if (!user) return errorResponse(res, 'User no longer exists.', 401)

    // Changing the password ends every login made before it.
    if (user.passwordChangedAt && decoded.iat * 1000 < user.passwordChangedAt.getTime()) {
      return errorResponse(res, 'Your password was changed. Please log in again.', 401)
    }

    const blocked = user.loginBlockedReason()
    if (blocked) return errorResponse(res, blocked, 401)

    req.user = {
      id: user._id,
      email: user.email,
      name: user.name,
      role: user.effectiveRole(),
      companyId: user.companyId?._id || null
    }
    next()
  } catch (error) {
    return handleError(res, error, 'Authentication failed')
  }
}
