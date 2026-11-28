export const SUPPORTED_INDIAN_STATES = Object.freeze([
  'Karnataka',
  'Tamil Nadu',
  'Uttar Pradesh',
  'Madhya Pradesh',
  'Bihar',
  'Rajasthan',
  'Haryana',
  'Punjab',
  'Maharashtra',
]);

export const LAND_UNITS = Object.freeze(['acres', 'guntas', 'hectares']);

const STATE_ALIASES = {
  karnataka: 'Karnataka',
  ka: 'Karnataka',
  'tamil nadu': 'Tamil Nadu',
  tamilnadu: 'Tamil Nadu',
  tn: 'Tamil Nadu',
  'uttar pradesh': 'Uttar Pradesh',
  up: 'Uttar Pradesh',
  'madhya pradesh': 'Madhya Pradesh',
  mp: 'Madhya Pradesh',
  bihar: 'Bihar',
  br: 'Bihar',
  rajasthan: 'Rajasthan',
  rj: 'Rajasthan',
  haryana: 'Haryana',
  hr: 'Haryana',
  punjab: 'Punjab',
  pb: 'Punjab',
  maharashtra: 'Maharashtra',
  mh: 'Maharashtra',
};

export function normalizeIndianState(rawState) {
  if (!rawState || typeof rawState !== 'string') return '';
  const trimmed = rawState.trim();
  if (!trimmed) return '';
  const alias = STATE_ALIASES[trimmed.toLowerCase()];
  return alias || trimmed;
}

export function normalizeLandUnit(rawUnit) {
  const lower = (rawUnit || 'acres').toString().trim().toLowerCase();
  if (lower === 'gunta' || lower === 'guntas') return 'guntas';
  if (lower === 'hectare' || lower === 'hectares' || lower === 'ha') return 'hectares';
  return 'acres';
}

/**
 * Converts a farmer's land size & unit to acres:
 * - 1 acre = 40 guntas
 * - 1 hectare = 2.471 acres
 */
export function convertLandToAcres(landSize, landUnit = 'acres') {
  const numeric = Number(landSize);
  if (!Number.isFinite(numeric) || numeric <= 0) {
    return null;
  }
  const unit = normalizeLandUnit(landUnit);
  let acres = numeric;
  if (unit === 'guntas') {
    acres = numeric / 40;
  } else if (unit === 'hectares') {
    acres = numeric * 2.471;
  }
  return Number(acres.toFixed(4));
}
