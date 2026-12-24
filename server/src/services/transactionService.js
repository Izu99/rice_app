const Transaction = require('../models/Transaction')
const StockItem = require('../models/StockItem')
const stock = require('./stockService')
const customers = require('./customerService')
const unitOfWork = require('./unitOfWork')
const {
  AppError, isObjectId, num, positive, wholeNumber, text, money, kilos
} = require('../utils/validate')
const { parseDate, addDays } = require('../utils/dates')

const METHODS = {
  cash: 'cash',
  banktransfer: 'bank_transfer',
  bank: 'bank_transfer',
  card: 'bank_transfer',
  mobile: 'bank_transfer',
  mobilepayment: 'bank_transfer',
  cheque: 'cheque',
  check: 'cheque',
  credit: 'credit'
}

/** The app says "bankTransfer", the database "bank_transfer". */
const readMethod = (value) => {
  if (value === undefined || value === null || value === '') return 'cash'
  const method = METHODS[String(value).toLowerCase().replace(/[^a-z]/g, '')]
  if (!method) throw new AppError('Unknown payment method')
  return method
}

const readType = (value) => {
  const type = value || 'buy'
  if (!['buy', 'sell'].includes(type)) throw new AppError('Type must be buy or sell')
  return type
}

const readItems = (items, type) => {
  if (!Array.isArray(items) || items.length === 0) throw new AppError('Add at least one item')
  if (items.length > 200) throw new AppError('Too many items in one bill')
  return items.map((raw, i) => {
    const item = raw && typeof raw === 'object' ? raw : {}
    const label = `Item ${i + 1}`
    const read = {
      weightKg: kilos(positive(item.weightKg ?? item.weight_kg ?? item.quantity, `${label} weight`)),
      bags: wholeNumber(item.bags, `${label} bags`),
      pricePerKg: positive(item.pricePerKg ?? item.price_per_kg, `${label} price`)
    }
    if (type === 'sell') {
      const id = item.stockItemId || item.stock_item_id
      if (!isObjectId(id)) throw new AppError(`${label} is not linked to a stock item`)
      return { ...read, stockItemId: String(id) }
    }
    const itemType = item.itemType || item.item_type || 'paddy'
    if (!['paddy', 'rice'].includes(itemType)) throw new AppError(`${label} must be paddy or rice`)
    return {
      ...read,
      itemType,
      itemName: text(item.name || item.itemName || item.variety, `${label} name`, { max: 100, required: true })
    }
  })
}

const readDate = (value) => {
  const date = parseDate(value, 'Transaction date') || new Date()
  if (date > addDays(new Date(), 1)) throw new AppError('The date cannot be in the future')
  return date
}

const readBody = (body) => {
  const type = readType(body.type)
  const items = readItems(body.items, type)
  const subtotal = money(items.reduce((sum, i) => sum + money(i.weightKg * i.pricePerKg), 0))
  const discount = money(num(body.discount, 'Discount', { fallback: 0 }))
  if (discount > subtotal) throw new AppError('Discount cannot be more than the bill')
  const total = money(subtotal - discount)
  const paidAmount = money(num(body.paidAmount ?? body.paid_amount, 'Paid amount', { fallback: 0 }))
  if (paidAmount > total) throw new AppError(`Paid amount cannot be more than the bill (${total})`)
  const id = body.id ?? body.local_id ?? body.clientId
  return {
    type,
    items,
    discount,
    paidAmount,
    customerId: body.customerId ?? body.customer_id,
    paymentMethod: readMethod(body.paymentMethod ?? body.payment_method),
    notes: text(body.notes, 'Notes', { max: 500 }),
    transactionDate: readDate(body.transactionDate ?? body.transaction_date),
    clientRef: text(id === undefined || id === null ? id : String(id), 'Id', { max: 100 })
  }
}

/** The app's id is stored with the company in front, so mills can't clash. */
const storedRef = (companyId, ref) => ref && `${companyId}:${ref}`

const findRepeat = (companyId, ref, session = null) => ref
  ? Transaction.findOne({ companyId, clientId: { $in: [storedRef(companyId, ref), ref] } }).session(session)
  : null

/**
 * Save a purchase or a sale: bill, stock and customer total together.
 * The same bill sent again (double tap, lost signal) returns the first one.
 */
const create = async (body, { companyId, userId }) => {
  const data = readBody(body)
  try {
    return await unitOfWork(async (session) => {
      const repeat = await findRepeat(companyId, data.clientRef, session)
      if (repeat) return { transaction: repeat, stockUpdates: [], repeated: true }

      const customer = await customers.find(data.customerId, { companyId }, session)
      if (!customer.isActive) throw new AppError('This customer was deleted. Add them again first.', 409)
      const items = []
      const stockUpdates = []

      for (const line of data.items) {
        let item
        if (data.type === 'buy') {
          item = await stock.putInByName({
            name: line.itemName,
            itemType: line.itemType,
            companyId,
            weightKg: line.weightKg,
            bags: line.bags,
            costPerKg: line.pricePerKg
          }, session)
          items.push({ ...line, itemName: item.name, stockItemId: item._id, stockBags: line.bags })
        } else {
          // Read again for every line: two lines may sell the same item.
          item = await StockItem.findOne({ _id: line.stockItemId, companyId, isActive: true }).session(session)
          if (!item) throw new AppError('An item in this sale is no longer in stock', 404)
          const costPerKg = stock.costOf(item)
          const stockBags = await stock.takeOut(item, line, session)
          items.push({ ...line, itemName: item.name, itemType: item.itemType, costPerKg, stockBags })
        }
        stockUpdates.push({ itemId: item._id, itemName: item.name, newTotalKg: item.totalWeightKg })
      }

      const [transaction] = await Transaction.create([{
        transactionNumber: Transaction.generateTransactionNumber(data.type, data.transactionDate),
        type: data.type,
        customerId: customer._id,
        customerName: customer.name,
        items,
        discount: data.discount,
        paidAmount: data.paidAmount,
        paymentMethod: data.paymentMethod,
        paymentHistory: data.paidAmount > 0
          ? [{ amount: data.paidAmount, paymentMethod: data.paymentMethod, receivedBy: userId, notes: 'Paid with the bill' }]
          : [],
        notes: data.notes,
        companyId,
        createdBy: userId,
        transactionDate: data.transactionDate,
        clientId: storedRef(companyId, data.clientRef)
      }], { session })

      const field = data.type === 'buy' ? 'totalBuyAmount' : 'totalSellAmount'
      customer[field] = money(customer[field] + transaction.totalAmount)
      await customer.save({ session })

      return { transaction, stockUpdates, repeated: false }
    })
  } catch (error) {
    // Two copies of the same bill arrived together and the other one won.
    if (error.code === 11000 && error.keyPattern?.clientId) {
      const first = await findRepeat(companyId, data.clientRef)
      if (first) return { transaction: first, stockUpdates: [], repeated: true }
    }
    throw error
  }
}

const findOwn = async (id, companyFilter, session = null) => {
  const transaction = await Transaction.findOne({ _id: id, ...companyFilter }).session(session)
  if (!transaction) throw new AppError('Transaction not found', 404)
  return transaction
}

const addPayment = (id, body, { companyFilter, userId }) => {
  const amount = money(positive(body.amount, 'Amount'))
  const paymentMethod = readMethod(body.paymentMethod)
  const notes = text(body.notes, 'Notes', { max: 200 })
  const clientId = text(body.clientId, 'Payment id', { max: 100 })

  return unitOfWork(async (session) => {
    const transaction = await findOwn(id, companyFilter, session)
    const previousBalance = transaction.balance
    if (clientId && transaction.paymentHistory.some(p => p.clientId === clientId)) {
      return { transaction, amount, previousBalance, repeated: true }
    }
    if (transaction.status === 'cancelled') throw new AppError('This bill is cancelled')
    if (amount > transaction.balance) {
      throw new AppError(transaction.balance > 0
        ? `Only ${transaction.balance} is left to pay on this bill`
        : 'This bill is already fully paid')
    }
    transaction.paymentHistory.push({ amount, paymentMethod, receivedBy: userId, notes, clientId })
    transaction.paidAmount = money(transaction.paidAmount + amount)
    await transaction.save({ session })
    return { transaction, amount, previousBalance, repeated: false }
  })
}

/** Cancel a bill and put stock, average cost and customer total back. */
const cancel = (id, reason, { companyFilter, userId }) => {
  const cancelReason = text(reason, 'Reason', { max: 300 })
  return unitOfWork(async (session) => {
    const transaction = await findOwn(id, companyFilter, session)
    if (transaction.status === 'cancelled') return transaction // asked twice

    for (const line of transaction.items) {
      const item = line.stockItemId &&
        await StockItem.findOne({ _id: line.stockItemId, companyId: transaction.companyId }).session(session)
      if (!item) throw new AppError(`${line.itemName} is no longer in the stock list, so this bill cannot be cancelled`, 409)
      const bags = line.stockBags ?? line.bags
      if (transaction.type === 'buy') {
        await stock.undoPutIn(item, { weightKg: line.weightKg, bags, costPerKg: line.pricePerKg }, session)
      } else {
        await stock.putIn(item, { weightKg: line.weightKg, bags, costPerKg: line.costPerKg ?? stock.costOf(item) }, session)
      }
    }

    const customer = await customers.find(transaction.customerId, { companyId: transaction.companyId }, session)
    const field = transaction.type === 'buy' ? 'totalBuyAmount' : 'totalSellAmount'
    customer[field] = Math.max(0, money(customer[field] - transaction.totalAmount))
    await customer.save({ session })

    transaction.status = 'cancelled'
    transaction.cancelReason = cancelReason
    transaction.cancelledAt = new Date()
    transaction.cancelledBy = userId
    return transaction.save({ session })
  })
}

module.exports = { create, addPayment, cancel, findOwn }
