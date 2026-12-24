const express = require('express')
const cors = require('cors')
const helmet = require('helmet')
const compression = require('compression')
const mongoSanitize = require('express-mongo-sanitize')

const routes = require('./routes')
const publicPages = require('./routes/publicPages')
const errorHandler = require('./middleware/errorHandler')

const app = express()

// The live server sits behind Cloudflare and then nginx. Trusting both gives
// the visitor's own address, so users don't share one login limit.
const defaultHops = process.env.NODE_ENV === 'production' ? 2 : 0
app.set('trust proxy', Number(process.env.TRUST_PROXY_HOPS ?? defaultHops))

app.disable('x-powered-by')
app.use(helmet())
app.use(compression())

// The phone app is not a browser and needs no CORS. A website is allowed only
// when it is named in FRONTEND_URL (comma separated).
const allowedOrigins = (process.env.FRONTEND_URL || '').split(',').map(s => s.trim()).filter(Boolean)
app.use(cors({
  origin: process.env.NODE_ENV === 'production' ? allowedOrigins : true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With']
}))

app.use(express.json({ limit: '1mb' }))
app.use(express.urlencoded({ extended: true, limit: '1mb' }))

// These must run after the body is parsed, or they have nothing to clean.
app.use(mongoSanitize())
app.use((req, res, next) => {
  // Query values are plain text everywhere in this API: drop objects, and take
  // the last value when one is repeated.
  for (const key of Object.keys(req.query)) {
    const value = req.query[key]
    const last = Array.isArray(value) ? value[value.length - 1] : value
    if (typeof last === 'string') req.query[key] = last
    else delete req.query[key]
  }
  if (req.body === null || typeof req.body !== 'object' || Array.isArray(req.body)) req.body = {}
  next()
})

app.use(publicPages)
app.use('/api', routes)
app.use(errorHandler)

module.exports = app
