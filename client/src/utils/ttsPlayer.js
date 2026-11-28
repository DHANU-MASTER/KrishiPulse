import { getLanguageMeta } from '../data/translations.js';

export function speakWithBrowserFallback(text, languageCode, { onEnd, onError } = {}) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    onError?.('Speech playback unavailable on this device.');
    return null;
  }

  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    const meta = getLanguageMeta(languageCode);
    utterance.lang = meta.bcp47;
    utterance.rate = 0.95;

    const voices = window.speechSynthesis.getVoices();
    const matchedVoice =
      voices.find((v) => v.lang.toLowerCase() === meta.bcp47.toLowerCase()) ||
      voices.find((v) => v.lang.toLowerCase().startsWith(meta.code));
    if (matchedVoice) {
      utterance.voice = matchedVoice;
    }

    utterance.onend = () => onEnd?.();
    utterance.onerror = () => onEnd?.();
    window.speechSynthesis.speak(utterance);
    return utterance;
  } catch {
    onError?.('Unable to start browser speech playback.');
    return null;
  }
}

export function stopBrowserSpeech() {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}

export function createThumbnailDataUrl(file, maxWidth = 320) {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxWidth / img.width);
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve('');
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.72));
      };
      img.onerror = () => resolve('');
      img.src = String(reader.result || '');
    };
    reader.onerror = () => resolve('');
    reader.readAsDataURL(file);
  });
}

const TTS_DB_NAME = 'krishipulse_tts_cache_v1';
const TTS_STORE_NAME = 'clips';
const MAX_CACHED_CLIPS = 10;

function openTtsCacheDb() {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !('indexedDB' in window)) {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = window.indexedDB.open(TTS_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(TTS_STORE_NAME)) {
        db.createObjectStore(TTS_STORE_NAME, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open TTS cache DB'));
  });
}

export async function getCachedTtsAudio(key) {
  if (!key) return null;
  try {
    const db = await openTtsCacheDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(TTS_STORE_NAME, 'readonly');
      const req = tx.objectStore(TTS_STORE_NAME).get(key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
      tx.oncomplete = () => db.close();
    });
  } catch {
    return null;
  }
}

export async function setCachedTtsAudio(key, { audioBase64, mimeType = 'audio/wav' }) {
  if (!key || !audioBase64) return;
  try {
    const db = await openTtsCacheDb();
    await new Promise((resolve) => {
      const tx = db.transaction(TTS_STORE_NAME, 'readwrite');
      const store = tx.objectStore(TTS_STORE_NAME);
      store.put({
        key,
        audioBase64,
        mimeType,
        savedAt: Date.now(),
      });
      const allReq = store.getAll();
      allReq.onsuccess = () => {
        const items = Array.isArray(allReq.result) ? allReq.result : [];
        if (items.length > MAX_CACHED_CLIPS) {
          items
            .sort((a, b) => (a.savedAt || 0) - (b.savedAt || 0))
            .slice(0, items.length - MAX_CACHED_CLIPS)
            .forEach((old) => store.delete(old.key));
        }
      };
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    });
  } catch {
    // Ignore IndexedDB quota/privacy mode errors
  }
}
