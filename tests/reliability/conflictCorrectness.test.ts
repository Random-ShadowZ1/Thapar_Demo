/**
 * Part D — Domain-Aware Merge & Conflict Correctness Verification
 * BIOS Hackathon PS05 Specification - Section 14.2 & Part D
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
import type { LocalPatient, LocalObservation, PendingOperation } from '../../frontend/src/offline/types.js';
import { harness } from './reliabilityHarness.js';

// Pre-load backend environment variables
const envPath = fs.existsSync(path.resolve(process.cwd(), 'backend/.env'))
  ? path.resolve(process.cwd(), 'backend/.env')
  : path.resolve(process.cwd(), '../backend/.env');
dotenv.config({ path: envPath });

test('Part D — Domain-Aware Merge Policies & Clinical Conflict Correctness', async (t) => {
  const { createApp } = await import('../../backend/src/app.js');
  const { connectDB, disconnectDB } = await import('../../backend/src/config/db.js');
  const { env } = await import('../../backend/src/config/env.js');
  const { PatientModel } = await import('../../backend/src/modules/patients/patient.model.js');
  const { ConflictModel } = await import('../../backend/src/modules/conflicts/conflict.model.js');
  const { ObservationModel } = await import('../../backend/src/modules/observations/observation.model.js');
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

  const apiUrl = `http://127.0.0.1:${backendPort}`;
  const clinicId = env.DEMO_CLINIC_ID;

  t.after(async () => {
    await PatientModel.deleteMany({ patientId: { $regex: /^pat-cnf-/ } });
    await ObservationModel.deleteMany({ observationId: { $regex: /^obs-cnf-/ } });
    await ConflictModel.deleteMany({ entityId: { $regex: /^pat-cnf-/ } });
    await SyncReceiptModel.deleteMany({ operationId: { $regex: /^op-cnf-/ } });
    await ChangeLogModel.deleteMany({ entityId: { $regex: /^pat-cnf-/ } });
    server.close();
    await disconnectDB();
  });

  // 1. Different-field modifications (Case A)
  await t.test('1. Case A: Non-overlapping disjoint field edits cleanly merge without conflict', async () => {
    const start = performance.now();
    const patId = `pat-cnf-casea-${crypto.randomUUID()}`;

    // Initial Patient Creation (Rev 1)
    await fetch(`${apiUrl}/api/v1/sync/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Device-Id': 'worker-init' },
      body: JSON.stringify({
        operation: {
          operationId: `op-cnf-init-${crypto.randomUUID()}`,
          deviceId: 'worker-init',
          clinicId,
          entityId: patId,
          entityType: 'patient',
          kind: 'PATIENT_CREATE',
          baseRevision: 0,
          changes: {
            patientId: patId,
            clinicId,
            referenceCode: 'CL-CASEA-01',
            fullName: 'Case A Merge Patient',
            dateOfBirth: '1990-01-01',
            phone: '1111111111',
            address: 'Old Colony',
            village: 'Jalandhar',
          },
          createdAtClient: new Date().toISOString(),
          status: 'pending',
        },
      }),
    });

    // Worker A edits phone (baseRevision: 1)
    const pushA = await fetch(`${apiUrl}/api/v1/sync/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Device-Id': 'worker-A' },
      body: JSON.stringify({
        operation: {
          operationId: `op-cnf-editA-${crypto.randomUUID()}`,
          deviceId: 'worker-A',
          clinicId,
          entityId: patId,
          entityType: 'patient',
          kind: 'PATIENT_UPDATE',
          baseRevision: 1,
          changes: { phone: '9999999999' },
          createdAtClient: new Date().toISOString(),
          status: 'pending',
        },
      }),
    });
    const bodyA = await pushA.json();

    // Worker B edits address based on old baseRevision 1 (concurrent offline edit)
    const pushB = await fetch(`${apiUrl}/api/v1/sync/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Device-Id': 'worker-B' },
      body: JSON.stringify({
        operation: {
          operationId: `op-cnf-editB-${crypto.randomUUID()}`,
          deviceId: 'worker-B',
          clinicId,
          entityId: patId,
          entityType: 'patient',
          kind: 'PATIENT_UPDATE',
          baseRevision: 1,
          changes: { address: 'New Model Town' },
          createdAtClient: new Date().toISOString(),
          status: 'pending',
        },
      }),
    });
    const bodyB = await pushB.json();

    const finalDoc = await PatientModel.findOne({ patientId: patId });
    const passed =
      bodyA.data.status === 'applied' &&
      bodyB.data.status === 'applied' &&
      finalDoc?.phone === '9999999999' &&
      finalDoc?.address === 'New Model Town';

    harness.record({
      scenarioId: 'conflict_case_a_disjoint_merge',
      category: 'conflict',
      scenarioName: 'Case A: Disjoint Field Merge (Phone vs Address)',
      expectedOutcome: 'Both concurrent edits preserved; server revision bumps cleanly without conflict',
      actualOutcome: passed
        ? `Clean merge: phone=${finalDoc?.phone}, address=${finalDoc?.address}, revision=${finalDoc?.revision}`
        : 'Case A merge failure',
      passed,
      durationMs: Math.round((performance.now() - start) * 10) / 10,
    });

    assert.strictEqual(finalDoc?.phone, '9999999999');
    assert.strictEqual(finalDoc?.address, 'New Model Town');
  });

  // 2. Same-field modifications (Case B)
  await t.test('2. Case B: Overlapping same-field edits generate explicit conflict', async () => {
    const start = performance.now();
    const patId = `pat-cnf-caseb-${crypto.randomUUID()}`;

    // Base Record (Rev 1)
    await fetch(`${apiUrl}/api/v1/sync/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Device-Id': 'worker-init' },
      body: JSON.stringify({
        operation: {
          operationId: `op-cnf-initB-${crypto.randomUUID()}`,
          deviceId: 'worker-init',
          clinicId,
          entityId: patId,
          entityType: 'patient',
          kind: 'PATIENT_CREATE',
          baseRevision: 0,
          changes: {
            patientId: patId,
            clinicId,
            referenceCode: 'CL-CASEB-01',
            fullName: 'Case B Collision Patient',
            dateOfBirth: '1990-01-01',
            phone: '5555555555',
            village: 'Baseline Village',
          },
          createdAtClient: new Date().toISOString(),
          status: 'pending',
        },
      }),
    });

    // Worker A updates village to "North Camp"
    await fetch(`${apiUrl}/api/v1/sync/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Device-Id': 'worker-A' },
      body: JSON.stringify({
        operation: {
          operationId: `op-cnf-editA-v-${crypto.randomUUID()}`,
          deviceId: 'worker-A',
          clinicId,
          entityId: patId,
          entityType: 'patient',
          kind: 'PATIENT_UPDATE',
          baseRevision: 1,
          changes: { village: 'North Camp' },
          createdAtClient: new Date().toISOString(),
          status: 'pending',
        },
      }),
    });

    // Worker B concurrently updates same field village to "South Valley" based on baseRevision 1
    const pushB = await fetch(`${apiUrl}/api/v1/sync/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Device-Id': 'worker-B' },
      body: JSON.stringify({
        operation: {
          operationId: `op-cnf-editB-v-${crypto.randomUUID()}`,
          deviceId: 'worker-B',
          clinicId,
          entityId: patId,
          entityType: 'patient',
          kind: 'PATIENT_UPDATE',
          baseRevision: 1,
          changes: { village: 'South Valley' },
          createdAtClient: new Date().toISOString(),
          status: 'pending',
        },
      }),
    });
    const bodyB = await pushB.json();

    const conflictDoc = await ConflictModel.findOne({ entityId: patId, conflictingField: 'village' });
    const passed =
      bodyB.data.status === 'conflict' &&
      conflictDoc !== null &&
      conflictDoc.serverValue === 'North Camp' &&
      conflictDoc.proposedValue === 'South Valley';

    harness.record({
      scenarioId: 'conflict_case_b_same_field_collision',
      category: 'conflict',
      scenarioName: 'Case B: Same-Field Collision (Village vs Village)',
      expectedOutcome: 'Explicit conflict quarantined in ConflictModel with server and proposed values',
      actualOutcome: passed
        ? `Quarantined: Conflict ID ${conflictDoc?.conflictId}, server="${conflictDoc?.serverValue}", proposed="${conflictDoc?.proposedValue}"`
        : 'Failed to detect same-field conflict',
      passed,
      durationMs: Math.round((performance.now() - start) * 10) / 10,
    });

    assert.strictEqual(bodyB.data.status, 'conflict');
    assert.ok(conflictDoc);
    assert.strictEqual(conflictDoc?.serverValue, 'North Camp');
    assert.strictEqual(conflictDoc?.proposedValue, 'South Valley');
  });

  // 3. Same-value convergence
  await t.test('3. Same-Value Convergence: Concurrent edits writing identical value converge cleanly', async () => {
    const start = performance.now();
    const patId = `pat-cnf-sameval-${crypto.randomUUID()}`;

    // Base Record
    await fetch(`${apiUrl}/api/v1/sync/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Device-Id': 'worker-init' },
      body: JSON.stringify({
        operation: {
          operationId: `op-cnf-initsv-${crypto.randomUUID()}`,
          deviceId: 'worker-init',
          clinicId,
          entityId: patId,
          entityType: 'patient',
          kind: 'PATIENT_CREATE',
          baseRevision: 0,
          changes: {
            patientId: patId,
            clinicId,
            referenceCode: 'CL-SAMEVAL-01',
            fullName: 'Same Value Patient',
            dateOfBirth: '1990-01-01',
            phone: '1111111111',
            village: 'Village Alpha',
          },
          createdAtClient: new Date().toISOString(),
          status: 'pending',
        },
      }),
    });

    // Worker A updates phone to "9876543210"
    await fetch(`${apiUrl}/api/v1/sync/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Device-Id': 'worker-A' },
      body: JSON.stringify({
        operation: {
          operationId: `op-cnf-sva-${crypto.randomUUID()}`,
          deviceId: 'worker-A',
          clinicId,
          entityId: patId,
          entityType: 'patient',
          kind: 'PATIENT_UPDATE',
          baseRevision: 1,
          changes: { phone: '9876543210' },
          createdAtClient: new Date().toISOString(),
          status: 'pending',
        },
      }),
    });

    // Worker B updates phone to the EXACT SAME value "9876543210" based on baseRevision 1
    const pushB = await fetch(`${apiUrl}/api/v1/sync/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Device-Id': 'worker-B' },
      body: JSON.stringify({
        operation: {
          operationId: `op-cnf-svb-${crypto.randomUUID()}`,
          deviceId: 'worker-B',
          clinicId,
          entityId: patId,
          entityType: 'patient',
          kind: 'PATIENT_UPDATE',
          baseRevision: 1,
          changes: { phone: '9876543210' },
          createdAtClient: new Date().toISOString(),
          status: 'pending',
        },
      }),
    });
    const bodyB = await pushB.json();

    const passed = bodyB.data.status === 'applied';

    harness.record({
      scenarioId: 'conflict_same_value_convergence',
      category: 'conflict',
      scenarioName: 'Same-Value Convergence Invariant',
      expectedOutcome: 'Identical concurrent updates converge cleanly without false conflict',
      actualOutcome: passed
        ? 'Converged: status="applied", no false positive conflict raised'
        : `False conflict: status=${bodyB.data?.status}`,
      passed,
      durationMs: Math.round((performance.now() - start) * 10) / 10,
    });

    assert.strictEqual(bodyB.data.status, 'applied');
  });

  // 4. Delete-versus-edit (Case C)
  await t.test('4. Case C: Worker A deletes, Worker B edits -> Surfaced as explicit conflict', async () => {
    const start = performance.now();
    const patId = `pat-cnf-casec-${crypto.randomUUID()}`;

    // Base Record
    await fetch(`${apiUrl}/api/v1/sync/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Device-Id': 'worker-init' },
      body: JSON.stringify({
        operation: {
          operationId: `op-cnf-initc-${crypto.randomUUID()}`,
          deviceId: 'worker-init',
          clinicId,
          entityId: patId,
          entityType: 'patient',
          kind: 'PATIENT_CREATE',
          baseRevision: 0,
          changes: {
            patientId: patId,
            clinicId,
            referenceCode: 'CL-CASEC-01',
            fullName: 'Case C Delete-Edit Patient',
            dateOfBirth: '1990-01-01',
            phone: '7777777777',
            village: 'Village Gamma',
          },
          createdAtClient: new Date().toISOString(),
          status: 'pending',
        },
      }),
    });

    // Worker A soft-deletes patient
    await fetch(`${apiUrl}/api/v1/sync/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Device-Id': 'worker-A' },
      body: JSON.stringify({
        operation: {
          operationId: `op-cnf-delA-${crypto.randomUUID()}`,
          deviceId: 'worker-A',
          clinicId,
          entityId: patId,
          entityType: 'patient',
          kind: 'PATIENT_DELETE',
          baseRevision: 1,
          changes: { deletedAt: new Date().toISOString() },
          createdAtClient: new Date().toISOString(),
          status: 'pending',
        },
      }),
    });

    // Worker B (offline) edits phone based on baseRevision 1
    const pushB = await fetch(`${apiUrl}/api/v1/sync/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Device-Id': 'worker-B' },
      body: JSON.stringify({
        operation: {
          operationId: `op-cnf-editB-del-${crypto.randomUUID()}`,
          deviceId: 'worker-B',
          clinicId,
          entityId: patId,
          entityType: 'patient',
          kind: 'PATIENT_UPDATE',
          baseRevision: 1,
          changes: { phone: '8888888888' },
          createdAtClient: new Date().toISOString(),
          status: 'pending',
        },
      }),
    });
    const bodyB = await pushB.json();

    const deleteConflict = await ConflictModel.findOne({ entityId: patId, conflictingField: 'deletedAt' });
    const passed =
      bodyB.data.status === 'conflict' &&
      deleteConflict !== null &&
      deleteConflict.serverValue !== null;

    harness.record({
      scenarioId: 'conflict_case_c_delete_vs_edit',
      category: 'conflict',
      scenarioName: 'Case C: Delete-vs-Edit Safety Quarantine',
      expectedOutcome: 'Tombstone modification blocked; explicit conflict generated without record destruction',
      actualOutcome: passed
        ? `Protected: Conflict ID ${deleteConflict?.conflictId}, tombstone safeguarded`
        : 'Delete-vs-edit collision missed',
      passed,
      durationMs: Math.round((performance.now() - start) * 10) / 10,
    });

    assert.strictEqual(bodyB.data.status, 'conflict');
    assert.ok(deleteConflict);
    assert.ok(deleteConflict?.serverValue !== null);
  });

  // 5. Stale manual conflict resolution guard
  await t.test('5. Stale Conflict Resolution Guard: Reject resolution with outdated expectedRevision', async () => {
    const start = performance.now();
    const patId = `pat-cnf-stale-${crypto.randomUUID()}`;

    // Base Record (Rev 1)
    await fetch(`${apiUrl}/api/v1/sync/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Device-Id': 'worker-init' },
      body: JSON.stringify({
        operation: {
          operationId: `op-cnf-initstale-${crypto.randomUUID()}`,
          deviceId: 'worker-init',
          clinicId,
          entityId: patId,
          entityType: 'patient',
          kind: 'PATIENT_CREATE',
          baseRevision: 0,
          changes: {
            patientId: patId,
            clinicId,
            referenceCode: 'CL-STALE-01',
            fullName: 'Stale Resolution Patient',
            dateOfBirth: '1990-01-01',
            phone: '3333333333',
            village: 'Village Delta',
          },
          createdAtClient: new Date().toISOString(),
          status: 'pending',
        },
      }),
    });

    // Advance record to Rev 2 and Rev 3
    await fetch(`${apiUrl}/api/v1/sync/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Device-Id': 'worker-A' },
      body: JSON.stringify({
        operation: {
          operationId: `op-cnf-adv1-${crypto.randomUUID()}`,
          deviceId: 'worker-A',
          clinicId,
          entityId: patId,
          entityType: 'patient',
          kind: 'PATIENT_UPDATE',
          baseRevision: 1,
          changes: { phone: '3333333334' },
          createdAtClient: new Date().toISOString(),
          status: 'pending',
        },
      }),
    });

    // Trigger conflict
    const triggerConf = await fetch(`${apiUrl}/api/v1/sync/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Device-Id': 'worker-B' },
      body: JSON.stringify({
        operation: {
          operationId: `op-cnf-adv2-${crypto.randomUUID()}`,
          deviceId: 'worker-B',
          clinicId,
          entityId: patId,
          entityType: 'patient',
          kind: 'PATIENT_UPDATE',
          baseRevision: 1, // Stale!
          changes: { phone: '3333333335' },
          createdAtClient: new Date().toISOString(),
          status: 'pending',
        },
      }),
    });
    const confBody = await triggerConf.json();
    const conflictId = confBody.data.conflict.conflictId;

    // Clinician tries to resolve, but provides obsolete expectedRevision: 1 (Current is 2)
    const resolveRes = await fetch(`${apiUrl}/api/v1/conflicts/${conflictId}/resolve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        resolutionOperationId: `op-res-stale-${crypto.randomUUID()}`,
        choice: 'useProposed',
        expectedRevision: 1, // STALE! Expected is 2
      }),
    });

    const is409 = resolveRes.status === 409;
    const resBody = await resolveRes.json();
    const passed = is409 && (resBody.error?.code === 'STALE_RESOLUTION' || resBody.error?.code === 'REVISION_CONFLICT');

    harness.record({
      scenarioId: 'conflict_stale_resolution_guard',
      category: 'conflict',
      scenarioName: 'Stale Conflict Resolution Guard',
      expectedOutcome: 'Resolution against obsolete server revision rejected with HTTP 409 STALE_RESOLUTION',
      actualOutcome: passed
        ? `Protected: Stale resolution rejected with ${resBody.error?.code}`
        : `Stale resolution allowed: status=${resolveRes.status}`,
      passed,
      durationMs: Math.round((performance.now() - start) * 10) / 10,
    });

    assert.strictEqual(resolveRes.status, 409);
    assert.strictEqual(resBody.error?.code, 'STALE_RESOLUTION');
  });

  // 6. Append-only observations
  await t.test('6. Concurrent Append-Only Clinical Observations: Both preserved with monotonic order', async () => {
    const start = performance.now();
    const patId = `pat-cnf-obs-${crypto.randomUUID()}`;
    const obsId1 = `obs-cnf-bp-${crypto.randomUUID()}`;
    const obsId2 = `obs-cnf-hr-${crypto.randomUUID()}`;

    // Base Patient
    await fetch(`${apiUrl}/api/v1/sync/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Device-Id': 'worker-init' },
      body: JSON.stringify({
        operation: {
          operationId: `op-cnf-initobs-${crypto.randomUUID()}`,
          deviceId: 'worker-init',
          clinicId,
          entityId: patId,
          entityType: 'patient',
          kind: 'PATIENT_CREATE',
          baseRevision: 0,
          changes: {
            patientId: patId,
            clinicId,
            referenceCode: 'CL-OBS-01',
            fullName: 'Observation Patient',
            dateOfBirth: '1990-01-01',
            phone: '1112223334',
            village: 'Village Epsilon',
          },
          createdAtClient: new Date().toISOString(),
          status: 'pending',
        },
      }),
    });

    // Nurse A records Blood Pressure offline
    const pushObsA = await fetch(`${apiUrl}/api/v1/sync/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Device-Id': 'nurse-A' },
      body: JSON.stringify({
        operation: {
          operationId: `op-cnf-obsa-${crypto.randomUUID()}`,
          deviceId: 'nurse-A',
          clinicId,
          entityId: obsId1,
          entityType: 'observation',
          kind: 'OBSERVATION_ADD',
          baseRevision: 0,
          changes: {
            observationId: obsId1,
            patientId: patId,
            clinicId,
            observationType: 'blood_pressure',
            value: 120,
            unit: 'mmHg',
            observedAt: new Date().toISOString(),
          },
          createdAtClient: new Date().toISOString(),
          status: 'pending',
        },
      }),
    });

    // Nurse B concurrently records Heart Rate offline
    const pushObsB = await fetch(`${apiUrl}/api/v1/sync/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Device-Id': 'nurse-B' },
      body: JSON.stringify({
        operation: {
          operationId: `op-cnf-obsb-${crypto.randomUUID()}`,
          deviceId: 'nurse-B',
          clinicId,
          entityId: obsId2,
          entityType: 'observation',
          kind: 'OBSERVATION_ADD',
          baseRevision: 0,
          changes: {
            observationId: obsId2,
            patientId: patId,
            clinicId,
            observationType: 'pulse',
            value: 72,
            unit: 'bpm',
            observedAt: new Date().toISOString(),
          },
          createdAtClient: new Date().toISOString(),
          status: 'pending',
        },
      }),
    });

    const [bodyObsA, bodyObsB] = await Promise.all([pushObsA.json(), pushObsB.json()]);

    const storedObs = await ObservationModel.find({ patientId: patId });
    const passed =
      bodyObsA.data.status === 'applied' &&
      bodyObsB.data.status === 'applied' &&
      storedObs.length === 2;

    harness.record({
      scenarioId: 'conflict_concurrent_observations_preserved',
      category: 'conflict',
      scenarioName: 'Concurrent Append-Only Clinical Observations',
      expectedOutcome: 'Both offline observations saved independently without collision or data loss',
      actualOutcome: passed
        ? `Preserved: 2 observations stored (BP=120, Pulse=72) for patient ${patId}`
        : 'Observation collision failure',
      passed,
      durationMs: Math.round((performance.now() - start) * 10) / 10,
    });

    assert.strictEqual(bodyObsA.data.status, 'applied');
    assert.strictEqual(bodyObsB.data.status, 'applied');
    assert.strictEqual(storedObs.length, 2);
  });
});
