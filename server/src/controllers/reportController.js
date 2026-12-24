const Transaction = require('../models/Transaction')
const StockItem = require('../models/StockItem')
const Customer = require('../models/Customer')
const MillingRecord = require('../models/MillingRecord')
const Expense = require('../models/Expense')
const profit = require('../services/profitService')
const stock = require('../services/stockService')
const customers = require('../services/customerService')
const { action, successResponse } = require('../utils/responseHandler')
const { num, money, kilos } = require('../utils/validate')
const {
  startOfDay, startOfMonth, addDays, monthRange, localParts, localDateString, rangeFrom, parseDate
} = require('../utils/dates')

const topCustomers = (match, limit) => Transaction.aggregate([
  { $match: { ...match, status: { $ne: 'cancelled' } } },
  {
    $group: {
      _id: '$customerId',
      name: { $last: '$customerName' },
      transactionCount: { $sum: 1 },
      totalAmount: { $sum: '$totalAmount' }
    }
  },
  { $sort: { totalAmount: -1 } },
  { $limit: limit }
])

const topItems = (match, limit) => Transaction.aggregate([
  { $match: { ...match, status: { $ne: 'cancelled' } } },
  { $unwind: '$items' },
  {
    $group: {
      _id: '$items.itemName',
      totalQuantity: { $sum: '$items.weightKg' },
      totalValue: { $sum: '$items.totalPrice' },
      transactionCount: { $sum: 1 }
    }
  },
  { $sort: { totalValue: -1 } },
  { $limit: limit }
])

const millingTotals = async (match) => (await MillingRecord.aggregate([
  { $match: { ...match, status: 'completed' } },
  {
    $group: {
      _id: null,
      totalBatches: { $sum: 1 },
      totalPaddyProcessed: { $sum: '$inputPaddyKg' },
      totalRiceProduced: { $sum: '$outputRiceKg' },
      totalWastageKg: { $sum: '$wastageKg' },
      avgEfficiency: { $avg: '$actualPercentage' }
    }
  }
]))[0] || { totalBatches: 0, totalPaddyProcessed: 0, totalRiceProduced: 0, totalWastageKg: 0, avgEfficiency: 0 }

/** GET /api/reports/dashboard: everything on the home screen in one call */
exports.getDashboard = action('Error loading dashboard', async (req, res) => {
  const mine = req.companyFilter
  const today = startOfDay()
  const tomorrow = addDays(today, 1)
  const monthStart = startOfMonth()
  const weekStart = addDays(today, -6)

  const [days, month, allTime, stockSummary, lowStockItems, recentTransactions, recentExpenses,
    best, totalCustomers, owed] = await Promise.all([
    profit.figures(mine, { $gte: weekStart, $lt: tomorrow }, 'day'),
    profit.total(mine, { $gte: monthStart, $lt: tomorrow }),
    profit.total(mine, null),
    stock.summary(mine),
    StockItem.countDocuments({ ...mine, isActive: true, ...stock.LOW_STOCK }),
    Transaction.find(mine).sort({ transactionDate: -1, _id: -1 }).limit(5).lean(),
    Expense.find({ ...mine, isActive: true }).sort({ expenseDate: -1, _id: -1 }).limit(5),
    topCustomers(mine, 5),
    Customer.countDocuments({ ...mine, isActive: true }),
    customers.totalOwed(mine)
  ])

  const now = days.get(localDateString(today)) || profit.none()
  const weeklyTrend = [...Array(7).keys()].map(i => {
    const date = localDateString(addDays(weekStart, i))
    const day = days.get(date) || profit.none()
    return { _id: date, date, buy: day.buyAmount, sell: day.sellAmount }
  })
  const period = (f) => ({
    buyTransactions: f.buyCount,
    sellTransactions: f.sellCount,
    buyAmount: f.buyAmount,
    sellAmount: f.sellAmount,
    operatingExpenses: f.expenses,
    costOfGoodsSold: f.costOfGoods,
    profit: f.profit,
    netAmount: f.profit,
    netCash: f.netCash
  })

  return successResponse(res, 'Dashboard data retrieved successfully', {
    today: period(now),
    thisMonth: period(month),
    weeklyTrend,
    stock: {
      totalPaddyKg: stockSummary.paddy.totalKg,
      totalRiceKg: stockSummary.rice.totalKg,
      totalValue: money(stockSummary.paddy.totalValue + stockSummary.rice.totalValue),
      lowStockItems
    },
    performance: { totalPaddyBoughtKg: allTime.paddyBoughtKg, totalRiceSoldKg: allTime.riceSoldKg },
    totalCustomers,
    totalReceivables: owed.receivable,
    totalPayables: owed.payable,
    recentTransactions,
    recentExpenses,
    topCustomers: best
  })
})

/** GET /api/reports/daily?date=2026-12-24 (also /daily-summary) */
exports.getDailyReport = action('Error loading daily report', async (req, res) => {
  const start = startOfDay(parseDate(req.query.date, 'Date') || new Date())
  const range = { $gte: start, $lt: addDays(start, 1) }
  const [f, transactions, milling, payments, stockSummary] = await Promise.all([
    profit.total(req.companyFilter, range),
    Transaction.find({ ...req.companyFilter, transactionDate: range })
      .sort({ transactionDate: -1, _id: -1 }).limit(1000).lean(),
    millingTotals({ ...req.companyFilter, millingDate: range }),
    // Cash that really moved this day, also for older bills
    Transaction.aggregate([
      { $match: { ...req.companyFilter, status: { $ne: 'cancelled' }, 'paymentHistory.paidAt': range } },
      { $unwind: '$paymentHistory' },
      { $match: { 'paymentHistory.paidAt': range, 'paymentHistory.paymentMethod': 'cash' } },
      { $group: { _id: '$type', amount: { $sum: '$paymentHistory.amount' } } }
    ]),
    stock.summary(req.companyFilter)
  ])
  const cash = (type) => money(payments.find(p => p._id === type)?.amount || 0)
  return successResponse(res, 'Daily report retrieved successfully', {
    date: localDateString(start),
    totalBuy: f.buyAmount,
    totalSell: f.sellAmount,
    buyCount: f.buyCount,
    sellCount: f.sellCount,
    expenses: f.expenses,
    costOfGoodsSold: f.costOfGoods,
    grossProfit: f.grossProfit,
    profit: f.profit,
    totalPaddyBought: f.paddyBoughtKg,
    totalRiceSold: f.riceSoldKg,
    totalPaddyStock: stockSummary.paddy.totalKg,
    totalRiceStock: stockSummary.rice.totalKg,
    transactions,
    summary: {
      totalBuyAmount: f.buyAmount,
      totalSellAmount: f.sellAmount,
      totalBuyWeight: f.buyKg,
      totalSellWeight: f.sellKg,
      cashIn: cash('sell'),
      cashOut: cash('buy'),
      netCashFlow: money(cash('sell') - cash('buy') - f.expenses),
      profit: f.profit
    },
    milling: { ...milling, batches: milling.totalBatches }
  })
})

/** GET /api/reports/monthly?year=2026&month=12 (also /monthly-summary) */
exports.getMonthlyReport = action('Error loading monthly report', async (req, res) => {
  const now = localParts()
  const year = num(req.query.year, 'Year', { min: 2000, max: 2100, fallback: now.year })
  const month = num(req.query.month, 'Month', { min: 1, max: 12, fallback: now.month })
  const { start, end } = monthRange(year, month)
  const range = { $gte: start, $lt: end }
  const match = { ...req.companyFilter, transactionDate: range }
  const [days, f, items, best, milling, stockSummary] = await Promise.all([
    profit.figures(req.companyFilter, range, 'day'),
    profit.total(req.companyFilter, range),
    topItems(match, 10),
    topCustomers(match, 10),
    millingTotals({ ...req.companyFilter, millingDate: range }),
    stock.summary(req.companyFilter)
  ])
  const dailyBreakdown = [...days.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, d]) => ({
    date,
    totalBuy: d.buyAmount,
    totalSell: d.sellAmount,
    buyCount: d.buyCount,
    sellCount: d.sellCount,
    expenses: d.expenses,
    profit: d.profit
  }))
  return successResponse(res, 'Monthly report retrieved successfully', {
    year,
    month,
    totalBuy: f.buyAmount,
    totalSell: f.sellAmount,
    buyCount: f.buyCount,
    sellCount: f.sellCount,
    expenses: f.expenses,
    costOfGoodsSold: f.costOfGoods,
    grossProfit: f.grossProfit,
    profit: f.profit,
    totalPaddyBought: f.paddyBoughtKg,
    totalRiceSold: f.riceSoldKg,
    totalPaddyStock: stockSummary.paddy.totalKg,
    totalRiceStock: stockSummary.rice.totalKg,
    dailyBreakdown,
    topItems: items,
    topCustomers: best,
    milling
  })
})

/** GET /api/reports/statistics?startDate&endDate */
exports.getStatistics = action('Error loading statistics', async (req, res) => {
  return successResponse(res, 'Statistics retrieved', await profit.total(req.companyFilter, rangeFrom(req.query)))
})

/** GET /api/reports/stock */
exports.getStockReport = action('Error loading stock report', async (req, res) => {
  const [items, summary] = await Promise.all([
    StockItem.find({ ...req.companyFilter, isActive: true }).sort({ itemType: 1, name: 1 }),
    stock.summary(req.companyFilter)
  ])
  const low = items.filter(i => i.isLowStock)
  return successResponse(res, 'Stock report retrieved successfully', {
    totalValue: money(summary.paddy.totalValue + summary.rice.totalValue),
    totalStock: { paddy: summary.paddy.totalKg, rice: summary.rice.totalKg },
    lowStockCount: low.length,
    items: items.map(i => i.getDetails()),
    lowStockAlerts: low.map(i => ({
      name: i.name,
      itemType: i.itemType,
      currentStock: i.totalWeightKg,
      minimumStock: i.minimumStock,
      shortage: kilos(i.minimumStock - i.totalWeightKg)
    }))
  })
})

/** GET /api/reports/customer/:id */
exports.getCustomerReport = action('Error loading customer report', async (req, res) => {
  const found = await customers.find(req.params.id, req.companyFilter)
  const range = rangeFrom(req.query)
  const match = { ...req.companyFilter, customerId: found._id }
  if (range) match.transactionDate = range
  const [customer, transactions, itemBreakdown, sums] = await Promise.all([
    customers.viewOne(found, req.companyFilter),
    Transaction.find(match).sort({ transactionDate: -1 }).limit(1000).lean(),
    topItems(match, 100),
    Transaction.aggregate([
      { $match: { ...match, status: { $ne: 'cancelled' } } },
      { $group: { _id: '$type', amount: { $sum: '$totalAmount' }, count: { $sum: 1 } } }
    ])
  ])
  const of = (type) => sums.find(s => s._id === type) || { amount: 0, count: 0 }
  return successResponse(res, 'Customer report retrieved successfully', {
    customer,
    transactions,
    summary: {
      totalBuy: money(of('buy').amount),
      totalSell: money(of('sell').amount),
      balance: customer.balance,
      transactionCount: of('buy').count + of('sell').count
    },
    itemBreakdown
  })
})

/** GET /api/reports/profit-loss?startDate&endDate */
exports.getProfitLossReport = action('Error loading profit and loss', async (req, res) => {
  const range = rangeFrom(req.query)
  const [f, months, milling] = await Promise.all([
    profit.total(req.companyFilter, range),
    profit.figures(req.companyFilter, range, 'month'),
    millingTotals({ ...req.companyFilter, ...(range ? { millingDate: range } : {}) })
  ])
  return successResponse(res, 'Profit & Loss report retrieved successfully', {
    totalSales: f.sellAmount,
    totalPurchases: f.buyAmount,
    costOfGoodsSold: f.costOfGoods,
    grossProfit: f.grossProfit,
    operatingExpenses: f.expenses,
    netProfit: f.profit,
    netCash: f.netCash,
    millingWastageKg: milling.totalWastageKg,
    profitMargin: f.sellAmount > 0 ? f.profit / f.sellAmount * 100 : 0,
    monthlyTrend: [...months.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([period, m]) => ({
      period, purchases: m.buyAmount, sales: m.sellAmount, expenses: m.expenses, profit: m.profit
    }))
  })
})
