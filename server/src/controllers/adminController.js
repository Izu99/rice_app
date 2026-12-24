const Company = require('../models/Company')
const User = require('../models/User')
const Transaction = require('../models/Transaction')
const Customer = require('../models/Customer')
const StockItem = require('../models/StockItem')
const Expense = require('../models/Expense')
const MillingRecord = require('../models/MillingRecord')
const { action, successResponse } = require('../utils/responseHandler')
const { AppError, escapeRegex, paging, sorting, num } = require('../utils/validate')
const { startOfDay, addDays } = require('../utils/dates')
const { readPassword, publicEmail, createCompanyWithOwner } = require('../utils/accounts')
const companyView = require('../utils/companyView')
const applyCompanyUpdate = require('../utils/companyUpdate')

const STATUSES = ['pending', 'active', 'inactive', 'suspended']

const findCompany = async (id) => {
  const company = await Company.findById(id)
  if (!company) throw new AppError('Company not found', 404)
  return company
}

const readStatus = (status) => {
  if (!STATUSES.includes(status)) throw new AppError('Invalid company status')
  return status
}

/** GET /api/admin/dashboard */
exports.getDashboard = action('Error loading dashboard', async (req, res) => {
  const today = startOfDay()
  const [byStatus, totalUsers, totalTransactionsToday, recentCompanies] = await Promise.all([
    Company.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
    User.countDocuments({ companyId: { $ne: null } }),
    Transaction.countDocuments({ createdAt: { $gte: today, $lt: addDays(today, 1) } }),
    Company.find().sort({ createdAt: -1 }).limit(5).select('name status createdAt').lean()
  ])
  const count = (status) => byStatus.find(s => s._id === status)?.count || 0
  return successResponse(res, 'Dashboard statistics retrieved successfully', {
    totalCompanies: byStatus.reduce((sum, s) => sum + s.count, 0),
    activeCompanies: count('active'),
    pendingCompanies: count('pending'),
    inactiveCompanies: count('inactive') + count('suspended'),
    totalUsers,
    totalTransactionsToday,
    recentCompanies
  })
})

/** GET /api/admin/companies */
exports.getCompanies = action('Error loading companies', async (req, res) => {
  const { page, limit, skip } = paging(req.query, 200)
  const query = {}
  if (req.query.status) query.status = readStatus(req.query.status)
  if (req.query.search) {
    const like = { $regex: escapeRegex(req.query.search), $options: 'i' }
    query.$or = [{ name: like }, { email: like }, { phone: like }]
  }
  const [companies, total] = await Promise.all([
    Company.find(query).sort(sorting(req.query, ['createdAt', 'name', 'status'], 'createdAt')).skip(skip).limit(limit),
    Company.countDocuments(query)
  ])
  return successResponse(res, 'Companies retrieved successfully', {
    companies: companies.map(companyView),
    pagination: { total, page, limit, pages: Math.ceil(total / limit) }
  })
})

/** GET /api/admin/companies/:id */
exports.getCompanyById = action('Error loading company', async (req, res) => {
  const company = await findCompany(req.params.id)
  const companyId = company._id
  const [users, totalCustomers, sales] = await Promise.all([
    User.find({ companyId }).select('name email phone role companyId isActive lastLoginAt'),
    Customer.countDocuments({ companyId }),
    Transaction.aggregate([
      { $match: { companyId, status: { $ne: 'cancelled' } } },
      { $group: { _id: '$type', count: { $sum: 1 }, total: { $sum: '$totalAmount' } } }
    ])
  ])
  return successResponse(res, 'Company details retrieved successfully', {
    company: companyView(company),
    users: users.map(u => ({
      id: u._id,
      name: u.name,
      email: publicEmail(u.email),
      phone: u.phone,
      role: u.effectiveRole(),
      isActive: u.isActive,
      lastLoginAt: u.lastLoginAt
    })),
    statistics: {
      totalTransactions: sales.reduce((sum, s) => sum + s.count, 0),
      totalRevenue: sales.find(s => s._id === 'sell')?.total || 0,
      totalCustomers
    }
  })
})

/** POST /api/admin/companies */
exports.createCompany = action('Error creating company', async (req, res) => {
  const { company, owner } = await createCompanyWithOwner(req.body, {
    status: 'active',
    createdBy: req.user.id
  })
  // The password is never sent back: the super admin just typed it.
  return successResponse(res, 'Company created successfully', {
    company: companyView(company),
    adminUser: { email: publicEmail(owner.email), phone: owner.phone, name: owner.name, role: owner.role }
  }, 201)
})

/** PUT /api/admin/companies/:id */
exports.updateCompany = action('Error updating company', async (req, res) => {
  const company = await applyCompanyUpdate(await findCompany(req.params.id), req.body)
  if (req.body.status !== undefined) company.status = readStatus(req.body.status)
  if (req.body.maxUsers !== undefined) company.maxUsers = num(req.body.maxUsers, 'Maximum users', { min: 1, max: 1000 })
  await company.save()
  return successResponse(res, 'Company updated successfully', { company: companyView(company) })
})

/** PATCH /api/admin/companies/:id/status: a stopped company is out at once */
exports.updateCompanyStatus = action('Error updating company status', async (req, res) => {
  const company = await findCompany(req.params.id)
  company.status = readStatus(req.body.status)
  await company.save()
  return successResponse(res, `Company status updated to ${company.status}`, { company: companyView(company) })
})

/**
 * DELETE /api/admin/companies/:id
 * Only for a company that never did business. Deleting one with records would
 * leave its sales and debts without an owner, so that one is suspended instead.
 */
exports.deleteCompany = action('Error deleting company', async (req, res) => {
  const company = await findCompany(req.params.id)
  const filter = { companyId: company._id }
  const used = await Promise.all([Transaction, Customer, StockItem, Expense, MillingRecord].map(m => m.exists(filter)))
  if (used.some(Boolean)) {
    throw new AppError('This company has business records, so it cannot be deleted. Suspend it instead.', 409)
  }
  await User.deleteMany(filter)
  await company.deleteOne()
  return successResponse(res, 'Company deleted successfully')
})

/** POST /api/admin/companies/:id/reset-password */
exports.resetCompanyPassword = action('Error resetting password', async (req, res) => {
  const password = readPassword(req.body.newPassword, 'New password')
  const owner = await User.findOne({ companyId: req.params.id, role: { $in: ['company', 'admin'] } })
    .sort({ createdAt: 1 })
  if (!owner) throw new AppError('Company owner not found', 404)
  owner.password = password
  await owner.save()
  return successResponse(res, 'Password reset successfully')
})
