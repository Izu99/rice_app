const Customer = require('../models/Customer')
const Transaction = require('../models/Transaction')
const service = require('../services/customerService')
const { action, successResponse } = require('../utils/responseHandler')
const { AppError, text, escapeRegex, paging, sorting } = require('../utils/validate')
const { rangeFrom, parseDate } = require('../utils/dates')
const { phoneVariants, readPhone } = require('../utils/phone')
const { readEmail } = require('../utils/accounts')

const TYPES = ['buyer', 'seller', 'both']

const readFields = (body, whole) => {
  const fields = {}
  const has = (name) => whole || body[name] !== undefined
  if (has('name')) fields.name = text(body.name, 'Name', { max: 100, required: true })
  if (has('phone')) fields.phone = readPhone(body.phone)
  const second = body.secondary_phone ?? body.secondaryPhone
  if (second !== undefined) fields.secondaryPhone = readPhone(second, 'Second phone', false)
  if (has('email')) fields.email = readEmail(body.email)
  if (has('address')) fields.address = text(body.address, 'Address', { max: 200 })
  if (has('city')) fields.city = text(body.city, 'City', { max: 100 })
  const nic = body.nic ?? body.nic_number
  if (nic !== undefined) fields.nic = text(nic, 'NIC', { max: 20 })
  if (has('notes')) fields.notes = text(body.notes, 'Notes', { max: 500 })
  const type = body.customer_type ?? body.customerType
  if (whole || type !== undefined) {
    fields.customerType = type || 'seller'
    if (!TYPES.includes(fields.customerType)) throw new AppError('Customer type must be buyer, seller or both')
  }
  return fields
}

const withPhone = (phone, companyFilter) =>
  Customer.findOne({ ...companyFilter, phone: { $in: phoneVariants(phone) } })

/** GET /api/customers (also /search, /updates) */
exports.getCustomers = action('Error loading customers', async (req, res) => {
  const q = req.query
  const { page, limit, skip } = paging(q, 50)
  // Deleted customers stay hidden unless they are asked for.
  const query = { ...req.companyFilter, isActive: q.isActive !== 'false' }
  if (q.isActive === 'all') delete query.isActive
  if (TYPES.includes(q.type)) query.customerType = { $in: q.type === 'both' ? ['both'] : [q.type, 'both'] }
  const search = q.search || q.q
  if (search) {
    const like = { $regex: escapeRegex(search), $options: 'i' }
    query.$or = [{ name: like }, { phone: like }, { city: like }]
  }
  const updatedAfter = parseDate(q.updated_after, 'Date')
  if (updatedAfter) query.updatedAt = { $gt: updatedAfter }

  const [customers, total] = await Promise.all([
    Customer.find(query).sort(sorting(q, ['createdAt', 'updatedAt', 'name'], 'createdAt')).skip(skip).limit(limit),
    Customer.countDocuments(query)
  ])
  return successResponse(res, 'Customers retrieved successfully', {
    customers: await service.viewAll(customers, req.companyFilter),
    pagination: { total, page, limit, pages: Math.ceil(total / limit) }
  })
})

/** GET /api/customers/check-phone/:phone */
exports.checkPhone = action('Error checking phone number', async (req, res) => {
  const customer = await withPhone(req.params.phone, req.companyFilter)
  const own = req.query.exclude_id
  const excluded = customer && own && [String(customer._id), customer.clientId].includes(own)
  if (!customer?.isActive || excluded) return successResponse(res, 'Phone number available', { exists: false })
  return successResponse(res, 'Phone number exists', {
    exists: true, customer: await service.viewOne(customer, req.companyFilter)
  })
})

/** GET /api/customers/phone?phone= */
exports.getByPhone = action('Error loading customer', async (req, res) => {
  const phone = text(req.query.phone, 'Phone number', { max: 30, required: true })
  const customer = await withPhone(phone, req.companyFilter)
  if (!customer) throw new AppError('Customer not found', 404)
  return successResponse(res, 'Customer details retrieved successfully', await service.viewOne(customer, req.companyFilter))
})

/** GET /api/customers/:id */
exports.getCustomer = action('Error loading customer', async (req, res) => {
  const found = await service.find(req.params.id, req.companyFilter)
  const mine = { ...req.companyFilter, customerId: found._id }
  const [customer, recentTransactions, totalTransactions] = await Promise.all([
    service.viewOne(found, req.companyFilter),
    Transaction.find(mine).sort({ transactionDate: -1 }).limit(10).lean(),
    Transaction.countDocuments({ ...mine, status: { $ne: 'cancelled' } })
  ])
  return successResponse(res, 'Customer details retrieved successfully', {
    customer,
    recentTransactions,
    statistics: {
      totalTransactions,
      totalBuyAmount: customer.totalBuyAmount,
      totalSellAmount: customer.totalSellAmount,
      receivable: customer.receivable,
      payable: customer.payable,
      balance: customer.balance
    }
  })
})

/** GET /api/customers/:id/transactions */
exports.getCustomerTransactions = action('Error loading customer transactions', async (req, res) => {
  const found = await service.find(req.params.id, req.companyFilter)
  const { page, limit, skip } = paging(req.query, 50)
  const query = { ...req.companyFilter, customerId: found._id }
  if (['buy', 'sell'].includes(req.query.type)) query.type = req.query.type
  const range = rangeFrom(req.query)
  if (range) query.transactionDate = range
  const [transactions, total, customer] = await Promise.all([
    Transaction.find(query).sort({ transactionDate: -1, _id: -1 }).skip(skip).limit(limit).lean(),
    Transaction.countDocuments(query),
    service.viewOne(found, req.companyFilter)
  ])
  return successResponse(res, 'Customer transactions retrieved successfully', {
    transactions,
    summary: {
      totalBuy: customer.totalBuyAmount,
      totalSell: customer.totalSellAmount,
      receivable: customer.receivable,
      payable: customer.payable,
      balance: customer.balance
    },
    pagination: { total, page, limit, pages: Math.ceil(total / limit) }
  })
})

/** POST /api/customers */
exports.createCustomer = action('Error saving customer', async (req, res) => {
  const fields = readFields(req.body, true)
  const existing = await withPhone(fields.phone, req.companyFilter)
  if (existing && existing.isActive) {
    throw new AppError('A customer with this phone number already exists', 409, {
      existingCustomer: { id: existing._id, name: existing.name, phone: existing.phone }
    })
  }
  // A deleted customer who comes back is the same person, with the same phone.
  const customer = existing
    ? existing.set({ ...fields, isActive: true })
    : new Customer({ ...fields, clientId: text(req.body.clientId, 'Id', { max: 100 }), companyId: req.companyId })
  await customer.save()
  return successResponse(res, 'Customer saved', { customer: await service.viewOne(customer, req.companyFilter) }, 201)
})

/** PUT /api/customers/:id */
exports.updateCustomer = action('Error updating customer', async (req, res) => {
  const customer = await service.find(req.params.id, req.companyFilter)
  const fields = readFields(req.body, false)
  if (fields.phone) {
    const other = await withPhone(fields.phone, req.companyFilter)
    if (other && !other._id.equals(customer._id)) {
      throw new AppError('Another customer already has this phone number', 409)
    }
  }
  await customer.set(fields).save()
  return successResponse(res, 'Customer updated successfully', {
    customer: await service.viewOne(customer, req.companyFilter)
  })
})

/** DELETE /api/customers/:id: hidden, and only when nothing is owed */
exports.deleteCustomer = action('Error deleting customer', async (req, res) => {
  const customer = await service.find(req.params.id, req.companyFilter)
  const { receivable, payable } = await service.viewOne(customer, req.companyFilter)
  if (receivable > 0 || payable > 0) {
    throw new AppError('This customer still has unpaid bills, so they cannot be deleted', 409)
  }
  customer.isActive = false
  await customer.save()
  return successResponse(res, 'Customer deleted successfully')
})
