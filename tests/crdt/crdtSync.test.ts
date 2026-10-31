/**
 * End-to-End Distributed G-Counter Synchronization Test
 * BIOS Hackathon Problem Statement 05 - Work Package A
 * 
 * Verifies that the G-Counter actually synchronizes across independent replicas via
 * MongoDB Atlas and Express API:
 * 1. Worker A records 4 visits offline.
 * 2. Worker B records 3 visits offline.
 * 3. Worker A synchronizes to backend -> total = 4.
 * 4. Worker B synchronizes to backend -> total = 7.
 * 5. Worker A synchronizes again -> pulls Worker B's vector -> converges to 7.
 * 6. Repeated delivery of the exact same state preserves total = 7 (Idempotency).
 */

import test from 'node:test';
import assert from 'node:assert';
import http from 'node:http';
import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import dotenv from 'dotenv';
import { ORSet } from '../../shared/dist/crdt/orset.js';
import { GCounter } from '../../shared/dist/crdt/gcounter.js';

// Pre-load backend environment variables
const envPath = fs.existsSync(path.resolve(process.cwd(), 'backend/.env'))
  ? path.resolve(process.cwd(), 'backend/.env')
  : path.resolve(process.cwd(), '../backend/.env');
dotenv.config({ path: envPath });

test('Distributed CRDT — Multi-Replica Synchronization via Backend API', async (t) => {
  const { createApp } = await import('../../backend/src/app.js');
  const { connectDB, disconnectDB } = await import('../../backend/src/config/db.js');
  const { env } = await import('../../backend/src/config/env.js');
  const { CounterModel } = await import('../../backend/src/modules/crdt/counter.model.js');

  const { ORSetModel } = await import('../../backend/src/modules/crdt/orset.routes.js');
  const app = createApp();
  let server: http.Server;
  let backendPort: number;

  await connectDB();
  await Promise.all([CounterModel.init(), ORSetModel.init()]);

  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const address = server.address() as { port: number };
      backendPort = address.port;
      resolve();
    });
  });

  const apiUrl = `http://127.0.0.1:${backendPort}`;
  const testCounterId = `activity-outreach-${crypto.randomUUID()}`;
  const clinicId = env.DEMO_CLINIC_ID;

  t.after(async () => {
    await CounterModel.deleteMany({ counterId: { $in: [testCounterId, `${testCounterId}-parallel`] } });
    await ORSetModel.deleteMany({ setId: testCounterId });
    server.close();
    await disconnectDB();
  });

  await t.test('1. Two independent workers increment locally and merge distributedly', async () => {
    // Replica instances
    const workerA = new GCounter('worker-device-A');
    const workerB = new GCounter('worker-device-B');

    // Step 1: Offline local increments
    workerA.increment(4); // Worker A records 4 visits
    workerB.increment(3); // Worker B records 3 visits

    assert.strictEqual(workerA.value(), 4);
    assert.strictEqual(workerB.value(), 3);

    // Step 2: Worker A synchronizes to backend
    const pushResA = await fetch(`${apiUrl}/api/v1/counters/${testCounterId}/merge`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Clinic-Id': clinicId,
        'X-Device-Id': 'worker-device-A',
      },
      body: JSON.stringify({ state: workerA.getState() }),
    });
    const pushBodyA = await pushResA.json();
    assert.strictEqual(pushResA.status, 200);
    assert.strictEqual(pushBodyA.data.total, 4);

    // Step 3: Worker B synchronizes to backend
    const pushResB = await fetch(`${apiUrl}/api/v1/counters/${testCounterId}/merge`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Clinic-Id': clinicId,
        'X-Device-Id': 'worker-device-B',
      },
      body: JSON.stringify({ state: workerB.getState() }),
    });
    const pushBodyB = await pushResB.json();
    assert.strictEqual(pushResB.status, 200);
    assert.strictEqual(pushBodyB.data.total, 7, 'Backend must merge 4 + 3 into 7');
    assert.strictEqual(pushBodyB.data.state.counts['worker-device-A'], 4);
    assert.strictEqual(pushBodyB.data.state.counts['worker-device-B'], 3);

    // Step 4: Worker A pulls canonical counter state from backend
    const getResA = await fetch(`${apiUrl}/api/v1/counters/${testCounterId}?clinicId=${clinicId}`);
    const getBodyA = await getResA.json();
    assert.strictEqual(getResA.status, 200);
    assert.strictEqual(getBodyA.data.total, 7);

    // Worker A merges remote state locally
    workerA.merge(getBodyA.data.state);
    assert.strictEqual(workerA.value(), 7, 'Worker A local state must converge to 7');

    // Step 5: Repeated delivery (idempotency check across network)
    const repeatRes = await fetch(`${apiUrl}/api/v1/counters/${testCounterId}/merge`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Clinic-Id': clinicId,
        'X-Device-Id': 'worker-device-A',
      },
      body: JSON.stringify({ state: workerA.getState() }),
    });
    const repeatBody = await repeatRes.json();
    assert.strictEqual(repeatBody.data.total, 7, 'Repeated sync must not increment total');

    // Step 6: Verify MongoDB document state
    const doc = await CounterModel.findOne({ clinicId, counterId: testCounterId });
    assert.ok(doc);
    const dbCounts = doc.counts instanceof Map ? Object.fromEntries(doc.counts) : (doc.counts as any);
    assert.strictEqual(dbCounts['worker-device-A'], 4);
    assert.strictEqual(dbCounts['worker-device-B'], 3);
  });
  await t.test('Concurrent counter merges retain every independent replica', async () => {
    const responses = await Promise.all(Array.from({ length: 8 }, (_, index) => fetch(`${apiUrl}/api/v1/counters/${testCounterId}-parallel/merge`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Clinic-Id': clinicId },
      body: JSON.stringify({ state: { counts: { [`replica-${index}`]: 1 } } }),
    })));
    for (const response of responses) assert.equal(response.status, 200);
    const result = await fetch(`${apiUrl}/api/v1/counters/${testCounterId}-parallel?clinicId=${clinicId}`).then(r => r.json());
    assert.equal(result.data.total, 8);
  });
  await t.test('OR-Set concurrent remove/add converges and repeated merges are idempotent', async () => {
    const a = new ORSet<string>('A');
    a.add('Camp');
    const b = new ORSet<string>('B', a.getState());
    a.remove('Camp');
    b.add('Camp');
    b.add('School');
    const merge = async (state: ReturnType<typeof a.getState>) => {
      const response = await fetch(`${apiUrl}/api/v1/orsets/${testCounterId}/merge`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Clinic-Id': clinicId }, body: JSON.stringify({ state }),
      });
      assert.equal(response.status, 200);
      return (await response.json()).data;
    };
    await Promise.all([merge(a.getState()), merge(b.getState())]);
    const result = await merge(a.getState());
    assert.deepEqual(result.values.sort(), ['Camp', 'School']);
    assert.equal((await merge(result.state)).state.addSet.length, result.state.addSet.length);
    const invalid = await fetch(`${apiUrl}/api/v1/orsets/${testCounterId}/merge`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ state: { addSet: [{ element: 'x', tag: 'same' }, { element: 'y', tag: 'same' }], removeSet: [] } }),
    });
    assert.equal(invalid.status, 400);
  });

});

