import test from 'node:test';
import assert from 'node:assert';
import http from 'node:http';
import { createApp } from '../app.js';
import { connectDB, disconnectDB, getDatabaseStatus } from '../config/db.js';
import { env } from '../config/env.js';

test('Backend Health, Readiness, and Bootstrap Endpoints', async (t) => {
  const app = createApp();
  let server: http.Server;
  let port: number;

  // Connect to database if URI is configured
  await connectDB();

  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const address = server.address() as { port: number };
      port = address.port;
      resolve();
    });
  });

  t.after(async () => {
    server.close();
    await disconnectDB();
  });

  await t.test('GET /health returns 200 with healthy status', async () => {
    const res = await fetch(`http://127.0.0.1:${port}/health`);
    assert.strictEqual(res.status, 200);

    const body = await res.json();
    assert.strictEqual(body.success, true);
    assert.strictEqual(body.data.status, 'healthy');
    assert.strictEqual(typeof body.data.uptime, 'number');
    assert.strictEqual(body.data.version, '0.1.0');
    console.log('✅ /health test passed:', JSON.stringify(body));
  });

  await t.test('GET /ready accurately reports MongoDB Atlas connection state', async () => {
    const res = await fetch(`http://127.0.0.1:${port}/ready`);
    const dbStatus = getDatabaseStatus();

    if (dbStatus.state === 'connected') {
      assert.strictEqual(res.status, 200);
      const body = await res.json();
      assert.strictEqual(body.success, true);
      assert.strictEqual(body.data.status, 'ready');
      assert.strictEqual(body.data.database.state, 'connected');
      console.log('✅ /ready test passed (CONNECTED):', JSON.stringify(body));
    } else {
      assert.strictEqual(res.status, 503);
      const body = await res.json();
      assert.strictEqual(body.success, false);
      assert.strictEqual(body.error.code, 'DATABASE_NOT_CONFIGURED');
      console.log('✅ /ready test passed (UNCONFIGURED):', JSON.stringify(body));
    }
  });

  await t.test('GET /api/v1/demo/seed-status returns seeded status reflecting database', async () => {
    const res = await fetch(`http://127.0.0.1:${port}/api/v1/demo/seed-status`);
    assert.strictEqual(res.status, 200);

    const body = await res.json();
    assert.strictEqual(body.success, true);
    const dbStatus = getDatabaseStatus();
    if (dbStatus.state === 'connected') {
      assert.strictEqual(body.data.databaseConnected, true);
      assert.strictEqual(body.data.seeded, true);
      assert.strictEqual(body.data.patientCount >= 10, true);
      assert.strictEqual(body.data.observationCount >= 4, true);
    }
    console.log('✅ /api/v1/demo/seed-status test passed:', JSON.stringify(body));
  });

  await t.test('GET /api/v1/sync/bootstrap returns canonical snapshot dataset', async () => {
    const dbStatus = getDatabaseStatus();
    if (dbStatus.state === 'connected') {
      const res = await fetch(`http://127.0.0.1:${port}/api/v1/sync/bootstrap?clinicId=${env.DEMO_CLINIC_ID}`);
      assert.strictEqual(res.status, 200);

      const body = await res.json();
      assert.strictEqual(body.success, true);
      assert.strictEqual(body.data.clinicId, env.DEMO_CLINIC_ID);
      assert.strictEqual(body.data.patients.length >= 10, true);
      assert.strictEqual(body.data.observations.length >= 4, true);
      assert.ok(body.data.watermarkCursor, 'Must supply watermark cursor');
      console.log(`✅ /api/v1/sync/bootstrap test passed: ${body.data.patients.length} patients and ${body.data.observations.length} observations returned.`);
    }
  });

  await t.test('POST /api/v1/sync/push validates request payload and rejects empty body', async () => {
    const res = await fetch(`http://127.0.0.1:${port}/api/v1/sync/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.strictEqual(res.status, 400);

    const body = await res.json();
    assert.strictEqual(body.success, false);
    assert.strictEqual(body.error.code, 'VALIDATION_ERROR');
    console.log('✅ /api/v1/sync/push validation check passed:', JSON.stringify(body));
  });

  await t.test('GET /non-existent-route returns 404 ROUTE_NOT_FOUND', async () => {
    const res = await fetch(`http://127.0.0.1:${port}/unknown-path`);
    assert.strictEqual(res.status, 404);

    const body = await res.json();
    assert.strictEqual(body.success, false);
    assert.strictEqual(body.error.code, 'ROUTE_NOT_FOUND');
    console.log('✅ 404 handler test passed:', JSON.stringify(body));
  });
});
