/**
 * Part B — Resumable Delta Synchronization & Cursor Integrity Verification
 * BIOS Hackathon PS05 Specification - Section 14.3 & Part B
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
import type { LocalPatient } from '../../frontend/src/offline/types.js';
import { FaultInjectionProxy } from '../faultInjection/proxy.js';
import { harness } from './reliabilityHarness.js';

// Pre-load backend environment variables
const envPath = fs.existsSync(path.resolve(process.cwd(), 'backend/.env'))
  ? path.resolve(process.cwd(), 'backend/.env')
  : path.resolve(process.cwd(), '../backend/.env');
dotenv.config({ path: envPath });

test('Part B — Resumable Delta Synchronization & Interruption Recovery', async (t) => {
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

  const proxy = new FaultInjectionProxy(backendPort);
  await proxy.start();

  const proxyUrl = proxy.getUrl();
  const directUrl = `http://127.0.0.1:${backendPort}`;
  const clinicId = env.DEMO_CLINIC_ID;

  t.after(async () => {
    await PatientModel.deleteMany({ patientId: { $regex: /^pat-delta-/ } });
    await SyncReceiptModel.deleteMany({ operationId: { $regex: /^op-delta-/ } });
    await ChangeLogModel.deleteMany({ entityId: { $regex: /^pat-delta-/ } });
    await proxy.stop();
    server.close();
    await disconnectDB();
  });

  // 1. Seed multiple change log items on server (Worker A creates 5 patients)
  const patientIds: string[] = [];
  for (let i = 1; i <= 5; i++) {
    const patId = `pat-delta-batch-${i}-${crypto.randomUUID()}`;
    const opId = `op-delta-create-${i}-${crypto.randomUUID()}`;
    patientIds.push(patId);

    await fetch(`${directUrl}/api/v1/sync/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Device-Id': 'worker-delta-producer' },
      body: JSON.stringify({
        operation: {
          operationId: opId,
          deviceId: 'worker-delta-producer',
          clinicId,
          entityId: patId,
          entityType: 'patient',
          kind: 'PATIENT_CREATE',
          baseRevision: 0,
          changes: {
            patientId: patId,
            clinicId,
            referenceCode: `CL-DELTA-0${i}`,
            fullName: `Batch Delta Patient ${i}`,
            dateOfBirth: '1990-01-01',
            phone: `900000000${i}`,
            village: 'Delta Village',
          },
          createdAtClient: new Date().toISOString(),
          status: 'pending',
        },
      }),
    });
  }

  // 2. Interrupted Pull & Cursor Resumption
  await t.test('1. Interrupted Delta Pull: Mid-stream drop resumes from last committed cursor', async () => {
    const start = performance.now();
    const clientDb = new SyncBridgeDatabase(`delta_client_${Date.now()}`);
    const clientEngine = new SyncEngine(clientDb, proxyUrl, clinicId);

    // Initial state: cursor is '0', 0 patients in client DB
    const initialCursor = await clientDb.syncMetadata.get('watermarkCursor');
    assert.strictEqual(initialCursor, undefined);

    // Step A: Perform successful initial sync to get first batch of changes
    const resInitial = await clientEngine.triggerSync();
    assert.ok(resInitial.success);
    assert.ok(resInitial.pulled >= 5, 'Must have pulled at least the 5 created patients');

    const cursorAfterFirstSync = await clientDb.syncMetadata.get('watermarkCursor');
    assert.ok(cursorAfterFirstSync && Number(cursorAfterFirstSync.value) > 0);
    const committedCursor = String(cursorAfterFirstSync.value);

    // Step B: Worker A creates 2 more patients on server
    for (let i = 6; i <= 7; i++) {
      const patId = `pat-delta-batch-${i}-${crypto.randomUUID()}`;
      const opId = `op-delta-create-${i}-${crypto.randomUUID()}`;
      patientIds.push(patId);

      await fetch(`${directUrl}/api/v1/sync/push`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Device-Id': 'worker-delta-producer' },
        body: JSON.stringify({
          operation: {
            operationId: opId,
            deviceId: 'worker-delta-producer',
            clinicId,
            entityId: patId,
            entityType: 'patient',
            kind: 'PATIENT_CREATE',
            baseRevision: 0,
            changes: {
              patientId: patId,
              clinicId,
              referenceCode: `CL-DELTA-0${i}`,
              fullName: `Batch Delta Patient ${i}`,
              dateOfBirth: '1990-01-01',
              phone: `900000000${i}`,
              village: 'Delta Village',
            },
            createdAtClient: new Date().toISOString(),
            status: 'pending',
          },
        }),
      });
    }

    // Step C: Inject failure on next pull request
    proxy.clearRules();
    proxy.addRule({
      pathPattern: '/api/v1/sync/pull',
      faultType: 'DROP_REQUEST',
      remainingHits: 1,
    });

    // Client attempts sync during network drop
    const failedSync = await clientEngine.triggerSync();
    assert.strictEqual(failedSync.success, false, 'Sync must report failure during network drop');

    // Verify cursor did NOT advance during failure
    const cursorDuringFailure = await clientDb.syncMetadata.get('watermarkCursor');
    assert.strictEqual(String(cursorDuringFailure?.value), committedCursor, 'Cursor must not change when pull fails');

    // Step D: Network restored -> Resume sync!
    proxy.clearRules();
    const resumedSync = await clientEngine.triggerSync();
    assert.ok(resumedSync.success, 'Sync must recover successfully');

    // Verify final cursor and patient count
    const finalCursor = await clientDb.syncMetadata.get('watermarkCursor');
    assert.ok(Number(finalCursor?.value) > Number(committedCursor), 'Cursor must advance monotonically after recovery');

    // Verify all 7 batch patients exist in client IndexedDB
    const clientPatients = await clientDb.patients.toArray();
    const pulledBatchPatients = clientPatients.filter((p) => p.patientId.startsWith('pat-delta-batch-'));

    const passed =
      resumedSync.success &&
      pulledBatchPatients.length === 7 &&
      Number(finalCursor?.value) > Number(committedCursor);

    harness.record({
      scenarioId: 'resumable_pull_cursor_recovery',
      category: 'resumable_pull',
      scenarioName: 'Interrupted Delta Pull & Monotonic Cursor Recovery',
      expectedOutcome: 'Cursor preserved at last committed sequence; resume pulls all pending deltas with zero gaps',
      actualOutcome: passed
        ? `Recovered: Initial cursor=${committedCursor}, Final cursor=${finalCursor?.value}, 7/7 patients present`
        : 'Failed cursor recovery',
      passed,
      durationMs: Math.round((performance.now() - start) * 10) / 10,
    });

    assert.strictEqual(pulledBatchPatients.length, 7, 'All 7 batch patients must be present');
    await clientDb.close();
  });

  // 3. Protection of Unsynchronized Local Edits During Remote Pull
  await t.test('2. Local Edit Protection: Pulling remote changes does not overwrite dirty local edits', async () => {
    const start = performance.now();
    const clientDb = new SyncBridgeDatabase(`edit_protect_client_${Date.now()}`);
    const clientEngine = new SyncEngine(clientDb, directUrl, clinicId);

    const testPatId = `pat-delta-protect-${crypto.randomUUID()}`;
    const opId1 = `op-delta-create-p1-${crypto.randomUUID()}`;

    // 1. Create patient on server
    await fetch(`${directUrl}/api/v1/sync/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Device-Id': 'producer' },
      body: JSON.stringify({
        operation: {
          operationId: opId1,
          deviceId: 'producer',
          clinicId,
          entityId: testPatId,
          entityType: 'patient',
          kind: 'PATIENT_CREATE',
          baseRevision: 0,
          changes: {
            patientId: testPatId,
            clinicId,
            referenceCode: 'CL-PROT-01',
            fullName: 'Protected Baseline Name',
            dateOfBirth: '1990-01-01',
            phone: '1111111111',
            village: 'Baseline Village',
          },
          createdAtClient: new Date().toISOString(),
          status: 'pending',
        },
      }),
    });

    // 2. Client pulls patient to IndexedDB
    await clientEngine.triggerSync();
    const initialLocal = await clientDb.patients.get(testPatId);
    assert.strictEqual(initialLocal?.fullName, 'Protected Baseline Name');

    // 3. User modifies patient locally while offline
    await clientDb.patients.update(testPatId, {
      fullName: 'LOCAL MODIFIED NAME (OFFLINE)',
      syncStatus: 'pending',
    });
    await clientDb.pendingOperations.put({
      operationId: `op-local-pending-${crypto.randomUUID()}`,
      deviceId: 'client-device',
      clinicId,
      entityId: testPatId,
      entityType: 'patient',
      kind: 'PATIENT_UPDATE',
      baseRevision: initialLocal!.revision,
      changes: { fullName: 'LOCAL MODIFIED NAME (OFFLINE)' },
      createdAtClient: new Date().toISOString(),
      status: 'pending',
    });

    // 4. Remote producer updates same patient on server (e.g. changes village)
    await fetch(`${directUrl}/api/v1/sync/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Device-Id': 'producer' },
      body: JSON.stringify({
        operation: {
          operationId: `op-producer-update-${crypto.randomUUID()}`,
          deviceId: 'producer',
          clinicId,
          entityId: testPatId,
          entityType: 'patient',
          kind: 'PATIENT_UPDATE',
          baseRevision: 1,
          changes: { village: 'Remote Updated Village' },
          createdAtClient: new Date().toISOString(),
          status: 'pending',
        },
      }),
    });

    // 5. In simulated offline / receive pull: Trigger pull
    // Call pullRemoteChanges directly without pushing local op first
    const clientEngineAny = clientEngine as any;
    await clientEngineAny.pullRemoteChanges();

    // 6. Verify local record: The optimistic fullName must STILL be 'LOCAL MODIFIED NAME (OFFLINE)'!
    const localAfterPull = await clientDb.patients.get(testPatId);
    const protectedLocally = localAfterPull?.fullName === 'LOCAL MODIFIED NAME (OFFLINE)';

    harness.record({
      scenarioId: 'resumable_pull_unsynced_edit_protection',
      category: 'resumable_pull',
      scenarioName: 'Unsynchronized Local Edits Protection During Pull',
      expectedOutcome: 'Remote delta does not clobber dirty local changes pending in outbox',
      actualOutcome: protectedLocally
        ? `Protected: Local field kept as "${localAfterPull?.fullName}", base revision updated`
        : `Silent overwrite failure: ${localAfterPull?.fullName}`,
      passed: protectedLocally,
      durationMs: Math.round((performance.now() - start) * 10) / 10,
    });

    assert.strictEqual(localAfterPull?.fullName, 'LOCAL MODIFIED NAME (OFFLINE)');
    await clientDb.close();
  });
});
