const express = require('express')
const router = express.Router()
const auth = require('../middleware/auth')
const companyGuard = require('../middleware/companyGuard')
const roleGuard = require('../middleware/roleGuard')
const m = require('../controllers/millingController')

router.use(auth, companyGuard, roleGuard.read)
require('../utils/idParam')(router)

router.get('/', m.getMillingRecords)
router.get('/statistics', m.getMillingStatistics)
router.get('/:id', m.getMillingRecordById)
router.post('/', roleGuard.work, m.createMillingRecord)
router.put('/:id/complete', roleGuard.work, m.completeMillingRecord)

module.exports = router
