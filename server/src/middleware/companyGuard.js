const mongoose = require('mongoose')
const { errorResponse } = require('../utils/responseHandler')
const { isObjectId } = require('../utils/validate')

/**
 * Keeps every request inside the user's own company. The super admin may look
 * at everything, or at one company with ?companyId=, and must name the company
 * before changing anything.
 */
module.exports = (req, res, next) => {
  if (!req.user) return errorResponse(res, 'Authentication required.', 401)

  let id = req.user.companyId
  if (req.user.role === 'admin') {
    id = req.query.companyId
    if (!id) {
      if (req.method !== 'GET') return errorResponse(res, 'Choose a company first.', 400)
      req.companyFilter = {}
      req.companyId = null
      return next()
    }
  }

  if (!isObjectId(id)) {
    return errorResponse(res, 'Company association not found. Please contact support.', 403)
  }
  const companyId = new mongoose.Types.ObjectId(String(id))
  req.companyFilter = { companyId }
  req.companyId = companyId
  next()
}
