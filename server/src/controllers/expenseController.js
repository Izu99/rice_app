const Expense = require('../models/Expense')
const { action, successResponse } = require('../utils/responseHandler')
const { AppError, positive, text, money, paging, sorting } = require('../utils/validate')
const { rangeFrom, parseDate, addDays } = require('../utils/dates')

const CATEGORIES = Expense.schema.path('category').enumValues

const buildQuery = (req) => {
  const query = { ...req.companyFilter, isActive: true }
  if (CATEGORIES.includes(req.query.category)) query.category = req.query.category
  const range = rangeFrom(req.query)
  if (range) query.expenseDate = range
  return { query, range }
}

/** Only these fields come from the app; company and author never do. */
const readFields = (body, whole) => {
  const fields = {}
  const has = (name) => whole || body[name] !== undefined
  if (has('title')) fields.title = text(body.title, 'Title', { max: 100, required: true })
  if (has('category')) {
    if (!CATEGORIES.includes(body.category)) throw new AppError('Choose an expense category')
    fields.category = body.category
  }
  if (has('amount')) fields.amount = money(positive(body.amount, 'Amount'))
  if (has('expenseDate')) {
    fields.expenseDate = parseDate(body.expenseDate, 'Date') || new Date()
    if (fields.expenseDate > addDays(new Date(), 1)) throw new AppError('The date cannot be in the future')
  }
  if (has('notes')) fields.notes = text(body.notes, 'Notes', { max: 500 })
  return fields
}

/** GET /api/expenses */
exports.getExpenses = action('Error loading expenses', async (req, res) => {
  const { query, range } = buildQuery(req)
  const { page, limit, skip } = paging(req.query, range ? 1000 : 50)
  const [expenses, total] = await Promise.all([
    Expense.find(query).sort(sorting(req.query, ['expenseDate', 'createdAt', 'amount'], 'expenseDate'))
      .skip(skip).limit(limit).populate('createdBy', 'name'),
    Expense.countDocuments(query)
  ])
  return successResponse(res, 'Expenses retrieved successfully', {
    expenses, pagination: { total, page, limit, pages: Math.ceil(total / limit) }
  })
})

/** GET /api/expenses/summary */
exports.getExpenseSummary = action('Error calculating summary', async (req, res) => {
  const categoryBreakdown = await Expense.aggregate([
    { $match: buildQuery(req).query },
    { $group: { _id: '$category', totalAmount: { $sum: '$amount' }, count: { $sum: 1 } } },
    { $sort: { totalAmount: -1 } }
  ])
  return successResponse(res, 'Expense summary retrieved', {
    totalExpenses: money(categoryBreakdown.reduce((sum, c) => sum + c.totalAmount, 0)),
    categoryBreakdown
  })
})

/** POST /api/expenses */
exports.createExpense = action('Error saving expense', async (req, res) => {
  const fields = readFields(req.body, true)
  const clientId = text(req.body.clientId, 'Id', { max: 100 })
  const repeat = () => clientId ? Expense.findOne({ companyId: req.companyId, clientId }) : null
  let expense = await repeat()
  if (!expense) {
    try {
      expense = await Expense.create({ ...fields, clientId, companyId: req.companyId, createdBy: req.user.id })
    } catch (error) {
      if (error.code !== 11000) throw error
      expense = await repeat()
    }
  }
  return successResponse(res, 'Expense saved', { expense }, 201)
})

const findOwn = async (req) => {
  const expense = await Expense.findOne({ _id: req.params.id, ...req.companyFilter, isActive: true })
  if (!expense) throw new AppError('Expense not found', 404)
  return expense
}

/** PUT /api/expenses/:id */
exports.updateExpense = action('Error updating expense', async (req, res) => {
  const expense = await findOwn(req)
  await expense.set(readFields(req.body, false)).save()
  return successResponse(res, 'Expense updated successfully', { expense })
})

/** DELETE /api/expenses/:id: hidden, not erased */
exports.deleteExpense = action('Error deleting expense', async (req, res) => {
  const expense = await findOwn(req)
  expense.isActive = false
  await expense.save()
  return successResponse(res, 'Expense deleted successfully')
})
