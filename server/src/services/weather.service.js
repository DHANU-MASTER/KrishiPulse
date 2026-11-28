/**
 * Live geocoding, weather, and surface soil moisture via Open-Meteo (no API key required).
 * Supports villages, districts, and states across India + direct GPS coordinates.
 */

const GEOCODING_URL = 'https://geocoding-api.open-meteo.com/v1/search';
const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';
const REQUEST_TIMEOUT_MS = 10000;

const WMO_WEATHER_CODES = {
  0: 'Clear sky',
  1: 'Mainly clear',
  2: 'Partly cloudy',
  3: 'Overcast',
  45: 'Fog',
  48: 'Depositing rime fog',
  51: 'Light drizzle',
  53: 'Moderate drizzle',
  55: 'Dense drizzle',
  56: 'Light freezing drizzle',
  57: 'Dense freezing drizzle',
  61: 'Slight rain',
  63: 'Moderate rain',
  65: 'Heavy rain',
  66: 'Light freezing rain',
  67: 'Heavy freezing rain',
  71: 'Slight snowfall',
  73: 'Moderate snowfall',
  75: 'Heavy snowfall',
  77: 'Snow grains',
  80: 'Slight rain showers',
  81: 'Moderate rain showers',
  82: 'Violent rain showers',
  85: 'Slight snow showers',
  86: 'Heavy snow showers',
  95: 'Thunderstorm',
  96: 'Thunderstorm with slight hail',
  99: 'Thunderstorm with heavy hail',
};

function describeWeatherCode(code) {
  if (typeof code !== 'number') return 'Unknown';
  return WMO_WEATHER_CODES[code] || `WMO code ${code}`;
}

function classifySoilMoisture(volumetricM3PerM3) {
  if (typeof volumetricM3PerM3 !== 'number' || Number.isNaN(volumetricM3PerM3)) {
    return {
      percentage: null,
      volumetricM3PerM3: null,
      status: 'Unavailable',
      recommendation: 'Live surface soil moisture reading is currently unavailable from Open-Meteo.',
    };
  }

  const percentage = Math.round(volumetricM3PerM3 * 100);

  if (volumetricM3PerM3 >= 0.35) {
    return {
      percentage,
      volumetricM3PerM3: Number(volumetricM3PerM3.toFixed(3)),
      status: 'High',
      recommendation: 'Topsoil moisture is high; check field drainage and hold irrigation.',
    };
  }
  if (volumetricM3PerM3 >= 0.2) {
    return {
      percentage,
      volumetricM3PerM3: Number(volumetricM3PerM3.toFixed(3)),
      status: 'Optimal',
      recommendation: 'Surface soil moisture is in a healthy range for active crop growth.',
    };
  }
  if (volumetricM3PerM3 >= 0.12) {
    return {
      percentage,
      volumetricM3PerM3: Number(volumetricM3PerM3.toFixed(3)),
      status: 'Moderate',
      recommendation: 'Surface soil is drying; plan morning drip or furrow irrigation soon.',
    };
  }
  return {
    percentage,
    volumetricM3PerM3: Number(volumetricM3PerM3.toFixed(3)),
    status: 'Dry',
    recommendation: 'Topsoil is dry; schedule protective irrigation during cool hours and mulch rows.',
  };
}

async function fetchJsonWithTimeout(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!res.ok) {
      const err = new Error(`Open-Meteo returned HTTP ${res.status}`);
      err.statusCode = 502;
      throw err;
    }
    return await res.json();
  } catch (err) {
    if (err.name === 'AbortError') {
      const timeoutErr = new Error('Open-Meteo weather request timed out.');
      timeoutErr.statusCode = 504;
      throw timeoutErr;
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function searchGeocode(queryName, preferredState) {
  const params = new URLSearchParams({
    name: queryName,
    count: '8',
    language: 'en',
    format: 'json',
  });
  const data = await fetchJsonWithTimeout(`${GEOCODING_URL}?${params.toString()}`);
  const results = Array.isArray(data?.results) ? data.results : [];
  if (results.length === 0) return null;

  const inIndia = results.filter((r) => r.country_code === 'IN');
  if (inIndia.length > 0 && preferredState) {
    const stateLower = preferredState.trim().toLowerCase();
    const stateMatch = inIndia.find(
      (r) => typeof r.admin1 === 'string' && r.admin1.toLowerCase().includes(stateLower)
    );
    if (stateMatch) return stateMatch;
  }

  return inIndia[0] || results[0];
}

export async function geocodeLocation({ village, district, state }) {
  const cleanVillage = (village || '').trim();
  const cleanDistrict = (district || '').trim();
  const cleanState = (state || '').trim();

  const rawCandidates = [];

  if (cleanVillage && cleanDistrict && cleanState) {
    rawCandidates.push(`${cleanVillage}, ${cleanDistrict}, ${cleanState}, India`);
  }
  if (cleanVillage && cleanDistrict && cleanVillage.toLowerCase() !== cleanDistrict.toLowerCase()) {
    rawCandidates.push(`${cleanVillage}, ${cleanDistrict}`);
  }
  if (cleanVillage && cleanState) {
    rawCandidates.push(`${cleanVillage}, ${cleanState}, India`);
  }
  if (cleanDistrict && cleanState) {
    rawCandidates.push(`${cleanDistrict}, ${cleanState}, India`);
    rawCandidates.push(`${cleanDistrict}, ${cleanState}`);
  }
  if (cleanVillage) {
    rawCandidates.push(`${cleanVillage}, India`);
    rawCandidates.push(cleanVillage);
  }
  if (cleanDistrict) {
    rawCandidates.push(`${cleanDistrict}, India`);
    rawCandidates.push(cleanDistrict);
  }
  if (cleanState) {
    rawCandidates.push(`${cleanState}, India`);
  }

  const candidates = [...new Set(rawCandidates.filter(Boolean))];

  if (candidates.length === 0) {
    const err = new Error(
      'Location (district, village, or state) is required to fetch live weather.'
    );
    err.statusCode = 400;
    throw err;
  }

  for (const query of candidates) {
    const match = await searchGeocode(query, cleanState);
    if (match && typeof match.latitude === 'number' && typeof match.longitude === 'number') {
      return {
        name: match.name,
        admin1: match.admin1 || cleanState || null,
        admin2: match.admin2 || null,
        country: match.country || null,
        latitude: match.latitude,
        longitude: match.longitude,
        timezone: match.timezone || 'auto',
      };
    }
  }

  const err = new Error(
    `Could not geocode location "${[cleanVillage, cleanDistrict, cleanState].filter(Boolean).join(', ')}" via Open-Meteo.`
  );
  err.statusCode = 404;
  throw err;
}

function findNearestHourlySoilMoisture(hourly, currentTime) {
  const times = hourly?.time;
  const values = hourly?.soil_moisture_0_to_1cm;
  if (!Array.isArray(times) || !Array.isArray(values) || values.length === 0) {
    return null;
  }

  if (typeof currentTime === 'string') {
    const currentHourPrefix = currentTime.slice(0, 13); // YYYY-MM-DDTHH
    const idx = times.findIndex((t) => typeof t === 'string' && t.startsWith(currentHourPrefix));
    if (idx !== -1 && typeof values[idx] === 'number') {
      return values[idx];
    }
  }

  const firstNumeric = values.find((v) => typeof v === 'number' && !Number.isNaN(v));
  return typeof firstNumeric === 'number' ? firstNumeric : null;
}

export function computeMonsoonAlert(dailyPrecipitationArray) {
  if (!Array.isArray(dailyPrecipitationArray) || dailyPrecipitationArray.length === 0) {
    return {
      status: 'Normal',
      rainfall14dMm: 0,
      advice: '14-day rainfall outlook unavailable; monitor topsoil moisture before sowing.',
    };
  }

  const total = dailyPrecipitationArray.reduce(
    (sum, val) => (typeof val === 'number' && !Number.isNaN(val) ? sum + val : sum),
    0
  );
  const rainfall14dMm = Number(total.toFixed(1));

  if (rainfall14dMm >= 120) {
    return {
      status: 'Heavy Rain',
      rainfall14dMm,
      advice:
        'Heavy rainfall ahead over 14 days. Open drainage channels, use raised beds, and pivot to water-resilient intercrops.',
    };
  }

  if (rainfall14dMm < 15) {
    return {
      status: 'Delayed Rain',
      rainfall14dMm,
      advice:
        'Low 14-day rainfall expected. Pivot to drought-tolerant, short-duration crops with mulching and drip/protective irrigation.',
    };
  }

  return {
    status: 'Normal',
    rainfall14dMm,
    advice: 'Balanced 14-day rainfall outlook supports regular multi-layer seasonal sowing.',
  };
}

export function computeSevenDaySchedule(daily, soilMoistureInfo) {
  const times = Array.isArray(daily?.time) ? daily.time : [];
  const maxTemps = Array.isArray(daily?.temperature_2m_max) ? daily.temperature_2m_max : [];
  const minTemps = Array.isArray(daily?.temperature_2m_min) ? daily.temperature_2m_min : [];
  const rains = Array.isArray(daily?.precipitation_sum) ? daily.precipitation_sum : [];
  const winds = Array.isArray(daily?.wind_speed_10m_max) ? daily.wind_speed_10m_max : [];

  const count = Math.min(7, times.length);
  const schedule = [];

  for (let i = 0; i < count; i += 1) {
    const rainMm = typeof rains[i] === 'number' ? Number(rains[i].toFixed(1)) : 0;
    const maxWindKmh = typeof winds[i] === 'number' ? Number(winds[i].toFixed(1)) : 0;
    const tempMaxC = typeof maxTemps[i] === 'number' ? Number(maxTemps[i].toFixed(1)) : null;
    const tempMinC = typeof minTemps[i] === 'number' ? Number(minTemps[i].toFixed(1)) : null;

    let irrigationAction = 'Irrigate';
    if (rainMm >= 5 || (i === 0 && soilMoistureInfo?.status === 'High')) {
      irrigationAction = 'Skip';
    } else if (rainMm >= 2 || (i === 0 && soilMoistureInfo?.status === 'Optimal')) {
      irrigationAction = 'Light';
    }

    let sprayWindow = 'Good';
    if (rainMm >= 3 || maxWindKmh >= 18) {
      sprayWindow = 'Avoid';
    } else if (rainMm >= 1 || maxWindKmh >= 12) {
      sprayWindow = 'Caution';
    }

    schedule.push({
      date: times[i],
      tempMaxC,
      tempMinC,
      rainMm,
      maxWindKmh,
      irrigationAction,
      sprayWindow,
    });
  }

  return schedule;
}

export async function fetchLiveWeatherAndSoil({ village, district, state, lat, lon }) {
  const hasGpsCoords =
    typeof lat === 'number' &&
    typeof lon === 'number' &&
    !Number.isNaN(lat) &&
    !Number.isNaN(lon);

  const geo = hasGpsCoords
    ? {
        name:
          [village, district, state].filter(Boolean).join(', ') ||
          `GPS (${lat.toFixed(3)}, ${lon.toFixed(3)})`,
        admin1: state || null,
        admin2: null,
        country: 'India',
        latitude: lat,
        longitude: lon,
        timezone: 'auto',
        viaGps: true,
      }
    : await geocodeLocation({ village, district, state });

  const params = new URLSearchParams({
    latitude: String(geo.latitude),
    longitude: String(geo.longitude),
    current: 'temperature_2m,relative_humidity_2m,precipitation,weather_code,wind_speed_10m',
    hourly: 'soil_moisture_0_to_1cm',
    daily: 'temperature_2m_max,temperature_2m_min,precipitation_sum,wind_speed_10m_max',
    timezone: 'auto',
    forecast_days: '14',
  });

  const forecast = await fetchJsonWithTimeout(`${FORECAST_URL}?${params.toString()}`);
  const current = forecast?.current;

  if (!current || typeof current.temperature_2m !== 'number') {
    const err = new Error('Open-Meteo returned incomplete live weather data.');
    err.statusCode = 502;
    throw err;
  }

  const weatherCode = current.weather_code;
  const condition = describeWeatherCode(weatherCode);
  const rawSoilMoisture = findNearestHourlySoilMoisture(forecast?.hourly, current.time);
  const soilMoistureInfo = classifySoilMoisture(rawSoilMoisture);
  const dailyPrecipList = Array.isArray(forecast?.daily?.precipitation_sum)
    ? forecast.daily.precipitation_sum
    : [];
  const monsoonAlert = computeMonsoonAlert(dailyPrecipList);
  const dailySchedule = computeSevenDaySchedule(forecast?.daily, soilMoistureInfo);

  const todayMax = Array.isArray(forecast?.daily?.temperature_2m_max)
    ? forecast.daily.temperature_2m_max[0]
    : null;
  const todayMin = Array.isArray(forecast?.daily?.temperature_2m_min)
    ? forecast.daily.temperature_2m_min[0]
    : null;
  const todayRainSum = dailyPrecipList.length > 0 ? dailyPrecipList[0] : null;

  return {
    location: {
      queryVillage: village || null,
      queryDistrict: district || null,
      queryState: state || null,
      resolvedName: geo.name,
      state: geo.admin1,
      country: geo.country,
      latitude: geo.latitude,
      longitude: geo.longitude,
      timezone: forecast?.timezone || geo.timezone,
      viaGps: Boolean(geo.viaGps),
    },
    observedAt: current.time || new Date().toISOString(),
    source: 'Open-Meteo',
    weather: {
      tempC: Number(current.temperature_2m.toFixed(1)),
      minTempC: typeof todayMin === 'number' ? Number(todayMin.toFixed(1)) : null,
      maxTempC: typeof todayMax === 'number' ? Number(todayMax.toFixed(1)) : null,
      humidity:
        typeof current.relative_humidity_2m === 'number'
          ? Math.round(current.relative_humidity_2m)
          : null,
      rainfallMm:
        typeof current.precipitation === 'number'
          ? Number(current.precipitation.toFixed(1))
          : 0,
      dailyPrecipitationMm:
        typeof todayRainSum === 'number' ? Number(todayRainSum.toFixed(1)) : null,
      windKmh:
        typeof current.wind_speed_10m === 'number'
          ? Number(current.wind_speed_10m.toFixed(1))
          : null,
      weatherCode,
      condition,
    },
    soilMoisture: {
      ...soilMoistureInfo,
      depthCm: '0-1',
    },
    monsoonAlert,
    dailySchedule,
  };
}
