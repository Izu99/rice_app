const mongoose = require('mongoose')
const bcrypt = require('bcryptjs')
const jwt = require('jsonwebtoken')

const UserSchema = new mongoose.Schema({
  email: {
    type: String,
    required: [true, 'Email is required'],
    unique: true,
    lowercase: true,
    trim: true,
    validate: {
      validator: function (v) {
        return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)
      },
      message: 'Please enter a valid email'
    }
  },
  phone: {
    type: String,
    unique: true,
    sparse: true,
    trim: true,
    validate: {
      validator: function (v) {
        if (!v) return true // Optional field
        return /^\+?[\d\s-()]+$/.test(v)
      },
      message: 'Please enter a valid phone number'
    }
  },
  nic: {
    type: String,
    trim: true,
    sparse: true,
    maxlength: [20, 'NIC cannot exceed 20 characters']
  },
  googleId: {
    type: String,
    unique: true,
    sparse: true
  },
  password: {
    type: String,
    required: [true, 'Password is required'],
    minlength: [8, 'Password must be at least 8 characters'],
    select: false
  },
  name: {
    type: String,
    required: [true, 'Name is required'],
    trim: true,
    maxlength: [100, 'Name cannot exceed 100 characters']
  },
  role: {
    type: String,
    enum: ['admin', 'company', 'customer', 'manager', 'operator', 'viewer'],
    required: [true, 'Role is required']
  },
  companyId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Company',
    required: function () {
      return this.role !== 'admin'
    },
    default: null
  },
  isActive: {
    type: Boolean,
    default: true
  },
  isEmailVerified: {
    type: Boolean,
    default: false
  },
  lastLoginAt: {
    type: Date
  },
  passwordChangedAt: {
    type: Date
  }
}, {
  timestamps: true
})

// Indexes
UserSchema.index({ companyId: 1 })
UserSchema.index({ role: 1 })

// Pre-save middleware: Hash password if modified
UserSchema.pre('save', async function (next) {
  if (!this.isModified('password')) return next()

  try {
    // Slow on purpose, against guessing; quick only while the tests run
    const saltRounds = process.env.NODE_ENV === 'test' ? 4 : 12
    const salt = await bcrypt.genSalt(saltRounds)
    this.password = await bcrypt.hash(this.password, salt)
    // Whole seconds, the same as a token's issue time, so that a token made
    // right after the change still works.
    if (!this.isNew) this.passwordChangedAt = new Date(Math.floor(Date.now() / 1000) * 1000)
    next()
  } catch (error) {
    next(error)
  }
})

// Pre-save middleware: Convert email to lowercase
UserSchema.pre('save', function (next) {
  if (this.isModified('email')) {
    this.email = this.email.toLowerCase()
  }
  next()
})

// Method to compare passwords
UserSchema.methods.comparePassword = async function (candidatePassword) {
  return await bcrypt.compare(candidatePassword, this.password)
}

/**
 * The role this account really has. Only an account that belongs to no company
 * is the super admin. Self registration used to give company owners the role
 * "admin", which opened every other company's data, so those count as owners.
 */
UserSchema.methods.effectiveRole = function () {
  return this.role === 'admin' && this.companyId ? 'company' : this.role
}

/** Why this account may not be used now, or null. Needs companyId populated. */
UserSchema.methods.loginBlockedReason = function () {
  if (!this.isActive) return 'Your account has been deactivated. Please contact support.'
  if (this.effectiveRole() === 'admin') return null
  if (!this.companyId) return 'Your company no longer exists. Please contact support.'
  if (this.companyId.status === 'pending') return 'Your company is waiting for approval. Please try again later.'
  if (this.companyId.status !== 'active') return 'Your company account is not active. Please contact support.'
  return null
}

// The token only names the user: role and company are read fresh every time.
UserSchema.methods.generateAuthToken = function () {
  return jwt.sign({ id: this._id }, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRE || '24h'
  })
}

// Method to remove sensitive fields from JSON response
UserSchema.methods.toJSON = function () {
  const userObject = this.toObject()
  delete userObject.password
  return userObject
}

module.exports = mongoose.model('User', UserSchema)
