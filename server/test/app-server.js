/**
 * The real API on a throwaway database with two filled mills and an admin,
 * for the app's own tests (client/test/e2e). Runs until stdin closes.
 *   node test/app-server.js 5055
 */
const { start, makeCompany, makeAdmin, nextPhone } = require('./helper')

const main = async () => {
  const api = await start(Number(process.argv[2]) || 5055)
  await makeAdmin(api)
  const flow = await makeCompany(api, 'Flow')
  const show = await makeCompany(api, 'Show')
  const need = async (request) => {
    const r = await request
    if (r.status >= 300) throw new Error(`${r.status} ${r.message}`)
    return r.data
  }
  const person = (mill, name, type) => need(mill.owner('POST', '/customers', {
    name, phone: nextPhone(), customer_type: type, address: 'No. 12/3, Polgasowita Road, Polonnaruwa'
  })).then(d => d.customer)

  await person(flow, 'Farmer', 'seller')
  await person(flow, 'Shop', 'buyer')
  await Promise.all([...Array(60).keys()].map(i => person(flow, `Extra ${i}`, 'seller')))

  const farmer = await person(show, 'Wijesinghe Mudiyanselage Karunarathna Bandara', 'seller')
  const shop = await person(show, 'New Sri Lanka Rice Stores and Distributors (Pvt) Ltd', 'buyer')
  for (let i = 1; i <= 12; i++) await person(show, `ගොවි මහතා ${i}`, i % 2 ? 'seller' : 'both')
  const bought = await need(show.owner('POST', '/transactions', {
    type: 'buy',
    customerId: farmer.id,
    paidAmount: 500000,
    items: ['Samba', 'Nadu', 'Keeri Samba'].map(name => (
      { name, itemType: 'paddy', weightKg: 12345.5, bags: 250, pricePerKg: 128.5 }))
  }))
  await need(show.owner('POST', '/milling', {
    paddyItemId: bought.transaction.items[0].stockItemId,
    inputPaddyKg: 8000,
    inputPaddyBags: 160,
    outputRiceKg: 5000,
    outputRiceBags: 100,
    brokenRiceKg: 300,
    status: 'completed'
  }))
  const { items } = await need(show.owner('GET', '/stock?limit=100'))
  const rice = items.find(i => i.itemType === 'rice' && i.totalWeightKg === 5000)
  for (let i = 0; i < 6; i++) {
    await need(show.owner('POST', '/transactions', {
      type: 'sell',
      customerId: shop.id,
      paidAmount: 0,
      items: [{ stockItemId: rice._id || rice.id, weightKg: 400, bags: 8, pricePerKg: 230 }]
    }))
  }
  await need(show.owner('POST', '/expenses', {
    title: 'Electricity bill for the month', category: 'other', amount: 184500.75
  }))

  console.log('READY')
  process.stdin.resume()
  process.stdin.on('end', () => api.stop().then(() => process.exit(0)))
}

main().catch(error => {
  console.error(error)
  process.exit(1)
})
