import multer from 'multer';
import { ZodError } from 'zod';
import { sanitizeErrorMessage } from '../config/gemini.js';
import { env } from '../config/env.js';

export function notFoundHandler(req, res) {
  res.status(404).json({
    success: false,
    error: `Route not found: ${req.method} ${req.originalUrl}`,
  });
}

export function errorHandler(err, _req, res, _next) {
  if (err instanceof ZodError) {
    return res.status(400).json({
      success: false,
      error: 'Validation failed',
      details: err.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      })),
    });
  }

  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({
        success: false,
        error: 'Image exceeds the 5MB size limit.',
      });
    }
    return res.status(400).json({
      success: false,
      error: `Upload error: ${err.message}`,
    });
  }

  const statusCode =
    Number.isInteger(err.statusCode) && err.statusCode >= 400 && err.statusCode < 600
      ? err.statusCode
      : Number.isInteger(err.status) && err.status >= 400 && err.status < 600
        ? err.status
        : 500;

  const safeMessage = sanitizeErrorMessage(err.message);

  if (statusCode >= 500) {
    console.error('[error]', statusCode, safeMessage);
  }

  return res.status(statusCode).json({
    success: false,
    error:
      statusCode >= 500 && env.isProduction
        ? 'An internal server error occurred. Please try again.'
        : safeMessage,
  });
}
