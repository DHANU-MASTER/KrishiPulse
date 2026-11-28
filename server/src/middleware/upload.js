import multer from 'multer';

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5MB
export const MAX_AUDIO_BYTES = 5 * 1024 * 1024; // 5MB

const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

const ALLOWED_AUDIO_MIME_TYPES = new Set([
  'audio/webm',
  'audio/ogg',
  'audio/wav',
  'audio/x-wav',
  'audio/wave',
  'audio/mpeg',
  'audio/mp3',
  'audio/mp4',
  'audio/x-m4a',
  'audio/m4a',
  'audio/aac',
  'audio/flac',
]);

const storage = multer.memoryStorage();

function fileFilter(_req, file, cb) {
  const mime = (file.mimetype || '').toLowerCase();
  if (!ALLOWED_IMAGE_MIME_TYPES.has(mime)) {
    const err = new Error(
      'Unsupported file type. Upload a JPEG, PNG, or WebP soil photo (max 5MB).'
    );
    err.statusCode = 400;
    err.code = 'INVALID_IMAGE_TYPE';
    return cb(err, false);
  }
  return cb(null, true);
}

function audioFileFilter(_req, file, cb) {
  const baseMime = (file.mimetype || '').toLowerCase().split(';')[0].trim();
  if (!ALLOWED_AUDIO_MIME_TYPES.has(baseMime)) {
    const err = new Error(
      'Unsupported audio format. Upload WebM, OGG, WAV, MP3, or M4A audio (max 5MB).'
    );
    err.statusCode = 400;
    err.code = 'INVALID_AUDIO_TYPE';
    return cb(err, false);
  }
  return cb(null, true);
}

const uploader = multer({
  storage,
  limits: {
    fileSize: MAX_IMAGE_BYTES,
    files: 1,
  },
  fileFilter,
});

const audioUploader = multer({
  storage,
  limits: {
    fileSize: MAX_AUDIO_BYTES,
    files: 1,
  },
  fileFilter: audioFileFilter,
});

// Accepts standard multipart field names ('image', 'photo', or 'file') while capping to 1 file <= 5MB.
export const soilImageUpload = uploader.fields([
  { name: 'image', maxCount: 1 },
  { name: 'photo', maxCount: 1 },
  { name: 'file', maxCount: 1 },
]);

export const voiceAudioUpload = audioUploader.fields([
  { name: 'audio', maxCount: 1 },
  { name: 'file', maxCount: 1 },
  { name: 'recording', maxCount: 1 },
]);

export function extractUploadedImage(req) {
  if (req.file) return req.file;
  if (req.files && typeof req.files === 'object') {
    for (const key of ['image', 'photo', 'file']) {
      if (Array.isArray(req.files[key]) && req.files[key][0]) {
        return req.files[key][0];
      }
    }
  }
  return null;
}

export function extractUploadedAudio(req) {
  if (req.file) return req.file;
  if (req.files && typeof req.files === 'object') {
    for (const key of ['audio', 'file', 'recording']) {
      if (Array.isArray(req.files[key]) && req.files[key][0]) {
        return req.files[key][0];
      }
    }
  }
  return null;
}
