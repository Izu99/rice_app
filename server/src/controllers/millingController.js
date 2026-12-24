const MillingRecord = require('../models/MillingRecord')
const service = require('../services/millingService')
const { action, successResponse } = require('../utils/responseHandler')
const { AppError, paging, sorting } = require('../utils/validate')
const { rangeFrom, TIMEZONE } = require('../utils/dates')

const who = (req) => ({ companyId: req.companyId, companyFilter: req.companyFilter, userId: req.user.id })
const riceView = (rice, record) => rice && {
  itemId: rice._id, itemName: rice.name, addedKg: record.outputRiceKg, totalKg: rice.totalWeightKg
}

const buildQuery = (req) => {
  const query = { ...req.companyFilter }
  if (['in_progress', 'completed'].includes(req.query.status)) query.status = req.query.status
  const range = rangeFrom(req.query)
  if (range) query.millingDate = range
  return query
}

/** GET /api/milling */
exports.getMillingRecords = action('Error loading milling records', async (req, res) => {
  const query = buildQuery(req)
  const { page, limit, skip } = paging(req.query, 50)
  const [records, stats, total] = await Promise.all([
    MillingRecord.find(query)
      .populate('milledBy', 'name')
      .sort(sorting(req.query, ['millingDate', 'createdAt'], 'millingDate')).skip(skip).limit(limit),
    MillingRecord.aggregate([
      { $match: query },
      {
        $group: {
          _id: null,
          totalBatches: { $sum: 1 },
          totalPaddyProcessed: { $sum: '$inputPaddyKg' },
          totalRiceProduced: { $sum: '$outputRiceKg' },
          avgEfficiency: { $avg: '$actualPercentage' }
        }
      }
    ]),
    MillingRecord.countDocuments(query)
  ])
  return successResponse(res, 'Milling records retrieved successfully', {
    records: records.map(record => ({ id: record._id, ...record.toObject(), summary: record.getSummary() })),
    summary: stats[0] || { totalBatches: 0, totalPaddyProcessed: 0, totalRiceProduced: 0, avgEfficiency: 0 },
    pagination: { total, page, limit, pages: Math.ceil(total / limit) }
  })
})

/** GET /api/milling/:id */
exports.getMillingRecordById = action('Error loading milling record', async (req, res) => {
  const record = await MillingRecord.findOne({ _id: req.params.id, ...req.companyFilter }).populate('milledBy', 'name')
  if (!record) throw new AppError('Milling record not found', 404)
  return successResponse(res, 'Milling record retrieved successfully', {
    record, summary: record.getSummary(), recoveryDetails: record.getRecoveryDetails()
  })
})

/** POST /api/milling: start a batch, or mill in one step */
exports.createMillingRecord = action('Error saving milling', async (req, res) => {
  const { record, paddy, previousKg, rice, repeated } = await service.start(req.body, who(req))
  return successResponse(res, repeated ? 'Milling already saved' : 'Milling saved', {
    millingRecord: record,
    paddyDeducted: paddy && {
      itemId: paddy._id,
      itemName: paddy.name,
      previousKg,
      deductedKg: record.inputPaddyKg,
      newKg: paddy.totalWeightKg
    },
    riceAdded: riceView(rice, record),
    summary: record.getSummary()
  }, repeated ? 200 : 201)
})

/** PUT /api/milling/:id/complete */
exports.completeMillingRecord = action('Error completing milling', async (req, res) => {
  const { record, rice } = await service.complete(req.params.id, req.body, who(req))
  return successResponse(res, 'Milling completed', { millingRecord: record, riceAdded: riceView(rice, record) })
})

/** GET /api/milling/statistics: finished batches only */
exports.getMillingStatistics = action('Error loading milling statistics', async (req, res) => {
  const match = { ...buildQuery(req), status: 'completed' }
  const [overall, monthlyData, topBatches] = await Promise.all([
    MillingRecord.aggregate([
      { $match: match },
      {
        $group: {
          _id: null,
          totalBatches: { $sum: 1 },
          paddy: { $sum: '$inputPaddyKg' },
          rice: { $sum: '$outputRiceKg' },
          broken: { $sum: '$brokenRiceKg' },
          husk: { $sum: '$huskKg' },
          wastage: { $sum: '$wastageKg' },
          efficiency: { $avg: '$actualPercentage' },
          expected: { $avg: '$millingPercentage' }
        }
      }
    ]),
    MillingRecord.aggregate([
      { $match: match },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m', date: '$millingDate', timezone: TIMEZONE } },
          batches: { $sum: 1 },
          paddyKg: { $sum: '$inputPaddyKg' },
          riceKg: { $sum: '$outputRiceKg' },
          efficiency: { $avg: '$actualPercentage' }
        }
      },
      { $addFields: { period: '$_id' } },
      { $sort: { _id: 1 } }
    ]),
    MillingRecord.find(match).sort({ actualPercentage: -1 }).limit(5)
      .select('batchNumber actualPercentage inputPaddyKg outputRiceKg millingDate')
  ])
  const s = overall[0] || { totalBatches: 0, paddy: 0, rice: 0, broken: 0, husk: 0, wastage: 0 }
  // Wastage is what was lost, so it is not part of what was recovered.
  const recovery = s.paddy > 0 ? (s.rice + s.broken + s.husk) / s.paddy * 100 : 0
  return successResponse(res, 'Milling statistics retrieved successfully', {
    overview: {
      totalBatches: s.totalBatches,
      totalPaddyProcessed: s.paddy,
      totalRiceProduced: s.rice,
      totalBrokenRice: s.broken,
      totalHusk: s.husk,
      totalWastage: s.wastage,
      overallRecovery: recovery,
      averageEfficiency: s.efficiency || 0,
      expectedEfficiency: s.expected || 0
    },
    monthlyData,
    topBatches,
    performance: {
      efficiencyVariance: s.efficiency && s.expected ? s.efficiency - s.expected : 0,
      recoveryRate: recovery,
      productivity: s.totalBatches > 0 ? s.rice / s.totalBatches : 0
    }
  })
})
