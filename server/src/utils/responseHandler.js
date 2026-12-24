/**
 * Standard success response format
 * @param {Object} res - Express response object
 * @param {String} message - Success message
 * @param {Object} data - Response data
 * @param {Number} statusCode - HTTP status code (default: 200)
 */
exports.successResponse = (res, message, data = null, statusCode = 200) => {
  const response = {
    success: true,
    message,
    timestamp: new Date().toISOString()
  }

  if (data !== null) {
    response.data = data
  }

  return res.status(statusCode).json(response)
}

/**
 * Standard error response format
 * @param {Object} res - Express response object
 * @param {String} message - Error message
 * @param {Number} statusCode - HTTP status code (default: 500)
 * @param {Object|Array} errors - Detailed error information
 */
exports.errorResponse = (res, message, statusCode = 500, errors = null) => {
  const response = {
    success: false,
    message,
    timestamp: new Date().toISOString()
  }

  // Internal error text stays in the server log, it is never sent to a client.
  if (errors !== null && statusCode < 500) {
    response.errors = errors
  }

  return res.status(statusCode).json(response)
}

/**
 * Paginated response format
 * @param {Object} res - Express response object
 * @param {String} message - Success message
 * @param {Array} data - Array of items
 * @param {Number} page - Current page
 * @param {Number} limit - Items per page
 * @param {Number} total - Total items
 */
exports.paginatedResponse = (res, message, data, page, limit, total) => {
  const response = {
    success: true,
    message,
    data,
    pagination: {
      page: parseInt(page),
      limit: parseInt(limit),
      total,
      pages: Math.ceil(total / limit),
      hasNext: page * limit < total,
      hasPrev: page > 1
    },
    timestamp: new Date().toISOString()
  }

  return res.status(200).json(response)
}

/**
 * Turn any thrown error into the right answer: known problems keep their
 * message and status, everything else is logged and becomes a plain 500.
 */
exports.handleError = (res, error, fallbackMessage = 'Something went wrong') => {
  if (error.name === 'AppError') {
    return exports.errorResponse(res, error.message, error.statusCode, error.details)
  }
  if (error.name === 'ValidationError' && error.errors) {
    const first = Object.values(error.errors)[0]
    return exports.errorResponse(res, first ? first.message : 'Invalid data', 400)
  }
  if (error.name === 'CastError') {
    return exports.errorResponse(res, 'Invalid value sent', 400)
  }
  if (error.code === 11000) {
    const field = Object.keys(error.keyPattern || {}).filter(k => k !== 'companyId').join(', ')
    return exports.errorResponse(res, `A record with the same ${field || 'details'} already exists`, 409)
  }
  console.error(`${fallbackMessage}:`, error)
  return exports.errorResponse(res, fallbackMessage, 500)
}

/** Wrap a route so that a thrown error always gets an answer. */
exports.action = (failMessage, fn) => async (req, res) => {
  try {
    await fn(req, res)
  } catch (error) {
    exports.handleError(res, error, failMessage)
  }
}
