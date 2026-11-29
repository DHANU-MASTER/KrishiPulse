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
  updateFarmerPhone,
  updateFarmerProfileFields,
  verifyStoredOtp,
} from '../storage/store.js';
import {
  convertLandToAcres,
  LAND_UNITS,
  normalizeIndianState,
  normalizeLandUnit,
} from '../utils/landUnits.js';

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

const patchProfileSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, 'Name must be at least 2 characters.')
      .max(100, 'Name must be under 100 characters.')
      .optional(),
    landSize: z.coerce
      .number({ invalid_type_error: 'Land size must be a valid number.' })
      .positive('Land size must be greater than 0.')
      .max(100000, 'Land size is too large.')
      .optional(),
    landUnit: z
      .string()
      .trim()
      .transform((val) => normalizeLandUnit(val))
      .refine((val) => LAND_UNITS.includes(val), {
        message: 'landUnit must be acres, guntas, or hectares.',
      })
      .optional(),
    acres: z.coerce
      .number({ invalid_type_error: 'Acres must be a valid number.' })
      .positive('Acres must be greater than 0.')
      .max(10000, 'Acres cannot exceed 10,000.')
      .optional(),
    soilType: z
      .string()
      .trim()
      .max(80, 'Soil type must be under 80 characters.')
      .optional(),
    irrigationType: z
      .string()
      .trim()
      .max(80, 'Irrigation type must be under 80 characters.')
      .optional(),
    village: z.string().trim().min(2, 'Village must be at least 2 characters.').max(100).optional(),
    taluk: z.string().trim().min(2, 'Taluk/Tehsil must be at least 2 characters.').max(100).optional(),
    district: z.string().trim().min(2, 'District must be at least 2 characters.').max(100).optional(),
    state: z
      .string()
      .trim()
      .min(2, 'State must be at least 2 characters.')
      .max(80)
      .transform((val) => normalizeIndianState(val))
      .optional(),
    budget: z.coerce
      .number({ invalid_type_error: 'Budget must be a valid number.' })
      .nonnegative('Budget cannot be negative.')
      .max(100000000, 'Budget is unrealistically high.')
      .optional(),
    language: z.string().trim().max(30).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Provide at least one profile field to update.',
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

// PATCH /api/auth/profile
router.patch('/profile', requireAuth, async (req, res, next) => {
  try {
    const validated = patchProfileSchema.parse(req.body || {});
    const updates = { ...validated };

    if (
      validated.landSize !== undefined ||
      validated.landUnit !== undefined ||
      validated.acres !== undefined
    ) {
      const existing = await getFarmerProfile(req.user.phone);
      if (validated.landSize !== undefined) {
        const unit = validated.landUnit || existing?.landUnit || 'acres';
        updates.landSize = validated.landSize;
        updates.landUnit = unit;
        updates.acres = convertLandToAcres(validated.landSize, unit);
      } else if (validated.acres !== undefined) {
        updates.landSize = validated.acres;
        updates.landUnit = 'acres';
        updates.acres = validated.acres;
      } else if (validated.landUnit !== undefined) {
        updates.landUnit = validated.landUnit;
        const sizeToConvert = existing?.landSize ?? existing?.acres;
        if (sizeToConvert != null) {
          updates.acres = convertLandToAcres(sizeToConvert, validated.landUnit);
        }
      }
    }

    const updatedFarmer = await updateFarmerProfileFields(req.user.phone, updates);
    return res.status(200).json({
      success: true,
      message: 'Profile updated successfully.',
      farmer: updatedFarmer,
      profile: updatedFarmer,
    });
  } catch (err) {
    return next(err);
  }
});

// POST /api/auth/verify-phone-otp
router.post('/verify-phone-otp', requireAuth, authRateLimiter, async (req, res, next) => {
  try {
    const { phone, otp } = verifyOtpSchema.parse(req.body || {});
    const verification = verifyStoredOtp(phone, otp);

    if (!verification.valid) {
      return res.status(401).json({
        success: false,
        error: verification.reason,
      });
    }

    const updatedFarmer = await updateFarmerPhone(req.user.phone, verification.phone);
    const token = signFarmerToken(updatedFarmer.phone);
    setAuthCookie(res, token);

    return res.status(200).json({
      success: true,
      message: 'Phone number updated and verified.',
      farmer: updatedFarmer,
      profile: updatedFarmer,
    });
  } catch (err) {
    return next(err);
  }
});

export default router;
