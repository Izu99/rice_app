const MillingRecord = require('../models/MillingRecord')
const StockItem = require('../models/StockItem')
const stock = require('./stockService')
const unitOfWork = require('./unitOfWork')
const { AppError, isObjectId, num, positive, wholeNumber, text, kilos } = require('../utils/validate')
const { parseDate, addDays } = require('../utils/dates')

const BROKEN_RICE = 'Broken Rice'

const readOutput = (body, inputPaddyKg, defaultName) => {
  const riceKg = kilos(positive(body.outputRiceKg, 'Rice weight'))
  const brokenKg = kilos(num(body.brokenRiceKg, 'Broken rice weight', { fallback: 0 }))
  const huskKg = kilos(num(body.huskKg, 'Husk weight', { fallback: 0 }))
  const wastageKg = kilos(inputPaddyKg - riceKg - brokenKg - huskKg)
  if (wastageKg < 0) {
    throw new AppError(`Rice, broken rice and husk together are ${kilos(riceKg + brokenKg + huskKg)} kg, ` +
      `more than the ${inputPaddyKg} kg of paddy that went in`)
  }
  return {
    riceKg,
    brokenKg,
    huskKg,
    wastageKg,
    riceBags: wholeNumber(body.outputRiceBags, 'Rice bags'),
    riceName: text(body.outputRiceName, 'Rice name', { max: 100 }) || defaultName,
    expectedPercent: num(body.millingPercentage, 'Milling percentage', { fallback: null, max: 100 }) ?? undefined
  }
}

/**
 * Put the rice in stock. The paddy's cost is shared by weight between the rice
 * and the broken rice, so a later sale knows its real cost.
 */
const finish = async (record, out, session) => {
  const costPerKg = (record.paddyCostPerKg || 0) * record.inputPaddyKg / (out.riceKg + out.brokenKg)
  const add = (name, weightKg, bags) => stock.putInByName({
    name, itemType: 'rice', companyId: record.companyId, weightKg, bags, costPerKg, batch: record.batchNumber
  }, session)

  const rice = await add(out.riceName, out.riceKg, out.riceBags)
  if (out.brokenKg > 0) record.brokenRiceItemId = (await add(BROKEN_RICE, out.brokenKg, 0))._id

  Object.assign(record, {
    outputRiceName: rice.name,
    outputRiceKg: out.riceKg,
    outputRiceBags: out.riceBags,
    brokenRiceKg: out.brokenKg,
    huskKg: out.huskKg,
    wastageKg: out.wastageKg,
    millingPercentage: out.expectedPercent,
    riceItemId: rice._id,
    status: 'completed'
  })
  return rice
}

const start = async (body, { companyId, userId }) => {
  if (!isObjectId(body.paddyItemId)) throw new AppError('Choose the paddy to mill')
  const status = body.status || 'completed'
  if (!['in_progress', 'completed'].includes(status)) throw new AppError('Unknown milling status')
  const inputPaddyKg = kilos(positive(body.inputPaddyKg, 'Paddy weight'))
  const inputPaddyBags = wholeNumber(body.inputPaddyBags, 'Paddy bags')
  const millingDate = parseDate(body.millingDate, 'Milling date') || new Date()
  if (millingDate > addDays(new Date(), 1)) throw new AppError('The date cannot be in the future')
  const notes = text(body.notes, 'Notes', { max: 500 })
  const ref = text(body.clientId, 'Id', { max: 100 })
  const clientId = ref && `${companyId}:${ref}`
  const findRepeat = (session = null) => ref
    ? MillingRecord.findOne({ companyId, clientId: { $in: [clientId, ref] } }).session(session)
    : null

  try {
    return await unitOfWork(async (session) => {
      const repeat = await findRepeat(session)
      if (repeat) return { record: repeat, repeated: true }

      const paddy = await StockItem.findOne({ _id: body.paddyItemId, itemType: 'paddy', companyId }).session(session)
      if (!paddy) throw new AppError('Paddy item not found', 404)
      const paddyCostPerKg = stock.costOf(paddy)
      const previousKg = paddy.totalWeightKg
      await stock.takeOut(paddy, { weightKg: inputPaddyKg, bags: inputPaddyBags }, session)

      const record = new MillingRecord({
        batchNumber: MillingRecord.generateBatchNumber(millingDate),
        paddyItemId: paddy._id,
        paddyItemName: paddy.name,
        paddyCostPerKg,
        inputPaddyKg,
        inputPaddyBags,
        companyId,
        milledBy: userId,
        notes,
        millingDate,
        clientId,
        status
      })
      const rice = status === 'completed'
        ? await finish(record, readOutput(body, inputPaddyKg, `Rice - ${paddy.name}`), session)
        : null
      await record.save({ session })
      return { record, paddy, previousKg, rice, repeated: false }
    })
  } catch (error) {
    if (error.code === 11000 && error.keyPattern?.clientId) {
      const first = await findRepeat()
      if (first) return { record: first, repeated: true }
    }
    throw error
  }
}

const complete = (id, body, { companyFilter }) => unitOfWork(async (session) => {
  const record = await MillingRecord.findOne({ _id: id, ...companyFilter }).session(session)
  if (!record) throw new AppError('Milling record not found', 404)
  if (record.status === 'completed') throw new AppError('This milling batch is already completed')
  const rice = await finish(record, readOutput(body, record.inputPaddyKg, `Rice - ${record.paddyItemName}`), session)
  await record.save({ session })
  return { record, rice }
})

module.exports = { start, complete }
