const StoreListing = require('../models/StoreListing')
const Company = require('../models/Company')
const { action, successResponse } = require('../utils/responseHandler')
const { AppError, num, text, paging } = require('../utils/validate')

const CATEGORIES = ['paddy', 'rice', 'riceMeal', 'other']

const view = (listing, companyId) => ({
  id: String(listing._id),
  companyId: String(listing.companyId),
  companyName: listing.companyName,
  category: listing.category,
  variety: listing.variety,
  quantityKg: listing.quantityKg,
  pricePerKg: listing.pricePerKg,
  district: listing.district,
  description: listing.description,
  contactPhone: listing.contactPhone,
  isOwn: !!companyId && String(listing.companyId) === String(companyId),
  createdAt: listing.createdAt,
  updatedAt: listing.updatedAt
})

const readFields = (body, whole) => {
  const fields = {}
  const has = (name) => whole || body[name] !== undefined
  if (has('variety')) fields.variety = text(body.variety, 'Variety', { max: 100, required: true })
  if (has('district')) fields.district = text(body.district, 'District', { max: 100, required: true })
  if (has('contactPhone')) fields.contactPhone = text(body.contactPhone, 'Contact phone', { max: 30, required: true })
  if (has('quantityKg')) fields.quantityKg = num(body.quantityKg, 'Quantity', { fallback: 0 })
  if (has('pricePerKg')) fields.pricePerKg = num(body.pricePerKg, 'Price', { fallback: 0 })
  if (has('description')) fields.description = text(body.description, 'Description', { max: 500 }) || ''
  return fields
}

/** GET /api/store/listings */
exports.getListings = action('Error loading listings', async (req, res) => {
  const { page, limit, skip } = paging(req.query, 50)
  const query = { isActive: true }
  if (CATEGORIES.includes(req.query.category)) query.category = req.query.category
  const [listings, total] = await Promise.all([
    StoreListing.find(query).sort({ createdAt: -1 }).skip(skip).limit(limit),
    StoreListing.countDocuments(query)
  ])
  return successResponse(res, 'Listings fetched', {
    items: listings.map(l => view(l, req.companyId)), total, page, pages: Math.ceil(total / limit)
  })
})

/** GET /api/store/listings/stats */
exports.getStats = action('Error loading store figures', async (req, res) => {
  const active = { isActive: true }
  const [byCategory, companies, districts] = await Promise.all([
    StoreListing.aggregate([{ $match: active }, { $group: { _id: '$category', count: { $sum: 1 } } }]),
    StoreListing.distinct('companyId', active),
    StoreListing.distinct('district', active)
  ])
  const counts = Object.fromEntries(CATEGORIES.map(c => [c, byCategory.find(b => b._id === c)?.count || 0]))
  return successResponse(res, 'Stats fetched', {
    counts,
    totalListings: Object.values(counts).reduce((a, b) => a + b, 0),
    totalCompanies: companies.length,
    totalDistricts: districts.length
  })
})

/** GET /api/store/listings/my */
exports.getMyListings = action('Error loading your listings', async (req, res) => {
  const listings = await StoreListing.find({ ...req.companyFilter, isActive: true }).sort({ createdAt: -1 }).limit(500)
  return successResponse(res, 'My listings fetched', listings.map(l => view(l, req.companyId)))
})

/** POST /api/store/listings */
exports.createListing = action('Error creating listing', async (req, res) => {
  if (!CATEGORIES.includes(req.body.category)) throw new AppError('Choose a category')
  const fields = readFields(req.body, true)
  const clientId = text(req.body.clientId, 'Id', { max: 100 })
  const existing = clientId && await StoreListing.findOne({ clientId, companyId: req.companyId })
  if (existing) return successResponse(res, 'Listing already exists', view(existing, req.companyId))

  const company = await Company.findById(req.companyId)
  if (!company) throw new AppError('Company not found', 404)
  const listing = await StoreListing.create({
    ...fields, category: req.body.category, clientId, companyId: company._id, companyName: company.name
  })
  return successResponse(res, 'Listing created successfully', view(listing, req.companyId), 201)
})

const findOwn = async (req) => {
  const listing = await StoreListing.findOne({ _id: req.params.id, ...req.companyFilter, isActive: true })
  if (!listing) throw new AppError('Listing not found', 404)
  return listing
}

/** PUT /api/store/listings/:id */
exports.updateListing = action('Error updating listing', async (req, res) => {
  const listing = await findOwn(req)
  await listing.set(readFields(req.body, false)).save()
  return successResponse(res, 'Listing updated', view(listing, req.companyId))
})

/** DELETE /api/store/listings/:id: hidden, not erased */
exports.deleteListing = action('Error deleting listing', async (req, res) => {
  const listing = await findOwn(req)
  listing.isActive = false
  await listing.save()
  return successResponse(res, 'Listing deleted')
})
