const Customer = require('../models/Customer')
const Transaction = require('../models/Transaction')
const { AppError, isObjectId, text, money } = require('../utils/validate')

/** Find by server id or by the id the app gave it. */
const find = async (id, companyFilter, session = null) => {
  const key = text(id === undefined || id === null ? id : String(id), 'Customer', { max: 100, required: true })
  let customer = isObjectId(key)
    ? await Customer.findOne({ _id: key, ...companyFilter }).session(session)
    : null
  customer = customer || await Customer.findOne({ clientId: key, ...companyFilter }).session(session)
  if (!customer) throw new AppError('Customer not found', 404)
  return customer
}

/**
 * What is still owed, per customer, from the unpaid part of each bill.
 * receivable: they owe us (sales). payable: we owe them (purchases).
 */
const balances = async (companyFilter, customerIds) => {
  const match = { ...companyFilter, status: { $ne: 'cancelled' }, balance: { $gt: 0 } }
  if (customerIds) match.customerId = { $in: customerIds }
  const rows = await Transaction.aggregate([
    { $match: match },
    {
      $group: {
        _id: '$customerId',
        receivable: { $sum: { $cond: [{ $eq: ['$type', 'sell'] }, '$balance', 0] } },
        payable: { $sum: { $cond: [{ $eq: ['$type', 'buy'] }, '$balance', 0] } }
      }
    }
  ])
  return new Map(rows.map(r => [String(r._id), { receivable: money(r.receivable), payable: money(r.payable) }]))
}

const view = (customer, owed = {}) => {
  const { receivable = 0, payable = 0 } = owed
  return {
    id: customer._id,
    _id: customer._id,
    clientId: customer.clientId,
    companyId: customer.companyId,
    name: customer.name,
    phone: customer.phone,
    secondaryPhone: customer.secondaryPhone,
    secondary_phone: customer.secondaryPhone,
    email: customer.email,
    address: customer.address,
    city: customer.city,
    nic: customer.nic,
    notes: customer.notes,
    customerType: customer.customerType,
    totalBuyAmount: customer.totalBuyAmount,
    totalSellAmount: customer.totalSellAmount,
    receivable,
    payable,
    balance: money(receivable - payable), // + they owe us, - we owe them
    isActive: customer.isActive,
    isSynced: true,
    createdAt: customer.createdAt,
    updatedAt: customer.updatedAt
  }
}

const viewAll = async (customers, companyFilter) => {
  const owed = await balances(companyFilter, customers.map(c => c._id))
  return customers.map(c => view(c, owed.get(String(c._id))))
}

const viewOne = async (customer, companyFilter) => (await viewAll([customer], companyFilter))[0]

/** Money owed to and by the whole company. */
const totalOwed = async (companyFilter) => {
  const all = [...(await balances(companyFilter)).values()]
  return {
    receivable: money(all.reduce((sum, b) => sum + b.receivable, 0)),
    payable: money(all.reduce((sum, b) => sum + b.payable, 0))
  }
}

module.exports = { find, balances, view, viewAll, viewOne, totalOwed }
