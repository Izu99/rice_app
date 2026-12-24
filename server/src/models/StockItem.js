const mongoose = require('mongoose')

const StockItemSchema = new mongoose.Schema({
  name: {
    type: String,
    required: [true, 'Item name is required'],
    trim: true,
    maxlength: [100, 'Item name cannot exceed 100 characters']
  },
  itemType: {
    type: String,
    enum: ['paddy', 'rice'],
    required: [true, 'Item type is required']
  },
  totalWeightKg: {
    type: Number,
    required: [true, 'Total weight is required'],
    default: 0,
    min: [0, 'Total weight cannot be negative']
  },
  totalBags: {
    type: Number,
    required: [true, 'Total bags is required'],
    default: 0,
    min: [0, 'Total bags cannot be negative']
  },
  pricePerKg: {
    type: Number,
    required: [true, 'Price per kg is required'],
    default: 0,
    min: [0, 'Price per kg cannot be negative']
  },
  avgPurchasePrice: {
    type: Number,
    min: [0, 'Average purchase price cannot be negative']
  },
  minimumStock: {
    type: Number,
    default: 10,
    min: [0, 'Minimum stock cannot be negative']
  },
  description: {
    type: String,
    trim: true,
    maxlength: [500, 'Description cannot exceed 500 characters']
  },
  companyId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Company',
    required: [true, 'Company ID is required']
  },
  sourceMillingBatch: {
    type: String,
    trim: true
  },
  isActive: {
    type: Boolean,
    default: true
  },
  isSynced: {
    type: Boolean,
    default: true
  },
  clientId: {
    type: String,
    trim: true
  }
}, {
  timestamps: true,
  collection: 'stock'
})

// Compound unique index for name + itemType + companyId
StockItemSchema.index({ name: 1, itemType: 1, companyId: 1 }, { unique: true })

// Other indexes
StockItemSchema.index({ companyId: 1 })
StockItemSchema.index({ itemType: 1 })
StockItemSchema.index({ clientId: 1 }, { unique: true, sparse: true })

// Virtual for total value
StockItemSchema.virtual('totalValue').get(function () {
  return this.totalWeightKg * (this.avgPurchasePrice ?? this.pricePerKg)
})

// Virtual for low stock status
StockItemSchema.virtual('isLowStock').get(function () {
  return this.totalWeightKg < this.minimumStock
})

// Ensure virtual fields are serialized
StockItemSchema.set('toJSON', { virtuals: true })
StockItemSchema.set('toObject', { virtuals: true })

// Pre-save middleware to set avgPurchasePrice if not set
StockItemSchema.pre('save', function (next) {
  if (!this.avgPurchasePrice && this.pricePerKg > 0) {
    this.avgPurchasePrice = this.pricePerKg
  }
  next()
})

// Method to get item details with status
StockItemSchema.methods.getDetails = function () {
  return {
    id: this._id,
    companyId: this.companyId,
    name: this.name,
    itemType: this.itemType,
    totalWeightKg: this.totalWeightKg,
    totalBags: this.totalBags,
    pricePerKg: this.pricePerKg,
    avgPurchasePrice: this.avgPurchasePrice,
    totalValue: this.totalValue,
    minimumStock: this.minimumStock,
    isLowStock: this.isLowStock,
    description: this.description,
    sourceMillingBatch: this.sourceMillingBatch,
    isActive: this.isActive,
    createdAt: this.createdAt,
    updatedAt: this.updatedAt,
    lastUpdated: this.updatedAt,
    // The names the app reads
    average_price_per_kg: this.avgPurchasePrice ?? this.pricePerKg,
    minimum_stock: this.minimumStock
  }
}

module.exports = mongoose.model('StockItem', StockItemSchema)
