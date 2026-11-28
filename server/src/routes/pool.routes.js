import fs from 'node:fs/promises';
import path from 'node:path';
import { Router } from 'express';
import { z } from 'zod';
import { GEMINI_MODELS, getGeminiV1Client } from '../config/gemini.js';
import { requireAuth } from '../middleware/auth.js';
import { aiRateLimiter } from '../middleware/rateLimit.js';
import { extractUploadedImage, soilImageUpload } from '../middleware/upload.js';
import {
  formatPoolForClient,
  getPoolById,
  getPoolUploadsDir,
  joinOrUpdatePool,
  listPools,
  savePoolPhotoBuffer,
  savePoolQuote,
} from '../storage/poolStore.js';
import { getFarmerRecord } from '../storage/store.js';
import { extractGroundingSources, parseModelJson } from '../utils/geminiHelpers.js';
import { resolveLanguage, SUPPORTED_LANGUAGES } from '../utils/language.js';

const router = Router();

const listPoolsQuerySchema = z.object({
  district: z.string().trim().max(100).optional(),
  crop: z.string().trim().max(100).optional(),
});

const joinPoolBodySchema = z.object({
  cropName: z
    .string()
    .trim()
    .min(2, 'Crop name is required (at least 2 characters).')
    .max(100, 'Crop name must be under 100 characters.'),
  quantityQuintals: z.coerce
    .number({ invalid_type_error: 'Quantity in quintals must be a valid number.' })
    .positive('Estimated quantity must be greater than 0 quintals.')
    .max(100000, 'Quantity is too large.'),
  harvestDate: z
    .string()
    .trim()
    .min(4, 'Target harvest date is required.')
    .max(40, 'Harvest date string is too long.'),
  district: z.string().trim().max(100).optional(),
});

const bulkQuoteBodySchema = z.object({
  language: z.string().trim().default('en'),
});

const bulkQuoteOutputSchema = z.object({
  ratePerQuintalINR: z.number().positive(),
  mandiName: z.string().min(1),
  priceSourceNote: z.string().min(1),
  lotRecommendation: z.string().min(1),
});

function optionalPoolPhotoUpload(req, res, next) {
  if (req.is('multipart/form-data')) {
    return soilImageUpload(req, res, next);
  }
  return next();
}

// GET /api/pools/photos/:filename
router.get('/photos/:filename', async (req, res, next) => {
  try {
    const filename = String(req.params.filename || '');
    if (!/^[a-f0-9-]{36}\.(jpg|png|webp)$/.test(filename)) {
      return res.status(400).json({ success: false, error: 'Invalid photo filename.' });
    }
    const filePath = path.join(getPoolUploadsDir(), filename);
    const data = await fs.readFile(filePath);
    const mimeType = filename.endsWith('.png')
      ? 'image/png'
      : filename.endsWith('.webp')
        ? 'image/webp'
        : 'image/jpeg';
    res.setHeader('Content-Type', mimeType);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    return res.status(200).send(data);
  } catch (err) {
    if (err.code === 'ENOENT') {
      return res.status(404).json({ success: false, error: 'Pool photo not found.' });
    }
    return next(err);
  }
});

// GET /api/pools?district=...&crop=...
router.get('/', requireAuth, async (req, res, next) => {
  try {
    const query = listPoolsQuerySchema.parse(req.query || {});
    const farmerRecord = await getFarmerRecord(req.user.phone);
    const district = query.district || farmerRecord?.district || '';
    const preferredCrop =
      query.crop ||
      farmerRecord?.selectedCropPlan?.mainCrop ||
      farmerRecord?.selectedCropPlan?.crop ||
      '';

    const pools = await listPools({
      district,
      preferredCrop,
      requesterPhone: req.user.phone,
    });

    return res.status(200).json({
      success: true,
      district: district || null,
      preferredCrop: preferredCrop || null,
      pools,
    });
  } catch (err) {
    return next(err);
  }
});

// POST /api/pools/join
router.post('/join', requireAuth, optionalPoolPhotoUpload, async (req, res, next) => {
  try {
    const parsed = joinPoolBodySchema.parse(req.body || {});
    const farmerRecord = await getFarmerRecord(req.user.phone);

    const district = parsed.district || farmerRecord?.district || '';
    if (!district) {
      return res.status(400).json({
        success: false,
        error: 'District is required. Save your farm profile or provide district.',
      });
    }

    const farmerName = farmerRecord?.name || 'Farmer';
    const village = farmerRecord?.village || district;

    let photoUrl = null;
    const uploadedFile = extractUploadedImage(req);
    if (uploadedFile) {
      const savedPhoto = await savePoolPhotoBuffer(uploadedFile.buffer, uploadedFile.mimetype);
      photoUrl = savedPhoto.photoUrl;
    }

    const result = await joinOrUpdatePool({
      phone: req.user.phone,
      farmerName,
      village,
      district,
      cropName: parsed.cropName,
      quantityQuintals: parsed.quantityQuintals,
      harvestDate: parsed.harvestDate,
      photoUrl,
    });

    return res.status(200).json({
      success: true,
      action: result.action,
      pool: result.pool,
    });
  } catch (err) {
    return next(err);
  }
});

// POST /api/pools/:poolId/bulk-quote
router.post('/:poolId/bulk-quote', requireAuth, aiRateLimiter, async (req, res, next) => {
  try {
    const body = bulkQuoteBodySchema.parse(req.body || {});
    const lang = resolveLanguage(body.language);
    if (!lang) {
      return res.status(400).json({
        success: false,
        error: `Unsupported language. Supported languages: ${SUPPORTED_LANGUAGES.join(', ')}.`,
      });
    }

    const pool = await getPoolById(req.params.poolId);
    if (!pool || !Array.isArray(pool.members) || pool.members.length === 0) {
      return res.status(404).json({
        success: false,
        error: 'Active harvest pool not found.',
      });
    }

    const formattedPool = formatPoolForClient(pool, req.user.phone);
    const totalQuintals = formattedPool.totalQuintals;
    if (totalQuintals <= 0) {
      return res.status(400).json({
        success: false,
        error: 'Pool combined quantity must be greater than 0 quintals.',
      });
    }

    const aiV1 = getGeminiV1Client();
    const quoteInteraction = await aiV1.interactions.create({
      model: GEMINI_MODELS.CHAT_AND_VISION,
      tools: [{ type: 'google_search' }],
      system_instruction: [
        'You are KrishiPulse Collective Mandi Pricing Specialist for Indian smallholder farmer producer groups.',
        'Use Google Search to check current real APMC / mandi wholesale rates (INR per quintal, 1 quintal = 100 kg) for the requested crop and district in India.',
        `IMPORTANT LANGUAGE RULE: Write mandiName, priceSourceNote, and lotRecommendation strictly in ${lang.name} (${lang.nativeName}).`,
        'Return accurate numeric ratePerQuintalINR grounded in real mandi prices without fabricating wild estimates.',
      ].join('\n'),
      input: JSON.stringify({
        district: pool.district,
        cropName: pool.cropName,
        combinedLotQuintals: totalQuintals,
        participatingFarmers: formattedPool.farmerCount,
        villages: formattedPool.villages,
        targetHarvestWindow: formattedPool.targetHarvestWindow,
        instruction:
          'Find the live APMC mandi bulk rate per quintal and return JSON with ratePerQuintalINR, mandiName, priceSourceNote, and a practical bulk transport/grading lotRecommendation.',
      }),
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            ratePerQuintalINR: { type: 'number' },
            mandiName: { type: 'string' },
            priceSourceNote: { type: 'string' },
            lotRecommendation: { type: 'string' },
          },
          required: [
            'ratePerQuintalINR',
            'mandiName',
            'priceSourceNote',
            'lotRecommendation',
          ],
        },
      },
    });

    const parsedQuote = bulkQuoteOutputSchema.parse(
      parseModelJson(quoteInteraction.output_text, 'pool bulk quote')
    );
    const sources = extractGroundingSources(quoteInteraction);

    const ratePerQuintalINR = Math.round(parsedQuote.ratePerQuintalINR);
    const totalLotValueINR = Math.round(totalQuintals * ratePerQuintalINR);

    const memberPayouts = formattedPool.members.map((m) => {
      const shareRatio = m.quantityQuintals / totalQuintals;
      return {
        firstName: m.firstName,
        village: m.village,
        quantityQuintals: m.quantityQuintals,
        sharePercent: Number((shareRatio * 100).toFixed(1)),
        estimatedPayoutINR: Math.round(totalLotValueINR * shareRatio),
        isMe: m.isMe,
      };
    });

    const quotePayload = {
      poolId: pool.id,
      district: pool.district,
      cropName: pool.cropName,
      totalQuintals,
      farmerCount: formattedPool.farmerCount,
      ratePerQuintalINR,
      totalLotValueINR,
      mandiName: parsedQuote.mandiName,
      priceSourceNote: parsedQuote.priceSourceNote,
      lotRecommendation: parsedQuote.lotRecommendation,
      memberPayouts,
      sources,
      language: lang.code,
      languageName: lang.name,
      model: GEMINI_MODELS.CHAT_AND_VISION,
      quotedAt: new Date().toISOString(),
    };

    await savePoolQuote(pool.id, quotePayload);

    return res.status(200).json({
      success: true,
      ...quotePayload,
    });
  } catch (err) {
    return next(err);
  }
});

export default router;
