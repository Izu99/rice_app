const mongoose = require('mongoose')

/**
 * Run work so that everything in it is saved, or nothing. When two phones
 * touch the same stock at once MongoDB refuses one of them and the work is run
 * again from the start, so read every document inside fn.
 */
const unitOfWork = async (fn, retry = true) => {
  const session = await mongoose.startSession()
  try {
    let result
    await session.withTransaction(async () => { result = await fn(session) })
    return result
  } catch (error) {
    // Two bills made the same new stock item together: it exists now, so go again.
    if (retry && error.code === 11000 && error.keyPattern?.name) return unitOfWork(fn, false)
    throw error
  } finally {
    await session.endSession()
  }
}

module.exports = unitOfWork
