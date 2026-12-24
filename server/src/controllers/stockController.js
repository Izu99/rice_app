const StockItem = require('../models/StockItem')
const StockAdjustment = require('../models/StockAdjustment')
const Transaction = require('../models/Transaction')
const MillingRecord = require('../models/MillingRecord')
const stock = require('../services/stockService')
const unitOfWork = require('../services/unitOfWork')
const { action, successResponse } = require('../utils/responseHandler')
const {
  AppError, isObjectId, num, positive, wholeNumber, text, kilos, escapeRegex, paging, sorting
} = require('../utils/validate')
const { parseDate } = require('../utils/dates')

const TYPES = ['paddy', 'rice']
const readType = (value) => {
  if (!TYPES.includes(value)) throw new AppError('Type must be paddy or rice')
  return value
}
const readPrice = (body) => num(
  body.pricePerKg ?? body.average_price_per_kg ?? body.price_per_kg, 'Price', { fallback: 0 })

const findItem = async (id, companyFilter, session = null) => {
  if (!isObjectId(id)) throw new AppError('Stock item not found', 404)
  const item = await StockItem.findOne({ _id: id, ...companyFilter }).session(session)
  if (!item) throw new AppError('Stock item not found', 404)
  return item
}

// The fields are given twice: straight, as the app reads them, and under "item".
const itemData = (item) => ({ ...item.getDetails(), item: item.getDetails() })

/** GET /api/stock (also /search, /low-stock, /updates, /type/:type) */
exports.getStock = action('Error loading stock', async (req, res) => {
  const q = req.query
  const { page, limit, skip } = paging(q, 1000)
  const query = { ...req.companyFilter, isActive: true }
  const type = req.params.type || q.itemType || q.type
  if (type) query.itemType = readType(type)
  if (q.lowStock === 'true' || req.path === '/low-stock') Object.assign(query, stock.LOW_STOCK)
  const search = q.search || q.q
  if (search) query.name = { $regex: escapeRegex(search), $options: 'i' }
  const updatedAfter = parseDate(q.updated_after, 'Date')
  if (updatedAfter) query.updatedAt = { $gt: updatedAfter }

  const [items, summary, total] = await Promise.all([
    StockItem.find(query)
      .sort(sorting(q, ['createdAt', 'updatedAt', 'name', 'totalWeightKg'], 'createdAt')).skip(skip).limit(limit),
    stock.summary(req.companyFilter),
    StockItem.countDocuments(query)
  ])
  return successResponse(res, 'Stock items retrieved successfully', {
    items: items.map(item => item.getDetails()),
    summary,
    pagination: { total, page, limit, pages: Math.ceil(total / limit) }
  })
})

/** GET /api/stock/summary */
exports.getStockSummary = action('Error loading stock summary', async (req, res) => {
  const [summary, low] = await Promise.all([
    stock.summary(req.companyFilter),
    StockItem.find({ ...req.companyFilter, isActive: true, ...stock.LOW_STOCK }).sort({ totalWeightKg: 1 }).limit(10)
  ])
  return successResponse(res, 'Stock summary retrieved successfully', {
    ...summary,
    lowStockItems: low.map(item => ({
      id: item._id,
      name: item.name,
      itemType: item.itemType,
      currentStock: item.totalWeightKg,
      minimumStock: item.minimumStock,
      shortage: kilos(item.minimumStock - item.totalWeightKg)
    }))
  })
})

const available = (req, itemType) => StockItem.find({
  ...req.companyFilter, isActive: true, totalWeightKg: { $gt: 0 }, ...(itemType ? { itemType } : {})
}).sort({ name: 1 })

/** GET /api/stock/for-sale */
exports.getItemsForSale = action('Error loading items for sale', async (req, res) => {
  const items = await available(req, req.query.itemType && readType(req.query.itemType))
  return successResponse(res, 'Available items for sale retrieved successfully', items.map(item => ({
    id: item._id,
    name: item.name,
    itemType: item.itemType,
    availableKg: item.totalWeightKg,
    availableBags: item.totalBags,
    pricePerKg: item.pricePerKg
  })))
})

/** GET /api/stock/paddy-for-milling */
exports.getPaddyForMilling = action('Error loading paddy', async (req, res) => {
  const items = await available(req, 'paddy')
  return successResponse(res, 'Paddy items for milling retrieved successfully', items.map(item => ({
    id: item._id, name: item.name, availableKg: item.totalWeightKg, availableBags: item.totalBags
  })))
})

const history = async (item, companyFilter) => {
  const bills = { ...companyFilter, 'items.stockItemId': item._id, status: { $ne: 'cancelled' } }
  const [transactions, usedInMilling, madeByMilling, byHand] = await Promise.all([
    Transaction.find(bills).sort({ transactionDate: -1 }).limit(20)
      .select('transactionNumber transactionDate type items customerName').lean(),
    MillingRecord.find({ ...companyFilter, paddyItemId: item._id }).sort({ millingDate: -1 }).limit(20).lean(),
    MillingRecord.find({ ...companyFilter, $or: [{ riceItemId: item._id }, { brokenRiceItemId: item._id }] })
      .sort({ millingDate: -1 }).limit(20).lean(),
    StockAdjustment.find({ ...companyFilter, stockItemId: item._id }).sort({ createdAt: -1 }).limit(20).lean()
  ])
  const mine = (id) => String(id) === String(item._id)
  return [
    ...transactions.map(t => ({
      type: t.type === 'buy' ? 'purchase' : 'sale',
      date: t.transactionDate,
      quantity: kilos(t.items.filter(i => mine(i.stockItemId)).reduce((sum, i) => sum + i.weightKg, 0)),
      reference: t.transactionNumber,
      customer: t.customerName,
      operation: t.type === 'buy' ? 'add' : 'subtract'
    })),
    ...usedInMilling.map(m => ({
      type: 'milling', date: m.millingDate, quantity: m.inputPaddyKg, reference: m.batchNumber, operation: 'subtract'
    })),
    ...madeByMilling.map(m => ({
      type: 'milling',
      date: m.millingDate,
      quantity: kilos((mine(m.riceItemId) ? m.outputRiceKg : 0) + (mine(m.brokenRiceItemId) ? m.brokenRiceKg : 0)),
      reference: m.batchNumber,
      operation: 'add'
    })),
    ...byHand.map(a => ({
      type: 'adjustment',
      date: a.createdAt,
      quantity: kilos(Math.abs(a.newKg - a.previousKg)),
      reference: a.reason || 'Changed by hand',
      operation: a.newKg >= a.previousKg ? 'add' : 'subtract'
    }))
  ].sort((a, b) => b.date - a.date).slice(0, 20)
}

/** GET /api/stock/:id */
exports.getStockById = action('Error loading stock item', async (req, res) => {
  const item = await findItem(req.params.id, req.companyFilter)
  return successResponse(res, 'Stock item retrieved successfully', {
    ...itemData(item), history: await history(item, req.companyFilter)
  })
})

/** GET /api/stock/:id/movements */
exports.getMovements = action('Error loading stock history', async (req, res) => {
  const item = await findItem(req.params.id, req.companyFilter)
  return successResponse(res, 'Stock history retrieved', { movements: await history(item, req.companyFilter) })
})

/** POST /api/stock */
exports.createStockItem = action('Error creating stock item', async (req, res) => {
  const b = req.body
  const name = text(b.name ?? b.variety, 'Name', { max: 100, required: true })
  const itemType = readType(b.itemType ?? b.type)
  const same = await StockItem.findOne({ name, itemType, companyId: req.companyId })
    .collation({ locale: 'en', strength: 2 })
  if (same) throw new AppError('An item with this name and type already exists', 409)

  const price = readPrice(b)
  const item = await StockItem.create({
    name,
    itemType,
    totalWeightKg: kilos(num(b.totalWeightKg ?? b.current_quantity, 'Weight', { fallback: 0 })),
    totalBags: wholeNumber(b.totalBags ?? b.current_bags, 'Bags'),
    pricePerKg: price,
    avgPurchasePrice: price || undefined,
    minimumStock: num(b.minimumStock ?? b.minimum_stock, 'Minimum stock', { fallback: 10 }),
    description: text(b.description, 'Description', { max: 500 }),
    companyId: req.companyId
  })
  return successResponse(res, 'Stock item created successfully', itemData(item), 201)
})

/** PUT /api/stock/:id: details only. Weight changes go through adjust. */
exports.updateStockItem = action('Error updating stock item', async (req, res) => {
  const b = req.body
  const item = await findItem(req.params.id, req.companyFilter)
  const name = text(b.name ?? b.variety, 'Name', { max: 100 })
  if (name) item.name = name
  if (b.pricePerKg !== undefined) item.pricePerKg = num(b.pricePerKg, 'Price')
  const minimum = b.minimumStock ?? b.minimum_stock
  if (minimum !== undefined && minimum !== null) item.minimumStock = num(minimum, 'Minimum stock')
  if (b.description !== undefined) item.description = text(b.description, 'Description', { max: 500 })
  await item.save()
  return successResponse(res, 'Stock item updated successfully', itemData(item))
})

/** DELETE /api/stock/:id: hidden, not erased, and only when it is empty */
exports.deleteStockItem = action('Error deleting stock item', async (req, res) => {
  await unitOfWork(async (session) => {
    const item = await findItem(req.params.id, req.companyFilter, session)
    if (item.totalWeightKg > 0) {
      throw new AppError(`${item.name} still has ${item.totalWeightKg} kg in stock. Set it to 0 first.`, 409)
    }
    item.isActive = false
    await item.save({ session })
  })
  return successResponse(res, 'Stock item deleted successfully')
})

/** Change stock by hand and keep a record of it. change(item, session) does the work. */
const byHand = async (req, find, change) => {
  const b = req.body
  const reason = text(b.reason ?? b.notes, 'Reason', { max: 300 })
  const clientId = text(b.clientId ?? b.transaction_id, 'Id', { max: 100 })
  return unitOfWork(async (session) => {
    if (clientId) {
      const done = await StockAdjustment.findOne({ companyId: req.companyId, clientId }).session(session)
      if (done) return { item: await findItem(done.stockItemId, req.companyFilter, session), log: done }
    }
    let item = await find(session)
    const before = { kg: item.totalWeightKg, bags: item.totalBags }
    item = await change(item, session) || item
    const [log] = await StockAdjustment.create([{
      companyId: req.companyId,
      stockItemId: item._id,
      itemName: item.name,
      previousKg: before.kg,
      newKg: item.totalWeightKg,
      previousBags: before.bags,
      newBags: item.totalBags,
      reason,
      adjustedBy: req.user.id,
      clientId
    }], { session })
    return { item, log }
  })
}

const adjusted = (res, { item, log }) => successResponse(res, 'Stock adjusted successfully', {
  ...itemData(item),
  itemId: item._id,
  itemName: item.name,
  previousQuantity: log.previousKg,
  newQuantity: log.newKg,
  previousBags: log.previousBags,
  newBags: log.newBags
})

/**
 * POST /api/stock/:id/adjust
 * adjustmentType "add" or "subtract" with weightKg and bags, or "set" with the
 * counted newWeightKg and newBags.
 */
exports.adjustStock = action('Error adjusting stock', async (req, res) => {
  const b = req.body
  const type = b.adjustmentType
  if (!['add', 'subtract', 'set'].includes(type)) throw new AppError('Adjustment must be add, subtract or set')
  const find = (session) => findItem(req.params.id, req.companyFilter, session)

  if (type === 'set') {
    const newKg = kilos(num(b.newWeightKg, 'New weight'))
    const newBags = wholeNumber(b.newBags, 'New bags')
    return adjusted(res, await byHand(req, find, (item, session) => {
      item.totalWeightKg = newKg
      item.totalBags = newBags
      return item.save({ session })
    }))
  }

  const weightKg = kilos(num(b.weightKg, 'Weight', { fallback: 0 }))
  const bags = wholeNumber(b.bags, 'Bags')
  if (weightKg === 0 && bags === 0) throw new AppError('Enter a weight or a number of bags')
  return adjusted(res, await byHand(req, find, async (item, session) => {
    if (type === 'add') return stock.putIn(item, { weightKg, bags, costPerKg: stock.costOf(item) }, session)
    if (bags > item.totalBags) throw new AppError(`Only ${item.totalBags} bags of ${item.name} are in stock`)
    await stock.takeOut(item, { weightKg, bags }, session)
    return item
  }))
})

/**
 * POST /api/stock/add-stock: stock that came in without a purchase bill, such
 * as the opening stock. By item_id, or by name and type (made when new).
 */
exports.addStock = action('Error adding stock', async (req, res) => {
  const b = req.body
  const weightKg = kilos(positive(b.weightKg ?? b.quantity, 'Weight'))
  const bags = wholeNumber(b.bags, 'Bags')
  const price = readPrice(b)
  const id = b.item_id || b.itemId
  const name = id ? null : text(b.name ?? b.variety, 'Name', { max: 100, required: true })
  const itemType = id ? null : readType(b.itemType ?? b.type)

  const result = await byHand(req, async (session) => {
    if (id) return findItem(id, req.companyFilter, session)
    const found = await StockItem.findOne({ name, itemType, companyId: req.companyId })
      .collation({ locale: 'en', strength: 2 }).session(session)
    if (found) return found
    const [made] = await StockItem.create([{ name, itemType, companyId: req.companyId, pricePerKg: price }], { session })
    return made
  }, (item, session) => stock.putIn(item, { weightKg, bags, costPerKg: price || stock.costOf(item) }, session))
  return adjusted(res, result)
})
