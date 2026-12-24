const Transaction = require('../models/Transaction')
const Company = require('../models/Company')
const service = require('../services/transactionService')
const customers = require('../services/customerService')
const { action, successResponse } = require('../utils/responseHandler')
const { AppError, escapeRegex, paging, sorting, text, money } = require('../utils/validate')
const { rangeFrom, startOfDay, addDays, parseDate } = require('../utils/dates')
const { publicEmail } = require('../utils/accounts')

const STATUSES = ['pending', 'partially_paid', 'completed', 'cancelled']
const who = (req) => ({ companyId: req.companyId, companyFilter: req.companyFilter, userId: req.user.id })

const buildQuery = async (req) => {
  const q = req.query
  const query = { ...req.companyFilter }
  if (['buy', 'sell'].includes(q.type)) query.type = q.type
  if (STATUSES.includes(q.status)) query.status = q.status
  if (q.pending === 'true') query.status = { $in: ['pending', 'partially_paid'] }
  const customerId = q.customerId || q.customer_id
  if (customerId) query.customerId = (await customers.find(customerId, req.companyFilter))._id
  const range = rangeFrom(q)
  if (range) query.transactionDate = range
  const updatedAfter = parseDate(q.updated_after, 'Date')
  if (updatedAfter) query.updatedAt = { $gt: updatedAfter }
  const search = q.search || q.q
  if (search) {
    const like = { $regex: escapeRegex(search), $options: 'i' }
    query.$or = [{ transactionNumber: like }, { customerName: like }, { 'items.itemName': like }]
  }
  return { query, range }
}

const sumUp = async (query) => {
  const rows = await Transaction.aggregate([
    { $match: { $and: [query, { status: { $ne: 'cancelled' } }] } },
    {
      $group: {
        _id: '$type',
        count: { $sum: 1 },
        amount: { $sum: '$totalAmount' },
        paid: { $sum: '$paidAmount' },
        balance: { $sum: '$balance' }
      }
    }
  ])
  const of = (type) => rows.find(r => r._id === type) || { count: 0, amount: 0, paid: 0, balance: 0 }
  const buy = of('buy')
  const sell = of('sell')
  return {
    totalBuyTransactions: buy.count,
    totalSellTransactions: sell.count,
    totalBuyAmount: money(buy.amount),
    totalSellAmount: money(sell.amount),
    totalRevenue: money(sell.amount),
    totalExpenses: money(buy.amount),
    receivable: money(sell.balance),
    payable: money(buy.balance),
    pendingPayments: money(sell.balance + buy.balance)
  }
}

/** GET /api/transactions (also /date-range, /search, /pending, /updates) */
exports.getTransactions = action('Error loading transactions', async (req, res) => {
  const { query, range } = await buildQuery(req)
  // A date range means "all of these days", so it gets a bigger page.
  const { page, limit, skip } = paging(req.query, range ? 1000 : 20)
  const [transactions, summary, total] = await Promise.all([
    Transaction.find(query)
      .sort(sorting(req.query, ['transactionDate', 'createdAt', 'totalAmount', 'balance'], 'transactionDate'))
      .skip(skip).limit(limit).lean(),
    sumUp(query),
    Transaction.countDocuments(query)
  ])
  return successResponse(res, 'Transactions retrieved successfully', {
    transactions,
    summary,
    pagination: { total, page, limit, pages: Math.ceil(total / limit) }
  })
})

exports.getPending = (req, res) => {
  req.query.pending = 'true'
  return exports.getTransactions(req, res)
}

/** GET /api/transactions/today */
exports.getTodayTransactions = action('Error loading today\'s transactions', async (req, res) => {
  const today = startOfDay()
  const query = { ...req.companyFilter, transactionDate: { $gte: today, $lt: addDays(today, 1) } }
  const latest = (type) => Transaction.find({ ...query, type }).sort({ createdAt: -1 }).limit(10).lean()
  const [buyTransactions, sellTransactions, totals] = await Promise.all([latest('buy'), latest('sell'), sumUp(query)])
  return successResponse(res, 'Today\'s transactions retrieved successfully', {
    buyTransactions,
    sellTransactions,
    summary: {
      totalBuyCount: totals.totalBuyTransactions,
      totalSellCount: totals.totalSellTransactions,
      totalBuyAmount: totals.totalBuyAmount,
      totalSellAmount: totals.totalSellAmount,
      netAmount: money(totals.totalSellAmount - totals.totalBuyAmount)
    }
  })
})

/** GET /api/transactions/:id */
exports.getTransactionById = action('Error loading transaction', async (req, res) => {
  const transaction = await service.findOwn(req.params.id, req.companyFilter)
  await transaction.populate('createdBy', 'name')
  const customer = await customers.find(transaction.customerId, { companyId: transaction.companyId })
  const json = transaction.toObject()
  return successResponse(res, 'Transaction details retrieved successfully', {
    transaction: { ...json, customerPhone: customer.phone, createdByName: json.createdBy?.name, createdBy: json.createdBy?._id },
    customer: { id: customer._id, name: customer.name, phone: customer.phone, email: customer.email, address: customer.address },
    paymentHistory: json.paymentHistory,
    paymentSummary: transaction.getPaymentSummary()
  })
})

/** POST /api/transactions */
exports.createTransaction = action('Error saving transaction', async (req, res) => {
  const { transaction, stockUpdates, repeated } = await service.create(req.body, who(req))
  return successResponse(res, repeated ? 'Transaction already saved' : 'Transaction saved', {
    transaction, stockUpdates
  }, repeated ? 200 : 201)
})

/** PUT /api/transactions/:id: only the notes; cancelling has its own rules */
exports.updateTransaction = action('Error updating transaction', async (req, res) => {
  if (req.body.status !== undefined && req.body.status !== 'cancelled') {
    throw new AppError('A bill\'s status follows from its payments and cannot be set by hand')
  }
  if (req.body.status === 'cancelled') {
    if (!['admin', 'company', 'manager'].includes(req.user.role)) {
      throw new AppError('You do not have permission to cancel a bill', 403)
    }
    const transaction = await service.cancel(req.params.id, req.body.reason, who(req))
    return successResponse(res, 'Transaction cancelled', { transaction })
  }
  const transaction = await service.findOwn(req.params.id, req.companyFilter)
  if (req.body.notes !== undefined) transaction.notes = text(req.body.notes, 'Notes', { max: 500 })
  await transaction.save()
  return successResponse(res, 'Transaction updated successfully', { transaction })
})

/** POST /api/transactions/:id/cancel */
exports.cancelTransaction = action('Error cancelling transaction', async (req, res) => {
  const transaction = await service.cancel(req.params.id, req.body.reason, who(req))
  return successResponse(res, 'Transaction cancelled', { transaction })
})

/** POST /api/transactions/:id/payment */
exports.addPayment = action('Error saving payment', async (req, res) => {
  const { transaction, amount, previousBalance, repeated } = await service.addPayment(req.params.id, req.body, who(req))
  return successResponse(res, repeated ? 'Payment already saved' : 'Payment recorded successfully', {
    transaction,
    payment: { amount, previousBalance, newBalance: transaction.balance },
    paymentSummary: transaction.getPaymentSummary()
  })
})

/** GET /api/transactions/:id/receipt */
exports.getReceipt = action('Error loading receipt', async (req, res) => {
  const transaction = await service.findOwn(req.params.id, req.companyFilter)
  const [company, customer] = await Promise.all([
    Company.findById(transaction.companyId),
    customers.find(transaction.customerId, { companyId: transaction.companyId })
  ])
  return successResponse(res, 'Receipt data retrieved successfully', {
    transaction,
    company: company && {
      name: company.name, address: company.address, phone: company.phone, email: publicEmail(company.email)
    },
    customer: { id: customer._id, name: customer.name, phone: customer.phone, address: customer.address },
    items: transaction.items,
    paymentHistory: transaction.paymentHistory,
    receiptNumber: `REC-${transaction.transactionNumber}`,
    generatedAt: new Date()
  })
})

/** POST /api/transactions/sync: each bill stands alone, with the normal rules */
exports.syncTransactions = action('Error syncing transactions', async (req, res) => {
  const list = req.body.transactions
  if (!Array.isArray(list)) throw new AppError('Transactions list is required')
  if (list.length > 200) throw new AppError('Send at most 200 transactions at a time')
  const synced = []
  const errors = []
  for (const body of list) {
    try {
      synced.push((await service.create(body || {}, who(req))).transaction)
    } catch (error) {
      if (error.name !== 'AppError') console.error('Sync transaction failed:', error)
      errors.push({ id: body?.local_id || body?.id, error: error.name === 'AppError' ? error.message : 'Could not be saved' })
    }
  }
  return successResponse(res, 'Sync completed', { synced, errors })
})
