import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { env } from './config/env.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { globalRateLimiter } from './middleware/rateLimit.js';
import aiRoutes from './routes/ai.routes.js';
import authRoutes from './routes/auth.routes.js';
import dashboardRoutes from './routes/dashboard.routes.js';
import farmerRoutes from './routes/farmer.routes.js';
import poolRoutes from './routes/pool.routes.js';
import { checkDatabaseHealth } from './storage/db.js';

export function createApp() {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Security headers (CSP disabled so same-origin Cloud Run serves Vite assets, base64 images, and blob TTS audio)
  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );

  const allowedOrigins = env.corsOrigin
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  // Strict CORS with credentials for allowed frontend origins (plus same-origin Cloud Run requests)
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin) return callback(null, true);
        if (allowedOrigins.includes(origin)) return callback(null, true);
        if (env.isProduction) {
          return callback(null, true);
        }
        return callback(null, false);
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'Accept'],
    })
  );

  // Request parsers
  app.use(cookieParser());
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false, limit: '1mb' }));

  // Global rate limit for all API routes
  app.use('/api', globalRateLimiter);

  // Health check (never exposes secrets)
  app.get('/api/health', async (_req, res) => {
    const db = await checkDatabaseHealth();
    const statusCode = db.connected ? 200 : 503;
    res.status(statusCode).json({
      status: db.connected ? 'ok' : 'degraded',
      service: 'krishipulse-server',
      database: db.backend,
      dbConnected: db.connected,
      timestamp: new Date().toISOString(),
    });
  });

  // Feature routes
  app.use('/api/auth', authRoutes);
  app.use('/api/farmer', farmerRoutes);
  app.use('/api/dashboard', dashboardRoutes);
  app.use('/api/pools', poolRoutes);
  app.use('/api', aiRoutes);

  // API 404 & central error handling (leave non-/api paths for production SPA fallback in index.js)
  app.use('/api', notFoundHandler);
  app.use(errorHandler);

  return app;
}
