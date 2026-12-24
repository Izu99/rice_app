const { errorResponse, handleError } = require('../utils/responseHandler')

// eslint-disable-next-line no-unused-vars
module.exports = (err, req, res, next) => {
  if (res.headersSent) return next(err)
  // Bad JSON or a body over the size limit
  if (err.type === 'entity.too.large') return errorResponse(res, 'The request is too large', 413)
  if (err.type && err.status >= 400 && err.status < 500) return errorResponse(res, 'The request could not be read', 400)
  return handleError(res, err, 'Server error')
}
