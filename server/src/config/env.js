import crypto from 'node:crypto';
import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  CORS_ORIGIN: z.string().trim().min(1).default('http://localhost:5173'),
  JWT_SECRET: z.string().min(16).optional(),
  GEMINI_API_KEY: z.string().optional(),
  DATABASE_URL: z.string().optional(),
  DATABASE_SSL: z.enum(['true', 'false', 'require']).optional(),
  FIRESTORE_ENABLED: z.enum(['true', 'false']).optional(),
  FIRESTORE_PROJECT_ID: z.string().optional(),
  FIRESTORE_DATABASE_ID: z.string().optional(),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error(
    '[env] Invalid environment configuration:',
    parsed.error.flatten().fieldErrors
  );
  process.exit(1);
}

const isProduction = parsed.data.NODE_ENV === 'production';

// Generate an ephemeral dev-only fallback secret if JWT_SECRET is omitted locally.
// In production, refuse to start without an explicit strong secret.
let jwtSecret = parsed.data.JWT_SECRET;
if (!jwtSecret) {
  if (isProduction) {
    console.error('[env] JWT_SECRET is required in production.');
    process.exit(1);
  }
  jwtSecret = crypto.randomBytes(32).toString('hex');
  console.warn(
    '[env] JWT_SECRET not set; using an ephemeral development secret (sessions reset on restart).'
  );
}

export const env = Object.freeze({
  nodeEnv: parsed.data.NODE_ENV,
  isProduction,
  port: parsed.data.PORT,
  corsOrigin: parsed.data.CORS_ORIGIN,
  jwtSecret,
  cookieName: 'kp_token',
  // Getters keep sensitive credentials out of accidental JSON.stringify(env) / console.log(env)
  getGeminiApiKey() {
    return process.env.GEMINI_API_KEY?.trim() || '';
  },
  getDatabaseUrl() {
    return process.env.DATABASE_URL?.trim() || '';
  },
  getDatabaseSsl() {
    return process.env.DATABASE_SSL?.trim() || '';
  },
  isFirestoreEnabled() {
    if (process.env.FIRESTORE_ENABLED?.trim() === 'false') return false;
    return (
      process.env.FIRESTORE_ENABLED?.trim() === 'true' ||
      Boolean(process.env.FIRESTORE_PROJECT_ID?.trim())
    );
  },
  getFirestoreProjectId() {
    return process.env.FIRESTORE_PROJECT_ID?.trim() || '';
  },
  getFirestoreDatabaseId() {
    return process.env.FIRESTORE_DATABASE_ID?.trim() || '';
  },
});
