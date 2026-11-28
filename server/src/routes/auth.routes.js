import { Router } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import {
  clearAuthCookie,
  requireAuth,
  setAuthCookie,
  signFarmerToken,
} from '../middleware/auth.js';
import { authRateLimiter } from '../middleware/rateLimit.js';
import {
  generateAndStoreOtp,
  getFarmerProfile,
  verifyStoredOtp,
} from '../storage/store.js';

const router = Router();

const phoneSchema = z
  .string()
  .trim()
  .refine(
    (val) => {
      const digits = val.replace(/\D/g, '');
      return digits.length === 10 || (digits.length === 12 && digits.startsWith('91'));
    },
    { message: 'Enter a valid 10-digit Indian mobile number (with or without +91).' }
  );

const sendOtpSchema = z.object({
  phone: phoneSchema,
});

const verifyOtpSchema = z.object({
  phone: phoneSchema,
  otp: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'OTP must be a 6-digit numeric code.'),
});

// POST /api/auth/send-otp
router.post('/send-otp', authRateLimiter, (req, res, next) => {
  try {
    const { phone } = sendOtpSchema.parse(req.body);
    const { phone: normalizedPhone, otp, expiresInSeconds } = generateAndStoreOtp(phone);

    if (!env.isProduction) {
      console.log(
        `[KrishiPulse Auth][DEV] 6-digit OTP for ${normalizedPhone}: ${otp} (expires in ${expiresInSeconds}s)`
      );
    }

    const demoOtpEnabled =
      process.env.DEMO_OTP_MODE !== 'false' && !process.env.SMS_PROVIDER;

    return res.status(200).json({
      success: true,
      message: 'OTP sent successfully.',
      phone: normalizedPhone,
      expiresInSeconds,
      ...(demoOtpEnabled ? { demoOtp: otp } : {}),
    });
  } catch (err) {
    return next(err);
  }
});

// POST /api/auth/verify-otp
router.post('/verify-otp', authRateLimiter, async (req, res, next) => {
  try {
    const { phone, otp } = verifyOtpSchema.parse(req.body);
    const verification = verifyStoredOtp(phone, otp);

    if (!verification.valid) {
      return res.status(401).json({
        success: false,
        error: verification.reason,
      });
    }

    const token = signFarmerToken(verification.phone);
    setAuthCookie(res, token);

    const existingProfile = await getFarmerProfile(verification.phone);

    return res.status(200).json({
      success: true,
      message: 'OTP verified successfully.',
      farmer: existingProfile || {
        phone: verification.phone,
        profileComplete: false,
      },
    });
  } catch (err) {
    return next(err);
  }
});

// POST /api/auth/logout
router.post('/logout', (_req, res) => {
  clearAuthCookie(res);
  return res.status(200).json({
    success: true,
    message: 'Logged out successfully.',
  });
});

// GET /api/auth/me
router.get('/me', requireAuth, async (req, res, next) => {
  try {
    const profile = await getFarmerProfile(req.user.phone);
    return res.status(200).json({
      success: true,
      authenticated: true,
      phone: req.user.phone,
      profile,
    });
  } catch (err) {
    return next(err);
  }
});

export default router;
