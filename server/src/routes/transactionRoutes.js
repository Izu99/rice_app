const express = require('express')
const router = express.Router()
const auth = require('../middleware/auth')
const companyGuard = require('../middleware/companyGuard')
const roleGuard = require('../middleware/roleGuard')
const t = require('../controllers/transactionController')

router.use(auth, companyGuard, roleGuard.read)
require('../utils/idParam')(router)

router.get('/', t.getTransactions)
router.get(['/date-range', '/search', '/updates'], t.getTransactions)
router.get('/pending', t.getPending)
router.get('/today', t.getTodayTransactions)
router.get('/:id', t.getTransactionById)
router.get('/:id/receipt', t.getReceipt)

router.post('/', roleGuard.work, t.createTransaction)
router.post('/sync', roleGuard.work, t.syncTransactions)
router.post('/:id/payment', roleGuard.work, t.addPayment)
router.put('/:id', roleGuard.work, t.updateTransaction)
router.post('/:id/cancel', roleGuard.manage, t.cancelTransaction)

module.exports = router
