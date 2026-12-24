const { test, before, after } = require('node:test')
const assert = require('node:assert/strict')
const jwt = require('jsonwebtoken')
const { start, makeCompany, makeAdmin, nextPhone } = require('./helper')

let api, a, b, admin

before(async () => {
  api = await start()
  a = await makeCompany(api, 'Alpha')
  b = await makeCompany(api, 'Beta')
  admin = await makeAdmin(api)
})
after(() => api?.stop())

const login = (body) => api.call('POST', '/auth/login', body)
const PASSWORD = 'Password123'

test('a stranger gets nothing without logging in', async () => {
  for (const url of ['/customers', '/stock', '/transactions', '/reports/dashboard', '/expenses', '/milling',
    '/companies/profile', '/admin/companies', '/auth/me', '/store/listings', '/paddy-rice-price/districts/list']) {
    assert.equal((await api.call('GET', url)).status, 401, url)
  }
})

test('the old open doors are gone', async () => {
  const body = { email: 'x@x.lk', password: 'Password123', name: 'X' }
  for (const url of ['/auth/create-admin', '/setup/create-admin', '/setup', '/setup/admin', '/auth/forgot-password', '/auth/reset-password']) {
    assert.equal((await api.call('POST', url, body)).status, 404, url)
  }
  assert.equal(await api.model('User').countDocuments({ role: 'admin' }), 1)
})

test('login by email and by phone in any form', async () => {
  const { user } = a.people.company
  assert.equal((await login({ email: user.email.toUpperCase(), password: PASSWORD })).status, 200)
  assert.equal((await login({ phone: user.phone, password: PASSWORD })).status, 200)
  const r = await login({ phone: '+94' + user.phone.replace(/^(0|\+?94)/, ''), password: PASSWORD })
  assert.equal(r.status, 200)
  assert.equal(r.data.user.role, 'company')
  assert.ok(!JSON.stringify(r.body).includes('$2'), 'no password hash in the answer')
})

test('tricks in the login fields do not log in', async () => {
  const { email } = a.people.company.user
  for (const body of [
    { email, password: 'wrong' }, { email, password: { $ne: null } }, { email: { $ne: null }, password: PASSWORD },
    { email: ['x'], password: PASSWORD }, { email }, {}, { phone: { $gt: '' }, password: PASSWORD }
  ]) {
    const r = await login(body)
    assert.ok([400, 401].includes(r.status), JSON.stringify(body) + r.status)
  }
})

test('password guessing is stopped', async () => {
  const { email } = b.people.viewer.user
  const answers = []
  for (let i = 0; i < 12; i++) answers.push((await login({ email, password: 'guess' + i })).status)
  assert.ok(answers.includes(429), answers.join())
})

test('a made-up or unsigned token is refused', async () => {
  const id = String(admin.user._id)
  const none = jwt.sign({ id }, '', { algorithm: 'none' })
  const other = jwt.sign({ id }, 'another secret')
  const old = jwt.sign({ id }, process.env.JWT_SECRET, { expiresIn: -10 })
  for (const token of [none, other, old, 'abc']) {
    assert.equal((await api.call('GET', '/admin/companies', undefined, token)).status, 401)
  }
})

test('one mill cannot see or change another mill', async () => {
  const phone = nextPhone()
  const customer = (await a.owner('POST', '/customers', { name: 'Secret', phone })).data.customer
  const bill = (await a.owner('POST', '/transactions', {
    type: 'buy', customerId: customer.id, items: [{ name: 'Samba', itemType: 'paddy', weightKg: 100, bags: 2, pricePerKg: 100 }]
  })).data.transaction
  const stockId = bill.items[0].stockItemId
  const expense = (await a.owner('POST', '/expenses', { title: 'Rent', category: 'rent', amount: 10 })).data.expense
  const milling = (await a.owner('POST', '/milling', { paddyItemId: stockId, inputPaddyKg: 10, status: 'in_progress' })).data.millingRecord
  const listing = (await a.owner('POST', '/store/listings', {
    category: 'rice', variety: 'Samba', district: 'Kandy', contactPhone: '0771234567'
  })).data
  const price = (await a.owner('POST', '/paddy-rice-price', { price: 100 })).data

  const tries = [
    ['GET', `/customers/${customer.id}`], ['PUT', `/customers/${customer.id}`, { name: 'X' }], ['DELETE', `/customers/${customer.id}`],
    ['GET', `/customers/${customer.id}/transactions`], ['GET', `/reports/customer/${customer.id}`],
    ['GET', `/transactions/${bill._id}`], ['GET', `/transactions/${bill._id}/receipt`], ['PUT', `/transactions/${bill._id}`, { notes: 'x' }],
    ['POST', `/transactions/${bill._id}/payment`, { amount: 1 }], ['POST', `/transactions/${bill._id}/cancel`, {}],
    ['GET', `/stock/${stockId}`], ['PUT', `/stock/${stockId}`, { name: 'x' }], ['DELETE', `/stock/${stockId}`],
    ['POST', `/stock/${stockId}/adjust`, { adjustmentType: 'set', newWeightKg: 0 }],
    ['POST', '/stock/add-stock', { item_id: stockId, quantity: 1 }],
    ['PUT', `/expenses/${expense._id}`, { amount: 1 }], ['DELETE', `/expenses/${expense._id}`],
    ['GET', `/milling/${milling._id}`], ['PUT', `/milling/${milling._id}/complete`, { outputRiceKg: 1 }],
    ['POST', '/milling', { paddyItemId: stockId, inputPaddyKg: 1, outputRiceKg: 1 }],
    ['PUT', `/store/listings/${listing.id}`, { variety: 'x' }], ['DELETE', `/store/listings/${listing.id}`],
    ['PUT', `/paddy-rice-price/${price.id}`, { price: 1 }], ['DELETE', `/paddy-rice-price/${price.id}`]
  ]
  for (const [method, url, body] of tries) {
    assert.equal((await b.owner(method, url, body)).status, 404, `${method} ${url}`)
  }
  // Selling A's stock, or billing A's customer, from B
  const mine = (await b.owner('POST', '/customers', { name: 'Mine', phone })).data.customer
  const sale = (customerId) => b.owner('POST', '/transactions', {
    type: 'sell', customerId, items: [{ stockItemId: stockId, weightKg: 1, pricePerKg: 1 }]
  })
  assert.equal((await sale(mine.id)).status, 404)
  assert.equal((await sale(customer.id)).status, 404)
  // Asking for another company by name does not help either
  for (const url of ['/customers', '/transactions', '/stock', '/expenses', '/milling']) {
    const r = await b.owner('GET', `${url}?companyId=${a.company._id}`)
    assert.ok(!JSON.stringify(r.data).includes(String(a.company._id)), url)
  }
  assert.equal((await a.owner('GET', `/stock/${stockId}`)).data.totalWeightKg, 90)
})

test('each role can do its own work and no more', async () => {
  const phone = nextPhone()
  const expected = [
    // [method, url, body, viewer, operator, manager, owner]; true = allowed
    ['GET', '/customers', undefined, true, true, true, true],
    ['GET', '/reports/dashboard', undefined, true, true, true, true],
    ['POST', '/expenses', { title: 'x', category: 'rent', amount: 1 }, false, true, true, true],
    ['POST', '/customers', { name: 'x', phone }, false, true, true, true],
    ['POST', '/stock/add-stock', { type: 'rice', variety: 'R', quantity: 1 }, false, false, true, true],
    ['PUT', '/companies/profile', { address: 'x' }, false, false, false, true],
    ['GET', '/companies/users', undefined, false, false, false, true],
    ['GET', '/admin/companies', undefined, false, false, false, false]
  ]
  for (const [method, url, body, ...allowed] of expected) {
    for (const [i, role] of ['viewer', 'operator', 'manager', 'company'].entries()) {
      const { status } = await b.as(role)(method, url, body)
      assert.equal(status !== 403, allowed[i], `${role} ${method} ${url} gave ${status}`)
    }
  }
})

test('an operator cannot cancel a bill, by either way in', async () => {
  const c = (await b.owner('POST', '/customers', { name: 'Farmer', phone: nextPhone() })).data.customer
  const op = b.as('operator')
  const bill = (await op('POST', '/transactions', {
    type: 'buy', customerId: c.id, items: [{ name: 'Nadu', itemType: 'paddy', weightKg: 10, pricePerKg: 10 }]
  })).data.transaction
  assert.equal((await op('POST', `/transactions/${bill._id}/cancel`, {})).status, 403)
  assert.equal((await op('PUT', `/transactions/${bill._id}`, { status: 'cancelled' })).status, 403)
  assert.equal((await b.as('manager')('PUT', `/transactions/${bill._id}`, { status: 'cancelled' })).status, 200)
})

test('staff accounts: only the owner, only own staff, never an owner role', async () => {
  const c = await makeCompany(api, 'Staffed')
  await api.model('Company').updateOne({ _id: c.company._id }, { $set: { maxUsers: 5 } })
  const phone = nextPhone()
  const body = { name: 'Nimal', phone, role: 'operator', password: PASSWORD }
  const add = (extra) => c.owner('POST', '/companies/users', { ...body, ...extra })
  for (const role of ['viewer', 'operator', 'manager']) {
    assert.equal((await c.as(role)('POST', '/companies/users', body)).status, 403, role)
  }
  for (const role of ['company', 'admin', 'customer', undefined, { $ne: 1 }]) {
    assert.equal((await add({ role })).status, 400, String(role))
  }
  assert.equal((await add({ password: 'short' })).status, 400)
  const made = await add({ companyId: String(a.company._id) })
  assert.equal(made.status, 201, made.message)
  const { id } = made.data.user
  const change = (extra) => c.owner('PUT', `/companies/users/${id}`, extra)
  assert.ok(!JSON.stringify(made.body).includes('$2'), 'no password hash in the answer')
  assert.equal(String((await api.model('User').findById(id)).companyId), String(c.company._id))
  assert.equal((await add({ phone: '+94' + phone.slice(1) })).status, 409, 'same phone')
  assert.equal((await add({ phone: nextPhone() })).status, 409, 'company is full')

  // Works at once, with that role only
  const { token } = (await login({ phone, password: PASSWORD })).data
  assert.equal((await api.call('GET', '/customers', undefined, token)).status, 200)
  assert.equal((await api.call('GET', '/companies/users', undefined, token)).status, 403)

  // Another mill, or an owner account, cannot be changed
  assert.equal((await b.owner('PUT', `/companies/users/${id}`, { isActive: false })).status, 404)
  assert.equal((await b.owner('PUT', '/companies/users/abc', { isActive: false })).status, 400)
  const ownerId = c.people.company.user._id
  assert.equal((await c.owner('PUT', `/companies/users/${ownerId}`, { isActive: false })).status, 403)

  // Turned off: out at once, and back only when turned on
  assert.equal((await change({ isActive: false })).status, 200)
  assert.equal((await api.call('GET', '/customers', undefined, token)).status, 401)
  assert.equal((await login({ phone, password: PASSWORD })).status, 403)
  const back = await change({ isActive: true, role: 'manager', password: 'NewPass123' })
  assert.equal(back.data.user.role, 'manager')
  assert.equal((await login({ phone, password: 'NewPass123' })).status, 200)
})

test('nobody can raise their own role or move company', async () => {
  const op = a.as('operator')
  await op('PUT', '/auth/me', { name: 'Op', role: 'admin', companyId: String(b.company._id), isActive: true })
  const me = (await op('GET', '/auth/me')).data.user
  assert.equal(me.role, 'operator')
  assert.equal(String(me.companyId), String(a.company._id))
  await a.owner('PUT', '/companies/profile', { address: 'New', status: 'active', maxUsers: 999, subscription: { plan: 'enterprise' } })
  const company = await api.model('Company').findById(a.company._id)
  assert.equal(company.address, 'New')
  assert.notEqual(company.maxUsers, 999)
})

test('a new company waits for approval, then works; suspending stops it at once', async () => {
  const phone = nextPhone()
  const body = { name: 'Gamma', ownerName: 'Gee', phone, password: PASSWORD, district: 'Ampara', status: 'active', role: 'admin' }
  assert.equal((await api.call('POST', '/auth/register-company', { ...body, password: 'short' })).status, 400)
  const made = await api.call('POST', '/auth/register-company', body)
  assert.equal(made.status, 201, made.message)
  assert.equal(made.data.status, 'pending')
  assert.equal((await api.call('POST', '/auth/register-company', body)).status, 409)
  assert.equal((await login({ phone, password: PASSWORD })).status, 403)

  const setStatus = (status) => admin.call('PATCH', `/admin/companies/${made.data.id}/status`, { status })
  assert.equal((await setStatus('active')).status, 200)
  const { token } = (await login({ phone, password: PASSWORD })).data
  assert.equal((await api.call('GET', '/customers', undefined, token)).status, 200)
  assert.equal((await setStatus('suspended')).status, 200)
  assert.equal((await api.call('GET', '/customers', undefined, token)).status, 401)
})

test('changing the password ends the other logins, and this one goes on', async () => {
  const c = await makeCompany(api, 'Delta')
  const old = c.people.company.token
  await new Promise(resolve => setTimeout(resolve, 2100)) // tokens count in whole seconds
  const change = (body) => api.call('POST', '/auth/change-password', body, old)
  assert.equal((await change({ currentPassword: 'nope', newPassword: 'Another123' })).status, 400)
  const r = await change({ current_password: PASSWORD, new_password: 'Another123' })
  assert.equal(r.status, 200, r.message)
  assert.equal((await api.call('GET', '/auth/me', undefined, r.data.token)).status, 200)
  assert.equal((await api.call('GET', '/auth/me', undefined, old)).status, 401)
  const { email } = c.people.company.user
  assert.equal((await login({ email, password: PASSWORD })).status, 401)
  assert.equal((await login({ email, password: 'Another123' })).status, 200)
})

test('super admin: sees all, must name a company to write, cannot erase records', async () => {
  assert.equal((await admin.call('GET', '/admin/dashboard')).status, 200)
  assert.equal((await admin.call('GET', '/customers')).status, 200)
  assert.equal((await admin.call('GET', '/reports/dashboard')).status, 200)
  const expense = { title: 'x', category: 'rent', amount: 1 }
  assert.equal((await admin.call('POST', '/expenses', expense)).status, 400)
  assert.equal((await admin.call('POST', `/expenses?companyId=${a.company._id}`, expense)).status, 201)
  assert.equal((await admin.call('DELETE', `/admin/companies/${a.company._id}`)).status, 409)

  const body = { name: 'Empty', ownerName: 'E', phone: nextPhone(), ownerPassword: PASSWORD, district: 'Galle' }
  const made = await admin.call('POST', '/admin/companies', body)
  assert.equal(made.status, 201, made.message)
  assert.ok(!JSON.stringify(made.body).includes(PASSWORD))
  assert.equal((await admin.call('POST', `/admin/companies/${made.data.company.id}/reset-password`, { newPassword: 'Fresh12345' })).status, 200)
  assert.equal((await login({ phone: body.phone, password: 'Fresh12345' })).status, 200)
  assert.equal((await admin.call('DELETE', `/admin/companies/${made.data.company.id}`)).status, 200)
})

test('odd input gives a clear answer, never a crash', async () => {
  const urls = [
    '/customers?search=((((', '/customers?limit=-5&page=-1', '/customers?limit=99999999', '/stock?search=[', '/stock?type=x',
    '/transactions?startDate=garbage', '/transactions?search[$ne]=1', '/transactions?sortBy=password', '/transactions/abc',
    '/stock/abc', '/milling/abc', '/expenses?startDate=2026-13-45', '/reports/monthly?month=13', '/reports/daily?date=x',
    '/customers/%24where', '/transactions?type=buy&type=sell', '/nothing/here'
  ]
  for (const url of urls) {
    const r = await a.owner('GET', url)
    assert.ok(r.status < 500, `${url} gave ${r.status}`)
    assert.equal(typeof r.message, 'string')
  }
  for (const body of [[], 'text', null, 5, { items: 'x' }, { items: [null] }]) {
    const r = await a.owner('POST', '/transactions', body)
    assert.equal(r.status, 400, JSON.stringify(body))
  }
  const big = await a.owner('POST', '/expenses', { title: 'x'.repeat(2_000_000) })
  assert.equal(big.status, 413)
})

test('prices and shop listings do not leak email addresses', async () => {
  const all = [
    await b.owner('GET', '/paddy-rice-price/district/Polonnaruwa'),
    await b.owner('GET', '/store/listings')
  ]
  for (const r of all) {
    assert.equal(r.status, 200)
    assert.ok(!/@/.test(JSON.stringify(r.data)))
  }
  assert.ok(all[0].data.prices.length > 0)
  assert.equal(all[0].data.prices[0].company.name, 'Alpha')
})

test('health says ok only with a database', async () => {
  assert.equal((await api.call('GET', '/health')).status, 200)
})

test('the home, privacy and terms pages open without logging in', async () => {
  const root = api.url.replace(/\/api$/, '')
  for (const [path, words] of [['/', 'management app for rice mills'], ['/privacy', 'What we collect'], ['/terms', 'keeping your account']]) {
    const r = await fetch(root + path)
    assert.equal(r.status, 200, path)
    assert.match(r.headers.get('content-type'), /text\/html/)
    assert.ok((await r.text()).includes(words), path)
  }
})
