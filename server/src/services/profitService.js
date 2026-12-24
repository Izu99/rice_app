const Transaction = require('../models/Transaction')
const Expense = require('../models/Expense')
const StockItem = require('../models/StockItem')
const { costOf } = require('./stockService')
const { money, kilos } = require('../utils/validate')
const { TIMEZONE } = require('../utils/dates')

/**
 * The one place where profit is worked out:
 *   profit = sales - what the sold goods cost us - expenses
 * Paddy that was bought but not sold yet is stock, not a loss. netCash is the
 * other question: bills of sale minus bills of purchase minus expenses.
 */
const FORMATS = { day: '%Y-%m-%d', month: '%Y-%m' }

const EMPTY = () => ({
  buyAmount: 0,
  sellAmount: 0,
  buyCount: 0,
  sellCount: 0,
  buyKg: 0,
  sellKg: 0,
  buyBalance: 0,
  sellBalance: 0,
  paddyBoughtKg: 0,
  riceSoldKg: 0,
  costOfGoods: 0,
  expenses: 0
})

const none = () => ({ ...EMPTY(), grossProfit: 0, profit: 0, netCash: 0 })

const periodOf = (by, field) => by
  ? { $dateToString: { format: FORMATS[by], date: field, timezone: TIMEZONE } }
  : { $literal: 'all' }

/** Figures per day, per month, or as one total ("all"). range may be null. */
const figures = async (companyFilter, range, by = null) => {
  const match = { ...companyFilter, status: { $ne: 'cancelled' } }
  const expenseMatch = { ...companyFilter, isActive: true }
  if (range) {
    match.transactionDate = range
    expenseMatch.expenseDate = range
  }

  const [bills, goods, expenses] = await Promise.all([
    Transaction.aggregate([
      { $match: match },
      {
        $group: {
          _id: { period: periodOf(by, '$transactionDate'), type: '$type' },
          amount: { $sum: '$totalAmount' },
          kg: { $sum: '$totalWeightKg' },
          balance: { $sum: '$balance' },
          count: { $sum: 1 }
        }
      }
    ]),
    Transaction.aggregate([
      { $match: match },
      { $unwind: '$items' },
      {
        $group: {
          _id: {
            period: periodOf(by, '$transactionDate'),
            type: '$type',
            itemType: '$items.itemType',
            item: '$items.stockItemId'
          },
          kg: { $sum: '$items.weightKg' },
          knownCost: { $sum: { $multiply: ['$items.weightKg', { $ifNull: ['$items.costPerKg', 0] }] } },
          // Sales from before the cost was saved with them
          unknownKg: {
            $sum: { $cond: [{ $eq: [{ $ifNull: ['$items.costPerKg', null] }, null] }, '$items.weightKg', 0] }
          }
        }
      }
    ]),
    Expense.aggregate([
      { $match: expenseMatch },
      { $group: { _id: periodOf(by, '$expenseDate'), amount: { $sum: '$amount' } } }
    ])
  ])

  const oldItems = goods.filter(g => g._id.type === 'sell' && g.unknownKg > 0).map(g => g._id.item)
  const costs = new Map(oldItems.length
    ? (await StockItem.find({ _id: { $in: oldItems } })).map(i => [String(i._id), costOf(i)])
    : [])

  const periods = new Map()
  const at = (period) => {
    if (!periods.has(period)) periods.set(period, EMPTY())
    return periods.get(period)
  }
  for (const b of bills) {
    Object.assign(at(b._id.period), {
      [`${b._id.type}Amount`]: b.amount,
      [`${b._id.type}Count`]: b.count,
      [`${b._id.type}Kg`]: b.kg,
      [`${b._id.type}Balance`]: b.balance
    })
  }
  for (const g of goods) {
    const row = at(g._id.period)
    if (g._id.type === 'sell') {
      row.costOfGoods += g.knownCost + g.unknownKg * (costs.get(String(g._id.item)) || 0)
      if (g._id.itemType === 'rice') row.riceSoldKg += g.kg
    } else if (g._id.itemType === 'paddy') {
      row.paddyBoughtKg += g.kg
    }
  }
  for (const e of expenses) at(e._id).expenses = e.amount

  for (const row of periods.values()) {
    for (const key of Object.keys(row)) row[key] = key.endsWith('Kg') ? kilos(row[key]) : money(row[key])
    row.grossProfit = money(row.sellAmount - row.costOfGoods)
    row.profit = money(row.grossProfit - row.expenses)
    row.netCash = money(row.sellAmount - row.buyAmount - row.expenses)
  }
  return periods
}

const total = async (companyFilter, range) => (await figures(companyFilter, range)).get('all') || none()

module.exports = { figures, total, none }
