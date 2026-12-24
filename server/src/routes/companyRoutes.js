const express = require('express')
const router = express.Router()
const auth = require('../middleware/auth')
const companyGuard = require('../middleware/companyGuard')
const roleGuard = require('../middleware/roleGuard')
const { loginAccountLimiter } = require('../middleware/rateLimiter')
const authController = require('../controllers/authController')
const Company = require('../models/Company')
const User = require('../models/User')
const Customer = require('../models/Customer')
const StockItem = require('../models/StockItem')
const profit = require('../services/profitService')
const customers = require('../services/customerService')
const { action, successResponse } = require('../utils/responseHandler')
const { AppError, money } = require('../utils/validate')
const { publicEmail } = require('../utils/accounts')
const companyView = require('../utils/companyView')
const applyCompanyUpdate = require('../utils/companyUpdate')

router.use(auth, companyGuard)

const own = async (req) => {
  const company = req.companyId && await Company.findById(req.companyId)
  if (!company) throw new AppError('Company not found', 404)
  return company
}

router.get('/profile', roleGuard.read, action('Error loading company profile', async (req, res) => {
  return successResponse(res, 'Company profile retrieved successfully', { company: companyView(await own(req)) })
}))

router.put('/profile', roleGuard.owner, action('Error saving company profile', async (req, res) => {
  const company = await own(req)
  await applyCompanyUpdate(company, req.body)
  await company.save()
  return successResponse(res, 'Company profile updated successfully', { company: companyView(company) })
}))

router.get('/users', roleGuard.owner, action('Error loading users', async (req, res) => {
  const users = await User.find({ companyId: (await own(req))._id }).sort({ createdAt: -1 })
  return successResponse(res, 'Company users retrieved successfully', {
    users: users.map(u => ({
      id: u._id,
      name: u.name,
      email: publicEmail(u.email),
      phone: u.phone,
      role: u.effectiveRole(),
      isActive: u.isActive,
      lastLoginAt: u.lastLoginAt,
      createdAt: u.createdAt
    }))
  })
}))

router.get('/statistics', roleGuard.read, action('Error loading statistics', async (req, res) => {
  const [f, owed, totalCustomers, totalStockItems, totalUsers] = await Promise.all([
    profit.total(req.companyFilter, null),
    customers.totalOwed(req.companyFilter),
    Customer.countDocuments({ ...req.companyFilter, isActive: true }),
    StockItem.countDocuments({ ...req.companyFilter, isActive: true }),
    User.countDocuments(req.companyFilter)
  ])
  return successResponse(res, 'Company statistics retrieved successfully', {
    transactions: {
      totalBuyTransactions: f.buyCount,
      totalSellTransactions: f.sellCount,
      totalBuyAmount: f.buyAmount,
      totalSellAmount: f.sellAmount,
      totalRevenue: f.sellAmount,
      totalExpenses: f.expenses,
      receivable: owed.receivable,
      payable: owed.payable,
      pendingPayments: money(owed.receivable + owed.payable),
      netProfit: f.profit
    },
    summary: { totalCustomers, totalStockItems, totalUsers }
  })
}))

// The same as /auth/change-password: the logged-in person's own password
router.put('/change-password', loginAccountLimiter, authController.changePassword)

module.exports = router
