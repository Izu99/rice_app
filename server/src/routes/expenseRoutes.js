const express = require('express')
const router = express.Router()
const auth = require('../middleware/auth')
const companyGuard = require('../middleware/companyGuard')
const roleGuard = require('../middleware/roleGuard')
const e = require('../controllers/expenseController')

router.use(auth, companyGuard, roleGuard.read)
require('../utils/idParam')(router)

router.get('/', e.getExpenses)
router.get('/summary', e.getExpenseSummary)
router.post('/', roleGuard.work, e.createExpense)
router.put('/:id', roleGuard.manage, e.updateExpense)
router.delete('/:id', roleGuard.manage, e.deleteExpense)

module.exports = router
