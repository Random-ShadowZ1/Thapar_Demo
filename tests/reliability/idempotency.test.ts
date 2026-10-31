/**
 * Part A — Idempotency & Lost Acknowledgment Recovery Verification
 * BIOS Hackathon PS05 Specification - Section 14.3 & Part A
 */

import test from 'node:test';
import assert from 'node:assert';
import http from 'node:http';
import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import dotenv from 'dotenv';
import 'fake-indexeddb/auto';
import { SyncBridgeDatabase } from '../../frontend/src/offline/db.js';
import { SyncEngine } from '../../frontend/src/offline/syncEngine.js';
import type { LocalPatient, PendingOperation } from '../../frontend/src/offline/types.js';
import { FaultInjectionProxy } from '../faultInjection/proxy.js';
import { harness } from './reliabilityHarness.js';

// Pre-load backend environment variables
const envPath = fs.existsSync(path.resolve(process.cwd(), 'backend/.env'))
  ? path.resolve(process.cwd(), 'backend/.env')
  : path.resolve(process.cwd(), '../backend/.env');
dotenv.config({ path: envPath });

test('Part A — Idempotency Invariants & Lost Acknowledgment Resilience', async (t) => {
  const { createApp } = await import('../../backend/src/app.js');
  const { connectDB, disconnectDB } = await import('../../backend/src/config/db.js');
  const { env } = await import('../../backend/src/config/env.js');
  const { PatientModel } = await import('../../backend/src/modules/patients/patient.model.js');
  const { SyncReceiptModel } = await import('../../backend/src/modules/sync/receipt.model.js');
  const { ChangeLogModel } = await import('../../backend/src/modules/sync/changeLog.model.js');

  const app = createApp();
  let server: http.Server;
  let backendPort: number;

  await connectDB();

  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const address = server.address() as { port: number };
      backendPort = address.port;
      resolve();
    });
  });

  // Start Fault Injection Proxy in front of backend
  const proxy = new FaultInjectionProxy(backendPort);
  await proxy.start();

  const proxyUrl = proxy.getUrl();
  const directUrl = `http://127.0.0.1:${backendPort}`;
  const clinicId = env.DEMO_CLINIC_ID;

  t.after(async () => {
    await PatientModel.deleteMany({ patientId: { $regex: /^pat-idem-/ } });
    await SyncReceiptModel.deleteMany({ operationId: { $regex: /^op-idem-/ } });
    await ChangeLogModel.deleteMany({ entityId: { $regex: /^pat-idem-/ } });
    await proxy.stop();
    server.close();
    await disconnectDB();
  });

  // 1. Same operation delivered twice sequentially
  await t.test('1. Sequential Replay: Repeating same operation returns duplicate without second mutation', async () => {
    const start = performance.now();
    const testPatientId = `pat-idem-seq-${crypto.randomUUID()}`;
    const testOpId = `op-idem-seq-${crypto.randomUUID()}`;

    const opPayload = {
      operationId: testOpId,
      deviceId: 'device-test-1',
      clinicId,
      entityId: testPatientId,
      entityType: 'patient',
      kind: 'PATIENT_CREATE',
      baseRevision: 0,
      changes: {
        patientId: testPatientId,
        clinicId,
        referenceCode: 'CL-IDEM-01',
        fullName: 'Sequential Replay Patient',
        dateOfBirth: '1995-01-01',
        phone: '1234567890',
        village: 'Mohali',
      },
      createdAtClient: new Date().toISOString(),
      status: 'pending',
    };

    // First delivery
    const res1 = await fetch(`${directUrl}/api/v1/sync/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Device-Id': 'device-test-1' },
      body: JSON.stringify({ operation: opPayload }),
    });
    const body1 = await res1.json();

    // Second delivery (Sequential Replay)
    const res2 = await fetch(`${directUrl}/api/v1/sync/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Device-Id': 'device-test-1' },
      body: JSON.stringify({ operation: opPayload }),
    });
    const body2 = await res2.json();

    // Database verification: Exactly 1 patient document in MongoDB
    const patientDocs = await PatientModel.find({ patientId: testPatientId });

    const passed =
      body1.data.status === 'applied' &&
      body2.data.status === 'duplicate' &&
      patientDocs.length === 1;

    harness.record({
      scenarioId: 'idempotency_sequential_replay',
      category: 'idempotency',
      scenarioName: 'Sequential Operation Replay Idempotency',
      expectedOutcome: 'First call returns applied; replay returns duplicate; exactly 1 record in DB',
      actualOutcome: passed
        ? `Call 1: applied, Call 2: duplicate, MongoDB count: 1`
        : `Unexpected outcome: call1=${body1.data?.status}, call2=${body2.data?.status}, count=${patientDocs.length}`,
      passed,
      durationMs: Math.round((performance.now() - start) * 10) / 10,
    });

    assert.strictEqual(body1.data.status, 'applied');
    assert.strictEqual(body2.data.status, 'duplicate');
    assert.strictEqual(patientDocs.length, 1, 'MongoDB must have exactly 1 patient');
  });

  // 2. Same operation delivered concurrently
  await t.test('2. Concurrent Replay: Simultaneous delivery commits exactly once', async () => {
    const start = performance.now();
    const testPatientId = `pat-idem-conc-${crypto.randomUUID()}`;
    const testOpId = `op-idem-conc-${crypto.randomUUID()}`;

    const opPayload = {
      operationId: testOpId,
      deviceId: 'device-test-2',
      clinicId,
      entityId: testPatientId,
      entityType: 'patient',
      kind: 'PATIENT_CREATE',
      baseRevision: 0,
      changes: {
        patientId: testPatientId,
        clinicId,
        referenceCode: 'CL-IDEM-02',
        fullName: 'Concurrent Replay Patient',
        dateOfBirth: '1995-01-01',
        phone: '1234567890',
        village: 'Ludhiana',
      },
      createdAtClient: new Date().toISOString(),
      status: 'pending',
    };

    // Fire 3 simultaneous concurrent HTTP requests with the identical operation
    const [resA, resB, resC] = await Promise.all([
      fetch(`${directUrl}/api/v1/sync/push`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Device-Id': 'device-test-2' },
        body: JSON.stringify({ operation: opPayload }),
      }),
      fetch(`${directUrl}/api/v1/sync/push`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Device-Id': 'device-test-2' },
        body: JSON.stringify({ operation: opPayload }),
      }),
      fetch(`${directUrl}/api/v1/sync/push`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Device-Id': 'device-test-2' },
        body: JSON.stringify({ operation: opPayload }),
      }),
    ]);

    const [bodyA, bodyB, bodyC] = await Promise.all([resA.json(), resB.json(), resC.json()]);
    const statuses = [
      bodyA.data?.status || bodyA.error?.code,
      bodyB.data?.status || bodyB.error?.code,
      bodyC.data?.status || bodyC.error?.code,
    ];

    const appliedCount = statuses.filter((s) => s === 'applied').length;
    const duplicateCount = statuses.filter((s) => s === 'duplicate').length;
    const patientDocs = await PatientModel.find({ patientId: testPatientId });

    const passed = appliedCount === 1 && duplicateCount === 2 && patientDocs.length === 1;

    harness.record({
      scenarioId: 'idempotency_concurrent_delivery',
      category: 'idempotency',
      scenarioName: 'Concurrent Parallel Delivery Race Condition',
      expectedOutcome: 'Exactly 1 request applies mutation, remaining requests receive duplicate receipt',
      actualOutcome: passed
        ? `Applied: ${appliedCount}, Duplicates: ${duplicateCount}, Database Count: ${patientDocs.length}`
        : `Race condition failure: applied=${appliedCount}, duplicates=${duplicateCount}, docs=${patientDocs.length}`,
      passed,
      durationMs: Math.round((performance.now() - start) * 10) / 10,
    });

    assert.strictEqual(appliedCount, 1, 'Exactly one concurrent request must be applied');
    assert.strictEqual(duplicateCount, 2, 'Remaining concurrent requests must return duplicate receipt');
    assert.strictEqual(patientDocs.length, 1, 'MongoDB must have exactly 1 record');
  });

  // 3. Server commits but acknowledgment is lost
  await t.test('3. Lost Acknowledgment: Server commits but response is severed; client retries safely', async () => {
    const start = performance.now();
    const testPatientId = `pat-idem-lost-${crypto.randomUUID()}`;
    const testOpId = `op-idem-lost-${crypto.randomUUID()}`;

    // Create client IndexedDB
    const clientDb = new SyncBridgeDatabase(`lost_ack_client_${Date.now()}`);
    const clientEngine = new SyncEngine(clientDb, proxyUrl, clinicId);

    const testPatient: LocalPatient = {
      patientId: testPatientId,
      clinicId,
      referenceCode: 'CL-LOST-ACK',
      fullName: 'Lost Ack Patient',
      dateOfBirth: '1988-08-08',
      gender: 'other',
      phone: '9998887776',
      address: 'Main Street',
      village: 'Patiala',
      bloodGroup: 'AB+',
      allergies: [],
      medicalNotes: '',
      riskTag: 'routine',
      assignedWorkerId: 'worker-X',
      revision: 0,
      fieldRevisions: {},
      deletedAt: null,
      syncStatus: 'pending',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const outboxOp: PendingOperation = {
      operationId: testOpId,
      deviceId: 'device-lost-ack',
      clinicId,
      entityId: testPatientId,
      entityType: 'patient',
      kind: 'PATIENT_CREATE',
      baseRevision: 0,
      changes: { ...testPatient },
      createdAtClient: new Date().toISOString(),
      status: 'pending',
    };

    await clientDb.patients.put(testPatient);
    await clientDb.pendingOperations.put(outboxOp);

    // INJECT FAULT: Backend will receive and commit the push, but proxy will drop response back to client!
    proxy.clearRules();
    proxy.addRule({
      pathPattern: '/api/v1/sync/push',
      faultType: 'DROP_RESPONSE',
      remainingHits: 1,
    });

    // Client attempts sync: expects network error because response was severed
    const syncRes1 = await clientEngine.triggerSync();
    assert.strictEqual(syncRes1.success, false, 'First sync attempt must report failure due to severed response');

    // VERIFY SERVER STATE: Server DID commit the patient despite client disconnection!
    const serverPatientBeforeRetry = await PatientModel.findOne({ patientId: testPatientId });
    assert.ok(serverPatientBeforeRetry, 'Server must have committed the record');

    // VERIFY CLIENT STATE: Client outbox still has the operation in pending status with SAME operationId!
    const clientOpBeforeRetry = await clientDb.pendingOperations.get(testOpId);
    assert.ok(clientOpBeforeRetry, 'Operation must still be preserved in local outbox');
    assert.strictEqual(clientOpBeforeRetry?.operationId, testOpId, 'Operation ID must remain identical');

    // Now clear fault rule (network restored) and retry sync
    proxy.clearRules();
    const syncRes2 = await clientEngine.triggerSync();

    // Verify recovery
    const clientOpAfterRetry = await clientDb.pendingOperations.get(testOpId);
    const finalServerPatientCount = await PatientModel.countDocuments({ patientId: testPatientId });

    const passed =
      syncRes2.success &&
      clientOpAfterRetry === undefined && // Acknowledged & removed from outbox
      finalServerPatientCount === 1; // Zero duplication

    harness.record({
      scenarioId: 'idempotency_lost_ack_recovery',
      category: 'idempotency',
      scenarioName: 'Lost Acknowledgment & Safe Outbox Retry',
      expectedOutcome: 'Client retries identical operationId, server returns duplicate receipt, outbox clears without duplicate record',
      actualOutcome: passed
        ? `Recovered: Sync succeeded, outbox cleared, MongoDB count: ${finalServerPatientCount}`
        : 'Lost acknowledgment recovery failed',
      passed,
      durationMs: Math.round((performance.now() - start) * 10) / 10,
    });

    assert.ok(syncRes2.success, 'Retry must succeed');
    assert.strictEqual(clientOpAfterRetry, undefined, 'Outbox must clear after server acknowledgment');
    assert.strictEqual(finalServerPatientCount, 1, 'MongoDB must have exactly 1 record');

    await clientDb.close();
  });

  // 4. Same operation ID reused with modified payload
  await t.test('4. Operation ID Reuse Protection: Modifying payload returns HTTP 409 IDEMPOTENCY_KEY_REUSED', async () => {
    const start = performance.now();
    const testPatientId = `pat-idem-reuse-${crypto.randomUUID()}`;
    const testOpId = `op-idem-reuse-${crypto.randomUUID()}`;

    const originalOp = {
      operationId: testOpId,
      deviceId: 'device-test-4',
      clinicId,
      entityId: testPatientId,
      entityType: 'patient',
      kind: 'PATIENT_CREATE',
      baseRevision: 0,
      changes: {
        patientId: testPatientId,
        clinicId,
        referenceCode: 'CL-REUSE-01',
        fullName: 'Original Payload Patient',
        dateOfBirth: '1990-01-01',
        phone: '1111111111',
        village: 'Amritsar',
      },
      createdAtClient: new Date().toISOString(),
      status: 'pending',
    };

    // First push: legitimate creation
    const res1 = await fetch(`${directUrl}/api/v1/sync/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Device-Id': 'device-test-4' },
      body: JSON.stringify({ operation: originalOp }),
    });
    const body1 = await res1.json();
    assert.strictEqual(body1.data.status, 'applied');

    // Second push: same operationId, but modified phone number and name!
    const modifiedOp = {
      ...originalOp,
      changes: {
        ...originalOp.changes,
        fullName: 'MODIFIED Malicious Replay',
        phone: '9999999999',
      },
    };

    const res2 = await fetch(`${directUrl}/api/v1/sync/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Device-Id': 'device-test-4' },
      body: JSON.stringify({ operation: modifiedOp }),
    });

    const is409 = res2.status === 409;
    const body2 = await res2.json();
    const hasReusedCode = body2.error?.code === 'IDEMPOTENCY_KEY_REUSED';
    const passed = is409 && hasReusedCode;

    harness.record({
      scenarioId: 'idempotency_key_reuse_protection',
      category: 'idempotency',
      scenarioName: 'Idempotency Key Reuse Attack Protection',
      expectedOutcome: 'Altered payload reusing existing operationId is rejected with HTTP 409',
      actualOutcome: passed
        ? `Protected: HTTP 409 with code ${body2.error?.code}`
        : `Vulnerability: status=${res2.status}, code=${body2.error?.code}`,
      passed,
      durationMs: Math.round((performance.now() - start) * 10) / 10,
    });

    assert.strictEqual(res2.status, 409);
    assert.strictEqual(body2.error?.code, 'IDEMPOTENCY_KEY_REUSED');
  });

  // 5. Retrying after simulated browser restart
  await t.test('5. Browser Restart Durability: Unsynced operations survive restart with stable operationId', async () => {
    const start = performance.now();
    const testPatientId = `pat-idem-reboot-${crypto.randomUUID()}`;
    const testOpId = `op-idem-reboot-${crypto.randomUUID()}`;
    const dbName = `restart_test_db_${Date.now()}`;

    // Phase 1: Browser Session 1
    const session1Db = new SyncBridgeDatabase(dbName);
    const testPatient: LocalPatient = {
      patientId: testPatientId,
      clinicId,
      referenceCode: 'CL-REBOOT-01',
      fullName: 'Reboot Durability Patient',
      dateOfBirth: '1991-02-02',
      gender: 'female',
      phone: '5556667777',
      address: 'North Camp',
      village: 'Ropar',
      bloodGroup: 'A+',
      allergies: [],
      medicalNotes: '',
      riskTag: 'routine',
      assignedWorkerId: 'worker-reboot',
      revision: 0,
      fieldRevisions: {},
      deletedAt: null,
      syncStatus: 'pending',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const outboxOp: PendingOperation = {
      operationId: testOpId,
      deviceId: 'device-reboot-worker',
      clinicId,
      entityId: testPatientId,
      entityType: 'patient',
      kind: 'PATIENT_CREATE',
      baseRevision: 0,
      changes: { ...testPatient },
      createdAtClient: new Date().toISOString(),
      status: 'pending',
    };

    await session1Db.patients.put(testPatient);
    await session1Db.pendingOperations.put(outboxOp);

    // Simulate browser close
    await session1Db.close();

    // Phase 2: Browser Session 2 (New database handle to same underlying storage)
    const session2Db = new SyncBridgeDatabase(dbName);
    const restoredOp = await session2Db.pendingOperations.get(testOpId);
    assert.ok(restoredOp, 'Operation must survive browser close in IndexedDB');
    assert.strictEqual(restoredOp?.operationId, testOpId, 'Operation ID must be exact same ID');

    // Push using Session 2 engine
    const session2Engine = new SyncEngine(session2Db, directUrl, clinicId);
    const syncRes = await session2Engine.triggerSync();

    const remainingOps = await session2Db.pendingOperations.count();
    const serverDoc = await PatientModel.findOne({ patientId: testPatientId });

    const passed =
      syncRes.success &&
      remainingOps === 0 &&
      serverDoc !== null &&
      serverDoc.fullName === 'Reboot Durability Patient';

    harness.record({
      scenarioId: 'idempotency_browser_restart_durability',
      category: 'idempotency',
      scenarioName: 'Browser Restart Durability & Outbox Retention',
      expectedOutcome: 'Outbox op survives browser restart, retains operationId, and commits cleanly',
      actualOutcome: passed
        ? `Survives restart: Outbox synced on next session with original ID ${testOpId}`
        : 'Failed after restart',
      passed,
      durationMs: Math.round((performance.now() - start) * 10) / 10,
    });

    assert.ok(syncRes.success);
    assert.strictEqual(remainingOps, 0);
    assert.ok(serverDoc);

    await session2Db.close();
  });
});
