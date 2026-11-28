import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { dbQuery, isPostgresEnabled, withDbTransaction } from './db.js';
import { getFirestoreClient, isFirestoreEnabled } from './firestore.js';
import { normalizePhone } from './store.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function getDataDir() {
  return process.env.DATA_DIR
    ? path.resolve(process.env.DATA_DIR)
    : path.resolve(__dirname, '../../data');
}

function getPoolsFile() {
  return path.join(getDataDir(), 'pools.json');
}

export function getPoolUploadsDir() {
  return path.join(getDataDir(), 'pool-uploads');
}

/** @type {Map<string, object>} */
const poolsStore = new Map();
let loadedDataDir = '';
let persistQueue = Promise.resolve();

function extractFirstName(fullName) {
  const clean = String(fullName || '').trim();
  if (!clean) return 'Farmer';
  return clean.split(/\s+/)[0];
}

function normalizePoolRecord(raw = {}) {
  const now = new Date().toISOString();
  const members = Array.isArray(raw.members)
    ? raw.members.map((m) => ({
        phone: normalizePhone(m.phone || ''),
        firstName: extractFirstName(m.firstName || m.name),
        village: String(m.village || '').trim(),
        quantityQuintals: Number(m.quantityQuintals) || 0,
        harvestDate: String(m.harvestDate || '').trim(),
        photoUrl: typeof m.photoUrl === 'string' && m.photoUrl ? m.photoUrl : null,
        joinedAt: m.joinedAt || now,
        updatedAt: m.updatedAt || now,
      }))
    : [];

  return {
    id: raw.id || crypto.randomUUID(),
    district: String(raw.district || '').trim(),
    cropName: String(raw.cropName || '').trim(),
    status: raw.status || 'open',
    members,
    lastQuote: raw.lastQuote || null,
    createdAt: raw.createdAt || now,
    updatedAt: raw.updatedAt || now,
  };
}

async function ensurePoolsLoaded() {
  const dataDir = getDataDir();
  if (loadedDataDir === dataDir) return;

  poolsStore.clear();
  try {
    await fs.mkdir(dataDir, { recursive: true });
    let raw = null;
    try {
      raw = await fs.readFile(getPoolsFile(), 'utf8');
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
    }

    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        for (const [id, record] of Object.entries(parsed)) {
          const normalized = normalizePoolRecord({ id, ...record });
          if (normalized.district && normalized.cropName) {
            poolsStore.set(normalized.id, normalized);
          }
        }
      }
    }
  } catch (err) {
    console.warn('[poolStore] Could not read pools.json, starting fresh:', err.message);
  } finally {
    loadedDataDir = dataDir;
  }
}

function persistPools() {
  persistQueue = persistQueue.then(async () => {
    const dataDir = getDataDir();
    const poolsFile = getPoolsFile();
    await fs.mkdir(dataDir, { recursive: true });
    const serialized = JSON.stringify(Object.fromEntries(poolsStore.entries()), null, 2);
    const tempFile = `${poolsFile}.tmp`;
    await fs.writeFile(tempFile, serialized, 'utf8');
    await fs.rename(tempFile, poolsFile);
  });
  return persistQueue;
}

export function formatPoolForClient(pool, requesterPhone = '') {
  const cleanRequester = requesterPhone ? normalizePhone(requesterPhone) : '';
  const members = Array.isArray(pool.members) ? pool.members : [];
  const totalQuintals = Number(
    members.reduce((sum, m) => sum + (Number(m.quantityQuintals) || 0), 0).toFixed(2)
  );
  const harvestDates = members
    .map((m) => m.harvestDate)
    .filter(Boolean)
    .sort();
  const villages = Array.from(new Set(members.map((m) => m.village).filter(Boolean)));

  return {
    id: pool.id,
    district: pool.district,
    cropName: pool.cropName,
    status: pool.status,
    totalQuintals,
    farmerCount: members.length,
    villages,
    targetHarvestWindow:
      harvestDates.length === 0
        ? null
        : harvestDates[0] === harvestDates[harvestDates.length - 1]
          ? harvestDates[0]
          : `${harvestDates[0]} – ${harvestDates[harvestDates.length - 1]}`,
    members: members.map((m) => ({
      firstName: m.firstName,
      village: m.village,
      quantityQuintals: m.quantityQuintals,
      harvestDate: m.harvestDate,
      photoUrl: m.photoUrl || null,
      isMe: Boolean(cleanRequester && m.phone === cleanRequester),
      updatedAt: m.updatedAt,
    })),
    lastQuote: pool.lastQuote || null,
    updatedAt: pool.updatedAt,
  };
}

function mapPgPoolRows(poolRow, memberRows = []) {
  return normalizePoolRecord({
    id: poolRow.id,
    district: poolRow.district,
    cropName: poolRow.crop_name,
    status: poolRow.status,
    lastQuote: poolRow.last_quote,
    createdAt:
      poolRow.created_at instanceof Date
        ? poolRow.created_at.toISOString()
        : poolRow.created_at,
    updatedAt:
      poolRow.updated_at instanceof Date
        ? poolRow.updated_at.toISOString()
        : poolRow.updated_at,
    members: memberRows.map((m) => ({
      phone: m.phone,
      firstName: m.first_name,
      village: m.village,
      quantityQuintals: Number(m.quantity_quintals),
      harvestDate: m.harvest_date,
      photoUrl: m.photo_url,
      joinedAt: m.joined_at instanceof Date ? m.joined_at.toISOString() : m.joined_at,
      updatedAt: m.updated_at instanceof Date ? m.updated_at.toISOString() : m.updated_at,
    })),
  });
}

function sortAndFormatPools(matching, preferredCrop, requesterPhone) {
  const targetCrop = String(preferredCrop || '').trim().toLowerCase();
  matching.sort((a, b) => {
    const aMatchesCrop = targetCrop && a.cropName.toLowerCase() === targetCrop ? 1 : 0;
    const bMatchesCrop = targetCrop && b.cropName.toLowerCase() === targetCrop ? 1 : 0;
    if (aMatchesCrop !== bMatchesCrop) return bMatchesCrop - aMatchesCrop;
    return b.members.length - a.members.length;
  });
  return matching.map((pool) => formatPoolForClient(pool, requesterPhone));
}

function toSlugKey(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'default';
}

export async function listPools({ district, preferredCrop, requesterPhone } = {}) {
  const targetDistrict = String(district || '').trim().toLowerCase();

  if (isFirestoreEnabled()) {
    const db = getFirestoreClient();
    const snap = targetDistrict
      ? await db.collection('harvest_pools').where('districtKey', '==', targetDistrict).get()
      : await db.collection('harvest_pools').where('status', '==', 'open').get();

    const matching = snap.docs
      .map((doc) => normalizePoolRecord({ id: doc.id, ...doc.data() }))
      .filter((pool) => pool.status === 'open');
    return sortAndFormatPools(matching, preferredCrop, requesterPhone);
  }

  if (isPostgresEnabled()) {
    const poolRes = targetDistrict
      ? await dbQuery(
          `SELECT * FROM harvest_pools
           WHERE status = 'open' AND LOWER(TRIM(district)) = $1`,
          [targetDistrict]
        )
      : await dbQuery(`SELECT * FROM harvest_pools WHERE status = 'open'`);

    if (poolRes.rows.length === 0) return [];

    const poolIds = poolRes.rows.map((p) => p.id);
    const memberRes = await dbQuery(
      `SELECT * FROM pool_members
       WHERE pool_id = ANY($1::uuid[])
       ORDER BY joined_at ASC`,
      [poolIds]
    );
    const membersByPool = new Map();
    for (const m of memberRes.rows) {
      if (!membersByPool.has(m.pool_id)) membersByPool.set(m.pool_id, []);
      membersByPool.get(m.pool_id).push(m);
    }
    const matching = poolRes.rows.map((p) =>
      mapPgPoolRows(p, membersByPool.get(p.id) || [])
    );
    return sortAndFormatPools(matching, preferredCrop, requesterPhone);
  }

  await ensurePoolsLoaded();
  const matching = [];
  for (const pool of poolsStore.values()) {
    if (pool.status !== 'open') continue;
    if (targetDistrict && pool.district.toLowerCase() !== targetDistrict) continue;
    matching.push(pool);
  }

  return sortAndFormatPools(matching, preferredCrop, requesterPhone);
}

export async function getPoolById(poolId) {
  const cleanId = String(poolId || '').trim();
  if (!cleanId) return null;

  if (isFirestoreEnabled()) {
    const db = getFirestoreClient();
    const doc = await db.collection('harvest_pools').doc(cleanId).get();
    if (!doc.exists) return null;
    return normalizePoolRecord({ id: doc.id, ...doc.data() });
  }

  if (isPostgresEnabled()) {
    const poolRes = await dbQuery('SELECT * FROM harvest_pools WHERE id = $1', [cleanId]);
    if (poolRes.rows.length === 0) return null;
    const memberRes = await dbQuery(
      'SELECT * FROM pool_members WHERE pool_id = $1 ORDER BY joined_at ASC',
      [cleanId]
    );
    return mapPgPoolRows(poolRes.rows[0], memberRes.rows);
  }

  await ensurePoolsLoaded();
  return poolsStore.get(cleanId) || null;
}

export async function savePoolPhotoBuffer(buffer, mimeType) {
  const uploadsDir = getPoolUploadsDir();
  await fs.mkdir(uploadsDir, { recursive: true });
  const ext =
    mimeType === 'image/png' ? 'png' : mimeType === 'image/webp' ? 'webp' : 'jpg';
  const filename = `${crypto.randomUUID()}.${ext}`;
  await fs.writeFile(path.join(uploadsDir, filename), buffer);
  return {
    filename,
    photoUrl: `/api/pools/photos/${filename}`,
  };
}

export async function joinOrUpdatePool({
  phone,
  farmerName,
  village,
  district,
  cropName,
  quantityQuintals,
  harvestDate,
  photoUrl = null,
}) {
  const normalizedPhone = normalizePhone(phone);
  const cleanDistrict = String(district || '').trim();
  const cleanCrop = String(cropName || '').trim();
  const cleanVillage = String(village || '').trim();
  const firstName = extractFirstName(farmerName);
  const numericQty = Number(Number(quantityQuintals).toFixed(2));
  const cleanHarvestDate = String(harvestDate).trim();

  if (isFirestoreEnabled()) {
    const db = getFirestoreClient();
    const docId = `open__${toSlugKey(cleanDistrict)}__${toSlugKey(cleanCrop)}`;
    const ref = db.collection('harvest_pools').doc(docId);

    return db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const now = new Date().toISOString();
      const poolExisted = snap.exists;
      const basePool = poolExisted
        ? normalizePoolRecord({ id: snap.id, ...snap.data() })
        : normalizePoolRecord({
            id: docId,
            district: cleanDistrict,
            cropName: cleanCrop,
            status: 'open',
            members: [],
            createdAt: now,
            updatedAt: now,
          });

      const members = Array.isArray(basePool.members) ? [...basePool.members] : [];
      const idx = members.findIndex((m) => m.phone === normalizedPhone);
      const memberExisted = idx !== -1;

      if (memberExisted) {
        const prevMember = members[idx];
        members[idx] = {
          ...prevMember,
          firstName,
          village: cleanVillage,
          quantityQuintals: numericQty,
          harvestDate: cleanHarvestDate,
          photoUrl: photoUrl || prevMember.photoUrl || null,
          updatedAt: now,
        };
      } else {
        members.push({
          phone: normalizedPhone,
          firstName,
          village: cleanVillage,
          quantityQuintals: numericQty,
          harvestDate: cleanHarvestDate,
          photoUrl: photoUrl || null,
          joinedAt: now,
          updatedAt: now,
        });
      }

      const nextDoc = {
        ...basePool,
        districtKey: cleanDistrict.toLowerCase(),
        cropKey: cleanCrop.toLowerCase(),
        members,
        updatedAt: now,
      };
      tx.set(ref, nextDoc);

      const action = memberExisted ? 'updated' : poolExisted ? 'joined' : 'created';
      return {
        action,
        pool: formatPoolForClient(nextDoc, normalizedPhone),
      };
    });
  }

  if (isPostgresEnabled()) {
    return withDbTransaction(async (client) => {
      const existingPoolRes = await client.query(
        `SELECT id FROM harvest_pools
         WHERE status = 'open'
           AND LOWER(TRIM(district)) = LOWER($1)
           AND LOWER(TRIM(crop_name)) = LOWER($2)
         LIMIT 1`,
        [cleanDistrict, cleanCrop]
      );
      const poolExisted = existingPoolRes.rows.length > 0;

      const poolUpsertRes = await client.query(
        `INSERT INTO harvest_pools (id, district, crop_name, status, updated_at)
         VALUES ($1, $2, $3, 'open', NOW())
         ON CONFLICT (LOWER(district), LOWER(crop_name)) WHERE status = 'open'
         DO UPDATE SET updated_at = NOW()
         RETURNING *`,
        [crypto.randomUUID(), cleanDistrict, cleanCrop]
      );
      const poolRow = poolUpsertRes.rows[0];

      const existingMemberRes = await client.query(
        `SELECT photo_url FROM pool_members WHERE pool_id = $1 AND phone = $2`,
        [poolRow.id, normalizedPhone]
      );
      const memberExisted = existingMemberRes.rows.length > 0;
      const effectivePhotoUrl = photoUrl || existingMemberRes.rows[0]?.photo_url || null;

      await client.query(
        `INSERT INTO pool_members (
           pool_id, phone, first_name, village, quantity_quintals, harvest_date, photo_url, updated_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())
         ON CONFLICT (pool_id, phone) DO UPDATE SET
           first_name = EXCLUDED.first_name,
           village = EXCLUDED.village,
           quantity_quintals = EXCLUDED.quantity_quintals,
           harvest_date = EXCLUDED.harvest_date,
           photo_url = EXCLUDED.photo_url,
           updated_at = NOW()`,
        [
          poolRow.id,
          normalizedPhone,
          firstName,
          cleanVillage,
          numericQty,
          cleanHarvestDate,
          effectivePhotoUrl,
        ]
      );

      const membersRes = await client.query(
        `SELECT * FROM pool_members WHERE pool_id = $1 ORDER BY joined_at ASC`,
        [poolRow.id]
      );
      const fullPool = mapPgPoolRows(poolRow, membersRes.rows);
      const action = memberExisted ? 'updated' : poolExisted ? 'joined' : 'created';
      return {
        action,
        pool: formatPoolForClient(fullPool, normalizedPhone),
      };
    });
  }

  await ensurePoolsLoaded();
  const now = new Date().toISOString();

  let targetPool = null;
  for (const existing of poolsStore.values()) {
    if (
      existing.status === 'open' &&
      existing.district.toLowerCase() === cleanDistrict.toLowerCase() &&
      existing.cropName.toLowerCase() === cleanCrop.toLowerCase()
    ) {
      targetPool = existing;
      break;
    }
  }

  let action = 'joined';

  if (!targetPool) {
    targetPool = normalizePoolRecord({
      id: crypto.randomUUID(),
      district: cleanDistrict,
      cropName: cleanCrop,
      status: 'open',
      members: [],
      createdAt: now,
      updatedAt: now,
    });
    action = 'created';
  }

  const existingMemberIdx = targetPool.members.findIndex((m) => m.phone === normalizedPhone);
  if (existingMemberIdx !== -1) {
    const prevMember = targetPool.members[existingMemberIdx];
    targetPool.members[existingMemberIdx] = {
      ...prevMember,
      firstName,
      village: cleanVillage,
      quantityQuintals: numericQty,
      harvestDate: cleanHarvestDate,
      photoUrl: photoUrl || prevMember.photoUrl || null,
      updatedAt: now,
    };
    action = 'updated';
  } else {
    targetPool.members.push({
      phone: normalizedPhone,
      firstName,
      village: cleanVillage,
      quantityQuintals: numericQty,
      harvestDate: cleanHarvestDate,
      photoUrl: photoUrl || null,
      joinedAt: now,
      updatedAt: now,
    });
  }

  targetPool.updatedAt = now;
  poolsStore.set(targetPool.id, targetPool);
  await persistPools();

  return {
    action,
    pool: formatPoolForClient(targetPool, normalizedPhone),
  };
}

export async function savePoolQuote(poolId, quoteData) {
  if (isFirestoreEnabled()) {
    const db = getFirestoreClient();
    const ref = db.collection('harvest_pools').doc(String(poolId || ''));
    const snap = await ref.get();
    if (!snap.exists) return null;
    const updatedAt = new Date().toISOString();
    await ref.update({ lastQuote: quoteData, updatedAt });
    return normalizePoolRecord({ id: snap.id, ...snap.data(), lastQuote: quoteData, updatedAt });
  }

  if (isPostgresEnabled()) {
    const res = await dbQuery(
      `UPDATE harvest_pools
       SET last_quote = $2::jsonb, updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [poolId, JSON.stringify(quoteData)]
    );
    if (res.rows.length === 0) return null;
    const memberRes = await dbQuery(
      'SELECT * FROM pool_members WHERE pool_id = $1 ORDER BY joined_at ASC',
      [poolId]
    );
    return mapPgPoolRows(res.rows[0], memberRes.rows);
  }

  await ensurePoolsLoaded();
  const pool = poolsStore.get(poolId);
  if (!pool) return null;
  pool.lastQuote = quoteData;
  pool.updatedAt = new Date().toISOString();
  poolsStore.set(poolId, pool);
  await persistPools();
  return pool;
}
