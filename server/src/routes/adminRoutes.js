const express = require('express')
const router = express.Router()
const auth = require('../middleware/auth')
const roleGuard = require('../middleware/roleGuard')
const admin = require('../controllers/adminController')

// Super admin only
router.use(auth, roleGuard('admin'))
require('../utils/idParam')(router)

router.get('/dashboard', admin.getDashboard)
router.get('/companies', admin.getCompanies)
router.get('/companies/:id', admin.getCompanyById)
router.post('/companies', admin.createCompany)
router.put('/companies/:id', admin.updateCompany)
router.patch('/companies/:id/status', admin.updateCompanyStatus)
router.delete('/companies/:id', admin.deleteCompany)
router.post('/companies/:id/reset-password', admin.resetCompanyPassword)

module.exports = router
