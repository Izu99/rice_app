const mongoose = require('mongoose')

const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms))

/** Connect, trying again a few times with a growing pause. */
const connectDB = async ({ maxRetries = 5, initialDelayMs = 2000 } = {}) => {
  const uri = process.env.MONGODB_URI
  if (!uri) throw new Error('MONGODB_URI is not set')

  mongoose.connection.on('error', (err) => console.error('MongoDB error:', err.message))
  mongoose.connection.on('disconnected', () => console.log('MongoDB disconnected'))

  for (let attempt = 1; ; attempt++) {
    try {
      const conn = await mongoose.connect(uri, {
        maxPoolSize: 10,
        minPoolSize: 1,
        maxIdleTimeMS: 60000,
        serverSelectionTimeoutMS: 8000,
        socketTimeoutMS: 45000
      })
      console.log(`MongoDB connected: ${conn.connection.host}`)
      return conn
    } catch (error) {
      console.error(`Database connection attempt ${attempt} failed: ${error.message}`)
      if (attempt >= maxRetries) throw error
      await wait(initialDelayMs * 2 ** (attempt - 1))
    }
  }
}

module.exports = { connectDB }
