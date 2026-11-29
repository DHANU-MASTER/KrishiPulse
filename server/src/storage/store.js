import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { dbQuery, isPostgresEnabled, withDbTransaction } from './db.js';
import { getFirestoreClient, isFirestoreEnabled } from './firestore.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.resolve(__dirname, '../../data');
const FARMERS_FILE = path.join(DATA_DIR, 'farmers.json');
const LEGACY_PROFILES_FILE = path.join(DATA_DIR, 'profiles.json');

const OTP_TTL_MS = 5 * 60 * 1000; // 5 minutes
const MAX_OTP_ATTEMPTS = 5;
const MAX_SOIL_SCANS_PER_FARMER = 25;
const MAX_LEAF_SCANS_PER_FARMER = 25;
const MAX_MULTI_CROP_PLANS_PER_FARMER = 15;
const MAX_EXPENSES_PER_FARMER = 100;

/** @type {Map<string, { otp: string, expiresAt: number, attempts: number }>} */
const otpStore = new Map();

/** @type {Map<string, object>} */
const farmersStore = new Map();

let farmersLoaded = false;
let persistQueue = Promise.resolve();

export function normalizePhone(rawPhone) {
  const digits = String(rawPhone).replace(/\D/g, '');
  if (digits.length === 10) {
    return `+91${digits}`;
  }
  if (digits.length === 12 && digits.startsWith('91')) {
    return `+${digits}`;
  }
  return `+${digits}`;
}

export function generateAndStoreOtp(phone) {
  const normalizedPhone = normalizePhone(phone);
  const otp = crypto.randomInt(100000, 1000000).toString();
  const expiresAt = Date.now() + OTP_TTL_MS;

  otpStore.set(normalizedPhone, {
    otp,
    expiresAt,
    attempts: 0,
  });

  return {
    phone: normalizedPhone,
    otp,
    expiresInSeconds: Math.floor(OTP_TTL_MS / 1000),
  };
}

export function verifyStoredOtp(phone, submittedOtp) {
  const normalizedPhone = normalizePhone(phone);
  const record = otpStore.get(normalizedPhone);

  if (!record) {
    return { valid: false, reason: 'OTP not found or already used. Please request a new OTP.' };
  }

  if (Date.now() > record.expiresAt) {
    otpStore.delete(normalizedPhone);
    return { valid: false, reason: 'OTP has expired. Please request a new OTP.' };
  }

  if (record.attempts >= MAX_OTP_ATTEMPTS) {
    otpStore.delete(normalizedPhone);
    return { valid: false, reason: 'Too many invalid attempts. Please request a new OTP.' };
  }

  const expectedBuf = Buffer.from(record.otp, 'utf8');
  const providedBuf = Buffer.from(String(submittedOtp), 'utf8');

  const isMatch =
    expectedBuf.length === providedBuf.length &&
    crypto.timingSafeEqual(expectedBuf, providedBuf);

  if (!isMatch) {
    record.attempts += 1;
    otpStore.set(normalizedPhone, record);
    return { valid: false, reason: 'Invalid OTP.' };
  }

  otpStore.delete(normalizedPhone);
  return { valid: true, phone: normalizedPhone };
}

function normalizeFarmerRecord(phone, raw = {}) {
  const now = new Date().toISOString();
  const acres = raw.acres ?? null;
  const landSize = raw.landSize ?? acres;
  const landUnit = raw.landUnit || (landSize != null ? 'acres' : null);

  return {
    phone,
    name: raw.name || '',
    village: raw.village || '',
    taluk: raw.taluk || '',
    district: raw.district || '',
    state: raw.state || '',
    landSize,
    landUnit,
    acres,
    budget: raw.budget ?? null,
    lat: typeof raw.lat === 'number' ? raw.lat : null,
    lon: typeof raw.lon === 'number' ? raw.lon : null,
    language: raw.language || 'en',
    soilType: raw.soilType || '',
    irrigationType: raw.irrigationType || '',
    primaryCrops: Array.isArray(raw.primaryCrops) ? raw.primaryCrops : [],
    profileComplete: Boolean(raw.profileComplete || (raw.name && raw.district)),
    soilScans: Array.isArray(raw.soilScans) ? raw.soilScans : [],
    leafScans: Array.isArray(raw.leafScans) ? raw.leafScans : [],
    expenses: Array.isArray(raw.expenses) ? raw.expenses : [],
    multiCropPlans: Array.isArray(raw.multiCropPlans) ? raw.multiCropPlans : [],
    selectedCropPlan: raw.selectedCropPlan || null,
    createdAt: raw.createdAt || now,
    updatedAt: raw.updatedAt || now,
  };
}

async function ensureFarmersLoaded() {
  if (farmersLoaded) return;
  try {
    await fs.mkdir(DATA_DIR, { recursive: true });
    let raw = null;
    try {
      raw = await fs.readFile(FARMERS_FILE, 'utf8');
    } catch (err) {
      if (err.code === 'ENOENT') {
        try {
          raw = await fs.readFile(LEGACY_PROFILES_FILE, 'utf8');
        } catch {
          raw = null;
        }
      } else {
        throw err;
      }
    }

    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        for (const [phone, record] of Object.entries(parsed)) {
          const normalizedKey = normalizePhone(phone);
          farmersStore.set(normalizedKey, normalizeFarmerRecord(normalizedKey, record));
        }
      }
    }
  } catch (err) {
    console.warn('[store] Could not read farmers.json, starting fresh:', err.message);
  } finally {
    farmersLoaded = true;
  }
}

function persistFarmers() {
  persistQueue = persistQueue.then(async () => {
    await fs.mkdir(DATA_DIR, { recursive: true });
    const serialized = JSON.stringify(Object.fromEntries(farmersStore.entries()), null, 2);
    const tempFile = `${FARMERS_FILE}.tmp`;
    await fs.writeFile(tempFile, serialized, 'utf8');
    await fs.rename(tempFile, FARMERS_FILE);
  });
  return persistQueue;
}

function mapPgExpenseRow(row) {
  return {
    id: row.id,
    title: row.title,
    category: row.category,
    amountINR: Number(Number(row.amount_inr).toFixed(2)),
    date: row.expense_date,
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at,
  };
}

function mapPgFarmerRow(row, expenseRows = []) {
  return normalizeFarmerRecord(row.phone, {
    name: row.name,
    village: row.village,
    taluk: row.taluk,
    district: row.district,
    state: row.state,
    landSize: row.land_size != null ? Number(row.land_size) : null,
    landUnit: row.land_unit,
    acres: row.acres != null ? Number(row.acres) : null,
    budget: row.budget != null ? Number(row.budget) : null,
    lat: row.lat != null ? Number(row.lat) : null,
    lon: row.lon != null ? Number(row.lon) : null,
    language: row.language,
    soilType: row.soil_type || '',
    irrigationType: row.irrigation_type || '',
    primaryCrops: row.primary_crops,
    profileComplete: row.profile_complete,
    soilScans: row.soil_scans,
    leafScans: row.leaf_scans,
    expenses: expenseRows.map(mapPgExpenseRow),
    multiCropPlans: row.multi_crop_plans,
    selectedCropPlan: row.selected_crop_plan,
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at,
    updatedAt: row.updated_at instanceof Date ? row.updated_at.toISOString() : row.updated_at,
  });
}

async function fetchPgFarmerExpenses(queryRunner, phone) {
  const res = await queryRunner.query(
    `SELECT id, title, category, amount_inr, expense_date, created_at
     FROM farmer_expenses
     WHERE farmer_phone = $1
     ORDER BY created_at DESC
     LIMIT $2`,
    [phone, MAX_EXPENSES_PER_FARMER]
  );
  return res.rows;
}

async function ensurePgFarmerStub(client, key) {
  await client.query(
    `INSERT INTO farmers (phone) VALUES ($1) ON CONFLICT (phone) DO NOTHING`,
    [key]
  );
}

async function prependPgJsonList(phone, column, entry, maxItems, alsoUpdateSelectedPlan = false) {
  return withDbTransaction(async (client) => {
    const key = normalizePhone(phone);
    await ensurePgFarmerStub(client, key);
    const cur = await client.query(`SELECT ${column} AS items FROM farmers WHERE phone = $1 FOR UPDATE`, [
      key,
    ]);
    const prev = Array.isArray(cur.rows[0]?.items) ? cur.rows[0].items : [];
    const next = [entry, ...prev].slice(0, maxItems);
    if (alsoUpdateSelectedPlan) {
      await client.query(
        `UPDATE farmers
         SET ${column} = $2::jsonb, selected_crop_plan = $3::jsonb, updated_at = NOW()
         WHERE phone = $1`,
        [key, JSON.stringify(next), JSON.stringify(entry)]
      );
    } else {
      await client.query(
        `UPDATE farmers SET ${column} = $2::jsonb, updated_at = NOW() WHERE phone = $1`,
        [key, JSON.stringify(next)]
      );
    }
    return entry;
  });
}

function aggregateDistrictStats(displayDistrict, records) {
  const cropGroups = new Map();
  let farmersWithActivePlan = 0;

  for (const record of records) {
    const plan = record.selectedCropPlan;
    const rawCrop =
      plan?.mainCrop ||
      plan?.crop ||
      plan?.layers?.topLayer?.cropName ||
      plan?.layers?.topLayer?.crop ||
      '';
    const cropName = String(rawCrop).trim();
    if (!cropName) continue;

    farmersWithActivePlan += 1;
    const key = cropName.toLowerCase();
    const acresVal = Number(record.acres) > 0 ? Number(record.acres) : 0;

    if (!cropGroups.has(key)) {
      cropGroups.set(key, {
        cropName,
        farmerCount: 0,
        totalAcres: 0,
      });
    }
    const group = cropGroups.get(key);
    group.farmerCount += 1;
    group.totalAcres += acresVal;
  }

  const crops = Array.from(cropGroups.values())
    .map((entry) => ({
      cropName: entry.cropName,
      farmerCount: entry.farmerCount,
      totalAcres: Number(entry.totalAcres.toFixed(2)),
      sharePercent:
        farmersWithActivePlan > 0
          ? Math.round((entry.farmerCount / farmersWithActivePlan) * 100)
          : 0,
    }))
    .sort((a, b) => b.farmerCount - a.farmerCount || b.totalAcres - a.totalAcres);

  return {
    district: displayDistrict,
    totalFarmersInDistrict: records.length,
    farmersWithActivePlan,
    crops,
  };
}

function firestoreFarmerDocRef(key) {
  return getFirestoreClient().collection('farmers').doc(key);
}

async function runFirestoreFarmerTx(phone, updaterFn) {
  const db = getFirestoreClient();
  const key = normalizePhone(phone);
  const ref = db.collection('farmers').doc(key);

  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const now = new Date().toISOString();
    const existing = snap.exists
      ? normalizeFarmerRecord(key, snap.data())
      : normalizeFarmerRecord(key, { createdAt: now });
    const { nextRecord, result } = updaterFn(existing, now);
    const docData = {
      ...nextRecord,
      districtKey: String(nextRecord.district || '').trim().toLowerCase(),
      updatedAt: now,
    };
    tx.set(ref, docData);
    return result;
  });
}

export async function getFarmerRecord(phone) {
  const key = normalizePhone(phone);
  if (isFirestoreEnabled()) {
    const snap = await firestoreFarmerDocRef(key).get();
    return snap.exists ? normalizeFarmerRecord(key, snap.data()) : null;
  }

  if (isPostgresEnabled()) {
    const res = await dbQuery('SELECT * FROM farmers WHERE phone = $1', [key]);
    if (res.rows.length === 0) return null;
    const expenseRows = await fetchPgFarmerExpenses({ query: dbQuery }, key);
    return mapPgFarmerRow(res.rows[0], expenseRows);
  }

  await ensureFarmersLoaded();
  return farmersStore.get(key) || null;
}

export async function saveFarmerProfile(phone, profileData) {
  const key = normalizePhone(phone);
  if (isFirestoreEnabled()) {
    return runFirestoreFarmerTx(key, (existing, now) => {
      const updated = normalizeFarmerRecord(key, {
        ...existing,
        ...profileData,
        phone: key,
        soilScans: existing.soilScans,
        leafScans: existing.leafScans,
        expenses: existing.expenses,
        multiCropPlans: existing.multiCropPlans,
        selectedCropPlan:
          profileData.selectedCropPlan !== undefined
            ? profileData.selectedCropPlan
            : existing.selectedCropPlan,
        profileComplete: true,
        createdAt: existing.createdAt || now,
        updatedAt: now,
      });
      return { nextRecord: updated, result: updated };
    });
  }

  if (isPostgresEnabled()) {
    const existing = await getFarmerRecord(key);
    const merged = normalizeFarmerRecord(key, {
      ...(existing || {}),
      ...profileData,
      phone: key,
      selectedCropPlan:
        profileData.selectedCropPlan !== undefined
          ? profileData.selectedCropPlan
          : existing?.selectedCropPlan ?? null,
      profileComplete: true,
    });

    const res = await dbQuery(
      `INSERT INTO farmers (
         phone, name, village, taluk, district, state, land_size, land_unit, acres, budget,
         lat, lon, language, soil_type, irrigation_type, primary_crops, profile_complete, selected_crop_plan, updated_at
       ) VALUES (
         $1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
         $11, $12, $13, $14, $15, $16::jsonb, TRUE, $17::jsonb, NOW()
       )
       ON CONFLICT (phone) DO UPDATE SET
         name = EXCLUDED.name,
         village = EXCLUDED.village,
         taluk = EXCLUDED.taluk,
         district = EXCLUDED.district,
         state = EXCLUDED.state,
         land_size = EXCLUDED.land_size,
         land_unit = EXCLUDED.land_unit,
         acres = EXCLUDED.acres,
         budget = EXCLUDED.budget,
         lat = EXCLUDED.lat,
         lon = EXCLUDED.lon,
         language = EXCLUDED.language,
         soil_type = EXCLUDED.soil_type,
         irrigation_type = EXCLUDED.irrigation_type,
         primary_crops = EXCLUDED.primary_crops,
         profile_complete = TRUE,
         selected_crop_plan = EXCLUDED.selected_crop_plan,
         updated_at = NOW()
       RETURNING *`,
      [
        key,
        merged.name,
        merged.village,
        merged.taluk,
        merged.district,
        merged.state,
        merged.landSize,
        merged.landUnit,
        merged.acres,
        merged.budget,
        merged.lat,
        merged.lon,
        merged.language,
        merged.soilType || '',
        merged.irrigationType || '',
        JSON.stringify(merged.primaryCrops || []),
        merged.selectedCropPlan ? JSON.stringify(merged.selectedCropPlan) : null,
      ]
    );
    const expenseRows = await fetchPgFarmerExpenses({ query: dbQuery }, key);
    return mapPgFarmerRow(res.rows[0], expenseRows);
  }

  await ensureFarmersLoaded();
  const existing = farmersStore.get(key) || normalizeFarmerRecord(key);
  const now = new Date().toISOString();

  const updated = normalizeFarmerRecord(key, {
    ...existing,
    ...profileData,
    phone: key,
    soilScans: existing.soilScans,
    leafScans: existing.leafScans,
    expenses: existing.expenses,
    multiCropPlans: existing.multiCropPlans,
    selectedCropPlan:
      profileData.selectedCropPlan !== undefined
        ? profileData.selectedCropPlan
        : existing.selectedCropPlan,
    profileComplete: true,
    createdAt: existing.createdAt || now,
    updatedAt: now,
  });

  farmersStore.set(key, updated);
  await persistFarmers();
  return updated;
}

export async function getFarmerProfile(phone) {
  return getFarmerRecord(phone);
}

/**
 * Partially updates editable farmer profile fields (name, land variations, etc.)
 * across Firestore, PostgreSQL, or file storage while preserving scan/expense history.
 */
export async function updateFarmerProfileFields(phone, updates = {}) {
  const key = normalizePhone(phone);
  const now = new Date().toISOString();

  const buildMerged = (existing, ts) => {
    const base = existing || normalizeFarmerRecord(key, { createdAt: ts });
    const merged = normalizeFarmerRecord(key, {
      ...base,
      ...updates,
      phone: key,
      soilScans: base.soilScans,
      leafScans: base.leafScans,
      expenses: base.expenses,
      multiCropPlans: base.multiCropPlans,
      selectedCropPlan: base.selectedCropPlan,
      createdAt: base.createdAt || ts,
      updatedAt: ts,
    });
    merged.profileComplete = Boolean(base.profileComplete || (merged.name && merged.district));
    return merged;
  };

  if (isFirestoreEnabled()) {
    return runFirestoreFarmerTx(key, (existing, txNow) => {
      const updated = buildMerged(existing, txNow);
      return { nextRecord: updated, result: updated };
    });
  }

  if (isPostgresEnabled()) {
    return withDbTransaction(async (client) => {
      await ensurePgFarmerStub(client, key);
      const curRes = await client.query('SELECT * FROM farmers WHERE phone = $1 FOR UPDATE', [key]);
      const expRows = await fetchPgFarmerExpenses(client, key);
      const existing = mapPgFarmerRow(curRes.rows[0], expRows);
      const merged = buildMerged(existing, now);

      const updRes = await client.query(
        `UPDATE farmers
         SET name = $2,
             village = $3,
             taluk = $4,
             district = $5,
             state = $6,
             land_size = $7,
             land_unit = $8,
             acres = $9,
             budget = $10,
             language = $11,
             soil_type = $12,
             irrigation_type = $13,
             profile_complete = $14,
             updated_at = NOW()
         WHERE phone = $1
         RETURNING *`,
        [
          key,
          merged.name,
          merged.village,
          merged.taluk,
          merged.district,
          merged.state,
          merged.landSize,
          merged.landUnit,
          merged.acres,
          merged.budget,
          merged.language,
          merged.soilType || '',
          merged.irrigationType || '',
          Boolean(merged.profileComplete),
        ]
      );
      return mapPgFarmerRow(updRes.rows[0], expRows);
    });
  }

  await ensureFarmersLoaded();
  const existing = farmersStore.get(key) || normalizeFarmerRecord(key, { createdAt: now });
  const updated = buildMerged(existing, now);
  farmersStore.set(key, updated);
  await persistFarmers();
  return updated;
}

/**
 * Re-keys a farmer record when the user verifies a new mobile number via OTP.
 * Throws a 409 error if the target phone is already registered to a distinct profile.
 */
export async function updateFarmerPhone(oldPhone, newPhone) {
  const oldKey = normalizePhone(oldPhone);
  const newKey = normalizePhone(newPhone);
  const now = new Date().toISOString();

  if (oldKey === newKey) {
    const existing = await getFarmerRecord(oldKey);
    if (existing) return existing;
    return updateFarmerProfileFields(oldKey, {});
  }

  if (isFirestoreEnabled()) {
    const db = getFirestoreClient();
    const oldRef = db.collection('farmers').doc(oldKey);
    const newRef = db.collection('farmers').doc(newKey);

    return db.runTransaction(async (tx) => {
      const [oldSnap, newSnap] = await Promise.all([tx.get(oldRef), tx.get(newRef)]);
      const targetData = newSnap.exists ? newSnap.data() : null;
      if (targetData && (targetData.profileComplete || targetData.name)) {
        const conflictErr = new Error(
          'This phone number is already registered to another farmer account.'
        );
        conflictErr.statusCode = 409;
        throw conflictErr;
      }

      const sourceData = oldSnap.exists ? oldSnap.data() : { createdAt: now };
      const updated = normalizeFarmerRecord(newKey, {
        ...sourceData,
        phone: newKey,
        createdAt: sourceData.createdAt || now,
        updatedAt: now,
      });

      tx.set(newRef, {
        ...updated,
        districtKey: String(updated.district || '').trim().toLowerCase(),
        updatedAt: now,
      });
      if (oldSnap.exists) {
        tx.delete(oldRef);
      }
      return updated;
    });
  }

  if (isPostgresEnabled()) {
    return withDbTransaction(async (client) => {
      const targetRes = await client.query(
        'SELECT phone, name, profile_complete FROM farmers WHERE phone = $1 FOR UPDATE',
        [newKey]
      );
      if (
        targetRes.rows.length > 0 &&
        (targetRes.rows[0].profile_complete || targetRes.rows[0].name)
      ) {
        const conflictErr = new Error(
          'This phone number is already registered to another farmer account.'
        );
        conflictErr.statusCode = 409;
        throw conflictErr;
      }

      if (targetRes.rows.length > 0) {
        await client.query('DELETE FROM farmers WHERE phone = $1', [newKey]);
      }

      await ensurePgFarmerStub(client, oldKey);
      const oldRes = await client.query('SELECT * FROM farmers WHERE phone = $1 FOR UPDATE', [oldKey]);
      const oldRow = oldRes.rows[0];

      const insertRes = await client.query(
        `INSERT INTO farmers (
           phone, name, village, taluk, district, state, land_size, land_unit, acres, budget,
           lat, lon, language, soil_type, irrigation_type, primary_crops, profile_complete,
           soil_scans, leaf_scans, multi_crop_plans, selected_crop_plan, created_at, updated_at
         ) VALUES (
           $1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
           $11, $12, $13, $14, $15, $16::jsonb, $17,
           $18::jsonb, $19::jsonb, $20::jsonb, $21::jsonb, $22, NOW()
         )
         RETURNING *`,
        [
          newKey,
          oldRow.name,
          oldRow.village,
          oldRow.taluk,
          oldRow.district,
          oldRow.state,
          oldRow.land_size,
          oldRow.land_unit,
          oldRow.acres,
          oldRow.budget,
          oldRow.lat,
          oldRow.lon,
          oldRow.language,
          oldRow.soil_type || '',
          oldRow.irrigation_type || '',
          JSON.stringify(oldRow.primary_crops || []),
          Boolean(oldRow.profile_complete),
          JSON.stringify(oldRow.soil_scans || []),
          JSON.stringify(oldRow.leaf_scans || []),
          JSON.stringify(oldRow.multi_crop_plans || []),
          oldRow.selected_crop_plan ? JSON.stringify(oldRow.selected_crop_plan) : null,
          oldRow.created_at,
        ]
      );

      await client.query('UPDATE farmer_expenses SET farmer_phone = $2 WHERE farmer_phone = $1', [
        oldKey,
        newKey,
      ]);
      await client.query(
        `UPDATE pool_members pm
         SET phone = $2
         WHERE phone = $1
           AND NOT EXISTS (
             SELECT 1 FROM pool_members existing
             WHERE existing.pool_id = pm.pool_id AND existing.phone = $2
           )`,
        [oldKey, newKey]
      );
      await client.query('DELETE FROM farmers WHERE phone = $1', [oldKey]);

      const expRows = await fetchPgFarmerExpenses(client, newKey);
      return mapPgFarmerRow(insertRes.rows[0], expRows);
    });
  }

  await ensureFarmersLoaded();
  const target = farmersStore.get(newKey);
  if (target && (target.profileComplete || target.name)) {
    const conflictErr = new Error(
      'This phone number is already registered to another farmer account.'
    );
    conflictErr.statusCode = 409;
    throw conflictErr;
  }

  const existing = farmersStore.get(oldKey) || normalizeFarmerRecord(oldKey, { createdAt: now });
  const updated = normalizeFarmerRecord(newKey, {
    ...existing,
    phone: newKey,
    createdAt: existing.createdAt || now,
    updatedAt: now,
  });

  farmersStore.set(newKey, updated);
  farmersStore.delete(oldKey);
  await persistFarmers();
  return updated;
}

/**
 * Computes real district-level crop saturation from persisted farmer records.
 * Returns honest live counts only—never invents synthetic farmers or shares.
 */
export async function getDistrictSowingStats(targetDistrict) {
  const cleanTarget = String(targetDistrict || '').trim().toLowerCase();
  if (!cleanTarget) {
    return {
      district: '',
      totalFarmersInDistrict: 0,
      farmersWithActivePlan: 0,
      crops: [],
    };
  }

  let displayDistrict = String(targetDistrict || '').trim();

  if (isFirestoreEnabled()) {
    const db = getFirestoreClient();
    const snap = await db
      .collection('farmers')
      .where('districtKey', '==', cleanTarget)
      .get();
    const records = snap.docs.map((doc) => {
      const data = doc.data();
      if (data.district) displayDistrict = data.district;
      return normalizeFarmerRecord(doc.id, data);
    });
    return aggregateDistrictStats(displayDistrict, records);
  }

  if (isPostgresEnabled()) {
    const res = await dbQuery(
      `SELECT district, acres, selected_crop_plan
       FROM farmers
       WHERE LOWER(TRIM(district)) = $1`,
      [cleanTarget]
    );
    const records = res.rows.map((r) => {
      if (r.district) displayDistrict = r.district;
      return {
        acres: r.acres != null ? Number(r.acres) : 0,
        selectedCropPlan: r.selected_crop_plan,
      };
    });
    return aggregateDistrictStats(displayDistrict, records);
  }

  await ensureFarmersLoaded();
  const farmersInDistrict = [];
  for (const record of farmersStore.values()) {
    if ((record.district || '').trim().toLowerCase() === cleanTarget) {
      if (record.district) displayDistrict = record.district;
      farmersInDistrict.push(record);
    }
  }
  return aggregateDistrictStats(displayDistrict, farmersInDistrict);
}

export async function addFarmerSoilScan(phone, scanData) {
  const key = normalizePhone(phone);
  const now = new Date().toISOString();
  const scanEntry = {
    id: crypto.randomUUID(),
    ...scanData,
    timestamp: scanData.timestamp || now,
  };

  if (isFirestoreEnabled()) {
    return runFirestoreFarmerTx(key, (existing, txNow) => {
      const nextScans = [scanEntry, ...(existing.soilScans || [])].slice(
        0,
        MAX_SOIL_SCANS_PER_FARMER
      );
      return {
        nextRecord: { ...existing, soilScans: nextScans, updatedAt: txNow },
        result: scanEntry,
      };
    });
  }

  if (isPostgresEnabled()) {
    return prependPgJsonList(key, 'soil_scans', scanEntry, MAX_SOIL_SCANS_PER_FARMER);
  }

  await ensureFarmersLoaded();
  const existing = farmersStore.get(key) || normalizeFarmerRecord(key);
  const nextScans = [scanEntry, ...(existing.soilScans || [])].slice(
    0,
    MAX_SOIL_SCANS_PER_FARMER
  );

  const updated = {
    ...existing,
    soilScans: nextScans,
    updatedAt: now,
  };

  farmersStore.set(key, updated);
  await persistFarmers();
  return scanEntry;
}

export async function getLatestFarmerSoilScan(phone) {
  const record = await getFarmerRecord(phone);
  if (!record || !Array.isArray(record.soilScans) || record.soilScans.length === 0) {
    return null;
  }
  return record.soilScans[0];
}

export async function addFarmerLeafScan(phone, scanData) {
  const key = normalizePhone(phone);
  const now = new Date().toISOString();
  const scanEntry = {
    id: crypto.randomUUID(),
    ...scanData,
    timestamp: scanData.timestamp || now,
  };

  if (isFirestoreEnabled()) {
    return runFirestoreFarmerTx(key, (existing, txNow) => {
      const nextScans = [scanEntry, ...(existing.leafScans || [])].slice(
        0,
        MAX_LEAF_SCANS_PER_FARMER
      );
      return {
        nextRecord: { ...existing, leafScans: nextScans, updatedAt: txNow },
        result: scanEntry,
      };
    });
  }

  if (isPostgresEnabled()) {
    return prependPgJsonList(key, 'leaf_scans', scanEntry, MAX_LEAF_SCANS_PER_FARMER);
  }

  await ensureFarmersLoaded();
  const existing = farmersStore.get(key) || normalizeFarmerRecord(key);
  const nextScans = [scanEntry, ...(existing.leafScans || [])].slice(
    0,
    MAX_LEAF_SCANS_PER_FARMER
  );

  const updated = {
    ...existing,
    leafScans: nextScans,
    updatedAt: now,
  };

  farmersStore.set(key, updated);
  await persistFarmers();
  return scanEntry;
}

export async function addFarmerExpense(phone, { title, category, amountINR, date }) {
  const key = normalizePhone(phone);
  const now = new Date().toISOString();
  const entry = {
    id: crypto.randomUUID(),
    title: String(title || '').trim(),
    category: String(category || 'Other').trim(),
    amountINR: Number(Number(amountINR).toFixed(2)),
    date: date || now.slice(0, 10),
    createdAt: now,
  };

  if (isFirestoreEnabled()) {
    return runFirestoreFarmerTx(key, (existing, txNow) => {
      const nextExpenses = [entry, ...(existing.expenses || [])].slice(
        0,
        MAX_EXPENSES_PER_FARMER
      );
      const updated = { ...existing, expenses: nextExpenses, updatedAt: txNow };
      return {
        nextRecord: updated,
        result: { entry, expenses: nextExpenses, budget: updated.budget ?? null },
      };
    });
  }

  if (isPostgresEnabled()) {
    return withDbTransaction(async (client) => {
      await ensurePgFarmerStub(client, key);
      await client.query(
        `INSERT INTO farmer_expenses (id, farmer_phone, title, category, amount_inr, expense_date, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [entry.id, key, entry.title, entry.category, entry.amountINR, entry.date, now]
      );
      const farmerRes = await client.query('SELECT budget FROM farmers WHERE phone = $1', [key]);
      const expRows = await fetchPgFarmerExpenses(client, key);
      const rawBudget = farmerRes.rows[0]?.budget;
      return {
        entry,
        expenses: expRows.map(mapPgExpenseRow),
        budget: rawBudget != null ? Number(rawBudget) : null,
      };
    });
  }

  await ensureFarmersLoaded();
  const existing = farmersStore.get(key) || normalizeFarmerRecord(key);

  const nextExpenses = [entry, ...(existing.expenses || [])].slice(
    0,
    MAX_EXPENSES_PER_FARMER
  );

  const updated = {
    ...existing,
    expenses: nextExpenses,
    updatedAt: now,
  };

  farmersStore.set(key, updated);
  await persistFarmers();
  return { entry, expenses: nextExpenses, budget: updated.budget ?? null };
}

export async function deleteFarmerExpense(phone, expenseId) {
  const key = normalizePhone(phone);

  if (isFirestoreEnabled()) {
    return runFirestoreFarmerTx(key, (existing, txNow) => {
      const nextExpenses = (existing.expenses || []).filter((e) => e.id !== expenseId);
      const updated = { ...existing, expenses: nextExpenses, updatedAt: txNow };
      return {
        nextRecord: updated,
        result: { expenses: nextExpenses, budget: updated.budget ?? null },
      };
    });
  }

  if (isPostgresEnabled()) {
    return withDbTransaction(async (client) => {
      await client.query(
        `DELETE FROM farmer_expenses WHERE id = $1 AND farmer_phone = $2`,
        [expenseId, key]
      );
      const farmerRes = await client.query('SELECT budget FROM farmers WHERE phone = $1', [key]);
      const expRows = await fetchPgFarmerExpenses(client, key);
      const rawBudget = farmerRes.rows[0]?.budget;
      return {
        expenses: expRows.map(mapPgExpenseRow),
        budget: rawBudget != null ? Number(rawBudget) : null,
      };
    });
  }

  await ensureFarmersLoaded();
  const existing = farmersStore.get(key) || normalizeFarmerRecord(key);
  const now = new Date().toISOString();

  const nextExpenses = (existing.expenses || []).filter((e) => e.id !== expenseId);
  const updated = {
    ...existing,
    expenses: nextExpenses,
    updatedAt: now,
  };

  farmersStore.set(key, updated);
  await persistFarmers();
  return { expenses: nextExpenses, budget: updated.budget ?? null };
}

export async function saveFarmerCropPlan(phone, cropPlan) {
  const key = normalizePhone(phone);
  const now = new Date().toISOString();
  const storedPlan = {
    ...cropPlan,
    selectedAt: cropPlan.selectedAt || now,
  };

  if (isFirestoreEnabled()) {
    return runFirestoreFarmerTx(key, (existing, txNow) => ({
      nextRecord: { ...existing, selectedCropPlan: storedPlan, updatedAt: txNow },
      result: storedPlan,
    }));
  }

  if (isPostgresEnabled()) {
    await withDbTransaction(async (client) => {
      await ensurePgFarmerStub(client, key);
      await client.query(
        `UPDATE farmers SET selected_crop_plan = $2::jsonb, updated_at = NOW() WHERE phone = $1`,
        [key, JSON.stringify(storedPlan)]
      );
    });
    return storedPlan;
  }

  await ensureFarmersLoaded();
  const existing = farmersStore.get(key) || normalizeFarmerRecord(key);
  const updated = {
    ...existing,
    selectedCropPlan: storedPlan,
    updatedAt: now,
  };

  farmersStore.set(key, updated);
  await persistFarmers();
  return storedPlan;
}

export async function saveFarmerMultiCropPlan(phone, multiCropPlan) {
  const key = normalizePhone(phone);
  const now = new Date().toISOString();
  const entry = {
    id: crypto.randomUUID(),
    ...multiCropPlan,
    createdAt: multiCropPlan.createdAt || now,
  };

  if (isFirestoreEnabled()) {
    return runFirestoreFarmerTx(key, (existing, txNow) => {
      const nextPlans = [entry, ...(existing.multiCropPlans || [])].slice(
        0,
        MAX_MULTI_CROP_PLANS_PER_FARMER
      );
      return {
        nextRecord: {
          ...existing,
          multiCropPlans: nextPlans,
          selectedCropPlan: entry,
          updatedAt: txNow,
        },
        result: entry,
      };
    });
  }

  if (isPostgresEnabled()) {
    return prependPgJsonList(
      key,
      'multi_crop_plans',
      entry,
      MAX_MULTI_CROP_PLANS_PER_FARMER,
      true
    );
  }

  await ensureFarmersLoaded();
  const existing = farmersStore.get(key) || normalizeFarmerRecord(key);

  const nextPlans = [entry, ...(existing.multiCropPlans || [])].slice(
    0,
    MAX_MULTI_CROP_PLANS_PER_FARMER
  );

  const updated = {
    ...existing,
    multiCropPlans: nextPlans,
    selectedCropPlan: entry,
    updatedAt: now,
  };

  farmersStore.set(key, updated);
  await persistFarmers();
  return entry;
}

// Periodically purge expired OTPs without blocking Node exit
const cleanupTimer = setInterval(() => {
  const now = Date.now();
  for (const [phone, record] of otpStore.entries()) {
    if (now > record.expiresAt) {
      otpStore.delete(phone);
    }
  }
}, 60 * 1000);
cleanupTimer.unref();
