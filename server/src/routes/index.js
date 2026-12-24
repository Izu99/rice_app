const express = require('express')
const mongoose = require('mongoose')
const router = express.Router()
const { generalLimiter } = require('../middleware/rateLimiter')
const logger = require('../middleware/logger')

router.use(logger)
router.use(generalLimiter)

// "ok" only while the database answers, so a watcher sees a real problem.
router.get('/health', (req, res) => {
  const ok = mongoose.connection.readyState === 1
  res.status(ok ? 200 : 503).json({
    success: ok,
    message: ok ? 'Rice Mill ERP API is running' : 'Database is not connected',
    timestamp: new Date().toISOString()
  })
})

router.get('/version', (req, res) => {
  res.json({ success: true, version: require('../../package.json').version, name: 'Rice Mill ERP API' })
})

router.use('/auth', require('./auth'))
router.use('/admin', require('./adminRoutes'))
router.use('/companies', require('./companyRoutes'))
router.use('/customers', require('./customerRoutes'))
router.use('/stock', require('./stockRoutes'))
router.use('/transactions', require('./transactionRoutes'))
router.use('/expenses', require('./expenseRoutes'))
router.use('/milling', require('./millingRoutes'))
router.use('/reports', require('./reportRoutes'))
router.use('/paddy-rice-price', require('./paddyRicePriceRoutes'))
router.use('/store', require('./storeListingRoutes'))

router.use('*', (req, res) => {
  res.status(404).json({ success: false, message: 'This address does not exist', timestamp: new Date().toISOString() })
})

module.exports = router
