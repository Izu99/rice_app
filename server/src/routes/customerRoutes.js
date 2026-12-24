const express = require('express')
const router = express.Router()
const auth = require('../middleware/auth')
const companyGuard = require('../middleware/companyGuard')
const roleGuard = require('../middleware/roleGuard')
const c = require('../controllers/customerController')

// :id is the server's id or the one the app gave, so both are looked up.
router.use(auth, companyGuard, roleGuard.read)

router.get(['/', '/search', '/updates'], c.getCustomers)
router.get('/check-phone/:phone', c.checkPhone)
router.get('/phone', c.getByPhone)
router.get('/:id', c.getCustomer)
router.get('/:id/transactions', c.getCustomerTransactions)
router.post('/', roleGuard.work, c.createCustomer)
router.put('/:id', roleGuard.work, c.updateCustomer)
router.delete('/:id', roleGuard.manage, c.deleteCustomer)

module.exports = router
