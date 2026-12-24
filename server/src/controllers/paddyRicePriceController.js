const PaddyRicePrice = require('../models/PaddyRicePrice')
const Company = require('../models/Company')
const { action, successResponse } = require('../utils/responseHandler')
const { AppError, positive, num, text, paging, sorting } = require('../utils/validate')

const GRADES = ['premium', 'standard', 'basic']
const TYPES = ['paddy', 'rice']

const oneOf = (value, allowed, name) => {
  if (!allowed.includes(value)) throw new AppError(`${name} is not valid`)
  return value
}

const readFields = (body, whole) => {
  const fields = {}
  const has = (name) => whole || body[name] !== undefined
  if (has('price')) fields.price = positive(body.price, 'Price')
  if (has('priceRangeEnd')) fields.priceRangeEnd = num(body.priceRangeEnd, 'Highest price', { fallback: null })
  if (has('notes')) fields.notes = text(body.notes, 'Notes', { max: 200 })
  if (has('variety')) fields.variety = text(body.variety, 'Variety', { max: 100 })
  if (has('qualityGrade')) fields.qualityGrade = oneOf(body.qualityGrade || 'standard', GRADES, 'Quality')
  if (has('priceType')) fields.priceType = oneOf(body.priceType || 'paddy', TYPES, 'Price type')
  return fields
}

// Every mill sees these prices, so only names are shown, never email addresses.
const withNames = (query) => query.populate('companyId', 'name district').populate('createdBy', 'name')

const list = async (req, res, filter, message) => {
  const { page, limit, skip } = paging(req.query, 50)
  const query = { ...filter, isActive: true }
  const [prices, total] = await Promise.all([
    withNames(PaddyRicePrice.find(query)).sort(sorting(req.query, ['createdAt', 'price'], 'createdAt'))
      .skip(skip).limit(limit),
    PaddyRicePrice.countDocuments(query)
  ])
  return successResponse(res, message, {
    // A price whose company was deleted has no name to show
    prices: prices.filter(p => p.companyId).map(p => p.toPublicJSON()),
    pagination: { total, limit, page, pages: Math.ceil(total / limit) }
  })
}

const findOwn = async (req) => {
  const price = await PaddyRicePrice.findOne({ _id: req.params.id, ...req.companyFilter, isActive: true })
  if (!price) throw new AppError('Price not found', 404)
  return price
}

/** POST /api/paddy-rice-price */
exports.addPrice = action('Error adding price', async (req, res) => {
  const fields = readFields(req.body, true)
  const company = await Company.findById(req.companyId)
  if (!company) throw new AppError('Company not found', 404)
  const price = await PaddyRicePrice.create({
    ...fields, companyId: company._id, district: company.district, createdBy: req.user.id
  })
  const saved = await withNames(PaddyRicePrice.findById(price._id))
  return successResponse(res, 'Price added successfully', saved.toPublicJSON(), 201)
})

/** GET /api/paddy-rice-price/district/:district */
exports.getPricesByDistrict = action('Error loading prices', (req, res) =>
  list(req, res, { district: String(req.params.district) }, 'Prices retrieved successfully'))

/** GET /api/paddy-rice-price/company/my-prices */
exports.getMyCompanyPrices = action('Error loading your prices', (req, res) =>
  list(req, res, req.companyFilter, 'Your prices retrieved successfully'))

/** GET /api/paddy-rice-price/admin/all */
exports.getAllPricesAdmin = action('Error loading prices', (req, res) => {
  const filter = {}
  if (req.query.district) filter.district = req.query.district
  if (TYPES.includes(req.query.priceType)) filter.priceType = req.query.priceType
  return list(req, res, filter, 'All prices retrieved successfully')
})

/** GET /api/paddy-rice-price/districts/list */
exports.getDistrictsList = action('Error loading districts', async (req, res) => {
  const districts = await PaddyRicePrice.aggregate([
    { $match: { isActive: true } },
    { $group: { _id: '$district', priceCount: { $sum: 1 }, lastUpdated: { $max: '$createdAt' } } },
    { $sort: { _id: 1 } },
    { $project: { _id: 0, district: '$_id', priceCount: 1, lastUpdated: 1 } }
  ])
  return successResponse(res, 'Districts retrieved successfully', { districts })
})

/** GET /api/paddy-rice-price/:id */
exports.getPriceById = action('Error loading price', async (req, res) => {
  const price = await withNames(PaddyRicePrice.findOne({ _id: req.params.id, isActive: true }))
  if (!price) throw new AppError('Price not found', 404)
  return successResponse(res, 'Price retrieved successfully', price.toPublicJSON())
})

/** PUT /api/paddy-rice-price/:id */
exports.updatePrice = action('Error updating price', async (req, res) => {
  const price = await findOwn(req)
  await price.set(readFields(req.body, false)).save()
  const saved = await withNames(PaddyRicePrice.findById(price._id))
  return successResponse(res, 'Price updated successfully', saved.toPublicJSON())
})

/** DELETE /api/paddy-rice-price/:id: hidden, not erased */
exports.deletePrice = action('Error deleting price', async (req, res) => {
  const price = await findOwn(req)
  price.isActive = false
  await price.save()
  return successResponse(res, 'Price deleted successfully', { id: price._id })
})
