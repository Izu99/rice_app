const StockItem = require('../models/StockItem')
const { AppError, kilos } = require('../utils/validate')

const costRound = (n) => Math.round(n * 10000) / 10000
const costOf = (item) => item.avgPurchasePrice || item.pricePerKg || 0

const findByName = (name, itemType, companyId, session) =>
  StockItem.findOne({ name, itemType, companyId })
    .collation({ locale: 'en', strength: 2 }) // "Samba" and "samba" are one item
    .session(session)

/** Add weight at a cost; the average cost moves with it. */
const putIn = async (item, { weightKg, bags = 0, costPerKg }, session) => {
  const total = item.totalWeightKg + weightKg
  if (total > 0) {
    item.avgPurchasePrice = costRound((costOf(item) * item.totalWeightKg + costPerKg * weightKg) / total)
  }
  item.totalWeightKg = kilos(total)
  item.totalBags += bags
  item.isActive = true
  return item.save({ session })
}

/** Add to the named item, making it when it is new. */
const putInByName = async ({ name, itemType, companyId, weightKg, bags = 0, costPerKg, batch }, session) => {
  const item = await findByName(name, itemType, companyId, session)
  if (item) return putIn(item, { weightKg, bags, costPerKg }, session)
  const [created] = await StockItem.create([{
    name,
    itemType,
    companyId,
    totalWeightKg: kilos(weightKg),
    totalBags: bags,
    pricePerKg: costRound(costPerKg),
    avgPurchasePrice: costRound(costPerKg),
    sourceMillingBatch: batch
  }], { session })
  return created
}

/**
 * Take weight out, never below zero. Bags are only a count (rice gets
 * re-bagged), so they stop at zero; the number really taken is returned.
 */
const takeOut = async (item, { weightKg, bags = 0 }, session, shortMessage) => {
  if (kilos(item.totalWeightKg - weightKg) < 0) {
    throw new AppError(shortMessage ||
      `Not enough ${item.name}: ${kilos(item.totalWeightKg)} kg in stock, ${kilos(weightKg)} kg needed`)
  }
  const takenBags = Math.min(item.totalBags, bags)
  item.totalWeightKg = kilos(item.totalWeightKg - weightKg)
  item.totalBags -= takenBags
  await item.save({ session })
  return takenBags
}

/** Undo a purchase: the weight leaves at the price it came in for. */
const undoPutIn = async (item, { weightKg, bags = 0, costPerKg }, session) => {
  const left = kilos(item.totalWeightKg - weightKg)
  if (left < 0) {
    throw new AppError(`This purchase cannot be cancelled: some of its ${item.name} is already sold or milled`, 409)
  }
  const value = costOf(item) * item.totalWeightKg - costPerKg * weightKg
  if (left > 0 && value > 0) item.avgPurchasePrice = costRound(value / left)
  item.totalWeightKg = left
  item.totalBags = Math.max(0, item.totalBags - bags)
  return item.save({ session })
}

const LOW_STOCK = { $expr: { $lt: ['$totalWeightKg', '$minimumStock'] } }

const summary = async (companyFilter) => {
  const rows = await StockItem.aggregate([
    { $match: { ...companyFilter, isActive: true } },
    {
      $group: {
        _id: '$itemType',
        totalKg: { $sum: '$totalWeightKg' },
        totalBags: { $sum: '$totalBags' },
        totalValue: {
          $sum: { $multiply: ['$totalWeightKg', { $ifNull: ['$avgPurchasePrice', '$pricePerKg'] }] }
        },
        itemCount: { $sum: 1 }
      }
    }
  ])
  const of = (type) => {
    const row = rows.find(r => r._id === type)
    return {
      totalKg: kilos(row?.totalKg || 0),
      totalBags: row?.totalBags || 0,
      totalValue: Math.round((row?.totalValue || 0) * 100) / 100,
      itemCount: row?.itemCount || 0
    }
  }
  return { paddy: of('paddy'), rice: of('rice') }
}

module.exports = { putIn, putInByName, takeOut, undoPutIn, costOf, summary, LOW_STOCK }
