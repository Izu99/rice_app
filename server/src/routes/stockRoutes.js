const express = require('express')
const router = express.Router()
const auth = require('../middleware/auth')
const companyGuard = require('../middleware/companyGuard')
const roleGuard = require('../middleware/roleGuard')
const s = require('../controllers/stockController')

router.use(auth, companyGuard, roleGuard.read)
require('../utils/idParam')(router)

router.get(['/', '/search', '/low-stock', '/updates', '/type/:type'], s.getStock)
router.get('/summary', s.getStockSummary)
router.get('/for-sale', s.getItemsForSale)
router.get('/paddy-for-milling', s.getPaddyForMilling)
router.get('/:id', s.getStockById)
router.get('/:id/movements', s.getMovements)

// Changing stock outside a bill or a milling batch
router.post('/', roleGuard.manage, s.createStockItem)
router.post('/add-stock', roleGuard.manage, s.addStock)
router.post('/:id/adjust', roleGuard.manage, s.adjustStock)
router.put('/:id', roleGuard.manage, s.updateStockItem)
router.delete('/:id', roleGuard.manage, s.deleteStockItem)

module.exports = router
