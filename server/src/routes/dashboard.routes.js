import { Router } from 'express';
import { z } from 'zod';
import { optionalAuth } from '../middleware/auth.js';
import { fetchLiveWeatherAndSoil } from '../services/weather.service.js';
import { getFarmerRecord } from '../storage/store.js';

const router = Router();

const dashboardQuerySchema = z.object({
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
  state: z
    .string()
    .trim()
    .min(2, 'State must be at least 2 characters.')
    .max(80, 'State must be under 80 characters.')
    .optional(),
  lat: z.coerce.number().min(-90).max(90).optional(),
  lon: z.coerce.number().min(-180).max(180).optional(),
});

// GET /api/dashboard?district=...&village=...&state=...&lat=...&lon=...
router.get('/', optionalAuth, async (req, res, next) => {
  try {
    const {
      district: queryDistrict,
      village: queryVillage,
      state: queryState,
      lat: queryLat,
      lon: queryLon,
    } = dashboardQuerySchema.parse(req.query);

    const farmerRecord = req.user?.phone ? await getFarmerRecord(req.user.phone) : null;
    const district = queryDistrict || farmerRecord?.district || '';
    const village = queryVillage || farmerRecord?.village || '';
    const state = queryState || farmerRecord?.state || '';
    const lat =
      typeof queryLat === 'number' && !Number.isNaN(queryLat)
        ? queryLat
        : farmerRecord?.lat ?? undefined;
    const lon =
      typeof queryLon === 'number' && !Number.isNaN(queryLon)
        ? queryLon
        : farmerRecord?.lon ?? undefined;

    if (!district && !village && !state && (typeof lat !== 'number' || typeof lon !== 'number')) {
      return res.status(400).json({
        success: false,
        error:
          'Provide lat/lon GPS coordinates or a district/village/state query parameter to fetch live weather.',
      });
    }

    const liveData = await fetchLiveWeatherAndSoil({ village, district, state, lat, lon });
    const humidity = liveData.weather.humidity;
    const dailyRainMm = liveData.weather.dailyPrecipitationMm;

    return res.status(200).json({
      success: true,
      district: district || liveData.location.resolvedName,
      village: village || null,
      state: state || liveData.location.state || null,
      location: liveData.location,
      updatedAt: liveData.observedAt,
      source: liveData.source,
      weather: liveData.weather,
      soilMoisture: liveData.soilMoisture,
      humidityRain: {
        humidityPercent: humidity,
        dailyPrecipitationMm: dailyRainMm,
        currentRainfallMm: liveData.weather.rainfallMm,
        status:
          typeof dailyRainMm === 'number' && dailyRainMm > 0
            ? `${dailyRainMm} mm rain`
            : 'Dry forecast',
      },
      monsoonAlert: liveData.monsoonAlert,
      dailySchedule: liveData.dailySchedule,
    });
  } catch (err) {
    return next(err);
  }
});

export default router;
