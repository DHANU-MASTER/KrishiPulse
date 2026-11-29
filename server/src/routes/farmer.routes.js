import { Router } from 'express';
import { z } from 'zod';
import { GEMINI_MODELS, getGeminiV1Client } from '../config/gemini.js';
import { optionalAuth, requireAuth } from '../middleware/auth.js';
import { aiRateLimiter } from '../middleware/rateLimit.js';
import {
  addFarmerExpense,
  deleteFarmerExpense,
  getDistrictSowingStats,
  getFarmerRecord,
  saveFarmerCropPlan,
  saveFarmerProfile,
} from '../storage/store.js';
import {
  convertLandToAcres,
  LAND_UNITS,
  normalizeIndianState,
  normalizeLandUnit,
  SUPPORTED_INDIAN_STATES,
} from '../utils/landUnits.js';
import { resolveLanguage } from '../utils/language.js';
import { parseModelJson } from '../utils/geminiHelpers.js';

const router = Router();

const stateSchema = z
  .string()
  .trim()
  .min(2, 'State is required.')
  .max(80, 'State must be under 80 characters.')
  .transform((val) => normalizeIndianState(val));

const landUnitSchema = z
  .string()
  .trim()
  .transform((val) => normalizeLandUnit(val))
  .refine((val) => LAND_UNITS.includes(val), {
    message: 'landUnit must be acres, guntas, or hectares.',
  });

const farmerProfileSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, 'Name must be at least 2 characters.')
      .max(100, 'Name must be under 100 characters.'),
    village: z
      .string()
      .trim()
      .min(2, 'Village is required.')
      .max(100, 'Village must be under 100 characters.'),
    taluk: z
      .string()
      .trim()
      .min(2, 'Taluk/Tehsil is required.')
      .max(100, 'Taluk/Tehsil must be under 100 characters.'),
    district: z
      .string()
      .trim()
      .min(2, 'District is required.')
      .max(100, 'District must be under 100 characters.'),
    state: stateSchema.default('Karnataka'),
    landSize: z.coerce
      .number({ invalid_type_error: 'Land size must be a valid number.' })
      .positive('Land size must be greater than 0.')
      .max(100000, 'Land size is too large.')
      .optional(),
    landUnit: landUnitSchema.default('acres'),
    acres: z.coerce
      .number({ invalid_type_error: 'Acres must be a valid number.' })
      .positive('Acres must be greater than 0.')
      .max(10000, 'Acres cannot exceed 10,000.')
      .optional(),
    budget: z.coerce
      .number({ invalid_type_error: 'Budget must be a valid number.' })
      .nonnegative('Budget cannot be negative.')
      .max(100000000, 'Budget is unrealistically high.')
      .optional(),
    lat: z.coerce.number().min(-90).max(90).optional(),
    lon: z.coerce.number().min(-180).max(180).optional(),
    language: z.string().trim().max(30).optional(),
    soilType: z.string().trim().max(80).optional(),
    irrigationType: z.string().trim().max(80).optional(),
    primaryCrops: z.array(z.string().trim().min(1).max(60)).max(10).optional(),
  })
  .refine((data) => data.landSize !== undefined || data.acres !== undefined, {
    message: 'Provide landSize (or acres) greater than 0.',
    path: ['landSize'],
  });

const parseVoiceSchema = z.object({
  transcript: z
    .string()
    .trim()
    .min(2, 'Voice transcript is too short.')
    .max(1000, 'Voice transcript must be under 1000 characters.'),
  language: z.string().trim().default('en'),
});

const parsedVoiceOutputSchema = z.object({
  name: z.string().nullable(),
  village: z.string().nullable(),
  taluk: z.string().nullable(),
  district: z.string().nullable(),
  state: z.string().nullable().optional(),
  landSize: z.number().positive().nullable().optional(),
  landUnit: z.enum(['acres', 'guntas', 'hectares']).nullable().optional(),
  acres: z.number().positive().nullable(),
  budget: z.number().nonnegative().nullable(),
});

const layerSchema = z.object({
  crop: z.string().trim().min(1).max(100),
  rowSpacing: z.string().trim().min(1).max(60),
  plantSpacing: z.string().trim().min(1).max(60),
  benefit: z.string().trim().min(1).max(300),
  sharePercent: z.coerce.number().min(5).max(80).optional(),
});

const cropPlanSchema = z.object({
  mainCrop: z.string().trim().min(1, 'Main crop name is required.').max(100),
  intercrop: z.string().trim().max(100).optional(),
  borderCrop: z.string().trim().max(100).optional(),
  spacing: z.string().trim().max(100).optional(),
  estimatedProfitPerAcreINR: z.coerce.number().nonnegative().optional(),
  estimatedInputCostINR: z.coerce.number().nonnegative().optional(),
  durationDays: z.coerce.number().int().positive().optional(),
  glutRisk: z.enum(['Low', 'Medium', 'High']).optional(),
  reason: z.string().trim().max(500).optional(),
  layers: z
    .object({
      topLayer: layerSchema,
      middleLayer: layerSchema,
      groundLayer: layerSchema,
    })
    .optional(),
  timeline: z
    .array(
      z.object({
        day: z.string().trim().min(1).max(60),
        title: z.string().trim().min(1).max(120),
        detail: z.string().trim().min(1).max(400),
      })
    )
    .max(10)
    .optional(),
});

// POST /api/farmer/parse-voice
// Extracts { name, village, taluk, district, state, landSize, landUnit, acres, budget } via gemini-4-hydrogen
router.post('/parse-voice', aiRateLimiter, optionalAuth, async (req, res, next) => {
  try {
    const { transcript, language } = parseVoiceSchema.parse(req.body);
    const lang = resolveLanguage(language) || { name: 'English', code: 'en' };

    const aiV1 = getGeminiV1Client();
    const interaction = await aiV1.interactions.create({
      model: GEMINI_MODELS.CHAT_AND_VISION,
      system_instruction: [
        'You extract structured Indian farmer onboarding details from a spoken voice transcript.',
        `The transcript may be in ${lang.name} or mixed with English/regional place names.`,
        'Extract ONLY details explicitly spoken in the transcript: name, village, taluk (or tehsil/block), district, state, landSize (whole number or decimal), landUnit (acres, guntas, or hectares), acres (converted if landSize & landUnit are given: 1 acre = 40 guntas, 1 hectare = 2.471 acres), and budget (numeric INR rupees).',
        'STRICT RULE: Never guess or invent any missing field. Return null for any field not clearly stated.',
        `Supported Indian states include: ${SUPPORTED_INDIAN_STATES.join(', ')}. Normalize state and district names to standard English spellings when mentioned.`,
      ].join(' '),
      input: `Spoken Transcript (${lang.name}): "${transcript}"`,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            name: { type: ['string', 'null'] },
            village: { type: ['string', 'null'] },
            taluk: { type: ['string', 'null'] },
            district: { type: ['string', 'null'] },
            state: { type: ['string', 'null'] },
            landSize: { type: ['number', 'null'] },
            landUnit: { type: ['string', 'null'], enum: ['acres', 'guntas', 'hectares', null] },
            acres: { type: ['number', 'null'] },
            budget: { type: ['number', 'null'] },
          },
          required: ['name', 'village', 'taluk', 'district', 'acres', 'budget'],
        },
      },
    });

    const parsedFields = parsedVoiceOutputSchema.parse(
      parseModelJson(interaction.output_text)
    );

    const normalizedState = parsedFields.state ? normalizeIndianState(parsedFields.state) : null;
    const rawUnit = parsedFields.landUnit || (parsedFields.acres != null ? 'acres' : null);
    const rawSize = parsedFields.landSize ?? parsedFields.acres ?? null;
    const computedAcres =
      rawSize != null ? convertLandToAcres(rawSize, rawUnit || 'acres') : null;

    return res.status(200).json({
      success: true,
      fields: {
        ...parsedFields,
        state: normalizedState,
        landSize: rawSize,
        landUnit: rawUnit,
        acres: computedAcres,
      },
      model: GEMINI_MODELS.CHAT_AND_VISION,
    });
  } catch (err) {
    return next(err);
  }
});

// POST /api/farmer/profile
router.post('/profile', requireAuth, async (req, res, next) => {
  try {
    const validated = farmerProfileSchema.parse(req.body);
    const landUnit = validated.landUnit || 'acres';
    const landSize = validated.landSize ?? validated.acres;
    const computedAcres =
      validated.landSize !== undefined
        ? convertLandToAcres(validated.landSize, landUnit)
        : validated.acres;

    const profile = await saveFarmerProfile(req.user.phone, {
      ...validated,
      landSize,
      landUnit,
      acres: computedAcres,
      profileComplete: true,
    });

    return res.status(200).json({
      success: true,
      message: 'Farmer profile saved successfully.',
      profile,
    });
  } catch (err) {
    return next(err);
  }
});

// GET /api/farmer/profile
router.get('/profile', requireAuth, async (req, res, next) => {
  try {
    const profile = await getFarmerRecord(req.user.phone);
    if (!profile) {
      return res.status(404).json({
        success: false,
        error: 'Farmer profile not found.',
      });
    }

    return res.status(200).json({
      success: true,
      profile,
    });
  } catch (err) {
    return next(err);
  }
});

// POST /api/farmer/crop-plan
router.post('/crop-plan', requireAuth, async (req, res, next) => {
  try {
    const validated = cropPlanSchema.parse(req.body);
    const selectedCropPlan = await saveFarmerCropPlan(req.user.phone, validated);

    return res.status(200).json({
      success: true,
      message: 'Selected crop plan persisted.',
      selectedCropPlan,
    });
  } catch (err) {
    return next(err);
  }
});

// GET /api/farmer/soil-scans
router.get('/soil-scans', requireAuth, async (req, res, next) => {
  try {
    const record = await getFarmerRecord(req.user.phone);
    return res.status(200).json({
      success: true,
      soilScans: record?.soilScans || [],
    });
  } catch (err) {
    return next(err);
  }
});

// GET /api/farmer/district-stats?district=...
router.get('/district-stats', requireAuth, async (req, res, next) => {
  try {
    const record = await getFarmerRecord(req.user.phone);
    const requestedDistrict =
      typeof req.query?.district === 'string' && req.query.district.trim()
        ? req.query.district.trim()
        : record?.district || '';

    const districtStats = await getDistrictSowingStats(requestedDistrict);
    return res.status(200).json({
      success: true,
      districtStats,
    });
  } catch (err) {
    return next(err);
  }
});

const expenseCreateSchema = z.object({
  title: z.string().trim().min(1, 'Expense item is required.').max(100),
  category: z
    .enum(['Seeds', 'Fertilizer', 'Pesticide', 'Labor', 'Irrigation', 'Transport', 'Other'])
    .default('Other'),
  amountINR: z.coerce
    .number({ invalid_type_error: 'Amount must be a valid number.' })
    .positive('Amount must be greater than 0.')
    .max(10000000),
  date: z.string().trim().max(30).optional(),
});

const parseExpenseOutputSchema = z.object({
  title: z.string().min(1),
  category: z.enum(['Seeds', 'Fertilizer', 'Pesticide', 'Labor', 'Irrigation', 'Transport', 'Other']),
  amountINR: z.number().positive(),
});

function summarizeBudget(record) {
  const expenses = Array.isArray(record?.expenses) ? record.expenses : [];
  const budget = record?.budget ?? null;
  const totalSpentINR = Number(
    expenses.reduce((sum, e) => sum + (Number(e.amountINR) || 0), 0).toFixed(2)
  );
  const remainingBudgetINR =
    typeof budget === 'number' ? Number((budget - totalSpentINR).toFixed(2)) : null;
  return { budget, totalSpentINR, remainingBudgetINR, expenses };
}

// GET /api/farmer/expenses
router.get('/expenses', requireAuth, async (req, res, next) => {
  try {
    const record = await getFarmerRecord(req.user.phone);
    return res.status(200).json({
      success: true,
      ...summarizeBudget(record),
    });
  } catch (err) {
    return next(err);
  }
});

// POST /api/farmer/expenses
router.post('/expenses', requireAuth, async (req, res, next) => {
  try {
    const parsed = expenseCreateSchema.parse(req.body || {});
    const result = await addFarmerExpense(req.user.phone, parsed);
    const totalSpentINR = Number(
      result.expenses.reduce((sum, e) => sum + (Number(e.amountINR) || 0), 0).toFixed(2)
    );
    const remainingBudgetINR =
      typeof result.budget === 'number'
        ? Number((result.budget - totalSpentINR).toFixed(2))
        : null;

    return res.status(200).json({
      success: true,
      entry: result.entry,
      budget: result.budget,
      totalSpentINR,
      remainingBudgetINR,
      expenses: result.expenses,
    });
  } catch (err) {
    return next(err);
  }
});

// DELETE /api/farmer/expenses/:expenseId
router.delete('/expenses/:expenseId', requireAuth, async (req, res, next) => {
  try {
    const result = await deleteFarmerExpense(req.user.phone, req.params.expenseId);
    const totalSpentINR = Number(
      result.expenses.reduce((sum, e) => sum + (Number(e.amountINR) || 0), 0).toFixed(2)
    );
    const remainingBudgetINR =
      typeof result.budget === 'number'
        ? Number((result.budget - totalSpentINR).toFixed(2))
        : null;

    return res.status(200).json({
      success: true,
      budget: result.budget,
      totalSpentINR,
      remainingBudgetINR,
      expenses: result.expenses,
    });
  } catch (err) {
    return next(err);
  }
});

// POST /api/farmer/parse-expense
router.post('/parse-expense', optionalAuth, aiRateLimiter, async (req, res, next) => {
  try {
    const { transcript, language } = parseVoiceSchema.parse(req.body || {});
    const lang = resolveLanguage(language) || resolveLanguage('en');

    const aiV1 = getGeminiV1Client();
    const interaction = await aiV1.interactions.create({
      model: GEMINI_MODELS.CHAT_AND_VISION,
      system_instruction: [
        'Extract a structured farm expense entry from the farmer voice transcript.',
        `Output title cleanly in ${lang.name} (${lang.nativeName}) and map category strictly to one of: Seeds, Fertilizer, Pesticide, Labor, Irrigation, Transport, Other.`,
        'Extract numeric amountINR in Indian Rupees.',
      ].join('\n'),
      input: transcript,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            category: {
              type: 'string',
              enum: ['Seeds', 'Fertilizer', 'Pesticide', 'Labor', 'Irrigation', 'Transport', 'Other'],
            },
            amountINR: { type: 'number' },
          },
          required: ['title', 'category', 'amountINR'],
        },
      },
    });

    const parsed = parseExpenseOutputSchema.parse(
      parseModelJson(interaction.output_text, 'expense voice parser')
    );
    return res.status(200).json({
      success: true,
      expense: parsed,
    });
  } catch (err) {
    return next(err);
  }
});

export default router;
