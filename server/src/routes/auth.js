const express = require('express')
const router = express.Router()
const authController = require('../controllers/authController')
const auth = require('../middleware/auth')
const { loginAddressLimiter, loginAccountLimiter, registerLimiter } = require('../middleware/rateLimiter')

// Public
router.post('/login', loginAddressLimiter, loginAccountLimiter, authController.login)
router.post('/google', loginAddressLimiter, authController.googleLogin)
router.post(['/register', '/register-company'], registerLimiter, authController.register)

// Logged in
router.post(['/refresh-token', '/refresh'], auth, authController.refreshToken)
router.post('/logout', auth, authController.logout)
router.get('/me', auth, authController.getMe)
router.put(['/me', '/profile'], auth, authController.updateMe)
router.post('/change-password', auth, loginAccountLimiter, authController.changePassword)

module.exports = router
