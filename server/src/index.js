import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { createApp } from './app.js';
import { env } from './config/env.js';
import { closeDbPool, getDbPool, isPostgresEnabled } from './storage/db.js';
import {
  checkFirestoreHealth,
  closeFirestoreClient,
  isFirestoreEnabled,
} from './storage/firestore.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = createApp();

if (process.env.NODE_ENV === 'production') {
  const clientDistPath = path.resolve(__dirname, '../../client/dist');
  const indexHtmlPath = path.join(clientDistPath, 'index.html');

  if (fs.existsSync(clientDistPath) && fs.existsSync(indexHtmlPath)) {
    app.use(express.static(clientDistPath));
    app.get(/^(?!\/api(?:\/|$)).*/, (_req, res) => {
      res.sendFile(indexHtmlPath);
    });
  } else {
    console.warn(`[KrishiPulse] client/dist not found at ${clientDistPath}`);
  }
}

const port = Number(process.env.PORT) || env.port || 3001;

const server = app.listen(port, '0.0.0.0', async () => {
  console.log(
    `[KrishiPulse] Backend server listening on http://0.0.0.0:${port} (${env.nodeEnv})`
  );
  console.log(`[KrishiPulse] CORS allowed origin: ${env.corsOrigin}`);
  if (isFirestoreEnabled()) {
    const fsHealth = await checkFirestoreHealth();
    if (fsHealth.connected) {
      console.log('[KrishiPulse] Google Cloud Firestore connected.');
    } else {
      console.error('[KrishiPulse] Firestore initialization failed:', fsHealth.error);
    }
  } else if (isPostgresEnabled()) {
    try {
      await getDbPool();
      console.log('[KrishiPulse] PostgreSQL connected & schema verified.');
    } catch (err) {
      console.error('[KrishiPulse] PostgreSQL initialization failed:', err.message);
    }
  } else {
    console.log(
      '[KrishiPulse] FIRESTORE_ENABLED / DATABASE_URL not set; using local JSON storage (DATA_DIR).'
    );
  }
  if (!env.getGeminiApiKey()) {
    console.warn(
      '[KrishiPulse] GEMINI_API_KEY is not set. Add it to server/.env before calling AI endpoints.'
    );
  }
});

function shutdown(signal) {
  console.log(`[KrishiPulse] Received ${signal}, shutting down gracefully...`);
  server.close(async () => {
    await Promise.allSettled([closeFirestoreClient(), closeDbPool()]);
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
