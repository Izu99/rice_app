const { errorResponse } = require('../utils/responseHandler')

/** Allow only the named roles. */
const roleGuard = (...allowedRoles) => (req, res, next) => {
  if (!req.user) return errorResponse(res, 'Authentication required.', 401)
  if (!allowedRoles.includes(req.user.role)) {
    return errorResponse(res, 'You do not have permission to do this.', 403)
  }
  next()
}

// Who may do what inside a company:
//   viewer    looks only
//   operator  daily work: buy, sell, payments, milling, customers, expenses
//   manager   also cancels, corrects stock, edits and deletes
//   company   the owner, also edits the company itself
roleGuard.read = roleGuard('admin', 'company', 'manager', 'operator', 'viewer')
roleGuard.work = roleGuard('admin', 'company', 'manager', 'operator')
roleGuard.manage = roleGuard('admin', 'company', 'manager')
roleGuard.owner = roleGuard('admin', 'company')

module.exports = roleGuard
