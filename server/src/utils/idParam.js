const { isObjectId } = require('./validate')
const { errorResponse } = require('./responseHandler')

/** Answer a malformed :id with 400 before any query runs. */
module.exports = (router, ...names) => {
  for (const name of names.length ? names : ['id']) {
    router.param(name, (req, res, next, value) =>
      isObjectId(value) ? next() : errorResponse(res, 'Invalid id', 400))
  }
}
