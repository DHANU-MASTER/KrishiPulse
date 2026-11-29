import { getLanguageMeta } from '../data/translations.js';

async function handleJsonResponse(res) {
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (!res.ok) {
    const message =
      data?.error ||
      (Array.isArray(data?.details) && data.details[0]?.message) ||
      `Request failed (${res.status})`;
    const err = new Error(message);
    err.status = res.status;
    err.details = data?.details;
    throw err;
  }

  return data;
}

export async function sendOtp(phone) {
  const res = await fetch('/api/auth/send-otp', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone }),
  });
  return handleJsonResponse(res);
}

export async function verifyOtp(phone, otp) {
  const res = await fetch('/api/auth/verify-otp', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone, otp }),
  });
  return handleJsonResponse(res);
}

export async function fetchMe() {
  const res = await fetch('/api/auth/me', {
    method: 'GET',
    credentials: 'include',
  });
  return handleJsonResponse(res);
}

export async function updateAuthProfile(profile) {
  const res = await fetch('/api/auth/profile', {
    method: 'PATCH',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(profile),
  });
  return handleJsonResponse(res);
}

export async function verifyPhoneOtp(phone, otp) {
  const res = await fetch('/api/auth/verify-phone-otp', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone, otp }),
  });
  return handleJsonResponse(res);
}

export async function logoutSession() {
  const res = await fetch('/api/auth/logout', {
    method: 'POST',
    credentials: 'include',
  });
  return handleJsonResponse(res);
}

export async function saveFarmerProfile(profile) {
  const res = await fetch('/api/farmer/profile', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(profile),
  });
  return handleJsonResponse(res);
}

export async function parseFarmerVoice({ transcript, language = 'en' }) {
  const langMeta = getLanguageMeta(language);
  const res = await fetch('/api/farmer/parse-voice', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      transcript,
      language: langMeta.code,
    }),
  });
  return handleJsonResponse(res);
}

export async function fetchFarmerProfile() {
  const res = await fetch('/api/farmer/profile', {
    method: 'GET',
    credentials: 'include',
  });
  return handleJsonResponse(res);
}

export async function saveSelectedCropPlan(cropPlan) {
  const res = await fetch('/api/farmer/crop-plan', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(cropPlan),
  });
  return handleJsonResponse(res);
}

export async function fetchDashboard(paramsInput) {
  const opts =
    typeof paramsInput === 'string' ? { district: paramsInput } : paramsInput || {};
  const params = new URLSearchParams();
  if (opts.district) params.set('district', opts.district);
  if (opts.village) params.set('village', opts.village);
  if (opts.state) params.set('state', opts.state);
  if (typeof opts.lat === 'number' && !Number.isNaN(opts.lat)) {
    params.set('lat', String(opts.lat));
  }
  if (typeof opts.lon === 'number' && !Number.isNaN(opts.lon)) {
    params.set('lon', String(opts.lon));
  }

  const res = await fetch(`/api/dashboard?${params.toString()}`, {
    method: 'GET',
    credentials: 'include',
  });
  return handleJsonResponse(res);
}

export async function askAdvisor({ query, language, district, soilType, previousInteractionId }) {
  const langMeta = getLanguageMeta(language);
  const res = await fetch('/api/ask', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      query,
      language: langMeta.code,
      district,
      soilType,
      previousInteractionId,
    }),
  });
  return handleJsonResponse(res);
}

export async function askKrishiAi({
  message,
  language,
  currentRoute = '/app/home',
  previousInteractionId,
}) {
  const langMeta = getLanguageMeta(language);
  const res = await fetch('/api/krishi-ai', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message,
      language: langMeta.code,
      currentRoute,
      previousInteractionId,
    }),
  });
  return handleJsonResponse(res);
}

export async function scanSoilPhoto({ file, district, language }) {
  const langMeta = getLanguageMeta(language);
  const formData = new FormData();
  formData.append('image', file);
  if (district) formData.append('district', district);
  formData.append('language', langMeta.code);

  const res = await fetch('/api/soil-scan', {
    method: 'POST',
    credentials: 'include',
    body: formData,
  });
  return handleJsonResponse(res);
}

export async function scanLeafPhoto({ file, district, cropName, language }) {
  const langMeta = getLanguageMeta(language);
  const formData = new FormData();
  formData.append('image', file);
  if (district) formData.append('district', district);
  if (cropName) formData.append('cropName', cropName);
  formData.append('language', langMeta.code);

  const res = await fetch('/api/leaf-scan', {
    method: 'POST',
    credentials: 'include',
    body: formData,
  });
  return handleJsonResponse(res);
}

export async function fetchFarmerExpenses() {
  const res = await fetch('/api/farmer/expenses', {
    method: 'GET',
    credentials: 'include',
  });
  return handleJsonResponse(res);
}

export async function addFarmerExpense(payload) {
  const res = await fetch('/api/farmer/expenses', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return handleJsonResponse(res);
}

export async function deleteFarmerExpense(expenseId) {
  const res = await fetch(`/api/farmer/expenses/${encodeURIComponent(expenseId)}`, {
    method: 'DELETE',
    credentials: 'include',
  });
  return handleJsonResponse(res);
}

export async function parseFarmerExpenseVoice({ transcript, language }) {
  const langMeta = getLanguageMeta(language);
  const res = await fetch('/api/farmer/parse-expense', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ transcript, language: langMeta.code }),
  });
  return handleJsonResponse(res);
}

export async function fetchMarketAdvisory({ district, state, soil, acres, budget, language }) {
  const langMeta = getLanguageMeta(language);
  const params = new URLSearchParams();
  if (district) params.set('district', district);
  if (state) params.set('state', state);
  if (soil) params.set('soil', soil);
  if (acres) params.set('acres', String(acres));
  if (budget != null && budget !== '') params.set('budget', String(budget));
  params.set('language', langMeta.code);

  const res = await fetch(`/api/market-advisory?${params.toString()}`, {
    method: 'GET',
    credentials: 'include',
  });
  return handleJsonResponse(res);
}

export async function generatePlotPlan({ mainCrop, soil, district, acres, budget, language }) {
  const langMeta = getLanguageMeta(language);
  const res = await fetch('/api/plot-plan', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      mainCrop,
      soil,
      district,
      acres,
      budget,
      language: langMeta.code,
    }),
  });
  return handleJsonResponse(res);
}

export async function generateMultiCropPlan({
  photo,
  landSize,
  landUnit = 'acres',
  district,
  state,
  village,
  lat,
  lon,
  budget,
  language = 'en',
}) {
  const langMeta = getLanguageMeta(language);
  const formData = new FormData();
  formData.append('photo', photo);
  formData.append('landSize', String(landSize));
  formData.append('landUnit', landUnit);
  if (district) formData.append('district', district);
  if (state) formData.append('state', state);
  if (village) formData.append('village', village);
  if (typeof lat === 'number' && !Number.isNaN(lat)) formData.append('lat', String(lat));
  if (typeof lon === 'number' && !Number.isNaN(lon)) formData.append('lon', String(lon));
  if (budget != null && budget !== '') formData.append('budget', String(budget));
  formData.append('language', langMeta.code);

  const res = await fetch('/api/multi-crop-plan', {
    method: 'POST',
    credentials: 'include',
    body: formData,
  });
  return handleJsonResponse(res);
}

export async function transcribeAudio({ audioBlob, language = 'en' }) {
  const langMeta = getLanguageMeta(language);
  const formData = new FormData();
  const ext = (audioBlob?.type || '').includes('mp4')
    ? 'm4a'
    : (audioBlob?.type || '').includes('ogg')
    ? 'ogg'
    : 'webm';
  formData.append('audio', audioBlob, `voice-note.${ext}`);
  formData.append('language', langMeta.code);

  const res = await fetch('/api/transcribe', {
    method: 'POST',
    credentials: 'include',
    body: formData,
  });
  return handleJsonResponse(res);
}

export async function synthesizeSpeech({ text, language = 'en', voice = 'Kore' }) {
  const langMeta = getLanguageMeta(language);
  const res = await fetch('/api/tts', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      text,
      language: langMeta.code,
      voice,
      format: 'json',
    }),
  });
  return handleJsonResponse(res);
}

export async function fetchDistrictSowingStats({ district } = {}) {
  const params = new URLSearchParams();
  if (district) params.set('district', district);
  const res = await fetch(`/api/farmer/district-stats?${params.toString()}`, {
    method: 'GET',
    credentials: 'include',
  });
  return handleJsonResponse(res);
}

export async function fetchHarvestPools({ district, crop } = {}) {
  const params = new URLSearchParams();
  if (district) params.set('district', district);
  if (crop) params.set('crop', crop);
  const res = await fetch(`/api/pools?${params.toString()}`, {
    method: 'GET',
    credentials: 'include',
  });
  return handleJsonResponse(res);
}

export async function joinHarvestPool({ cropName, quantityQuintals, harvestDate, district, photo }) {
  const formData = new FormData();
  formData.append('cropName', cropName);
  formData.append('quantityQuintals', String(quantityQuintals));
  formData.append('harvestDate', harvestDate);
  if (district) formData.append('district', district);
  if (photo) formData.append('photo', photo);

  const res = await fetch('/api/pools/join', {
    method: 'POST',
    credentials: 'include',
    body: formData,
  });
  return handleJsonResponse(res);
}

export async function fetchPoolBulkQuote({ poolId, language = 'en' }) {
  const langMeta = getLanguageMeta(language);
  const res = await fetch(`/api/pools/${encodeURIComponent(poolId)}/bulk-quote`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ language: langMeta.code }),
  });
  return handleJsonResponse(res);
}

/**
 * Converts base64 WAV audio returned by /api/tts into an Object URL for browser playback.
 */
export function base64ToAudioUrl(base64, mimeType = 'audio/wav') {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: mimeType });
  return URL.createObjectURL(blob);
}
