const { test, before, after, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const { start, makeCompany, nextPhone } = require('./helper')

let api, mill, owner, farmer, shop
let n = 0

before(async () => { api = await start() })
after(() => api?.stop())

// Every test gets its own mill, so figures never mix.
beforeEach(async () => {
  mill = await makeCompany(api, `Mill${++n}`)
  owner = mill.owner
  farmer = await customer('Farmer', 'seller')
  shop = await customer('Shop', 'buyer')
})

const customer = async (name, customerType) => {
  const r = await owner('POST', '/customers', { name, phone: nextPhone(), customer_type: customerType })
  assert.equal(r.status, 201, r.message)
  return r.data.customer
}
const buy = (body = {}) => owner('POST', '/transactions', {
  type: 'buy',
  customerId: farmer.id,
  items: [{ name: 'Samba', itemType: 'paddy', weightKg: 1000, bags: 20, pricePerKg: 100 }],
  paidAmount: 0,
  ...body
})
const sell = (stockItemId, weightKg, pricePerKg, body = {}) => owner('POST', '/transactions', {
  type: 'sell', customerId: shop.id, items: [{ stockItemId, weightKg, bags: 1, pricePerKg }], paidAmount: 0, ...body
})
const stockOf = async (id) => (await owner('GET', `/stock/${id}`)).data
const ok = (r, status = 201) => { assert.equal(r.status, status, r.message); return r.data }
const itemIdOf = (data) => data.transaction.items[0].stockItemId

test('buying adds stock and the server works out the total itself', async () => {
  const data = ok(await buy({ totalAmount: 1, balance: 0 }))
  assert.equal(data.transaction.totalAmount, 100000)
  assert.equal(data.transaction.balance, 100000)
  assert.equal(data.transaction.status, 'pending')
  const item = await stockOf(itemIdOf(data))
  assert.equal(item.totalWeightKg, 1000)
  assert.equal(item.totalBags, 20)
})

test('the average cost follows every purchase', async () => {
  const id = itemIdOf(ok(await buy()))
  ok(await buy({ items: [{ name: 'samba', itemType: 'paddy', weightKg: 1000, bags: 0, pricePerKg: 120 }] }))
  const item = await stockOf(id)
  assert.equal(item.totalWeightKg, 2000, 'Samba and samba are the same item')
  assert.equal(item.avgPurchasePrice, 110)
})

test('wrong numbers are refused and change nothing', async () => {
  const line = { name: 'Nadu', itemType: 'paddy', weightKg: 10, bags: 1, pricePerKg: 100 }
  const bad = [
    { ...line, weightKg: -5 }, { ...line, weightKg: 0 }, { ...line, weightKg: 'abc' }, { ...line, weightKg: { $gt: 0 } },
    { ...line, pricePerKg: 0 }, { ...line, pricePerKg: -1 }, { ...line, bags: -1 }, { ...line, bags: 1.5 },
    { ...line, name: '' }, { ...line, itemType: 'gold' }
  ]
  for (const item of bad) assert.equal((await buy({ items: [item] })).status, 400, JSON.stringify(item))
  assert.equal((await buy({ items: [] })).status, 400)
  assert.equal((await buy({ paidAmount: -1 })).status, 400)
  assert.equal((await buy({ paidAmount: 100001 })).status, 400)
  assert.equal((await buy({ discount: 100001 })).status, 400)
  assert.equal((await buy({ type: 'gift' })).status, 400)
  assert.equal((await buy({ transactionDate: '2099-01-01' })).status, 400)
  assert.equal((await owner('GET', '/stock')).data.items.length, 0)
  assert.equal((await owner('GET', '/transactions')).data.transactions.length, 0)
})

test('the same bill sent twice, even at the same moment, is saved once', async () => {
  const results = await Promise.all([buy({ id: 'BILL-1' }), buy({ id: 'BILL-1' }), buy({ id: 'BILL-1' })])
  const again = await buy({ id: 'BILL-1' })
  assert.deepEqual(results.map(r => r.status).sort(), [200, 200, 201])
  assert.equal(again.status, 200)
  assert.equal(new Set([...results, again].map(r => r.data.transaction._id)).size, 1)
  assert.equal((await stockOf(itemIdOf(again.data))).totalWeightKg, 1000)
})

test('two bills that make the same new item at once both count', async () => {
  const results = await Promise.all([buy({ id: 'A' }), buy({ id: 'B' }), buy({ id: 'C' })])
  results.forEach(r => ok(r))
  const { items } = (await owner('GET', '/stock')).data
  assert.equal(items.length, 1)
  assert.equal(items[0].totalWeightKg, 3000)
})

test('nobody can sell more than there is, not even split over two lines', async () => {
  const id = itemIdOf(ok(await buy()))
  assert.equal((await sell(id, 1001, 150)).status, 400)
  const split = [{ stockItemId: id, weightKg: 600, pricePerKg: 150 }, { stockItemId: id, weightKg: 600, pricePerKg: 150 }]
  assert.equal((await sell(id, 0, 0, { items: split })).status, 400)
  assert.equal((await stockOf(id)).totalWeightKg, 1000)
})

test('two phones selling the last stock at once: one wins', async () => {
  const id = itemIdOf(ok(await buy()))
  const results = await Promise.all([sell(id, 700, 150), sell(id, 700, 150)])
  assert.deepEqual(results.map(r => r.status).sort(), [201, 400])
  assert.equal((await stockOf(id)).totalWeightKg, 300)
})

test('a sale with zero bags works, and discount lowers the bill', async () => {
  const id = itemIdOf(ok(await buy()))
  const data = ok(await sell(id, 0, 0, { items: [{ stockItemId: id, weightKg: 10.5, bags: 0, pricePerKg: 150 }], discount: 75 }))
  assert.equal(data.transaction.totalAmount, 1500)
})

test('payments: part, repeat, too much, full', async () => {
  const bill = ok(await buy({ paidAmount: 40000, paymentMethod: 'bankTransfer' })).transaction
  assert.equal(bill.status, 'partially_paid')
  assert.equal(bill.paymentMethod, 'bank_transfer')
  const pay = (body) => owner('POST', `/transactions/${bill._id}/payment`, body)
  ok(await pay({ amount: 10000, clientId: 'P1' }), 200)
  ok(await pay({ amount: 10000, clientId: 'P1' }), 200)
  const now = (await owner('GET', `/transactions/${bill._id}`)).data.transaction
  assert.equal(now.paidAmount, 50000)
  for (const amount of [50000.01, 0, -5, 'x']) assert.equal((await pay({ amount })).status, 400)
  const done = ok(await pay({ amount: 50000 }), 200).transaction
  assert.equal(done.status, 'completed')
  assert.equal(done.balance, 0)
  assert.equal((await pay({ amount: 1 })).status, 400)
})

test('two payments at the same moment cannot pay more than the bill', async () => {
  const bill = ok(await buy()).transaction
  const pay = () => owner('POST', `/transactions/${bill._id}/payment`, { amount: 60000 })
  const results = await Promise.all([pay(), pay()])
  assert.deepEqual(results.map(r => r.status).sort(), [200, 400])
})

test('who owes whom: a farmer is owed, a shop owes', async () => {
  const id = itemIdOf(ok(await buy({ paidAmount: 30000 })))
  ok(await sell(id, 100, 150, { paidAmount: 5000 }))
  const list = (await owner('GET', '/customers')).data.customers
  const f = list.find(c => c.name === 'Farmer')
  const s = list.find(c => c.name === 'Shop')
  assert.deepEqual([f.payable, f.receivable, f.balance], [70000, 0, -70000])
  assert.deepEqual([s.payable, s.receivable, s.balance], [0, 10000, 10000])
  assert.equal((await owner('DELETE', `/customers/${s.id}`)).status, 409)
})

test('cancelling a sale gives everything back', async () => {
  const id = itemIdOf(ok(await buy()))
  const sale = ok(await sell(id, 400, 150)).transaction
  ok(await owner('POST', `/transactions/${sale._id}/cancel`, { reason: 'Wrong shop' }), 200)
  ok(await owner('POST', `/transactions/${sale._id}/cancel`, {}), 200)
  const item = await stockOf(id)
  assert.equal(item.totalWeightKg, 1000)
  assert.equal(item.totalBags, 20)
  assert.equal(item.avgPurchasePrice, 100)
  const s = (await owner('GET', `/customers/${shop.id}`)).data.customer
  assert.equal(s.receivable, 0)
  assert.equal(s.totalSellAmount, 0)
  assert.equal((await owner('POST', `/transactions/${sale._id}/payment`, { amount: 1 })).status, 400)
  assert.equal((await owner('GET', '/reports/daily')).data.totalSell, 0)
})

test('cancelling a purchase takes its weight and price out, unless it is used', async () => {
  const first = ok(await buy()).transaction
  const id = first.items[0].stockItemId
  const second = ok(await buy({ items: [{ name: 'Samba', itemType: 'paddy', weightKg: 1000, bags: 10, pricePerKg: 120 }] })).transaction
  ok(await owner('POST', `/transactions/${second._id}/cancel`, {}), 200)
  const item = await stockOf(id)
  assert.equal(item.totalWeightKg, 1000)
  assert.equal(item.avgPurchasePrice, 100)
  ok(await sell(id, 500, 150))
  assert.equal((await owner('POST', `/transactions/${first._id}/cancel`, {})).status, 409)
  assert.equal((await stockOf(id)).totalWeightKg, 500)
})

const mill1 = (paddyItemId, body = {}) => owner('POST', '/milling', {
  paddyItemId, inputPaddyKg: 1000, inputPaddyBags: 20, outputRiceKg: 600, outputRiceBags: 12, brokenRiceKg: 50, huskKg: 200, ...body
})

test('milling moves paddy to rice with its cost, once', async () => {
  const id = itemIdOf(ok(await buy()))
  const [a, b] = await Promise.all([mill1(id, { clientId: 'M1' }), mill1(id, { clientId: 'M1' })])
  assert.deepEqual([a.status, b.status].sort(), [200, 201])
  assert.equal((await stockOf(id)).totalWeightKg, 0)
  const rice = (await owner('GET', '/stock?itemType=rice')).data.items
  const main = rice.find(i => i.name === 'Rice - Samba')
  const broken = rice.find(i => i.name === 'Broken Rice')
  assert.equal(main.totalWeightKg, 600)
  assert.equal(broken.totalWeightKg, 50)
  // 100,000 of paddy became 650 kg
  assert.ok(Math.abs(main.avgPurchasePrice - 100000 / 650) < 0.001)
})

test('milling cannot make more than went in, or use paddy that is not there', async () => {
  const id = itemIdOf(ok(await buy()))
  assert.equal((await mill1(id, { outputRiceKg: 900 })).status, 400)
  assert.equal((await mill1(id, { outputRiceKg: 0 })).status, 400)
  assert.equal((await mill1(id, { inputPaddyKg: 1001 })).status, 400)
  assert.equal((await stockOf(id)).totalWeightKg, 1000)
})

test('milling in two steps', async () => {
  const id = itemIdOf(ok(await buy()))
  const started = ok(await owner('POST', '/milling', {
    paddyItemId: id, inputPaddyKg: 500, inputPaddyBags: 10, status: 'in_progress', outputRiceKg: null
  })).millingRecord
  assert.equal((await stockOf(id)).totalWeightKg, 500)
  const finish = () => owner('PUT', `/milling/${started._id}/complete`, { outputRiceKg: 300, outputRiceBags: 6 })
  ok(await finish(), 200)
  assert.equal((await finish()).status, 400)
  assert.equal((await owner('GET', '/stock?itemType=rice')).data.items[0].totalWeightKg, 300)
})

test('profit is sales minus the cost of what was sold minus expenses', async () => {
  const id = itemIdOf(ok(await buy())) // 100,000 of paddy, most of it still in stock
  ok(await sell(id, 100, 150)) // 15,000, cost 10,000
  ok(await owner('POST', '/expenses', { title: 'Diesel', category: 'fuel', amount: 1000 }))
  const daily = (await owner('GET', '/reports/daily')).data
  assert.deepEqual([daily.totalBuy, daily.totalSell, daily.expenses, daily.profit], [100000, 15000, 1000, 4000])
  assert.deepEqual([daily.buyCount, daily.sellCount], [1, 1])
  const monthly = (await owner('GET', '/reports/monthly')).data
  assert.equal(monthly.profit, 4000)
  assert.equal(monthly.dailyBreakdown.length, 1)
  assert.equal((await owner('GET', '/reports/profit-loss')).data.netProfit, 4000)
  const home = (await owner('GET', '/reports/dashboard')).data
  assert.equal(home.today.profit, 4000)
  assert.equal(home.weeklyTrend.length, 7)
  assert.equal(home.weeklyTrend[6].sell, 15000)
  assert.equal(home.totalPayables, 100000)
  assert.equal(home.totalReceivables, 15000)
  assert.equal(home.stock.totalPaddyKg, 900)
})

test('a bill just after midnight in Sri Lanka belongs to the new day', async () => {
  ok(await buy({ transactionDate: '2026-03-09T18:45:00.000Z' })) // 00:15 on the 10th
  assert.equal((await owner('GET', '/reports/daily?date=2026-03-10')).data.totalBuy, 100000)
  assert.equal((await owner('GET', '/reports/daily?date=2026-03-09')).data.totalBuy, 0)
  const day = (await owner('GET', '/transactions?startDate=2026-03-10&endDate=2026-03-10')).data
  assert.equal(day.transactions.length, 1)
})

test('changing stock by hand', async () => {
  const added = ok(await owner('POST', '/stock/add-stock', { type: 'paddy', variety: 'Keeri', quantity: 200, bags: 4, price_per_kg: 90 }), 200)
  const id = added.id
  assert.equal(added.totalWeightKg, 200)
  assert.equal(added.avgPurchasePrice, 90)
  const adjust = (body) => owner('POST', `/stock/${id}/adjust`, body)
  assert.equal((await adjust({ adjustmentType: 'subtract', weightKg: 201 })).status, 400)
  assert.equal((await adjust({ adjustmentType: 'add', weightKg: -5 })).status, 400)
  ok(await adjust({ adjustmentType: 'set', newWeightKg: 150, newBags: 3, reason: 'Counted', clientId: 'S1' }), 200)
  ok(await adjust({ adjustmentType: 'subtract', weightKg: 50, clientId: 'S2' }), 200)
  ok(await adjust({ adjustmentType: 'subtract', weightKg: 50, clientId: 'S2' }), 200)
  const item = await stockOf(id)
  assert.equal(item.totalWeightKg, 100)
  assert.equal(item.history.filter(h => h.type === 'adjustment').length, 3)
  assert.equal((await owner('DELETE', `/stock/${id}`)).status, 409)
  ok(await adjust({ adjustmentType: 'set', newWeightKg: 0, newBags: 0 }), 200)
  ok(await owner('DELETE', `/stock/${id}`), 200)
  assert.equal((await owner('GET', '/stock')).data.items.length, 0)
  // Buying the same kind again brings it back instead of clashing
  ok(await buy({ items: [{ name: 'Keeri', itemType: 'paddy', weightKg: 10, bags: 1, pricePerKg: 95 }] }))
  assert.equal((await owner('GET', '/stock')).data.items[0].totalWeightKg, 10)
})

test('low stock and search', async () => {
  ok(await owner('POST', '/stock', { type: 'paddy', variety: 'Low (red)', current_quantity: 5, minimum_stock: 100 }))
  ok(await owner('POST', '/stock', { type: 'paddy', variety: 'Plenty', current_quantity: 500, minimum_stock: 100 }))
  const low = (await owner('GET', '/stock/low-stock')).data.items
  assert.deepEqual(low.map(i => i.name), ['Low (red)'])
  assert.equal((await owner('GET', '/stock/search?q=' + encodeURIComponent('(red'))).data.items.length, 1)
  assert.equal((await owner('GET', '/reports/stock')).data.lowStockCount, 1)
})

test('customers: same phone in any form is the same person', async () => {
  const phone = nextPhone()
  ok(await owner('POST', '/customers', { name: 'Kamal', phone, city: 'Kandy', secondary_phone: '0711234567' }))
  const again = await owner('POST', '/customers', { name: 'Kamal 2', phone: `+94 ${phone.slice(1)}` })
  assert.equal(again.status, 409)
  const found = (await owner('GET', `/customers/check-phone/${encodeURIComponent('+94' + phone.slice(1))}`)).data
  assert.equal(found.exists, true)
  assert.equal(found.customer.city, 'Kandy')
})

test('expenses take only their own fields', async () => {
  const other = await makeCompany(api, `Other${n}`)
  const e = ok(await owner('POST', '/expenses', {
    title: 'Rent', category: 'rent', amount: 500, companyId: other.company._id, isActive: false
  })).expense
  assert.equal(String(e.companyId), String(mill.company._id))
  for (const amount of [0, -1, 'x', null]) {
    assert.equal((await owner('POST', '/expenses', { title: 'x', category: 'rent', amount })).status, 400)
  }
  ok(await owner('PUT', `/expenses/${e._id}`, { amount: 700, companyId: other.company._id }), 200)
  assert.equal((await owner('GET', '/expenses/summary')).data.totalExpenses, 700)
})

test('bills sent together are each checked', async () => {
  const good = { local_id: 'L1', type: 'buy', customer_id: farmer.id, items: [{ name: 'Samba', item_type: 'paddy', weight_kg: 10, bags: 1, price_per_kg: 100 }] }
  const r = ok(await owner('POST', '/transactions/sync', { transactions: [good, good, { ...good, local_id: 'L2', items: [] }] }), 200)
  assert.equal(r.synced.length, 2)
  assert.equal(r.errors.length, 1)
  assert.equal((await owner('GET', '/stock')).data.items[0].totalWeightKg, 10)
})
