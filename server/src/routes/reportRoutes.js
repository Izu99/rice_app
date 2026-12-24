const express = require('express')
const router = express.Router()
const auth = require('../middleware/auth')
const companyGuard = require('../middleware/companyGuard')
const roleGuard = require('../middleware/roleGuard')
const r = require('../controllers/reportController')

router.use(auth, companyGuard, roleGuard.read)

router.get('/dashboard', r.getDashboard)
router.get(['/daily', '/daily-summary'], r.getDailyReport)
router.get(['/monthly', '/monthly-summary'], r.getMonthlyReport)
router.get('/statistics', r.getStatistics)
router.get('/stock', r.getStockReport)
router.get('/customer/:id', r.getCustomerReport)
router.get('/profit-loss', r.getProfitLossReport)

module.exports = router
