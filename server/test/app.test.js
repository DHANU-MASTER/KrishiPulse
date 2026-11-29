import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

const tempDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'krishipulse-test-'));
process.env.DATA_DIR = tempDataDir;
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-key-at-least-32-chars-long';

const { createApp } = await import('../src/app.js');
const { convertLandToAcres, normalizeIndianState, normalizeLandUnit } = await import(
  '../src/utils/landUnits.js'
);
const { computeMonsoonAlert, computeSevenDaySchedule } = await import(
  '../src/services/weather.service.js'
);
const { checkDatabaseHealth, isPostgresEnabled } = await import('../src/storage/db.js');
const { closeFirestoreClient, getFirestoreClient, isFirestoreEnabled } = await import(
  '../src/storage/firestore.js'
);
const { getDistrictSowingStats } = await import('../src/storage/store.js');

describe('KrishiPulse unit & API integration tests', () => {
  let server;
  let baseUrl;

  before(async () => {
    const app = createApp();
    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    fs.rmSync(tempDataDir, { recursive: true, force: true });
  });

  it('normalizes Indian states and converts land units accurately', () => {
    assert.equal(normalizeIndianState('tn'), 'Tamil Nadu');
    assert.equal(normalizeIndianState('PB'), 'Punjab');
    assert.equal(normalizeLandUnit('gunta'), 'guntas');
    assert.equal(normalizeLandUnit('ha'), 'hectares');
    assert.equal(convertLandToAcres(2.5, 'acres'), 2.5);
    assert.equal(convertLandToAcres(40, 'guntas'), 1);
    assert.equal(convertLandToAcres(1, 'hectares'), 2.471);
    assert.equal(convertLandToAcres(0, 'acres'), null);
  });

  it('computes 14-day monsoon alert status accurately', () => {
    const delayed = computeMonsoonAlert([0, 0, 2.5, 4.0, 0]);
    assert.equal(delayed.status, 'Delayed Rain');
    assert.equal(delayed.rainfall14dMm, 6.5);

    const normal = computeMonsoonAlert([10, 15, 20, 5]);
    assert.equal(normal.status, 'Normal');
    assert.equal(normal.rainfall14dMm, 50);

    const heavy = computeMonsoonAlert([40, 50, 35]);
    assert.equal(heavy.status, 'Heavy Rain');
    assert.equal(heavy.rainfall14dMm, 125);
  });

  it('serves /api/health and returns JSON 404 for unknown /api routes', async () => {
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const healthJson = await healthRes.json();
    assert.equal(healthJson.status, 'ok');

    const missingRes = await fetch(`${baseUrl}/api/does-not-exist`);
    assert.equal(missingRes.status, 404);
    const missingJson = await missingRes.json();
    assert.equal(missingJson.success, false);
  });

  it('completes OTP auth, multi-state profile save, and /api/auth/me hydration', async () => {
    const otpRes = await fetch(`${baseUrl}/api/auth/send-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '9876543210' }),
    });
    assert.equal(otpRes.status, 200);
    const otpJson = await otpRes.json();
    assert.match(otpJson.demoOtp, /^\d{6}$/);

    const verifyRes = await fetch(`${baseUrl}/api/auth/verify-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '+919876543210', otp: otpJson.demoOtp }),
    });
    assert.equal(verifyRes.status, 200);
    const setCookie = verifyRes.headers.get('set-cookie');
    assert.ok(setCookie && setCookie.includes('kp_token='));
    const cookieHeader = setCookie.split(';')[0];

    const saveRes = await fetch(`${baseUrl}/api/farmer/profile`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookieHeader,
      },
      body: JSON.stringify({
        name: 'Harpreet Singh',
        village: 'Jagraon',
        taluk: 'Jagraon',
        state: 'Punjab',
        district: 'Ludhiana',
        landSize: 80,
        landUnit: 'guntas',
        budget: 30000,
        language: 'hi',
      }),
    });
    assert.equal(saveRes.status, 200);
    const saveJson = await saveRes.json();
    assert.equal(saveJson.profile.state, 'Punjab');
    assert.equal(saveJson.profile.landSize, 80);
    assert.equal(saveJson.profile.landUnit, 'guntas');
    assert.equal(saveJson.profile.acres, 2);

    const meRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: cookieHeader },
    });
    assert.equal(meRes.status, 200);
    const meJson = await meRes.json();
    assert.equal(meJson.authenticated, true);
    assert.equal(meJson.profile.district, 'Ludhiana');
  });

  it('validates missing uploads and missing dashboard params cleanly', async () => {
    const dashRes = await fetch(`${baseUrl}/api/dashboard`);
    assert.equal(dashRes.status, 400);

    const transcribeRes = await fetch(`${baseUrl}/api/transcribe`, {
      method: 'POST',
      body: new FormData(),
    });
    assert.equal(transcribeRes.status, 400);

    const multiCropRes = await fetch(`${baseUrl}/api/multi-crop-plan`, {
      method: 'POST',
      body: new FormData(),
    });
    assert.equal(multiCropRes.status, 400);
  });

  it('computes honest district sowing stats and prevents duplicate pool joins', async () => {
    // 1. Register Farmer A in Mandya and choose Tomato
    const otpA = await (
      await fetch(`${baseUrl}/api/auth/send-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: '9111111111' }),
      })
    ).json();
    const verifyARes = await fetch(`${baseUrl}/api/auth/verify-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '+919111111111', otp: otpA.demoOtp }),
    });
    const cookieA = verifyARes.headers.get('set-cookie').split(';')[0];

    await fetch(`${baseUrl}/api/farmer/profile`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieA },
      body: JSON.stringify({
        name: 'Ramesh Gowda',
        village: 'Maddur',
        taluk: 'Maddur',
        state: 'Karnataka',
        district: 'Mandya',
        landSize: 2,
        landUnit: 'acres',
      }),
    });
    await fetch(`${baseUrl}/api/farmer/crop-plan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieA },
      body: JSON.stringify({ mainCrop: 'Pigeon Pea', crop: 'Pigeon Pea' }),
    });

    const stats = await getDistrictSowingStats('Mandya');
    assert.equal(stats.totalFarmersInDistrict, 1);
    assert.equal(stats.crops.length, 1);
    assert.equal(stats.crops[0].cropName, 'Pigeon Pea');
    assert.equal(stats.crops[0].sharePercent, 100);

    // 2. Join pool twice with same farmer phone -> updates instead of duplicating
    const join1Res = await fetch(`${baseUrl}/api/pools/join`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieA },
      body: JSON.stringify({
        cropName: 'Pigeon Pea',
        quantityQuintals: 12,
        harvestDate: '2026-12-15',
      }),
    });
    assert.equal(join1Res.status, 200);
    const join1Json = await join1Res.json();
    assert.equal(join1Json.action, 'created');
    assert.equal(join1Json.pool.farmerCount, 1);
    assert.equal(join1Json.pool.totalQuintals, 12);

    const join2Res = await fetch(`${baseUrl}/api/pools/join`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieA },
      body: JSON.stringify({
        cropName: 'Pigeon Pea',
        quantityQuintals: 18,
        harvestDate: '2026-12-20',
      }),
    });
    assert.equal(join2Res.status, 200);
    const join2Json = await join2Res.json();
    assert.equal(join2Json.action, 'updated');
    assert.equal(join2Json.pool.farmerCount, 1);
    assert.equal(join2Json.pool.totalQuintals, 18);

    const listRes = await fetch(`${baseUrl}/api/pools?district=Mandya`, {
      headers: { Cookie: cookieA },
    });
    assert.equal(listRes.status, 200);
    const listJson = await listRes.json();
    assert.equal(listJson.pools.length, 1);
    assert.equal(listJson.pools[0].members[0].firstName, 'Ramesh');
    assert.equal(listJson.pools[0].members[0].isMe, true);
  });

  it('computes 7-day spray/irrigation schedule, manages farmer expenses, and validates /api/leaf-scan', async () => {
    const schedule = computeSevenDaySchedule(
      {
        time: ['2026-11-28', '2026-11-29'],
        temperature_2m_max: [30, 27],
        temperature_2m_min: [20, 19],
        precipitation_sum: [0, 8.5],
        wind_speed_10m_max: [10, 21],
      },
      { status: 'Dry' }
    );
    assert.equal(schedule.length, 2);
    assert.equal(schedule[0].irrigationAction, 'Irrigate');
    assert.equal(schedule[0].sprayWindow, 'Good');
    assert.equal(schedule[1].irrigationAction, 'Skip');
    assert.equal(schedule[1].sprayWindow, 'Avoid');

    // Missing photo on /api/leaf-scan returns 400
    const leafBad = await fetch(`${baseUrl}/api/leaf-scan`, {
      method: 'POST',
      body: new FormData(),
    });
    assert.equal(leafBad.status, 400);

    // Expense ledger CRUD on authenticated session
    const otp = await (
      await fetch(`${baseUrl}/api/auth/send-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: '9222222222' }),
      })
    ).json();
    const vRes = await fetch(`${baseUrl}/api/auth/verify-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '+919222222222', otp: otp.demoOtp }),
    });
    const cookie = vRes.headers.get('set-cookie').split(';')[0];

    await fetch(`${baseUrl}/api/farmer/profile`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        name: 'Anita',
        village: 'Kolar',
        taluk: 'Kolar',
        state: 'Karnataka',
        district: 'Kolar',
        landSize: 2,
        landUnit: 'acres',
        budget: 20000,
      }),
    });

    const addExpRes = await fetch(`${baseUrl}/api/farmer/expenses`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        title: 'DAP Fertilizer 2 bags',
        category: 'Fertilizer',
        amountINR: 2700,
      }),
    });
    assert.equal(addExpRes.status, 200);
    const addExpJson = await addExpRes.json();
    assert.equal(addExpJson.totalSpentINR, 2700);
    assert.equal(addExpJson.remainingBudgetINR, 17300);

    const delRes = await fetch(`${baseUrl}/api/farmer/expenses/${addExpJson.entry.id}`, {
      method: 'DELETE',
      headers: { Cookie: cookie },
    });
    assert.equal(delRes.status, 200);
    const delJson = await delRes.json();
    assert.equal(delJson.totalSpentINR, 0);
    assert.equal(delJson.remainingBudgetINR, 20000);
  });

  it('reports database mode in /api/health and ships valid PostgreSQL schema', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'ok');
    assert.equal(body.database, 'file');
    assert.equal(body.dbConnected, true);

    const schemaSql = fs.readFileSync(
      path.resolve('src/storage/schema.sql'),
      'utf8'
    );
    for (const table of ['farmers', 'farmer_expenses', 'harvest_pools', 'pool_members']) {
      assert.ok(schemaSql.includes(`CREATE TABLE IF NOT EXISTS ${table}`));
    }

    assert.equal(isPostgresEnabled(), false);
    assert.equal(isFirestoreEnabled(), false);
    const dbHealth = await checkDatabaseHealth();
    assert.equal(dbHealth.backend, 'file');
    assert.equal(dbHealth.connected, true);

    const prevFsProject = process.env.FIRESTORE_PROJECT_ID;
    try {
      process.env.FIRESTORE_PROJECT_ID = 'krishipulse-demo-project';
      assert.equal(isFirestoreEnabled(), true);
      const client = getFirestoreClient();
      assert.ok(client);
    } finally {
      await closeFirestoreClient();
      if (prevFsProject === undefined) delete process.env.FIRESTORE_PROJECT_ID;
      else process.env.FIRESTORE_PROJECT_ID = prevFsProject;
    }
  });

  it('updates profile via PATCH /api/auth/profile, verifies phone change OTP, and logs out', async () => {
    // 1. Authenticate farmer
    const otp1 = await (
      await fetch(`${baseUrl}/api/auth/send-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: '9333333333' }),
      })
    ).json();
    const v1Res = await fetch(`${baseUrl}/api/auth/verify-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '9333333333', otp: otp1.demoOtp }),
    });
    assert.equal(v1Res.status, 200);
    let cookie = v1Res.headers.get('set-cookie').split(';')[0];

    await fetch(`${baseUrl}/api/farmer/profile`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        name: 'Suresh Patil',
        village: 'Gokak',
        taluk: 'Gokak',
        state: 'Karnataka',
        district: 'Belagavi',
        landSize: 2,
        landUnit: 'acres',
        budget: 25000,
      }),
    });

    // 2. PATCH /api/auth/profile updates name & land variations
    const patchRes = await fetch(`${baseUrl}/api/auth/profile`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        name: 'Suresh B Patil',
        landSize: 60,
        landUnit: 'guntas',
        soilType: 'Black Cotton',
        irrigationType: 'Drip Irrigation',
      }),
    });
    assert.equal(patchRes.status, 200);
    const patchJson = await patchRes.json();
    assert.equal(patchJson.success, true);
    assert.equal(patchJson.farmer.name, 'Suresh B Patil');
    assert.equal(patchJson.farmer.landSize, 60);
    assert.equal(patchJson.farmer.landUnit, 'guntas');
    assert.equal(patchJson.farmer.acres, 1.5);
    assert.equal(patchJson.farmer.soilType, 'Black Cotton');
    assert.equal(patchJson.farmer.irrigationType, 'Drip Irrigation');

    // Validation error on invalid PATCH body
    const badPatchRes = await fetch(`${baseUrl}/api/auth/profile`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ name: 'A' }),
    });
    assert.equal(badPatchRes.status, 400);

    // 3. Send OTP for phone change + verify-phone-otp
    const otp2Res = await fetch(`${baseUrl}/api/auth/send-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ phone: '9444444444' }),
    });
    assert.equal(otp2Res.status, 200);
    const otp2 = await otp2Res.json();
    assert.match(otp2.demoOtp, /^\d{6}$/);

    // Wrong OTP fails with 401
    const badVerifyRes = await fetch(`${baseUrl}/api/auth/verify-phone-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ phone: '9444444444', otp: '000000' }),
    });
    assert.equal(badVerifyRes.status, 401);

    // Valid OTP updates phone and rotates JWT cookie
    const goodVerifyRes = await fetch(`${baseUrl}/api/auth/verify-phone-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ phone: '9444444444', otp: otp2.demoOtp }),
    });
    assert.equal(goodVerifyRes.status, 200);
    const goodVerifyJson = await goodVerifyRes.json();
    assert.equal(goodVerifyJson.farmer.phone, '+919444444444');
    assert.equal(goodVerifyJson.farmer.name, 'Suresh B Patil');
    const rotatedCookie = goodVerifyRes.headers.get('set-cookie')?.split(';')[0];
    assert.ok(rotatedCookie && rotatedCookie.includes('kp_token='));
    cookie = rotatedCookie;

    // Reusing consumed OTP fails
    const reuseRes = await fetch(`${baseUrl}/api/auth/verify-phone-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ phone: '9444444444', otp: otp2.demoOtp }),
    });
    assert.equal(reuseRes.status, 401);

    // /api/auth/me reflects updated phone & profile
    const meAfterRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: cookie },
    });
    assert.equal(meAfterRes.status, 200);
    const meAfterJson = await meAfterRes.json();
    assert.equal(meAfterJson.phone, '+919444444444');
    assert.equal(meAfterJson.profile.soilType, 'Black Cotton');

    // 4. Logout clears auth cookie
    const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: { Cookie: cookie },
    });
    assert.equal(logoutRes.status, 200);
    const logoutJson = await logoutRes.json();
    assert.equal(logoutJson.success, true);
    const clearedSetCookie = logoutRes.headers.get('set-cookie') || '';
    assert.ok(clearedSetCookie.includes('kp_token=;'));
  });
});
