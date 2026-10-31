import test from 'node:test';
import assert from 'node:assert';
import http from 'node:http';
import crypto from 'node:crypto';
import { createApp } from '../app.js';
import { connectDB, disconnectDB } from '../config/db.js';
import { env } from '../config/env.js';
import { PatientModel } from '../modules/patients/patient.model.js';
import { ConflictModel } from '../modules/conflicts/conflict.model.js';
import { SyncReceiptModel } from '../modules/sync/receipt.model.js';
import { ChangeLogModel } from '../modules/sync/changeLog.model.js';
import { HybridLogicalClock, type SyncOperation } from '@syncbridge/shared';

test('Phase 3: Synchronization API, Idempotency, Merge, and Conflicts', async (t) => {
  const app = createApp();
  let server: http.Server;
  let port: number;

  await connectDB();

  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const address = server.address() as { port: number };
      port = address.port;
      resolve();
    });
  });

  const clinicId = env.DEMO_CLINIC_ID;
  const testPatientId = `pat-sync-${crypto.randomUUID()}`;
  const testOpCreateId = `op-create-${crypto.randomUUID()}`;

  t.after(async () => {
    // Clean up test records
    await PatientModel.deleteMany({ patientId: { $regex: /^pat-sync-/ } });
    await ConflictModel.deleteMany({ entityId: { $regex: /^pat-sync-/ } });
    await SyncReceiptModel.deleteMany({ operationId: { $regex: /^op-/ } });
    await ChangeLogModel.deleteMany({ entityId: { $regex: /^pat-sync-/ } });
    server.close();
    await disconnectDB();
  });

  // 1. Patient creation pushed to MongoDB
  await t.test('1. Patient created locally and pushed to MongoDB via /api/v1/sync/push', async () => {
    const createOp: SyncOperation = {
      operationId: testOpCreateId,
      deviceId: 'device-worker-a',
      hlc: { wallTimeMs: Date.now() + 60000, logicalCounter: 7, replicaId: 'device-worker-a' },
      clinicId,
      entityId: testPatientId,
      entityType: 'patient',
      kind: 'PATIENT_CREATE',
      baseRevision: 0,
      changes: {
        fullName: 'Bhavna Verma (Sync Test)',
        dateOfBirth: '1995-08-12',
        gender: 'female',
        phone: '0000000888',
        village: 'Sector 4, Panchkula',
        riskTag: 'routine',
        assignedWorkerId: 'worker-A',
        address: 'House 42',
      },
      createdAtClient: new Date().toISOString(),
    };

    const res = await fetch(`http://127.0.0.1:${port}/api/v1/sync/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ operation: createOp }),
    });

    assert.strictEqual(res.status, 200);
    const body = await res.json();
    assert.strictEqual(body.success, true);
    assert.strictEqual(body.data.status, 'applied');
    assert.ok(HybridLogicalClock.compare(body.data.serverHlc, createOp.hlc!) > 0);
    const clockReceipt = await SyncReceiptModel.findOne({ clinicId, operationId: createOp.operationId });
    assert.deepEqual(clockReceipt?.hlc, createOp.hlc);
    assert.strictEqual(body.data.operationId, testOpCreateId);
    assert.strictEqual(body.data.serverRevision, 1);
    assert.strictEqual(body.data.record.fullName, 'Bhavna Verma (Sync Test)');

    // Verify persisted in MongoDB
    const persisted = await PatientModel.findOne({ clinicId, patientId: testPatientId });
    assert.ok(persisted, 'Patient must exist in MongoDB');
    assert.strictEqual(persisted.revision, 1);
    console.log('✅ 1. Patient creation push verified in MongoDB');
  });

  // 2. Repeating the exact same operation does not create a duplicate
  await t.test('2. Repeating same operation returns duplicate status without creating duplicate', async () => {
    const createOp: SyncOperation = {
      operationId: testOpCreateId,
      deviceId: 'device-worker-a',
      clinicId,
      entityId: testPatientId,
      entityType: 'patient',
      kind: 'PATIENT_CREATE',
      baseRevision: 0,
      changes: {
        fullName: 'Bhavna Verma (Sync Test)',
        dateOfBirth: '1995-08-12',
        gender: 'female',
        phone: '0000000888',
        village: 'Sector 4, Panchkula',
        riskTag: 'routine',
        assignedWorkerId: 'worker-A',
        address: 'House 42',
      },
      createdAtClient: new Date().toISOString(),
    };

    const res = await fetch(`http://127.0.0.1:${port}/api/v1/sync/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ operation: createOp }),
    });

    assert.strictEqual(res.status, 200);
    const body = await res.json();
    assert.strictEqual(body.success, true);
    assert.strictEqual(body.data.status, 'duplicate');
    assert.strictEqual(body.data.operationId, testOpCreateId);

    // Verify patient count remains 1
    const count = await PatientModel.countDocuments({ clinicId, patientId: testPatientId });
    assert.strictEqual(count, 1, 'Patient count must remain exactly 1');
    console.log('✅ 2. Idempotent duplicate replay verified');
  });

  // 3. Same operation ID with different payload returns 409 IDEMPOTENCY_KEY_REUSED
  await t.test('3. Reusing operationId with different payload returns 409 IDEMPOTENCY_KEY_REUSED', async () => {
    const alteredOp: SyncOperation = {
      operationId: testOpCreateId,
      deviceId: 'device-worker-a',
      clinicId,
      entityId: testPatientId,
      entityType: 'patient',
      kind: 'PATIENT_CREATE',
      baseRevision: 0,
      changes: {
        fullName: 'Tampered Name',
      },
      createdAtClient: new Date().toISOString(),
    };

    const res = await fetch(`http://127.0.0.1:${port}/api/v1/sync/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ operation: alteredOp }),
    });

    assert.strictEqual(res.status, 409);
    const body = await res.json();
    assert.strictEqual(body.success, false);
    assert.strictEqual(body.error.code, 'IDEMPOTENCY_KEY_REUSED');
    console.log('✅ 3. Idempotency key reuse safety verified');
  });

  // 4. Case A: Independent edits to different fields are preserved
  await t.test('4. Case A: Independent edits to different fields (phone by A, address by B) are both preserved', async () => {
    // Current patient revision is 1. Both workers base their edits on revision 1!
    const opPhoneA: SyncOperation = {
      operationId: `op-phone-${crypto.randomUUID()}`,
      deviceId: 'device-worker-a',
      clinicId,
      entityId: testPatientId,
      entityType: 'patient',
      kind: 'PATIENT_UPDATE',
      baseRevision: 1,
      changes: {
        phone: '0000000999',
      },
      createdAtClient: new Date().toISOString(),
    };

    const opAddressB: SyncOperation = {
      operationId: `op-addr-${crypto.randomUUID()}`,
      deviceId: 'device-worker-b',
      clinicId,
      entityId: testPatientId,
      entityType: 'patient',
      kind: 'PATIENT_UPDATE',
      baseRevision: 1, // Worker B was offline and started from revision 1
      changes: {
        address: 'Block C, Flat 104',
      },
      createdAtClient: new Date().toISOString(),
    };

    // Worker A pushes phone
    const resA = await fetch(`http://127.0.0.1:${port}/api/v1/sync/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ operation: opPhoneA }),
    });
    assert.strictEqual(resA.status, 200);
    const bodyA = await resA.json();
    assert.strictEqual(bodyA.data.status, 'applied');
    assert.strictEqual(bodyA.data.serverRevision, 2);

    // Worker B pushes address (based on rev 1, intervening rev is 2, but address was not modified on server!)
    const resB = await fetch(`http://127.0.0.1:${port}/api/v1/sync/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ operation: opAddressB }),
    });
    assert.strictEqual(resB.status, 200);
    const bodyB = await resB.json();
    assert.strictEqual(bodyB.data.status, 'applied');
    assert.strictEqual(bodyB.data.serverRevision, 3);

    // Verify canonical patient has BOTH Worker A's phone and Worker B's address!
    const canonical = await PatientModel.findOne({ clinicId, patientId: testPatientId });
    assert.ok(canonical);
    assert.strictEqual(canonical.phone, '0000000999', "Worker A's phone must be preserved");
    assert.strictEqual(canonical.address, 'Block C, Flat 104', "Worker B's address must be preserved");
    assert.strictEqual(canonical.revision, 3);
    console.log('✅ 4. Case A: Non-overlapping field merge preserved both edits');
  });

  // 5. Case B: Conflicting edits to the same field generate explicit conflict
  let detectedConflictId: string = '';
  await t.test('5. Case B: Conflicting edits to the same field generate explicit conflict', async () => {
    // Current revision is 3. Worker A pushes village edit based on 3.
    const opVillageA: SyncOperation = {
      operationId: `op-vil-a-${crypto.randomUUID()}`,
      deviceId: 'device-worker-a',
      clinicId,
      entityId: testPatientId,
      entityType: 'patient',
      kind: 'PATIENT_UPDATE',
      baseRevision: 3,
      changes: {
        village: 'Kalka North',
      },
      createdAtClient: new Date().toISOString(),
    };

    const resA = await fetch(`http://127.0.0.1:${port}/api/v1/sync/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ operation: opVillageA }),
    });
    assert.strictEqual(resA.status, 200);
    const bodyA = await resA.json();
    assert.strictEqual(bodyA.data.status, 'applied');
    assert.strictEqual(bodyA.data.serverRevision, 4);

    // Worker B was offline based on revision 3, and sets village to 'Pinjore South'!
    const opVillageB: SyncOperation = {
      operationId: `op-vil-b-${crypto.randomUUID()}`,
      deviceId: 'device-worker-b',
      clinicId,
      entityId: testPatientId,
      entityType: 'patient',
      kind: 'PATIENT_UPDATE',
      baseRevision: 3, // Outdated base revision
      changes: {
        village: 'Pinjore South',
      },
      createdAtClient: new Date().toISOString(),
    };

    const resB = await fetch(`http://127.0.0.1:${port}/api/v1/sync/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ operation: opVillageB }),
    });

    assert.strictEqual(resB.status, 200);
    const bodyB = await resB.json();
    assert.strictEqual(bodyB.success, true);
    assert.strictEqual(bodyB.data.status, 'conflict');
    assert.ok(bodyB.data.conflict, 'Must return conflict descriptor');
    assert.strictEqual(bodyB.data.conflict.conflictingField, 'village');
    assert.strictEqual(bodyB.data.conflict.serverValue, 'Kalka North');
    assert.strictEqual(bodyB.data.conflict.proposedValue, 'Pinjore South');

    detectedConflictId = bodyB.data.conflict.conflictId;

    // Verify village on server remained Worker A's value ('Kalka North') and was NOT overwritten
    const canonical = await PatientModel.findOne({ clinicId, patientId: testPatientId });
    assert.strictEqual(canonical?.village, 'Kalka North');
    console.log('✅ 5. Case B: Conflicting field edit generated explicit conflict:', detectedConflictId);
  });

  // 6. Conflict resolution endpoint
  await t.test('6. POST /api/v1/conflicts/:id/resolve applies explicit clinical reviewer choice', async () => {
    assert.ok(detectedConflictId, 'Conflict ID must exist');

    const res = await fetch(
      `http://127.0.0.1:${port}/api/v1/conflicts/${detectedConflictId}/resolve`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          resolutionOperationId: `op-res-${crypto.randomUUID()}`,
          choice: 'customValue',
          expectedRevision: 4,
          customValue: 'Consolidated Kalka-Pinjore Valley',
        }),
      }
    );

    assert.strictEqual(res.status, 200);
    const body = await res.json();
    assert.strictEqual(body.success, true);
    assert.strictEqual(body.data.status, 'resolved');
    assert.strictEqual(body.data.resolvedRevision, 5);
    assert.strictEqual(body.data.record.village, 'Consolidated Kalka-Pinjore Valley');

    // Verify in MongoDB
    const updated = await PatientModel.findOne({ clinicId, patientId: testPatientId });
    assert.strictEqual(updated?.village, 'Consolidated Kalka-Pinjore Valley');
    assert.strictEqual(updated?.revision, 5);

    const conflictRecord = await ConflictModel.findOne({ conflictId: detectedConflictId });
    assert.strictEqual(conflictRecord?.status, 'resolved');
    console.log('✅ 6. Conflict resolution committed atomically');
  });

  // 7. Delta Pull: Worker B pulls changes newer than initial cursor
  await t.test('7. GET /api/v1/sync/pull returns delta changes newer than cursor', async () => {
    const res = await fetch(`http://127.0.0.1:${port}/api/v1/sync/pull?cursor=0&limit=100`);
    assert.strictEqual(res.status, 200);
    const body = await res.json();
    assert.strictEqual(body.success, true);
    assert.strictEqual(Array.isArray(body.data.changes), true);
    assert.ok(body.data.changes.length >= 1, 'Must have recorded change-log entries');
    assert.ok(body.data.nextCursor, 'Must supply nextCursor');

    // Verify our test patient's changes exist in the stream
    const patientChanges = body.data.changes.filter(
      (c: any) => c.entityId === testPatientId
    );
    assert.ok(patientChanges.length >= 2, 'Should include create and updates for test patient');
    console.log(`✅ 7. Delta pull returned ${body.data.changes.length} ordered changes, nextCursor: ${body.data.nextCursor}`);
  });

  // 8. Case C: Delete-vs-Edit conflict detection
  await t.test('8. Case C: Worker A deletes patient, Worker B edits while offline -> conflict generated', async () => {
    const patientIdC = `pat-sync-c-${crypto.randomUUID()}`;

    // Create patient
    await fetch(`http://127.0.0.1:${port}/api/v1/sync/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        operation: {
          operationId: `op-c-create-${crypto.randomUUID()}`,
          deviceId: 'device-worker-a',
          clinicId,
          entityId: patientIdC,
          entityType: 'patient',
          kind: 'PATIENT_CREATE',
          baseRevision: 0,
          changes: {
            fullName: 'Gurpreet Singh (Case C)',
            dateOfBirth: '1988-02-14',
            phone: '0000000777',
            village: 'Village C',
            riskTag: 'routine',
          },
          createdAtClient: new Date().toISOString(),
        },
      }),
    });

    // Worker A soft-deletes patient
    const deleteRes = await fetch(`http://127.0.0.1:${port}/api/v1/sync/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        operation: {
          operationId: `op-c-del-${crypto.randomUUID()}`,
          deviceId: 'device-worker-a',
          clinicId,
          entityId: patientIdC,
          entityType: 'patient',
          kind: 'PATIENT_DELETE',
          baseRevision: 1,
          changes: {},
          createdAtClient: new Date().toISOString(),
        },
      }),
    });
    assert.strictEqual(deleteRes.status, 200);

    // Worker B (offline since revision 1) pushes phone update
    const editRes = await fetch(`http://127.0.0.1:${port}/api/v1/sync/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        operation: {
          operationId: `op-c-edit-${crypto.randomUUID()}`,
          deviceId: 'device-worker-b',
          clinicId,
          entityId: patientIdC,
          entityType: 'patient',
          kind: 'PATIENT_UPDATE',
          baseRevision: 1,
          changes: { phone: '0000000666' },
          createdAtClient: new Date().toISOString(),
        },
      }),
    });

    assert.strictEqual(editRes.status, 200);
    const editBody = await editRes.json();
    assert.strictEqual(editBody.data.status, 'conflict');
    assert.strictEqual(editBody.data.conflict.conflictingField, 'deletedAt');
    console.log('✅ 8. Case C: Delete-vs-Edit conflict safely surfaced without silent data loss');
  });
});

