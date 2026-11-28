import { GoogleGenAI } from '@google/genai';
import { env } from './env.js';

export const GEMINI_MODELS = Object.freeze({
  CHAT_AND_VISION: 'gemini-4-hydrogen',
  IMAGE_GEN: 'gemini-nano-banana-2.1',
  DECISION: 'gemini-decision-1',
  TTS: 'gemini-3.8-flash-tts',
});

let v1Client = null;
let betaClient = null;
let cachedKey = '';

function requireApiKey() {
  const apiKey = env.getGeminiApiKey();
  if (!apiKey) {
    const err = new Error(
      'AI service is not configured. Set GEMINI_API_KEY in server/.env.'
    );
    err.statusCode = 503;
    err.code = 'GEMINI_NOT_CONFIGURED';
    throw err;
  }
  return apiKey;
}

/**
 * Returns the v1 GoogleGenAI client for gemini-4-hydrogen & gemini-nano-banana-2.1 interactions.
 */
export function getGeminiV1Client() {
  const apiKey = requireApiKey();
  if (!v1Client || cachedKey !== apiKey) {
    if (cachedKey !== apiKey) betaClient = null;
    v1Client = new GoogleGenAI({ apiKey, apiVersion: 'v1' });
    cachedKey = apiKey;
  }
  return v1Client;
}

/**
 * Returns the v1beta GoogleGenAI client for gemini-decision-1 (Decisions API),
 * gemini-3.8-flash-tts (Speech Generation), and multimodal image/audio interactions.
 */
export function getGeminiBetaClient() {
  const apiKey = requireApiKey();
  if (!betaClient || cachedKey !== apiKey) {
    if (cachedKey !== apiKey) v1Client = null;
    betaClient = new GoogleGenAI({ apiKey, apiVersion: 'v1beta' });
    cachedKey = apiKey;
  }
  return betaClient;
}

/**
 * Scrubs any potential API key leakage from error messages before logging or responding.
 */
export function sanitizeErrorMessage(message) {
  let safe = typeof message === 'string' ? message : 'Unexpected AI service error';
  const apiKey = env.getGeminiApiKey();
  if (apiKey && safe.includes(apiKey)) {
    safe = safe.split(apiKey).join('[REDACTED]');
  }
  safe = safe.replace(/AIza[0-9A-Za-z_-]{20,}/g, '[REDACTED]');
  return safe;
}
