const { publicEmail } = require('./accounts')

module.exports = (company) => ({
  id: company._id,
  _id: company._id,
  name: company.name,
  ownerName: company.ownerName,
  email: publicEmail(company.email),
  phone: company.phone,
  secondaryPhone: company.secondaryPhone || null,
  address: company.address,
  district: company.district,
  registrationNumber: company.registrationNumber || null,
  taxNumber: company.taxNumber || null,
  website: company.website || null,
  logoUrl: company.logoUrl || null,
  status: company.status,
  plan: company.subscription?.plan || 'free',
  subscription: company.subscription,
  subscription_expires_at: company.subscription?.endDate || null,
  subscriptionExpiresAt: company.subscription?.endDate || null,
  maxUsers: company.maxUsers,
  currentUsers: company.currentUsers,
  isActive: company.isActive,
  isEmailVerified: company.isEmailVerified || false,
  settings: company.settings || null,
  createdAt: company.createdAt,
  updatedAt: company.updatedAt
})
