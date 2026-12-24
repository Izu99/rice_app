const Company = require('../models/Company')
const { AppError, text } = require('./validate')
const { readPhone, phoneVariants } = require('./phone')
const { readEmail } = require('./accounts')

const REQUIRED = { name: 100, ownerName: 100, district: 100 }
const OPTIONAL = { address: 200, registrationNumber: 50, taxNumber: 50, website: 200 }

/** Apply the allowed company fields; a required one sent empty is left alone. */
module.exports = async (company, body) => {
  for (const [field, max] of Object.entries(REQUIRED)) {
    const value = text(body[field], field, { max })
    if (value) company[field] = value
  }
  // Emptied optional fields are removed: "" would clash on the unique index.
  for (const [field, max] of Object.entries(OPTIONAL)) {
    if (body[field] !== undefined) company[field] = text(body[field], field, { max })
  }
  if (body.secondaryPhone !== undefined) {
    company.secondaryPhone = readPhone(body.secondaryPhone, 'Second phone', false)
  }
  const phone = readPhone(body.phone, 'Phone number', false)
  if (phone && phone !== company.phone) {
    if (await Company.exists({ phone: { $in: phoneVariants(phone) }, _id: { $ne: company._id } })) {
      throw new AppError('Another company already uses this phone number', 409)
    }
    company.phone = phone
  }
  const email = readEmail(body.email)
  if (email) company.email = email
  return company
}
