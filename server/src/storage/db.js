import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { env } from '../config/env.js';
import { checkFirestoreHealth, isFirestoreEnabled } from './firestore.js';

const { Pool } = pg;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SCHEMA_FILE = path.join(__dirname, 'schema.sql');

let pool = null;
let poolUrl = '';
let schemaPromise = null;

export function isPostgresEnabled() {
  return Boolean(env.getDatabaseUrl());
}

function buildPoolConfig(databaseUrl) {
  const sslSetting = env.getDatabaseSsl();
  const isCloudSqlSocket = databaseUrl.includes('/cloudsql/');
  const requiresSsl =
    sslSetting === 'true' ||
    sslSetting === 'require' ||
    (!isCloudSqlSocket &&
      sslSetting !== 'false' &&
      env.isProduction &&
      !databaseUrl.includes('localhost') &&
      !databaseUrl.includes('127.0.0.1'));

  return {
    connectionString: databaseUrl,
    max: 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 8000,
    ...(requiresSsl ? { ssl: { rejectUnauthorized: false } } : {}),
  };
}

/**
 * Lazily initializes and caches the pg Pool and ensures KrishiPulse tables exist.
 */
export async function getDbPool() {
  const databaseUrl = env.getDatabaseUrl();
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is not configured.');
  }

  if (!pool || poolUrl !== databaseUrl) {
    if (pool) {
      await pool.end().catch(() => {});
    }
    pool = new Pool(buildPoolConfig(databaseUrl));
    pool.on('error', (err) => {
      console.error('[pg] Unexpected idle client error:', err.message);
    });
    poolUrl = databaseUrl;
    schemaPromise = null;
  }

  if (!schemaPromise) {
    schemaPromise = (async () => {
      const schemaSql = await fs.readFile(SCHEMA_FILE, 'utf8');
      await pool.query(schemaSql);
    })().catch((err) => {
      schemaPromise = null;
      throw err;
    });
  }

  await schemaPromise;
  return pool;
}

export async function dbQuery(text, params = []) {
  const activePool = await getDbPool();
  return activePool.query(text, params);
}

export async function withDbTransaction(fn) {
  const activePool = await getDbPool();
  const client = await activePool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function checkDatabaseHealth() {
  if (isFirestoreEnabled()) {
    return checkFirestoreHealth();
  }

  if (!isPostgresEnabled()) {
    return {
      backend: 'file',
      connected: true,
    };
  }

  try {
    await dbQuery('SELECT 1');
    return {
      backend: 'postgresql',
      connected: true,
    };
  } catch (err) {
    return {
      backend: 'postgresql',
      connected: false,
      error: err.message,
    };
  }
}

export async function closeDbPool() {
  if (pool) {
    const closing = pool;
    pool = null;
    poolUrl = '';
    schemaPromise = null;
    await closing.end();
  }
}
