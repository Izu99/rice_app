require('dotenv').config()

const mongoose = require('mongoose')

const missing = ['NODE_ENV', 'PORT', 'MONGODB_URI', 'JWT_SECRET'].filter(name => !process.env[name])
if (missing.length > 0) {
  console.error('Missing settings in .env:', missing.join(', '))
  process.exit(1)
}
if (process.env.JWT_SECRET.length < 32) {
  console.warn('WARNING: JWT_SECRET should be at least 32 characters')
}

const app = require('./app')
const { connectDB } = require('./config/database')

const start = async () => {
  await connectDB()
  // This computer only: on the live server nginx is the sole client. To reach
  // a development server from a phone on the same Wi-Fi, set HOST=0.0.0.0.
  const host = process.env.HOST || '127.0.0.1'
  const server = app.listen(process.env.PORT, host, () => {
    console.log(`Rice Mill API running in ${process.env.NODE_ENV} mode on ${host}:${process.env.PORT}`)
  })
  server.on('error', (error) => {
    console.error('Server could not start:', error.message)
    process.exit(1)
  })

  const stop = (code) => {
    // Let running requests finish, but not for ever.
    setTimeout(() => process.exit(code), 10000).unref()
    server.close(async () => {
      await mongoose.connection.close().catch(() => {})
      process.exit(code)
    })
  }
  process.on('SIGTERM', () => stop(0))
  process.on('SIGINT', () => stop(0))

  // A forgotten promise is logged and the mills keep working. After an uncaught
  // exception the state is unknown, so finish and let pm2 start a clean one.
  process.on('unhandledRejection', (reason) => console.error('Unhandled rejection:', reason))
  process.on('uncaughtException', (error) => {
    console.error('Uncaught exception:', error)
    stop(1)
  })
}

start().catch((error) => {
  console.error('Server could not start:', error.message)
  process.exit(1)
})
