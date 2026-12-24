/**
 * Starts the real API on a throwaway database.
 *
 * The database is always a new, empty mongod on this computer: the address is
 * set here and never read from .env, so tests cannot reach live data.
 * Needs mongod in PATH, or MONGOD_PATH=/path/to/mongod.
 */
const { spawn } = require('node:child_process')
const fs = require('node:fs')
const net = require('node:net')
const os = require('node:os')
const path = require('node:path')

const freePort = () => new Promise((resolve, reject) => {
  const server = net.createServer()
  server.on('error', reject)
  server.listen(0, '127.0.0.1', () => {
    const { port } = server.address()
    server.close(() => resolve(port))
  })
})

const start = async (apiPort = 0) => {
  const port = await freePort()
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'rice-test-'))
  const uri = `mongodb://127.0.0.1:${port}/ricetest?replicaSet=test&directConnection=true`

  Object.assign(process.env, {
    NODE_ENV: 'test',
    MONGODB_URI: uri,
    JWT_SECRET: 'only-for-tests-0123456789-0123456789',
    JWT_EXPIRE: '24h'
  })
  const mongoose = require('mongoose')

  const mongod = spawn(process.env.MONGOD_PATH || 'mongod', [
    '--dbpath', folder, '--port', String(port), '--bind_ip', '127.0.0.1',
    '--replSet', 'test', '--wiredTigerCacheSizeGB', '0.25', '--quiet'
  ], { stdio: 'ignore' })
  const failed = new Promise((resolve, reject) => {
    mongod.once('error', reject)
    mongod.once('exit', code => reject(new Error(`mongod stopped with code ${code}`)))
  })
  failed.catch(() => {})

  const connect = async () => {
    const admin = await mongoose.createConnection(
      `mongodb://127.0.0.1:${port}/admin?directConnection=true`, { serverSelectionTimeoutMS: 30000 }
    ).asPromise()
    await admin.db.command({
      replSetInitiate: { _id: 'test', members: [{ _id: 0, host: `127.0.0.1:${port}` }] }
    })
    for (;;) {
      if ((await admin.db.command({ hello: 1 })).isWritablePrimary) break
      await new Promise(resolve => setTimeout(resolve, 100))
    }
    await admin.close()
    await mongoose.connect(uri)
  }
  await Promise.race([connect(), failed])

  const app = require('../src/app')
  await Promise.all(Object.values(mongoose.models).map(model => model.init()))
  const server = await new Promise(resolve => {
    const listening = app.listen(apiPort, '127.0.0.1', () => resolve(listening))
  })
  const base = `http://127.0.0.1:${server.address().port}/api`

  /** call('POST', '/stock', body, token) gives { status, data, message, body } */
  const call = async (method, url, body, token) => {
    const response = await fetch(base + url, {
      method,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      },
      body: body === undefined ? undefined : JSON.stringify(body)
    })
    const json = await response.json()
    return { status: response.status, data: json.data, message: json.message, body: json }
  }

  const stop = async () => {
    server.closeAllConnections()
    await new Promise(resolve => server.close(resolve))
    await mongoose.disconnect()
    mongod.removeAllListeners('exit')
    const gone = new Promise(resolve => mongod.once('exit', resolve))
    mongod.kill()
    await gone
    fs.rmSync(folder, { recursive: true, force: true })
  }

  return { url: base, call, stop, mongoose, model: (name) => mongoose.model(name) }
}

let phones = 0
const nextPhone = () => `077${String(1000000 + ++phones)}`

/** A company with an owner and one user of every other role, all logged in. */
const makeCompany = async (api, name) => {
  const Company = api.model('Company')
  const User = api.model('User')
  const company = await new Company({
    name, ownerName: `${name} Owner`, email: `${name.toLowerCase()}@mill.lk`, phone: nextPhone(), district: 'Polonnaruwa',
    address: 'Main Street', status: 'active', isActive: true
  }).save()
  const people = {}
  for (const role of ['company', 'manager', 'operator', 'viewer']) {
    const user = await new User({
      name: `${name} ${role}`,
      email: `${role}@${name.toLowerCase()}.lk`,
      phone: nextPhone(),
      password: 'Password123',
      role,
      companyId: company._id,
      isActive: true
    }).save()
    people[role] = { user, token: user.generateAuthToken() }
  }
  const as = (role) => (method, url, body) => api.call(method, url, body, people[role].token)
  return { company, people, as, owner: as('company') }
}

const makeAdmin = async (api) => {
  const User = api.model('User')
  const user = await new User({
    name: 'Root', email: 'root@admin.lk', password: 'Password123', role: 'admin', companyId: null, isActive: true
  }).save()
  const token = user.generateAuthToken()
  return { user, token, call: (method, url, body) => api.call(method, url, body, token) }
}

module.exports = { start, makeCompany, makeAdmin, nextPhone }
