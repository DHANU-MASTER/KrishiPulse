import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';

const TOKEN_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export function signFarmerToken(phone) {
  return jwt.sign(
    {
      sub: phone,
      phone,
      role: 'farmer',
    },
    env.jwtSecret,
    {
      expiresIn: '7d',
      issuer: 'krishipulse-api',
      audience: 'krishipulse-client',
    }
  );
}

export function setAuthCookie(res, token) {
  res.cookie(env.cookieName, token, {
    httpOnly: true,
    secure: env.isProduction,
    sameSite: 'lax',
    maxAge: TOKEN_MAX_AGE_MS,
    path: '/',
  });
}

export function clearAuthCookie(res) {
  res.clearCookie(env.cookieName, {
    httpOnly: true,
    secure: env.isProduction,
    sameSite: 'lax',
    path: '/',
  });
}

function extractToken(req) {
  return req.cookies?.[env.cookieName] || null;
}

function verifyToken(token) {
  return jwt.verify(token, env.jwtSecret, {
    issuer: 'krishipulse-api',
    audience: 'krishipulse-client',
  });
}

export function requireAuth(req, res, next) {
  const token = extractToken(req);
  if (!token) {
    return res.status(401).json({
      success: false,
      error: 'Authentication required. Please verify OTP first.',
    });
  }

  try {
    const payload = verifyToken(token);
    req.user = {
      phone: payload.phone,
      role: payload.role,
    };
    return next();
  } catch {
    return res.status(401).json({
      success: false,
      error: 'Session expired or invalid. Please log in again.',
    });
  }
}

export function optionalAuth(req, _res, next) {
  const token = extractToken(req);
  if (token) {
    try {
      const payload = verifyToken(token);
      req.user = {
        phone: payload.phone,
        role: payload.role,
      };
    } catch {
      req.user = null;
    }
  }
  return next();
}
