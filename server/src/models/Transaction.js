const crypto = require('crypto')
const mongoose = require('mongoose')
const { money, kilos } = require('../utils/validate')
const { localDateString } = require('../utils/dates')

const TransactionSchema = new mongoose.Schema({
  transactionNumber: {
    type: String,
    required: [true, 'Transaction number is required'],
    unique: true,
    trim: true
  },
  type: {
    type: String,
    enum: ['buy', 'sell'],
    required: [true, 'Transaction type is required']
  },
  customerId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Customer',
    required: [true, 'Customer ID is required']
  },
  customerName: {
    type: String,
    required: [true, 'Customer name is required'],
    trim: true
  },
  items: [{
    stockItemId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'StockItem'
    },
    itemName: {
      type: String,
      required: true,
      trim: true
    },
    itemType: {
      type: String,
      enum: ['paddy', 'rice'],
      required: true
    },
    weightKg: {
      type: Number,
      required: true,
      min: [0, 'Weight cannot be negative']
    },
    bags: {
      type: Number,
      default: 0,
      min: [0, 'Bags cannot be negative']
    },
    pricePerKg: {
      type: Number,
      required: true,
      min: [0, 'Price cannot be negative']
    },
    // What one kg cost us when it was sold, for real profit figures
    costPerKg: {
      type: Number,
      min: 0
    },
    // Bags really taken from stock, given back if the sale is cancelled
    stockBags: {
      type: Number,
      min: 0
    },
    totalPrice: {
      type: Number,
      required: true,
      min: [0, 'Total price cannot be negative']
    }
  }],
  totalWeightKg: {
    type: Number,
    required: true,
    default: 0,
    min: [0, 'Total weight cannot be negative']
  },
  totalBags: {
    type: Number,
    required: true,
    default: 0,
    min: [0, 'Total bags cannot be negative']
  },
  discount: {
    type: Number,
    default: 0,
    min: [0, 'Discount cannot be negative']
  },
  totalAmount: {
    type: Number,
    required: true,
    default: 0,
    min: [0, 'Total amount cannot be negative']
  },
  paidAmount: {
    type: Number,
    required: true,
    default: 0,
    min: [0, 'Paid amount cannot be negative']
  },
  balance: {
    type: Number,
    required: true,
    default: 0
  },
  status: {
    type: String,
    enum: ['pending', 'partially_paid', 'completed', 'cancelled'],
    default: 'pending'
  },
  paymentMethod: {
    type: String,
    enum: ['cash', 'bank_transfer', 'cheque', 'credit'],
    required: [true, 'Payment method is required']
  },
  paymentHistory: [{
    amount: {
      type: Number,
      required: true,
      min: [0, 'Payment amount cannot be negative']
    },
    paymentMethod: {
      type: String,
      enum: ['cash', 'bank_transfer', 'cheque', 'credit'],
      required: true
    },
    paidAt: {
      type: Date,
      default: Date.now
    },
    receivedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true
    },
    notes: {
      type: String,
      trim: true
    },
    // The app's id for this payment, so that a retry is not paid twice
    clientId: String
  }],
  cancelReason: {
    type: String,
    trim: true
  },
  cancelledAt: Date,
  cancelledBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  notes: {
    type: String,
    trim: true,
    maxlength: [500, 'Notes cannot exceed 500 characters']
  },
  companyId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Company',
    required: [true, 'Company ID is required']
  },
  createdBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: [true, 'Created by is required']
  },
  isSynced: {
    type: Boolean,
    default: true
  },
  clientId: {
    type: String,
    trim: true
  },
  transactionDate: {
    type: Date,
    required: [true, 'Transaction date is required'],
    default: Date.now
  }
}, {
  timestamps: true
})

// transactionNumber and clientId stay unique; lists and reports read by company and date.
TransactionSchema.index({ transactionNumber: 1 }, { unique: true })
TransactionSchema.index({ clientId: 1 }, { unique: true, sparse: true })
TransactionSchema.index({ companyId: 1, transactionDate: -1 })
TransactionSchema.index({ companyId: 1, customerId: 1, transactionDate: -1 })

// Totals always follow from the items, whatever the caller set.
TransactionSchema.pre('validate', function (next) {
  this.items.forEach(item => { item.totalPrice = money(item.weightKg * item.pricePerKg) })
  this.totalWeightKg = kilos(this.items.reduce((sum, item) => sum + item.weightKg, 0))
  this.totalBags = this.items.reduce((sum, item) => sum + (item.bags || 0), 0)
  this.totalAmount = money(this.items.reduce((sum, item) => sum + item.totalPrice, 0) - (this.discount || 0))
  this.paidAmount = money(this.paidAmount)

  if (this.status === 'cancelled') {
    this.balance = 0
  } else {
    this.balance = money(this.totalAmount - this.paidAmount)
    if (this.balance <= 0) this.status = 'completed'
    else this.status = this.paidAmount > 0 ? 'partially_paid' : 'pending'
  }
  next()
})

// The random end keeps two sales in the same second apart.
TransactionSchema.statics.generateTransactionNumber = (type, date) => {
  const random = crypto.randomBytes(3).toString('hex').toUpperCase()
  return `${type.toUpperCase()}-${localDateString(date).replace(/-/g, '')}-${random}`
}

TransactionSchema.methods.getPaymentSummary = function () {
  return {
    totalPaid: this.paidAmount,
    balance: this.balance,
    paymentCount: this.paymentHistory.length,
    lastPayment: this.paymentHistory[this.paymentHistory.length - 1] || null
  }
}

module.exports = mongoose.model('Transaction', TransactionSchema)
