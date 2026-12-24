/**
 * One line per request: method, path, status, time. Bodies and query values
 * are left out because they hold passwords, login tokens and customer details.
 */
module.exports = (req, res, next) => {
  const start = Date.now()
  const path = req.originalUrl.split('?')[0]
  res.on('finish', () => {
    console.log(`[${new Date().toISOString()}] ${req.method} ${path} ${res.statusCode} ${Date.now() - start}ms`)
  })
  next()
}
