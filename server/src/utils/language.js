const LANGUAGE_MAP = {
  en: {
    code: 'en',
    bcp47: 'en-IN',
    name: 'English',
    nativeName: 'English',
    ttsStyle: 'warm, clear, and helpful Indian agricultural advisor speaking natural Indian English',
  },
  english: {
    code: 'en',
    bcp47: 'en-IN',
    name: 'English',
    nativeName: 'English',
    ttsStyle: 'warm, clear, and helpful Indian agricultural advisor speaking natural Indian English',
  },
  'en-in': {
    code: 'en',
    bcp47: 'en-IN',
    name: 'English',
    nativeName: 'English',
    ttsStyle: 'warm, clear, and helpful Indian agricultural advisor speaking natural Indian English',
  },
  'en-us': {
    code: 'en',
    bcp47: 'en-IN',
    name: 'English',
    nativeName: 'English',
    ttsStyle: 'warm, clear, and helpful Indian agricultural advisor speaking clear English',
  },
  kn: {
    code: 'kn',
    bcp47: 'kn-IN',
    name: 'Kannada',
    nativeName: 'ಕನ್ನಡ',
    ttsStyle: 'warm, clear, and respectful rural agricultural advisor speaking natural Kannada',
  },
  kannada: {
    code: 'kn',
    bcp47: 'kn-IN',
    name: 'Kannada',
    nativeName: 'ಕನ್ನಡ',
    ttsStyle: 'warm, clear, and respectful rural agricultural advisor speaking natural Kannada',
  },
  'kn-in': {
    code: 'kn',
    bcp47: 'kn-IN',
    name: 'Kannada',
    nativeName: 'ಕನ್ನಡ',
    ttsStyle: 'warm, clear, and respectful rural agricultural advisor speaking natural Kannada',
  },
  hi: {
    code: 'hi',
    bcp47: 'hi-IN',
    name: 'Hindi',
    nativeName: 'हिन्दी',
    ttsStyle: 'warm, clear, and respectful rural agricultural advisor speaking natural Hindi',
  },
  hindi: {
    code: 'hi',
    bcp47: 'hi-IN',
    name: 'Hindi',
    nativeName: 'हिन्दी',
    ttsStyle: 'warm, clear, and respectful rural agricultural advisor speaking natural Hindi',
  },
  'hi-in': {
    code: 'hi',
    bcp47: 'hi-IN',
    name: 'Hindi',
    nativeName: 'हिन्दी',
    ttsStyle: 'warm, clear, and respectful rural agricultural advisor speaking natural Hindi',
  },
  ta: {
    code: 'ta',
    bcp47: 'ta-IN',
    name: 'Tamil',
    nativeName: 'தமிழ்',
    ttsStyle: 'warm, clear, and respectful rural agricultural advisor speaking natural Tamil',
  },
  tamil: {
    code: 'ta',
    bcp47: 'ta-IN',
    name: 'Tamil',
    nativeName: 'தமிழ்',
    ttsStyle: 'warm, clear, and respectful rural agricultural advisor speaking natural Tamil',
  },
  'ta-in': {
    code: 'ta',
    bcp47: 'ta-IN',
    name: 'Tamil',
    nativeName: 'தமிழ்',
    ttsStyle: 'warm, clear, and respectful rural agricultural advisor speaking natural Tamil',
  },
};

export const SUPPORTED_LANGUAGES = ['English', 'Kannada', 'Hindi', 'Tamil'];

export const ALLOWED_TTS_VOICES = [
  'Kore',
  'Puck',
  'Aoede',
  'Charon',
  'Fenrir',
  'Leda',
  'Orus',
  'Zephyr',
];

export function resolveLanguage(input) {
  if (!input || typeof input !== 'string') {
    return LANGUAGE_MAP.en;
  }
  const normalized = input.trim().toLowerCase();
  return LANGUAGE_MAP[normalized] || null;
}
