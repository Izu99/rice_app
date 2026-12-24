const mongoose = require('mongoose')

/** Every change of stock made by hand: who, when, why and how much. */
const StockAdjustmentSchema = new mongoose.Schema({
  companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', required: true },
  stockItemId: { type: mongoose.Schema.Types.ObjectId, ref: 'StockItem', required: true },
  itemName: String,
  previousKg: { type: Number, required: true },
  newKg: { type: Number, required: true },
  previousBags: { type: Number, required: true },
  newBags: { type: Number, required: true },
  reason: String,
  adjustedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  clientId: String
}, { timestamps: true })

StockAdjustmentSchema.index({ companyId: 1, stockItemId: 1, createdAt: -1 })
StockAdjustmentSchema.index({ companyId: 1, clientId: 1 }, {
  unique: true, partialFilterExpression: { clientId: { $type: 'string' } }
})

module.exports = mongoose.model('StockAdjustment', StockAdjustmentSchema)
