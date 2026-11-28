import { Router } from 'express';
import { z } from 'zod';
import {
  GEMINI_MODELS,
  getGeminiBetaClient,
  getGeminiV1Client,
} from '../config/gemini.js';
import { optionalAuth } from '../middleware/auth.js';
import { aiRateLimiter } from '../middleware/rateLimit.js';
import {
  extractUploadedAudio,
  extractUploadedImage,
  soilImageUpload,
  voiceAudioUpload,
} from '../middleware/upload.js';
import { fetchLiveWeatherAndSoil } from '../services/weather.service.js';
import {
  addFarmerLeafScan,
  addFarmerSoilScan,
  getDistrictSowingStats,
  getFarmerRecord,
  getLatestFarmerSoilScan,
  saveFarmerMultiCropPlan,
} from '../storage/store.js';
import { extractGroundingSources, parseModelJson } from '../utils/geminiHelpers.js';
import {
  convertLandToAcres,
  LAND_UNITS,
  normalizeIndianState,
  normalizeLandUnit,
} from '../utils/landUnits.js';
import {
  ALLOWED_TTS_VOICES,
  resolveLanguage,
  SUPPORTED_LANGUAGES,
} from '../utils/language.js';

const router = Router();

const ALLOWED_ACTION_ROUTES = new Set([
  '/app/home',
  '/app/market',
  '/app/plot',
  '/app/guide',
  '/guide',
  '/onboarding',
  '/verify',
]);

// --- Zod Schemas ---

const krishiAiSchema = z.object({
  message: z
    .string()
    .trim()
    .min(1, 'Message is required.')
    .max(2000, 'Message must be 2000 characters or fewer.'),
  language: z.string().trim().max(30).optional(),
  currentRoute: z.string().trim().max(120).default('/app/home'),
  previousInteractionId: z.string().trim().max(200).optional(),
});

const askSchema = z
  .object({
    query: z.string().trim().min(2).max(2000).optional(),
    question: z.string().trim().min(2).max(2000).optional(),
    message: z.string().trim().min(2).max(2000).optional(),
    language: z.string().trim().default('en'),
    district: z.string().trim().max(80).optional(),
    soilType: z.string().trim().max(80).optional(),
    previousInteractionId: z.string().trim().max(200).optional(),
  })
  .refine((data) => Boolean(data.query || data.question || data.message), {
    message: 'A farmer query is required (field: query).',
    path: ['query'],
  });

const soilScanBodySchema = z.object({
  district: z.string().trim().max(80).optional(),
  language: z.string().trim().default('en'),
});

const leafScanBodySchema = z.object({
  district: z.string().trim().max(80).optional(),
  cropName: z.string().trim().max(100).optional(),
  language: z.string().trim().default('en'),
});

const leafScanOutputSchema = z.object({
  cropDetected: z.string().min(1),
  issueName: z.string().min(1),
  severity: z.enum(['Healthy', 'Mild', 'Moderate', 'Urgent']),
  symptomsObserved: z.string().min(1),
  organicTreatment: z.string().min(1),
  chemicalTreatment: z.string().min(1),
  dosageForPlot: z.string().min(1),
  safeWaitDays: z.string().min(1),
  preventiveSteps: z.array(z.string().min(1)).min(1).transform((arr) => arr.slice(0, 5)),
});

const soilScanOutputSchema = z.object({
  soilType: z.string().min(1),
  pH: z.number().min(3.0).max(10.5),
  nitrogen: z.enum(['Low', 'Medium', 'High']),
  status: z.string().min(1),
  phosphorus: z.enum(['Low', 'Medium', 'High']).optional(),
  potassium: z.enum(['Low', 'Medium', 'High']).optional(),
  organicMatter: z.string().optional(),
  recommendations: z.array(z.string().min(1)).min(1).transform((arr) => arr.slice(0, 6)),
  suitableCrops: z.array(z.string().min(1)).min(1).transform((arr) => arr.slice(0, 6)),
});

const marketAdvisoryQuerySchema = z.object({
  district: z
    .string()
    .trim()
    .min(2, 'District must be at least 2 characters.')
    .max(80, 'District must be under 80 characters.')
    .optional(),
  village: z
    .string()
    .trim()
    .min(2, 'Village must be at least 2 characters.')
    .max(80, 'Village must be under 80 characters.')
    .optional(),
  state: z.string().trim().max(80).optional(),
  soil: z
    .string()
    .trim()
    .min(2, 'Soil type must be at least 2 characters.')
    .max(80, 'Soil type must be under 80 characters.')
    .optional(),
  acres: z.coerce.number().positive().max(10000).optional(),
  budget: z.coerce.number().nonnegative().max(100000000).optional(),
  language: z.string().trim().default('en'),
});

const multiCropPlanBodySchema = z.object({
  landSize: z.coerce
    .number({ invalid_type_error: 'landSize must be a valid number.' })
    .positive('landSize must be greater than 0.')
    .max(100000, 'landSize is too large.')
    .optional(),
  landUnit: z
    .string()
    .trim()
    .transform((v) => normalizeLandUnit(v))
    .refine((v) => LAND_UNITS.includes(v), {
      message: 'landUnit must be acres, guntas, or hectares.',
    })
    .default('acres'),
  district: z.string().trim().max(80).optional(),
  state: z.string().trim().max(80).optional(),
  village: z.string().trim().max(80).optional(),
  lat: z.coerce.number().min(-90).max(90).optional(),
  lon: z.coerce.number().min(-180).max(180).optional(),
  budget: z.coerce.number().nonnegative().max(100000000).optional(),
  language: z.string().trim().default('en'),
});

const multiCropLayerOutputSchema = z.object({
  cropName: z.string().min(1),
  areaPercent: z.number().min(5).max(85),
  rowSpacing: z.string().min(1),
  plantSpacing: z.string().min(1),
  seedQuantityForPlot: z.string().min(1),
  reason: z.string().min(1),
});

const multiCropPlanOutputSchema = z.object({
  soilSummary: z.object({
    soilType: z.string().min(1),
    moistureAndDrainage: z.string().min(1),
    suitability: z.string().min(1),
  }),
  layers: z.object({
    topLayer: multiCropLayerOutputSchema,
    middleLayer: multiCropLayerOutputSchema,
    groundLayer: multiCropLayerOutputSchema,
  }),
  sowingSteps: z.array(z.string().min(1)).min(1).transform((arr) => arr.slice(0, 6)),
  expectedOutcome: z.object({
    waterSavings: z.string().min(1),
    riskReduction: z.string().min(1),
  }),
});

const plotPlanRequestSchema = z.object({
  mainCrop: z.string().trim().min(2, 'Main crop is required.').max(100),
  soil: z.string().trim().min(2, 'Soil type is required.').max(80).optional(),
  district: z.string().trim().min(2, 'District is required.').max(80).optional(),
  acres: z.coerce.number().positive('Acres must be greater than 0.').max(10000).optional(),
  budget: z.coerce.number().nonnegative().max(100000000).optional(),
  language: z.string().trim().default('en'),
});

const canopyLayerOutputSchema = z.object({
  crop: z.string().min(1),
  rowSpacing: z.string().min(1),
  plantSpacing: z.string().min(1),
  benefit: z.string().min(1),
});

const timelineStepSchema = z.object({
  day: z.string().min(1),
  title: z.string().min(1),
  detail: z.string().min(1),
});

const plotPlanOutputSchema = z.object({
  topLayer: canopyLayerOutputSchema,
  middleLayer: canopyLayerOutputSchema,
  groundLayer: canopyLayerOutputSchema,
  estimatedInputCostINR: z.number().nonnegative(),
  timeline: z.array(timelineStepSchema).min(1).transform((arr) => arr.slice(0, 4)),
});

const marketPlanOutputSchema = z.object({
  glutWarningMessage: z.string().min(1),
  riskyCrops: z.array(z.string()).transform((arr) => arr.slice(0, 6)),
  topCrops: z
    .array(
      z.object({
        crop: z.string().min(1),
        matchPercent: z.number().min(1).max(100),
        estimatedProfitPerAcreINR: z.number().nonnegative(),
        estimatedInputCostINR: z.number().nonnegative(),
        expectedYieldQuintalsPerAcre: z.number().positive(),
        marketPricePerQuintalINR: z.number().positive(),
        priceTrendPercent: z.number().nullable().optional(),
        priceHistoryPoints: z.array(z.number().positive()).transform((arr) => arr.slice(0, 8)).optional(),
        durationDays: z.number().int().positive(),
        glutRisk: z.enum(['Low', 'Medium', 'High']),
        reason: z.string().min(1),
        layers: z.object({
          topLayer: canopyLayerOutputSchema,
          middleLayer: canopyLayerOutputSchema,
          groundLayer: canopyLayerOutputSchema,
        }),
        timeline: z.array(timelineStepSchema).min(1).transform((arr) => arr.slice(0, 4)),
      })
    )
    .min(1)
    .transform((arr) => arr.slice(0, 5)),
});

const ttsSchema = z.object({
  text: z
    .string()
    .trim()
    .min(1, 'Text is required for speech synthesis.')
    .max(2000, 'Text must be 2000 characters or fewer.'),
  language: z.string().trim().default('en'),
  voice: z.enum(ALLOWED_TTS_VOICES).default('Kore'),
  format: z.enum(['json', 'buffer']).default('json'),
});

// --- Helpers ---

/**
 * Strips an optional trailing `SUGGESTED_ACTION:/app/...` tag from Krishi AI output
 * and validates the route against the allowlist.
 */
function parseReplyAndSuggestedAction(rawText) {
  const text = (rawText || '').trim();
  const match = text.match(/(?:^|\n)SUGGESTED_ACTION:\s*(\/[a-zA-Z0-9/_-]+)\s*$/);
  if (!match) {
    return { reply: text, suggestedAction: null };
  }

  const candidateRoute = match[1].trim();
  const cleanedReply = text.slice(0, match.index).trim();
  const suggestedAction = ALLOWED_ACTION_ROUTES.has(candidateRoute) ? candidateRoute : null;

  return { reply: cleanedReply, suggestedAction };
}

// --- POST /api/krishi-ai ---
// Dual-role Krishi AI (App Guide + Grounded Farming Assistant) powered by gemini-4-hydrogen (v1) + Google Search
router.post('/krishi-ai', aiRateLimiter, optionalAuth, async (req, res, next) => {
  try {
    const parsed = krishiAiSchema.parse(req.body);
    const farmerRecord = req.user?.phone ? await getFarmerRecord(req.user.phone) : null;

    const requestedLang = parsed.language || farmerRecord?.language || 'en';
    const lang = resolveLanguage(requestedLang);
    if (!lang) {
      return res.status(400).json({
        success: false,
        error: `Unsupported language. Supported languages: ${SUPPORTED_LANGUAGES.join(', ')} (en, kn, hi, ta).`,
      });
    }

    const latestSoilScan = req.user?.phone
      ? await getLatestFarmerSoilScan(req.user.phone)
      : null;

    // Fetch live Open-Meteo weather & surface soil moisture if the farmer has a saved location or GPS
    let liveWeather = null;
    let weatherNote = 'Farmer location not saved yet; no live weather loaded.';
    if (
      farmerRecord?.district ||
      farmerRecord?.village ||
      farmerRecord?.state ||
      (typeof farmerRecord?.lat === 'number' && typeof farmerRecord?.lon === 'number')
    ) {
      try {
        liveWeather = await fetchLiveWeatherAndSoil({
          village: farmerRecord.village,
          district: farmerRecord.district,
          state: farmerRecord.state,
          lat: farmerRecord.lat ?? undefined,
          lon: farmerRecord.lon ?? undefined,
        });
        weatherNote = null;
      } catch (weatherErr) {
        weatherNote = `Live Open-Meteo weather temporarily unavailable (${weatherErr.message}).`;
      }
    }

    const farmerContextPayload = {
      currentRoute: parsed.currentRoute,
      authenticated: Boolean(req.user?.phone),
      farmerProfile: farmerRecord
        ? {
            name: farmerRecord.name || null,
            village: farmerRecord.village || null,
            taluk: farmerRecord.taluk || null,
            district: farmerRecord.district || null,
            state: farmerRecord.state || null,
            landSize: farmerRecord.landSize ?? farmerRecord.acres ?? null,
            landUnit: farmerRecord.landUnit || 'acres',
            acres: farmerRecord.acres ?? null,
            budgetINR: farmerRecord.budget ?? null,
            hasGpsLock:
              typeof farmerRecord.lat === 'number' && typeof farmerRecord.lon === 'number',
            selectedCropPlan: farmerRecord.selectedCropPlan || null,
          }
        : null,
      latestSoilScan: latestSoilScan
        ? {
            soilType: latestSoilScan.soilType,
            pH: latestSoilScan.pH,
            nitrogen: latestSoilScan.nitrogen,
            status: latestSoilScan.status,
            suitableCrops: latestSoilScan.suitableCrops,
            scannedAt: latestSoilScan.timestamp,
          }
        : null,
      liveWeatherOpenMeteo: liveWeather
        ? {
            resolvedLocation: liveWeather.location.resolvedName,
            state: liveWeather.location.state,
            observedAt: liveWeather.observedAt,
            temperatureC: liveWeather.weather.tempC,
            minTempC: liveWeather.weather.minTempC,
            maxTempC: liveWeather.weather.maxTempC,
            humidityPercent: liveWeather.weather.humidity,
            precipitationMm: liveWeather.weather.rainfallMm,
            condition: liveWeather.weather.condition,
            soilMoisturePercent: liveWeather.soilMoisture.percentage,
            soilMoistureStatus: liveWeather.soilMoisture.status,
          }
        : null,
      weatherStatusNote: weatherNote,
    };

    const systemInstruction = [
      'You are Krishi AI, the helpful farming assistant inside the KrishiPulse app.',
      `Always reply in the farmer's selected language: ${lang.name} (${lang.nativeName}, code: ${lang.code}) in simple, practical sentences.`,
      'You have two roles:',
      '(a) App Guide: Clearly explain how to use KrishiPulse features based on the farmer\'s currentRoute:',
      '- Home (/app/home): Voice Mic to ask questions aloud, Soil Photo Scan to check soil pH & nitrogen from a field photo, live weather/soil moisture chips, and Mandi Rates shortcut.',
      '- Market (/app/market): Live Mandi Rates, Glut Alerts to avoid oversupplied crops, top profitable crop comparisons, and switching crop plans.',
      '- Plot Map (/app/plot): Interactive 2D 60-30-10 Intercrop Blueprint (60% main crop, 30% intercrop, 10% marigold pest border), 3-step sowing timeline, acreage adjuster, and bottom voice Audio Guide.',
      '- Guide (/guide or /app/guide) & Top Bar: Switch languages between English, Kannada, Hindi, and Tamil, and listen to spoken instructions.',
      '(b) Farming Assistant: Answer crop, pest, soil, fertilizer, weather, government scheme, and live Indian mandi price questions using ONLY the farmer\'s real profile, latest soil scan, live Open-Meteo weather provided below, and live Google Search grounding results.',
      'STRICT HONESTY RULE: Never invent or fabricate numbers, soil test values, weather readings, or mandi rates. If live mandi rates, soil scans, or farmer profile details are missing or unavailable in Google Search results, say so honestly and tell the farmer how to check or add them.',
      'OPTIONAL NAVIGATION HINT: If the farmer asks how to find or use a specific KrishiPulse feature (such as mandi rates, glut alerts, plot blueprint, soil scan, voice mic, or language guide), append a final line in the exact format `SUGGESTED_ACTION:/app/market` (valid routes: /app/home, /app/market, /app/plot, /app/guide, /onboarding, /verify). Do not include that line unless navigation is helpful.',
    ].join('\n');

    const aiV1 = getGeminiV1Client();
    const requestPayload = {
      model: GEMINI_MODELS.CHAT_AND_VISION,
      system_instruction: systemInstruction,
      tools: [{ type: 'google_search' }],
      input: [
        'Real Farmer & Live Environment Context (JSON):',
        JSON.stringify(farmerContextPayload, null, 2),
        '',
        `Farmer Message: ${parsed.message}`,
      ].join('\n'),
    };

    if (parsed.previousInteractionId) {
      requestPayload.previous_interaction_id = parsed.previousInteractionId;
    }

    const interaction = await aiV1.interactions.create(requestPayload);
    const { reply, suggestedAction } = parseReplyAndSuggestedAction(interaction.output_text);
    const sources = extractGroundingSources(interaction);

    return res.status(200).json({
      success: true,
      reply,
      sources,
      suggestedAction,
      language: lang.code,
      languageName: lang.name,
      interactionId: interaction.id,
      model: GEMINI_MODELS.CHAT_AND_VISION,
    });
  } catch (err) {
    return next(err);
  }
});

// --- POST /api/ask ---
// Uses gemini-4-hydrogen on v1 Interactions API with Google Search grounding & real farmer data
router.post('/ask', aiRateLimiter, optionalAuth, async (req, res, next) => {
  try {
    const parsed = askSchema.parse(req.body);
    const queryText = parsed.query || parsed.question || parsed.message;
    const lang = resolveLanguage(parsed.language);

    if (!lang) {
      return res.status(400).json({
        success: false,
        error: `Unsupported language. Supported languages: ${SUPPORTED_LANGUAGES.join(', ')}.`,
      });
    }

    const farmerRecord = req.user?.phone ? await getFarmerRecord(req.user.phone) : null;
    const latestSoilScan = req.user?.phone
      ? await getLatestFarmerSoilScan(req.user.phone)
      : null;

    const effectiveDistrict = parsed.district || farmerRecord?.district || null;
    const effectiveVillage = farmerRecord?.village || null;
    const effectiveState = farmerRecord?.state || null;
    const effectiveSoilType = parsed.soilType || latestSoilScan?.soilType || null;

    let liveWeather = null;
    if (effectiveDistrict || effectiveVillage || effectiveState) {
      try {
        liveWeather = await fetchLiveWeatherAndSoil({
          village: effectiveVillage,
          district: effectiveDistrict,
          state: effectiveState,
        });
      } catch {
        liveWeather = null;
      }
    }

    const contextLines = [];
    if (farmerRecord?.name) contextLines.push(`Farmer Name: ${farmerRecord.name}`);
    if (effectiveVillage) contextLines.push(`Village: ${effectiveVillage}`);
    if (farmerRecord?.taluk) contextLines.push(`Taluk: ${farmerRecord.taluk}`);
    if (effectiveDistrict) contextLines.push(`District: ${effectiveDistrict}`);
    if (effectiveState) contextLines.push(`State: ${effectiveState}`);
    if (farmerRecord?.acres) contextLines.push(`Farm Size: ${farmerRecord.acres} acres`);
    if (effectiveSoilType) contextLines.push(`Soil Type: ${effectiveSoilType}`);
    if (latestSoilScan?.pH) {
      contextLines.push(
        `Latest Soil Scan: pH ${latestSoilScan.pH}, Nitrogen ${latestSoilScan.nitrogen}, Status: ${latestSoilScan.status}`
      );
    }
    if (liveWeather) {
      contextLines.push(
        `Live Weather (${liveWeather.location.resolvedName}): ${liveWeather.weather.tempC}°C, ${liveWeather.weather.condition}, Humidity ${liveWeather.weather.humidity}%, Surface Soil Moisture ${liveWeather.soilMoisture.percentage ?? 'N/A'}%`
      );
    }

    const userInput = contextLines.length
      ? `Real Farm Context:\n${contextLines.join('\n')}\n\nFarmer Question:\n${queryText}`
      : queryText;

    const aiV1 = getGeminiV1Client();
    const requestPayload = {
      model: GEMINI_MODELS.CHAT_AND_VISION,
      tools: [{ type: 'google_search' }],
      system_instruction: [
        'You are KrishiPulse, an expert Indian agricultural advisor helping smallholder farmers.',
        `Always reply strictly in ${lang.name} (${lang.nativeName}).`,
        'Give practical, safe, actionable farming guidance grounded in real context and Google Search results.',
        'Use familiar units (acres, quintals, kg/acre, INR/₹).',
        'Never invent data or fake mandi rates; if live rates are unavailable, state that honestly.',
        'Keep answers concise, clear, and easy to read aloud via text-to-speech.',
      ].join(' '),
      input: userInput,
    };

    if (parsed.previousInteractionId) {
      requestPayload.previous_interaction_id = parsed.previousInteractionId;
    }

    const interaction = await aiV1.interactions.create(requestPayload);
    const sources = extractGroundingSources(interaction);

    return res.status(200).json({
      success: true,
      answer: interaction.output_text || '',
      sources,
      language: lang.name,
      languageCode: lang.code,
      interactionId: interaction.id,
      model: GEMINI_MODELS.CHAT_AND_VISION,
    });
  } catch (err) {
    return next(err);
  }
});

// --- POST /api/soil-scan ---
// Accepts multer image <= 5MB, analyzes via gemini-4-hydrogen (v1), and persists scan in farmers.json
router.post(
  '/soil-scan',
  aiRateLimiter,
  optionalAuth,
  soilImageUpload,
  async (req, res, next) => {
    try {
      const file = extractUploadedImage(req);
      if (!file) {
        return res.status(400).json({
          success: false,
          error: 'Soil photo is required (multipart field: image, JPEG/PNG/WebP, max 5MB).',
        });
      }

      const body = soilScanBodySchema.parse(req.body || {});
      const lang = resolveLanguage(body.language);
      if (!lang) {
        return res.status(400).json({
          success: false,
          error: `Unsupported language. Supported languages: ${SUPPORTED_LANGUAGES.join(', ')}.`,
        });
      }

      const farmerRecord = req.user?.phone ? await getFarmerRecord(req.user.phone) : null;
      const effectiveDistrict = body.district || farmerRecord?.district || null;
      const effectiveState = farmerRecord?.state || null;

      const base64Image = file.buffer.toString('base64');
      const mimeType = file.mimetype === 'image/jpg' ? 'image/jpeg' : file.mimetype;

      const aiBeta = getGeminiBetaClient();
      const interaction = await aiBeta.interactions.create({
        model: GEMINI_MODELS.CHAT_AND_VISION,
        system_instruction: [
          'You are an expert Indian soil scientist for KrishiPulse.',
          'Analyze the uploaded soil photo visually (color, texture, aggregation, crusting, moisture cues) combined with the location context if provided.',
          'Provide visual screening estimates for soilType, pH (numeric 4.5-9.0), nitrogen (Low/Medium/High), status, phosphorus, potassium, organicMatter, practical recommendations, and suitableCrops.',
          `IMPORTANT LANGUAGE RULE: Write all farmer-facing text fields (status, organicMatter, recommendations, suitableCrops) strictly in ${lang.name} (${lang.nativeName}). Keep enum values nitrogen/phosphorus/potassium as Low/Medium/High and soilType clearly readable.`,
          'Clearly frame visual analysis as an AI screening estimate and advise laboratory soil testing for exact fertilizer dosing.',
        ].join(' '),
        input: [
          {
            type: 'text',
            text: effectiveDistrict
              ? `Analyze this soil sample photo from ${[effectiveDistrict, effectiveState].filter(Boolean).join(', ')}. Return the structured soil health assessment JSON.`
              : 'Analyze this soil sample photo. Return the structured soil health assessment JSON.',
          },
          {
            type: 'image',
            data: base64Image,
            mime_type: mimeType,
          },
        ],
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              soilType: {
                type: 'string',
                description: 'Classified soil type, e.g., Red Loamy, Black Cotton (Vertisol), Alluvial, Laterite, Sandy Loam.',
              },
              pH: {
                type: 'number',
                description: 'Estimated soil pH value between 4.0 and 9.5.',
              },
              nitrogen: {
                type: 'string',
                enum: ['Low', 'Medium', 'High'],
                description: 'Estimated nitrogen availability level.',
              },
              status: {
                type: 'string',
                description: 'Concise soil health summary status.',
              },
              phosphorus: {
                type: 'string',
                enum: ['Low', 'Medium', 'High'],
              },
              potassium: {
                type: 'string',
                enum: ['Low', 'Medium', 'High'],
              },
              organicMatter: {
                type: 'string',
                description: 'Estimated organic carbon / matter level.',
              },
              recommendations: {
                type: 'array',
                items: { type: 'string' },
                description: '2 to 5 actionable soil improvement tips.',
              },
              suitableCrops: {
                type: 'array',
                items: { type: 'string' },
                description: '3 to 5 crops well suited to this soil.',
              },
            },
            required: [
              'soilType',
              'pH',
              'nitrogen',
              'status',
              'recommendations',
              'suitableCrops',
            ],
          },
        },
      });

      const rawJson = parseModelJson(interaction.output_text, 'soil scan');
      const result = soilScanOutputSchema.parse(rawJson);

      const scanPayload = {
        district: effectiveDistrict,
        soilType: result.soilType,
        pH: Number(result.pH.toFixed(1)),
        nitrogen: result.nitrogen,
        status: result.status,
        phosphorus: result.phosphorus ?? null,
        potassium: result.potassium ?? null,
        organicMatter: result.organicMatter ?? null,
        recommendations: result.recommendations,
        suitableCrops: result.suitableCrops,
        timestamp: new Date().toISOString(),
      };

      // Persist real soil scan history to server/data/farmers.json for authenticated farmers
      if (req.user?.phone) {
        await addFarmerSoilScan(req.user.phone, scanPayload);
      }

      return res.status(200).json({
        success: true,
        ...scanPayload,
        disclaimer:
          'Visual AI screening estimate. Confirm with a Krishi Vigyan Kendra (KVK) soil health card test before heavy fertilizer application.',
        model: GEMINI_MODELS.CHAT_AND_VISION,
      });
    } catch (err) {
      return next(err);
    }
  }
);

// --- POST /api/leaf-scan ---
// Accepts a crop leaf / pest photo <= 5MB and returns AI disease/pest diagnosis scaled to farmer plot
router.post(
  '/leaf-scan',
  aiRateLimiter,
  optionalAuth,
  soilImageUpload,
  async (req, res, next) => {
    try {
      const file = extractUploadedImage(req);
      if (!file) {
        return res.status(400).json({
          success: false,
          error: 'Leaf or pest photo is required (multipart field: image or photo, JPEG/PNG/WebP, max 5MB).',
        });
      }

      const body = leafScanBodySchema.parse(req.body || {});
      const lang = resolveLanguage(body.language);
      if (!lang) {
        return res.status(400).json({
          success: false,
          error: `Unsupported language. Supported languages: ${SUPPORTED_LANGUAGES.join(', ')}.`,
        });
      }

      const farmerRecord = req.user?.phone ? await getFarmerRecord(req.user.phone) : null;
      const effectiveDistrict = body.district || farmerRecord?.district || null;
      const effectiveCrop =
        body.cropName ||
        farmerRecord?.selectedCropPlan?.mainCrop ||
        farmerRecord?.selectedCropPlan?.crop ||
        null;
      const effectiveAcres = farmerRecord?.acres || null;
      const effectiveBudget = farmerRecord?.budget ?? null;

      const base64Image = file.buffer.toString('base64');
      const mimeType = file.mimetype === 'image/jpg' ? 'image/jpeg' : file.mimetype;

      const aiBeta = getGeminiBetaClient();
      const interaction = await aiBeta.interactions.create({
        model: GEMINI_MODELS.CHAT_AND_VISION,
        system_instruction: [
          'You are KrishiPulse Crop Pathologist & Integrated Pest Management (IPM) advisor for Indian smallholder farmers.',
          'Visually inspect the uploaded crop/leaf photo for fungal leaf spot, blight, rust, viral curl, nutrient deficiency, or insect pest damage.',
          `IMPORTANT LANGUAGE RULE: Write ALL farmer-facing fields (cropDetected, issueName, symptomsObserved, organicTreatment, chemicalTreatment, dosageForPlot, safeWaitDays, preventiveSteps) strictly in ${lang.name} (${lang.nativeName}). Keep enum severity as one of: Healthy, Mild, Moderate, Urgent.`,
          'Scale dosageForPlot cleanly to the farmer’s plot acres if provided, and always prioritize low-cost organic/IPM remedies first alongside safe pre-harvest wait interval (safeWaitDays).',
        ].join('\n'),
        input: [
          {
            type: 'text',
            text: JSON.stringify({
              district: effectiveDistrict,
              reportedCrop: effectiveCrop,
              plotAcres: effectiveAcres,
              budgetINR: effectiveBudget,
              instruction:
                'Analyze this leaf/crop photo and return the structured pest & disease diagnosis JSON in the requested language.',
            }),
          },
          {
            type: 'image',
            data: base64Image,
            mime_type: mimeType,
          },
        ],
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              cropDetected: { type: 'string' },
              issueName: { type: 'string' },
              severity: { type: 'string', enum: ['Healthy', 'Mild', 'Moderate', 'Urgent'] },
              symptomsObserved: { type: 'string' },
              organicTreatment: { type: 'string' },
              chemicalTreatment: { type: 'string' },
              dosageForPlot: { type: 'string' },
              safeWaitDays: { type: 'string' },
              preventiveSteps: {
                type: 'array',
                items: { type: 'string' },
              },
            },
            required: [
              'cropDetected',
              'issueName',
              'severity',
              'symptomsObserved',
              'organicTreatment',
              'chemicalTreatment',
              'dosageForPlot',
              'safeWaitDays',
              'preventiveSteps',
            ],
          },
        },
      });

      const parsed = leafScanOutputSchema.parse(
        parseModelJson(interaction.output_text, 'leaf scan')
      );

      const leafPayload = {
        district: effectiveDistrict,
        cropDetected: parsed.cropDetected,
        issueName: parsed.issueName,
        severity: parsed.severity,
        symptomsObserved: parsed.symptomsObserved,
        organicTreatment: parsed.organicTreatment,
        chemicalTreatment: parsed.chemicalTreatment,
        dosageForPlot: parsed.dosageForPlot,
        safeWaitDays: parsed.safeWaitDays,
        preventiveSteps: parsed.preventiveSteps,
        timestamp: new Date().toISOString(),
      };

      if (req.user?.phone) {
        await addFarmerLeafScan(req.user.phone, leafPayload);
      }

      return res.status(200).json({
        success: true,
        ...leafPayload,
        model: GEMINI_MODELS.CHAT_AND_VISION,
      });
    } catch (err) {
      return next(err);
    }
  }
);

// --- GET /api/market-advisory?district=...&soil=... ---
// Uses live Open-Meteo weather + Google Search grounded mandi research + gemini-decision-1 (v1beta) glut/risk gating
router.get('/market-advisory', aiRateLimiter, optionalAuth, async (req, res, next) => {
  try {
    const query = marketAdvisoryQuerySchema.parse(req.query);
    const lang = resolveLanguage(query.language);

    if (!lang) {
      return res.status(400).json({
        success: false,
        error: `Unsupported language. Supported languages: ${SUPPORTED_LANGUAGES.join(', ')}.`,
      });
    }

    const farmerRecord = req.user?.phone ? await getFarmerRecord(req.user.phone) : null;
    const latestSoilScan = req.user?.phone
      ? await getLatestFarmerSoilScan(req.user.phone)
      : null;

    const districtInput = query.district || farmerRecord?.district || '';
    const villageInput = query.village || farmerRecord?.village || '';
    const stateInput = query.state
      ? normalizeIndianState(query.state)
      : farmerRecord?.state || '';
    const soilInput = query.soil || latestSoilScan?.soilType || null;
    const acresInput = query.acres || farmerRecord?.acres || null;
    const budgetInput = query.budget ?? farmerRecord?.budget ?? null;

    if (!districtInput && !villageInput) {
      return res.status(400).json({
        success: false,
        error: 'District is required for market advisory (pass ?district=... or save a farmer profile).',
      });
    }

    const locationLabel = [districtInput || villageInput, stateInput].filter(Boolean).join(', ');
    const districtStats = await getDistrictSowingStats(districtInput || villageInput);
    const activeCropName =
      farmerRecord?.selectedCropPlan?.mainCrop ||
      farmerRecord?.selectedCropPlan?.crop ||
      null;

    // 1. Live Open-Meteo weather & surface soil moisture
    let liveWeather = null;
    try {
      liveWeather = await fetchLiveWeatherAndSoil({
        village: villageInput,
        district: districtInput,
        state: stateInput,
        lat: farmerRecord?.lat ?? undefined,
        lon: farmerRecord?.lon ?? undefined,
      });
    } catch {
      liveWeather = null;
    }

    const aiV1 = getGeminiV1Client();

    // 2. Live Google Search grounding for real APMC / mandi rates & oversupply news
    const searchBriefInteraction = await aiV1.interactions.create({
      model: GEMINI_MODELS.CHAT_AND_VISION,
      tools: [{ type: 'google_search' }],
      system_instruction:
        'You are an agricultural market researcher. Use Google Search to gather current real APMC mandi prices, arrival volumes, recent price trends, and any crop glut or price crash reports for the requested Indian district/state. Never fabricate prices; state clearly when exact live rates are not found.',
      input: `Find current APMC mandi commodity prices, recent price trend percentages, arrival volumes, and any perishable crop oversupply or glut warnings for ${locationLabel}, India${soilInput ? ` suitable for ${soilInput} soil` : ''}. Summarize key real findings concisely.`,
    });

    const liveMandiResearch = searchBriefInteraction.output_text || '';
    const sources = extractGroundingSources(searchBriefInteraction);

    const marketDossier = {
      district: districtInput || villageInput,
      state: stateInput || null,
      village: villageInput || null,
      soilType: soilInput,
      acres: acresInput,
      budgetINR: budgetInput,
      farmerCurrentSelectedCrop: activeCropName,
      districtStats,
      liveWeatherOpenMeteo: liveWeather
        ? {
            temperatureC: liveWeather.weather.tempC,
            humidityPercent: liveWeather.weather.humidity,
            precipitationMm: liveWeather.weather.rainfallMm,
            condition: liveWeather.weather.condition,
            soilMoisturePercent: liveWeather.soilMoisture.percentage,
          }
        : null,
      liveMandiSearchSummary: liveMandiResearch,
    };

    // 3. Calibrated glut & risk gating using gemini-decision-1 on v1beta
    const aiBeta = getGeminiBetaClient();
    const decisionResult = await aiBeta.decisions.create({
      model: GEMINI_MODELS.DECISION,
      input: [
        {
          type: 'text',
          text: `Live Regional Agricultural Mandi & Weather Dossier:\n${JSON.stringify(marketDossier, null, 2)}`,
        },
      ],
      questions: {
        has_glut_risk: {
          type: 'noul',
          instructions:
            'Based on liveMandiSearchSummary and districtStats (real local farmer crop share), is there a significant market glut or oversupply risk for perishable or locally saturated crops in this district right now?',
        },
        glut_severity: {
          type: 'score',
          instructions:
            'Rate the severity of regional mandi glut risk considering liveMandiSearchSummary and districtStats crop concentration.',
          criteria: [
            'Low supply risk',
            'Moderate supply pressure',
            'High glut warning',
            'Severe price crash risk',
          ],
        },
        price_volatility_risk: {
          type: 'score',
          instructions:
            'Rate the expected farmgate price volatility risk for uncontracted perishable produce in this district.',
          criteria: [
            'Stable MSP or assured demand',
            'Mild seasonal fluctuation',
            'High perishable volatility',
            'Extreme distress-sale risk',
          ],
        },
        recommended_strategy: {
          type: 'choice',
          instructions:
            'Select the best risk-mitigation crop planning strategy for a farmer with this soilType and live mandi context.',
          criteria: {
            diversify_high_value:
              'Avoid oversupplied perishables and shift to higher-margin spices, pulses, or resilient horticulture.',
            staggered_sowing:
              'Stagger sowing windows by 3-4 weeks and split acreage across two crops to miss peak mandi glut.',
            contract_pulse_oilseed:
              'Focus on MSP-backed pulses or oilseeds with low perishability and storage resilience.',
            standard_staple:
              'Proceed with primary regional staple crops under normal market conditions.',
          },
        },
      },
    });

    const answers = decisionResult.answers || {};
    const glutNoul = answers.has_glut_risk;
    const glutSeverity = answers.glut_severity;
    const volatilityScore = answers.price_volatility_risk;
    const strategyChoice = answers.recommended_strategy;

    if (
      glutNoul?.type !== 'noul' ||
      typeof glutNoul.noul !== 'number' ||
      glutSeverity?.type !== 'score' ||
      typeof glutSeverity.score !== 'number' ||
      volatilityScore?.type !== 'score' ||
      typeof volatilityScore.score !== 'number' ||
      strategyChoice?.type !== 'choice' ||
      !strategyChoice.choice
    ) {
      const err = new Error('Gemini Decision 1 returned an incomplete risk evaluation.');
      err.statusCode = 502;
      throw err;
    }

    const glutProbability = Number(glutNoul.noul.toFixed(3));
    const glutConfidence =
      typeof glutNoul.confidence === 'number' ? Number(glutNoul.confidence.toFixed(3)) : null;
    const severityNumeric = Number(glutSeverity.score.toFixed(2));
    const volatilityNumeric = Number(volatilityScore.score.toFixed(2));
    const selectedStrategy = strategyChoice.choice;

    const glutWarningActive = glutProbability >= 0.55 || severityNumeric >= 1.5;
    const severityLabel =
      severityNumeric >= 2.5
        ? 'Severe'
        : severityNumeric >= 1.7
          ? 'High'
          : severityNumeric >= 0.9
            ? 'Moderate'
            : 'Low';

    // 4. Synthesize structured top crops & 3-layer multi-crop blueprints grounded in the live dossier + decision gate
    const advisoryInteraction = await aiV1.interactions.create({
      model: GEMINI_MODELS.CHAT_AND_VISION,
      system_instruction: [
        'You are KrishiPulse Market Intelligence & Multi-Crop Space Optimizer for Indian smallholder farmers.',
        'Use the live mandi search dossier, real local farmer crop saturation (districtStats), and the calibrated Gemini Decision 1 risk gate strictly when formulating your glut warning and crop recommendations.',
        'If districtStats shows high local crop concentration (>= 40% share across multiple farmers), highlight that oversupply risk and prioritize safer alternative crops.',
        `Respect the farmer's farm size (${acresInput ? `${acresInput} acres` : 'smallholder plot'}) and budget (${budgetInput != null ? `₹${budgetInput}` : 'not specified'}).`,
        `IMPORTANT LANGUAGE RULE: Write ALL farmer-facing text fields (glutWarningMessage, riskyCrops, crop names, reason, timeline day/title/detail, and layer crop/benefit) strictly in ${lang.name} (${lang.nativeName}).`,
        'For each recommended crop, design a compatible 3-layer multi-cropping blueprint: topLayer (tall canopy, ~3-4 ft row spacing), middleLayer (cash/pest-repellent inter-row strip, ~1-1.5 ft spacing), and groundLayer (nitrogen-fixing ground/root edge crop, ~6-8 in spacing), plus a 3-step sowing timeline.',
        'Only populate priceHistoryPoints if real recent historical price points were found in liveMandiSearchSummary; otherwise return an empty array []. Set priceTrendPercent to null if no real trend figure was found.',
      ].join(' '),
      input: JSON.stringify({
        marketDossier,
        calibratedRiskGate: {
          glutWarningActive,
          glutProbability,
          severityLabel,
          severityScore: severityNumeric,
          volatilityScore: volatilityNumeric,
          recommendedStrategy: selectedStrategy,
        },
        instruction:
          'Return JSON with glutWarningMessage, riskyCrops, and topCrops (3 to 4 glut-resilient crops with matchPercent, INR profit/input cost per acre, layers, and 3-step timeline).',
      }),
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            glutWarningMessage: { type: 'string' },
            riskyCrops: {
              type: 'array',
              items: { type: 'string' },
            },
            topCrops: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  crop: { type: 'string' },
                  matchPercent: { type: 'number' },
                  estimatedProfitPerAcreINR: { type: 'number' },
                  estimatedInputCostINR: { type: 'number' },
                  expectedYieldQuintalsPerAcre: { type: 'number' },
                  marketPricePerQuintalINR: { type: 'number' },
                  priceTrendPercent: { type: ['number', 'null'] },
                  priceHistoryPoints: {
                    type: 'array',
                    items: { type: 'number' },
                  },
                  durationDays: { type: 'integer' },
                  glutRisk: { type: 'string', enum: ['Low', 'Medium', 'High'] },
                  reason: { type: 'string' },
                  layers: {
                    type: 'object',
                    properties: {
                      topLayer: {
                        type: 'object',
                        properties: {
                          crop: { type: 'string' },
                          rowSpacing: { type: 'string' },
                          plantSpacing: { type: 'string' },
                          benefit: { type: 'string' },
                        },
                        required: ['crop', 'rowSpacing', 'plantSpacing', 'benefit'],
                      },
                      middleLayer: {
                        type: 'object',
                        properties: {
                          crop: { type: 'string' },
                          rowSpacing: { type: 'string' },
                          plantSpacing: { type: 'string' },
                          benefit: { type: 'string' },
                        },
                        required: ['crop', 'rowSpacing', 'plantSpacing', 'benefit'],
                      },
                      groundLayer: {
                        type: 'object',
                        properties: {
                          crop: { type: 'string' },
                          rowSpacing: { type: 'string' },
                          plantSpacing: { type: 'string' },
                          benefit: { type: 'string' },
                        },
                        required: ['crop', 'rowSpacing', 'plantSpacing', 'benefit'],
                      },
                    },
                    required: ['topLayer', 'middleLayer', 'groundLayer'],
                  },
                  timeline: {
                    type: 'array',
                    items: {
                      type: 'object',
                      properties: {
                        day: { type: 'string' },
                        title: { type: 'string' },
                        detail: { type: 'string' },
                      },
                      required: ['day', 'title', 'detail'],
                    },
                  },
                },
                required: [
                  'crop',
                  'matchPercent',
                  'estimatedProfitPerAcreINR',
                  'estimatedInputCostINR',
                  'expectedYieldQuintalsPerAcre',
                  'marketPricePerQuintalINR',
                  'durationDays',
                  'glutRisk',
                  'reason',
                  'layers',
                  'timeline',
                ],
              },
            },
          },
          required: ['glutWarningMessage', 'riskyCrops', 'topCrops'],
        },
      },
    });

    const parsedPlan = marketPlanOutputSchema.parse(
      parseModelJson(advisoryInteraction.output_text, 'market advisory')
    );

    const sortedCrops = [...parsedPlan.topCrops].sort(
      (a, b) => b.estimatedProfitPerAcreINR - a.estimatedProfitPerAcreINR
    );

    return res.status(200).json({
      success: true,
      district: locationLabel,
      soil: soilInput,
      language: lang.name,
      districtStats,
      sources,
      glutWarning: {
        active: glutWarningActive,
        severity: severityLabel,
        probability: glutProbability,
        confidence: glutConfidence,
        riskyCrops: parsedPlan.riskyCrops,
        message: parsedPlan.glutWarningMessage,
      },
      riskGate: {
        model: GEMINI_MODELS.DECISION,
        glutProbability,
        glutConfidence,
        glutSeverityScore: severityNumeric,
        priceVolatilityScore: volatilityNumeric,
        recommendedStrategy: selectedStrategy,
      },
      topCrops: sortedCrops,
      profitSummary: {
        topCrop: sortedCrops[0]?.crop || null,
        maxEstimatedProfitPerAcreINR: sortedCrops[0]?.estimatedProfitPerAcreINR || 0,
        currency: 'INR',
      },
    });
  } catch (err) {
    return next(err);
  }
});

// --- POST /api/plot-plan ---
// Generates a tailored 3-layer multi-crop spacing blueprint using gemini-4-hydrogen (v1)
router.post('/plot-plan', aiRateLimiter, optionalAuth, async (req, res, next) => {
  try {
    const parsed = plotPlanRequestSchema.parse(req.body);
    const lang = resolveLanguage(parsed.language);
    if (!lang) {
      return res.status(400).json({
        success: false,
        error: `Unsupported language. Supported languages: ${SUPPORTED_LANGUAGES.join(', ')}.`,
      });
    }

    const farmerRecord = req.user?.phone ? await getFarmerRecord(req.user.phone) : null;
    const latestSoilScan = req.user?.phone
      ? await getLatestFarmerSoilScan(req.user.phone)
      : null;

    const district = parsed.district || farmerRecord?.district || '';
    const soil = parsed.soil || latestSoilScan?.soilType || '';
    const acres = parsed.acres || farmerRecord?.acres || null;
    const budget = parsed.budget ?? farmerRecord?.budget ?? null;

    if (!district || !acres) {
      return res.status(400).json({
        success: false,
        error: 'District and land size (acres) are required to optimize a 3-layer plot plan.',
      });
    }

    const aiV1 = getGeminiV1Client();
    const interaction = await aiV1.interactions.create({
      model: GEMINI_MODELS.CHAT_AND_VISION,
      system_instruction: [
        'You are KrishiPulse Multi-Crop Space Optimizer for Indian smallholder farmers.',
        `Design a practical 3-layer small-plot blueprint tailored for ${acres} acres${soil ? ` of ${soil} soil` : ''} in ${district}${budget != null ? ` with a total seasonal budget of ₹${budget}` : ''}.`,
        'Include: topLayer (Tall canopy around 3–4 ft row spacing), middleLayer (Cash/pest-barrier inter-row strips around 1–1.5 ft), and groundLayer (Ground/root nitrogen-fixer along bed edges around 6–8 in), each with explicit rowSpacing, plantSpacing, and benefit.',
        `Write benefit and timeline text in ${lang.name}. Keep day tags concise like "Day 1: Sow", "Day 18: Weeding", "Day 45: Top Dress".`,
      ].join(' '),
      input: `Optimize a 3-layer multi-crop spacing blueprint anchored on ${parsed.mainCrop} for ${acres} acres${soil ? `, ${soil} soil` : ''}${budget != null ? `, ₹${budget} budget` : ''} in ${district}.`,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            topLayer: {
              type: 'object',
              properties: {
                crop: { type: 'string' },
                rowSpacing: { type: 'string' },
                plantSpacing: { type: 'string' },
                benefit: { type: 'string' },
              },
              required: ['crop', 'rowSpacing', 'plantSpacing', 'benefit'],
            },
            middleLayer: {
              type: 'object',
              properties: {
                crop: { type: 'string' },
                rowSpacing: { type: 'string' },
                plantSpacing: { type: 'string' },
                benefit: { type: 'string' },
              },
              required: ['crop', 'rowSpacing', 'plantSpacing', 'benefit'],
            },
            groundLayer: {
              type: 'object',
              properties: {
                crop: { type: 'string' },
                rowSpacing: { type: 'string' },
                plantSpacing: { type: 'string' },
                benefit: { type: 'string' },
              },
              required: ['crop', 'rowSpacing', 'plantSpacing', 'benefit'],
            },
            estimatedInputCostINR: { type: 'number' },
            timeline: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  day: { type: 'string' },
                  title: { type: 'string' },
                  detail: { type: 'string' },
                },
                required: ['day', 'title', 'detail'],
              },
            },
          },
          required: ['topLayer', 'middleLayer', 'groundLayer', 'estimatedInputCostINR', 'timeline'],
        },
      },
    });

    const plan = plotPlanOutputSchema.parse(
      parseModelJson(interaction.output_text, '3-layer plot plan')
    );

    return res.status(200).json({
      success: true,
      mainCrop: parsed.mainCrop,
      layers: {
        topLayer: plan.topLayer,
        middleLayer: plan.middleLayer,
        groundLayer: plan.groundLayer,
      },
      estimatedInputCostINR: plan.estimatedInputCostINR,
      timeline: plan.timeline,
      model: GEMINI_MODELS.CHAT_AND_VISION,
    });
  } catch (err) {
    return next(err);
  }
});

// --- POST /api/multi-crop-plan ---
// Multipart upload: land/soil photo (<=5MB) + landSize, landUnit, district, state, budget, language
// Step 1: gemini-4-hydrogen (v1) generates structured 3-layer multi-crop text plan in selected language
// Step 2: gemini-nano-banana-2.1 (v1) generates top-down farm layout diagram (or planImage: null on failure)
router.post(
  '/multi-crop-plan',
  aiRateLimiter,
  optionalAuth,
  soilImageUpload,
  async (req, res, next) => {
    try {
      const file = extractUploadedImage(req);
      if (!file) {
        return res.status(400).json({
          success: false,
          error: 'Land/soil photo is required (multipart field: photo or image, JPEG/PNG/WebP, max 5MB).',
        });
      }

      const body = multiCropPlanBodySchema.parse(req.body || {});
      const lang = resolveLanguage(body.language);
      if (!lang) {
        return res.status(400).json({
          success: false,
          error: `Unsupported language. Supported languages: ${SUPPORTED_LANGUAGES.join(', ')} (en, kn, hi, ta).`,
        });
      }

      const farmerRecord = req.user?.phone ? await getFarmerRecord(req.user.phone) : null;
      const district = body.district || farmerRecord?.district || '';
      const state = body.state
        ? normalizeIndianState(body.state)
        : farmerRecord?.state || '';
      const village = body.village || farmerRecord?.village || '';
      const lat = body.lat ?? farmerRecord?.lat ?? undefined;
      const lon = body.lon ?? farmerRecord?.lon ?? undefined;
      const budget = body.budget ?? farmerRecord?.budget ?? null;

      const rawLandSize = body.landSize ?? farmerRecord?.landSize ?? farmerRecord?.acres;
      const rawLandUnit = body.landSize != null
        ? body.landUnit
        : farmerRecord?.landUnit || 'acres';

      if (!rawLandSize || rawLandSize <= 0) {
        return res.status(400).json({
          success: false,
          error: 'landSize (greater than 0) is required to calculate plot quantities and spacing.',
        });
      }

      const normalizedAcres = convertLandToAcres(rawLandSize, rawLandUnit);

      // Fetch live Open-Meteo weather & surface soil moisture (supports GPS lat/lon fallback when district is omitted)
      let liveWeather = null;
      const hasLocationOrGps =
        Boolean(district || village || state) ||
        (typeof lat === 'number' && !Number.isNaN(lat) && typeof lon === 'number' && !Number.isNaN(lon));

      if (hasLocationOrGps) {
        try {
          liveWeather = await fetchLiveWeatherAndSoil({
            village,
            district,
            state,
            lat,
            lon,
          });
        } catch {
          liveWeather = null;
        }
      }

      const effectiveDistrict =
        district ||
        liveWeather?.location?.resolvedName ||
        (typeof lat === 'number' && typeof lon === 'number'
          ? `GPS (${lat.toFixed(3)}, ${lon.toFixed(3)})`
          : 'India (General Plot)');
      const effectiveState = state || liveWeather?.location?.state || '';

      const base64Image = file.buffer.toString('base64');
      const mimeType = file.mimetype === 'image/jpg' ? 'image/jpeg' : file.mimetype;

      const aiBeta = getGeminiBetaClient();

      // Step 1: Structured 3-layer multi-crop text plan via gemini-4-hydrogen (v1beta multimodal)
      const textPlanInteraction = await aiBeta.interactions.create({
        model: GEMINI_MODELS.CHAT_AND_VISION,
        system_instruction: [
          'You are KrishiPulse Multi-Crop Space Optimizer & Soil Scientist for Indian smallholder farmers.',
          'Analyze the uploaded field/soil photo visually alongside the exact plot size, Indian district/state, budget, and live Open-Meteo weather.',
          `IMPORTANT LANGUAGE RULE: Write ALL farmer-facing text fields (soilSummary values, cropName, rowSpacing, plantSpacing, seedQuantityForPlot, reason, sowingSteps, expectedOutcome) strictly in ${lang.name} (${lang.nativeName}).`,
          'Design a compatible 3-layer multi-cropping plan:',
          '- topLayer: Tall primary crop (3–4 ft row spacing)',
          '- middleLayer: Fast cash/pest-repellent intercrop (1–1.5 ft row spacing)',
          '- groundLayer: Root/nitrogen-fixing or bed-edge border crop (6–8 in spacing)',
          'Calculate seedQuantityForPlot accurately for the farmer’s exact normalized plot size in acres.',
        ].join('\n'),
        input: [
          {
            type: 'text',
            text: JSON.stringify({
              location: { village: village || null, district: effectiveDistrict, state: effectiveState || null },
              plotSize: {
                originalSize: rawLandSize,
                originalUnit: rawLandUnit,
                normalizedAcres,
              },
              budgetINR: budget,
              liveWeatherOpenMeteo: liveWeather
                ? {
                    tempC: liveWeather.weather.tempC,
                    humidityPercent: liveWeather.weather.humidity,
                    dailyRainMm: liveWeather.weather.dailyPrecipitationMm,
                    condition: liveWeather.weather.condition,
                    soilMoisturePercent: liveWeather.soilMoisture.percentage,
                    soilMoistureStatus: liveWeather.soilMoisture.status,
                  }
                : null,
              instruction:
                'Inspect the uploaded land/soil photo and return the complete 3-layer multi-crop plan JSON in the requested language.',
            }),
          },
          {
            type: 'image',
            data: base64Image,
            mime_type: mimeType,
          },
        ],
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              soilSummary: {
                type: 'object',
                properties: {
                  soilType: { type: 'string' },
                  moistureAndDrainage: { type: 'string' },
                  suitability: { type: 'string' },
                },
                required: ['soilType', 'moistureAndDrainage', 'suitability'],
              },
              layers: {
                type: 'object',
                properties: {
                  topLayer: {
                    type: 'object',
                    properties: {
                      cropName: { type: 'string' },
                      areaPercent: { type: 'number' },
                      rowSpacing: { type: 'string' },
                      plantSpacing: { type: 'string' },
                      seedQuantityForPlot: { type: 'string' },
                      reason: { type: 'string' },
                    },
                    required: [
                      'cropName',
                      'areaPercent',
                      'rowSpacing',
                      'plantSpacing',
                      'seedQuantityForPlot',
                      'reason',
                    ],
                  },
                  middleLayer: {
                    type: 'object',
                    properties: {
                      cropName: { type: 'string' },
                      areaPercent: { type: 'number' },
                      rowSpacing: { type: 'string' },
                      plantSpacing: { type: 'string' },
                      seedQuantityForPlot: { type: 'string' },
                      reason: { type: 'string' },
                    },
                    required: [
                      'cropName',
                      'areaPercent',
                      'rowSpacing',
                      'plantSpacing',
                      'seedQuantityForPlot',
                      'reason',
                    ],
                  },
                  groundLayer: {
                    type: 'object',
                    properties: {
                      cropName: { type: 'string' },
                      areaPercent: { type: 'number' },
                      rowSpacing: { type: 'string' },
                      plantSpacing: { type: 'string' },
                      seedQuantityForPlot: { type: 'string' },
                      reason: { type: 'string' },
                    },
                    required: [
                      'cropName',
                      'areaPercent',
                      'rowSpacing',
                      'plantSpacing',
                      'seedQuantityForPlot',
                      'reason',
                    ],
                  },
                },
                required: ['topLayer', 'middleLayer', 'groundLayer'],
              },
              sowingSteps: {
                type: 'array',
                items: { type: 'string' },
              },
              expectedOutcome: {
                type: 'object',
                properties: {
                  waterSavings: { type: 'string' },
                  riskReduction: { type: 'string' },
                },
                required: ['waterSavings', 'riskReduction'],
              },
            },
            required: ['soilSummary', 'layers', 'sowingSteps', 'expectedOutcome'],
          },
        },
      });

      const plan = multiCropPlanOutputSchema.parse(
        parseModelJson(textPlanInteraction.output_text, 'multi-crop plan')
      );

      // Step 2: Top-down 3-layer agricultural farm layout diagram via gemini-nano-banana-2.1
      let planImage = null;
      try {
        const diagramPrompt = [
          'Clean, flat top-down 2D architectural agricultural farm plot layout diagram on a warm off-white paper background (#F7F8F4), minimalist technical blueprint style.',
          `Show a rectangular ${normalizedAcres}-acre Indian smallholder plot divided into 3 alternating intercropped layers with clear clean labels:`,
          `1) Top Tall Crop Rows (${plan.layers.topLayer.areaPercent}%): ${plan.layers.topLayer.cropName}, spaced ${plan.layers.topLayer.rowSpacing} apart in deep forest green rows.`,
          `2) Middle Cash Intercrop Strips (${plan.layers.middleLayer.areaPercent}%): ${plan.layers.middleLayer.cropName}, spaced ${plan.layers.middleLayer.rowSpacing} between main rows in medium leaf green.`,
          `3) Ground / Border Crop (${plan.layers.groundLayer.areaPercent}%): ${plan.layers.groundLayer.cropName}, spaced ${plan.layers.groundLayer.rowSpacing} along bed edges and outer perimeter in warm marigold orange.`,
          'Include clean dimension arrows, a small North compass arrow in the corner, and a crisp bottom legend. No photorealistic clutter, no dark background.',
        ].join(' ');

        const imageInteraction = await aiBeta.interactions.create({
          model: GEMINI_MODELS.IMAGE_GEN,
          input: diagramPrompt,
          response_format: {
            type: 'image',
            aspect_ratio: '4:3',
            image_size: '1K',
          },
        });

        const imgOut = imageInteraction.output_image;
        if (imgOut?.data) {
          const outMime = imgOut.mime_type || 'image/png';
          planImage = `data:${outMime};base64,${imgOut.data}`;
        }
      } catch (imgErr) {
        console.warn('[multi-crop-plan] Diagram generation skipped:', imgErr.message);
        planImage = null;
      }

      const persistedRecord = {
        district: effectiveDistrict,
        state: effectiveState || null,
        landSize: rawLandSize,
        landUnit: rawLandUnit,
        acres: normalizedAcres,
        budget,
        language: lang.code,
        soilSummary: plan.soilSummary,
        layers: plan.layers,
        sowingSteps: plan.sowingSteps,
        expectedOutcome: plan.expectedOutcome,
        hasPlanImage: Boolean(planImage),
        createdAt: new Date().toISOString(),
      };

      if (req.user?.phone) {
        await saveFarmerMultiCropPlan(req.user.phone, persistedRecord);
      }

      return res.status(200).json({
        success: true,
        location: {
          village: village || null,
          district: effectiveDistrict,
          state: effectiveState || null,
        },
        plot: {
          landSize: rawLandSize,
          landUnit: rawLandUnit,
          acres: normalizedAcres,
        },
        language: lang.code,
        languageName: lang.name,
        soilSummary: plan.soilSummary,
        layers: plan.layers,
        sowingSteps: plan.sowingSteps,
        expectedOutcome: plan.expectedOutcome,
        planImage,
        models: {
          planner: GEMINI_MODELS.CHAT_AND_VISION,
          diagram: GEMINI_MODELS.IMAGE_GEN,
        },
      });
    } catch (err) {
      return next(err);
    }
  }
);

// --- POST /api/transcribe ---
// Server-side regional speech transcription via gemini-4-hydrogen (en, kn, hi, ta)
const transcribeBodySchema = z.object({
  language: z.string().trim().max(30).default('en'),
});

router.post(
  '/transcribe',
  aiRateLimiter,
  optionalAuth,
  voiceAudioUpload,
  async (req, res, next) => {
    try {
      const file = extractUploadedAudio(req);
      if (!file) {
        return res.status(400).json({
          success: false,
          error: 'Audio recording is required (multipart field: audio, max 5MB).',
        });
      }

      const body = transcribeBodySchema.parse(req.body || {});
      const lang = resolveLanguage(body.language);
      if (!lang) {
        return res.status(400).json({
          success: false,
          error: `Unsupported language. Supported languages: ${SUPPORTED_LANGUAGES.join(', ')}.`,
        });
      }

      const rawMime = (file.mimetype || 'audio/webm').toLowerCase().split(';')[0].trim();
      const mimeType = rawMime === 'audio/mp3' ? 'audio/mpeg' : rawMime;
      const base64Audio = file.buffer.toString('base64');

      const aiBeta = getGeminiBetaClient();
      const interaction = await aiBeta.interactions.create({
        model: GEMINI_MODELS.CHAT_AND_VISION,
        system_instruction: [
          'You are an accurate speech-to-text transcriber for Indian farmers.',
          `Expected spoken language: ${lang.name} (${lang.nativeName}) or code-mixed Indian English.`,
          'Return ONLY the exact spoken transcript in natural script without quotation marks, timestamps, or extra commentary.',
        ].join('\n'),
        input: [
          {
            type: 'text',
            text: `Transcribe this ${lang.name} farmer voice recording cleanly into text:`,
          },
          {
            type: 'audio',
            data: base64Audio,
            mime_type: mimeType,
          },
        ],
      });

      const transcript = (interaction.output_text || '')
        .trim()
        .replace(/^["'“”]+|["'“”]+$/g, '')
        .trim();

      if (!transcript) {
        const err = new Error('Could not detect speech in the recording. Please try again.');
        err.statusCode = 422;
        throw err;
      }

      return res.status(200).json({
        success: true,
        transcript,
        language: lang.code,
        languageName: lang.name,
        model: GEMINI_MODELS.CHAT_AND_VISION,
      });
    } catch (err) {
      return next(err);
    }
  }
);

// --- POST /api/tts ---
// Uses gemini-3.8-flash-tts on v1beta Interactions API (English, Kannada, Hindi, Tamil)
router.post('/tts', aiRateLimiter, optionalAuth, async (req, res, next) => {
  try {
    const parsed = ttsSchema.parse(req.body);
    const lang = resolveLanguage(parsed.language);

    if (!lang) {
      return res.status(400).json({
        success: false,
        error: `Unsupported language. Supported languages: ${SUPPORTED_LANGUAGES.join(', ')}.`,
      });
    }

    const aiBeta = getGeminiBetaClient();
    const interaction = await aiBeta.interactions.create({
      model: GEMINI_MODELS.TTS,
      input: [
        {
          type: 'user_input',
          content: [
            {
              type: 'text',
              text: parsed.text,
              annotations: [
                {
                  type: 'speech_metadata',
                  style: lang.ttsStyle,
                },
              ],
            },
          ],
        },
      ],
      response_format: {
        type: 'audio',
        mime_type: 'audio/wav',
      },
      generation_config: {
        speech_config: [
          {
            voice: parsed.voice,
          },
        ],
      },
    });

    const audioBase64 = interaction.output_audio?.data;
    const mimeType = interaction.output_audio?.mime_type || 'audio/wav';

    if (!audioBase64) {
      const err = new Error('TTS model did not return audio data.');
      err.statusCode = 502;
      throw err;
    }

    const wantsBinaryBuffer =
      parsed.format === 'buffer' ||
      (req.headers.accept && req.headers.accept.includes('audio/'));

    if (wantsBinaryBuffer) {
      const audioBuffer = Buffer.from(audioBase64, 'base64');
      res.setHeader('Content-Type', mimeType);
      res.setHeader('Content-Length', audioBuffer.length);
      res.setHeader('X-KrishiPulse-Language', lang.name);
      return res.status(200).send(audioBuffer);
    }

    return res.status(200).json({
      success: true,
      audioBase64,
      mimeType,
      language: lang.name,
      languageCode: lang.bcp47,
      voice: parsed.voice,
      model: GEMINI_MODELS.TTS,
    });
  } catch (err) {
    return next(err);
  }
});

export default router;
