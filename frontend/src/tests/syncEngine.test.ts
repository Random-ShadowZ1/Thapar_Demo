import test from 'node:test';
import assert from 'node:assert';
import http from 'node:http';
import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import dotenv from 'dotenv';
import 'fake-indexeddb/auto';
import { SyncBridgeDatabase } from '../offline/db.js';
import { patientEditPatch } from '../offline/patientEdit.js';
import { SyncEngine } from '../offline/syncEngine.js';
import type { LocalPatient, PendingOperation } from '../offline/types.js';

// Pre-load backend environment variables so connectDB connects to the Atlas cluster
const envPath = fs.existsSync(path.resolve(process.cwd(), '../backend/.env'))
  ? path.resolve(process.cwd(), '../backend/.env')
  : path.resolve(process.cwd(), 'backend/.env');
dotenv.config({ path: envPath });

test('Phase 3: Multi-Worker Bidirectional Replication, Delta Pull, and Isolation', async (t) => {
  const { createApp } = await import('../../../backend/src/app.js');
  const { connectDB, disconnectDB } = await import('../../../backend/src/config/db.js');
  const { env } = await import('../../../backend/src/config/env.js');
  const { PatientModel } = await import('../../../backend/src/modules/patients/patient.model.js');
  const { ConflictModel } = await import('../../../backend/src/modules/conflicts/conflict.model.js');
  const { SyncReceiptModel } = await import('../../../backend/src/modules/sync/receipt.model.js');
  const { ChangeLogModel } = await import('../../../backend/src/modules/sync/changeLog.model.js');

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

  const apiUrl = `http://127.0.0.1:${port}`;
  const clinicId = env.DEMO_CLINIC_ID;

  // Create isolated IndexedDB instances for Worker A and Worker B
  const dbWorkerA = new SyncBridgeDatabase(`worker_a_${Date.now()}`);
  const dbWorkerB = new SyncBridgeDatabase(`worker_b_${Date.now()}`);

  const engineA = new SyncEngine(dbWorkerA, apiUrl, clinicId);
  const engineB = new SyncEngine(dbWorkerB, apiUrl, clinicId);

  const testPatientId = `pat-rep-${crypto.randomUUID()}`;
  const testOpCreateId = `op-rep-create-${crypto.randomUUID()}`;

  t.after(async () => {
    await PatientModel.deleteMany({ patientId: { $regex: /^pat-rep-/ } });
    await ConflictModel.deleteMany({ entityId: { $regex: /^pat-rep-/ } });
    await SyncReceiptModel.deleteMany({ operationId: { $regex: /^op-rep-/ } });
    await ChangeLogModel.deleteMany({ entityId: { $regex: /^pat-rep-/ } });
    await dbWorkerA.close();
    await dbWorkerB.close();
    server.close();
    await disconnectDB();
  });

  // 1. Patient created locally on Worker A and pushed to MongoDB
  await t.test('1. Patient created locally on Worker A and pushed to MongoDB', async () => {
    const patientA: LocalPatient = {
      patientId: testPatientId,
      clinicId,
      referenceCode: 'CL-0888',
      fullName: 'Sunita Mehra (Replication Test)',
      dateOfBirth: '1990-11-23',
      gender: 'female',
      phone: '0000000777',
      address: 'Plot 15, Sector 9',
      village: 'Mohali Phase 7',
      bloodGroup: 'B+',
      allergies: ['Penicillin'],
      medicalNotes: 'Baseline replication note',
      riskTag: 'routine',
      assignedWorkerId: 'worker-A',
      revision: 0,
      fieldRevisions: {},
      deletedAt: null,
      syncStatus: 'pending',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const opCreate: PendingOperation = {
      operationId: testOpCreateId,
      deviceId: 'device-worker-a',
      clinicId,
      entityId: testPatientId,
      entityType: 'patient',
      kind: 'PATIENT_CREATE',
      baseRevision: 0,
      changes: { ...patientA },
      createdAtClient: new Date().toISOString(),
      status: 'pending',
    };

    // Store in Worker A's IndexedDB atomically
    await dbWorkerA.transaction('rw', [dbWorkerA.patients, dbWorkerA.pendingOperations], async () => {
      await dbWorkerA.patients.put(patientA);
      await dbWorkerA.pendingOperations.put(opCreate);
    });

    assert.strictEqual(await dbWorkerA.pendingOperations.count(), 1);

    // Trigger sync on Worker A
    const resA = await engineA.triggerSync();
    assert.strictEqual(resA.success, true);
    assert.strictEqual(resA.pushed, 1);

    // Verify Worker A outbox is cleared and patient status is synced
    const remainingOps = await dbWorkerA.pendingOperations.count();
    assert.strictEqual(remainingOps, 0, 'Outbox must be cleared upon server ACK');

    const syncedPatientA = await dbWorkerA.patients.get(testPatientId);
    assert.strictEqual(syncedPatientA?.syncStatus, 'synced');
    assert.strictEqual(syncedPatientA?.revision, 1);

    // Verify patient in MongoDB
    const mongoPatient = await PatientModel.findOne({ clinicId, patientId: testPatientId });
    assert.ok(mongoPatient);
    assert.strictEqual(mongoPatient.fullName, 'Sunita Mehra (Replication Test)');
    console.log('✅ 1. Patient created on Worker A and pushed to MongoDB successfully');
  });

  // 2. Safe replay of acknowledged operation
  await t.test('2. Repeating same operation does not duplicate patient on server', async () => {
    // Re-insert the same operation into Worker A outbox to simulate lost HTTP response
    await dbWorkerA.pendingOperations.put({
      operationId: testOpCreateId,
      deviceId: 'device-worker-a',
      clinicId,
      entityId: testPatientId,
      entityType: 'patient',
      kind: 'PATIENT_CREATE',
      baseRevision: 0,
      changes: {
        fullName: 'Sunita Mehra (Replication Test)',
        phone: '0000000777',
      },
      createdAtClient: new Date().toISOString(),
      status: 'pending',
    });

    const resRetry = await engineA.triggerSync();
    assert.strictEqual(resRetry.success, true);

    const mongoCount = await PatientModel.countDocuments({ clinicId, patientId: testPatientId });
    assert.strictEqual(mongoCount, 1, 'MongoDB must have exactly 1 record');
    console.log('✅ 2. Idempotent replay safely returned duplicate receipt');
  });

  // 3. Worker B pulls Worker A's changes
  await t.test("3. Worker A's accepted changes are pulled by Worker B", async () => {
    // Worker B starts with zero patients
    assert.strictEqual(await dbWorkerB.patients.count(), 0);

    const resB = await engineB.triggerSync();
    assert.strictEqual(resB.success, true);
    assert.ok(resB.pulled >= 1, 'Worker B must pull remote changes');

    // Worker B should now have Sunita Mehra!
    const patientOnB = await dbWorkerB.patients.get(testPatientId);
    assert.ok(patientOnB, 'Worker B must receive patient record');
    assert.strictEqual(patientOnB.fullName, 'Sunita Mehra (Replication Test)');
    assert.strictEqual(patientOnB.syncStatus, 'synced');
    console.log("✅ 3. Cross-device propagation verified: Worker B pulled Worker A's patient");
  });

  // 4. Case A: Independent edits to different fields are preserved and converged
  await t.test('4. Case A: Worker A edits phone and Worker B edits village through full form offline -> both preserved', async () => {
    // Worker A updates phone offline based on revision 1
    const opPhoneA: PendingOperation = {
      operationId: `op-rep-phone-${crypto.randomUUID()}`,
      deviceId: 'device-worker-a',
      clinicId,
      entityId: testPatientId,
      entityType: 'patient',
      kind: 'PATIENT_UPDATE',
      baseRevision: 1,
      changes: { phone: '0000000123' },
      createdAtClient: new Date().toISOString(),
      status: 'pending',
    };
    await dbWorkerA.transaction('rw', [dbWorkerA.patients, dbWorkerA.pendingOperations], async () => {
      await dbWorkerA.patients.update(testPatientId, { phone: '0000000123', syncStatus: 'pending' });
      await dbWorkerA.pendingOperations.put(opPhoneA);
    });

    const patientSnapshotB = (await dbWorkerB.patients.get(testPatientId))!;
    // The real edit modal submits a full form; derive only its village change.
    const opAddressB: PendingOperation = {
      operationId: `op-rep-addr-${crypto.randomUUID()}`,
      deviceId: 'device-worker-b',
      clinicId,
      entityId: testPatientId,
      entityType: 'patient',
      kind: 'PATIENT_UPDATE',
      baseRevision: 1,
      changes: patientEditPatch(patientSnapshotB, { fullName: patientSnapshotB.fullName, phone: patientSnapshotB.phone, village: 'Independent Village', address: patientSnapshotB.address, medicalNotes: patientSnapshotB.medicalNotes, riskTag: patientSnapshotB.riskTag, bloodGroup: patientSnapshotB.bloodGroup }),
      createdAtClient: new Date().toISOString(),
      status: 'pending',
    };
    await dbWorkerB.transaction('rw', [dbWorkerB.patients, dbWorkerB.pendingOperations], async () => {
      await dbWorkerB.patients.update(testPatientId, { village: 'Independent Village', syncStatus: 'pending' });
      await dbWorkerB.pendingOperations.put(opAddressB);
    });

    // Worker A pushes first
    const resSyncA1 = await engineA.triggerSync();
    assert.strictEqual(resSyncA1.success, true);
    assert.strictEqual(resSyncA1.pushed, 1);

    // Worker B pushes next
    const resSyncB1 = await engineB.triggerSync();
    assert.strictEqual(resSyncB1.success, true);
    assert.strictEqual(resSyncB1.pushed, 1);

    // Both workers pull to catch up
    await engineA.triggerSync();
    await engineB.triggerSync();

    // Verify both Worker A and Worker B converged with both changes!
    const finalA = await dbWorkerA.patients.get(testPatientId);
    const finalB = await dbWorkerB.patients.get(testPatientId);

    assert.strictEqual(finalA?.phone, '0000000123');
    assert.strictEqual(finalA?.village, 'Independent Village');

    assert.strictEqual(finalB?.phone, '0000000123');
    assert.strictEqual(finalB?.village, 'Independent Village');
    console.log('✅ 4. Case A: Non-overlapping field edits cleanly converged across both workers');
  });

  // 5. Case B: Conflicting edits to the same field generate explicit conflict
  await t.test('5. Case B: Conflicting edits to the same field (village) generate explicit conflict on Worker B', async () => {
    const currentA = await dbWorkerA.patients.get(testPatientId);
    const currentRev = currentA!.revision;

    // Worker A sets village to 'Kharar East'
    const opVilA: PendingOperation = {
      operationId: `op-rep-vil-a-${crypto.randomUUID()}`,
      deviceId: 'device-worker-a',
      clinicId,
      entityId: testPatientId,
      entityType: 'patient',
      kind: 'PATIENT_UPDATE',
      baseRevision: currentRev,
      changes: { village: 'Kharar East' },
      createdAtClient: new Date().toISOString(),
      status: 'pending',
    };
    await dbWorkerA.transaction('rw', [dbWorkerA.patients, dbWorkerA.pendingOperations], async () => {
      await dbWorkerA.patients.update(testPatientId, { village: 'Kharar East', syncStatus: 'pending' });
      await dbWorkerA.pendingOperations.put(opVilA);
    });

    // Worker B offline also sets village, but to 'Dera Bassi West' based on same baseRevision!
    const opVilB: PendingOperation = {
      operationId: `op-rep-vil-b-${crypto.randomUUID()}`,
      deviceId: 'device-worker-b',
      clinicId,
      entityId: testPatientId,
      entityType: 'patient',
      kind: 'PATIENT_UPDATE',
      baseRevision: currentRev,
      changes: { village: 'Dera Bassi West' },
      createdAtClient: new Date().toISOString(),
      status: 'pending',
    };
    await dbWorkerB.transaction('rw', [dbWorkerB.patients, dbWorkerB.pendingOperations], async () => {
      await dbWorkerB.patients.update(testPatientId, { village: 'Dera Bassi West', syncStatus: 'pending' });
      await dbWorkerB.pendingOperations.put(opVilB);
    });

    // Worker A pushes first -> applied
    const resSyncA = await engineA.triggerSync();
    assert.strictEqual(resSyncA.success, true);
    assert.strictEqual(resSyncA.pushed, 1);

    // Worker B pushes next -> conflict!
    const resSyncB = await engineB.triggerSync();
    assert.strictEqual(resSyncB.success, true);

    // Worker B's conflicts store must now contain the conflict
    const conflictsB = await dbWorkerB.conflicts.where('entityId').equals(testPatientId).toArray();
    assert.ok(conflictsB.length >= 1, 'Worker B must store explicit conflict');
    const conflict = conflictsB[0];
    assert.strictEqual(conflict.conflictingField, 'village');
    assert.strictEqual(conflict.serverValue, 'Kharar East');
    assert.strictEqual(conflict.proposedValue, 'Dera Bassi West');
    console.log('✅ 5. Case B: Conflicting field edit generated explicit conflict in Worker B database');
  });

  // 6. Test 7: Pending local changes are not silently overwritten by remote pulls
  await t.test('6. Test 7: Unsynchronized local edits are NOT silently overwritten by remote pulls', async () => {
    // Worker B edits medicalNotes while offline
    await dbWorkerB.transaction('rw', [dbWorkerB.patients, dbWorkerB.pendingOperations], async () => {
      await dbWorkerB.patients.update(testPatientId, {
        medicalNotes: 'CRITICAL OFFLINE NOTE: Follow-up required immediately',
        syncStatus: 'pending',
      });
      await dbWorkerB.pendingOperations.put({
        operationId: `op-unsynced-${crypto.randomUUID()}`,
        deviceId: 'device-worker-b',
        clinicId,
        entityId: testPatientId,
        entityType: 'patient',
        kind: 'PATIENT_UPDATE',
        baseRevision: 2,
        changes: { medicalNotes: 'CRITICAL OFFLINE NOTE: Follow-up required immediately' },
        createdAtClient: new Date().toISOString(),
        status: 'pending',
      });
    });

    // Worker A pushes an update for allergies
    const opAllergiesA: PendingOperation = {
      operationId: `op-allergies-${crypto.randomUUID()}`,
      deviceId: 'device-worker-a',
      clinicId,
      entityId: testPatientId,
      entityType: 'patient',
      kind: 'PATIENT_UPDATE',
      baseRevision: 2,
      changes: { allergies: ['Penicillin', 'Sulfa'] },
      createdAtClient: new Date().toISOString(),
      status: 'pending',
    };
    await dbWorkerA.pendingOperations.put(opAllergiesA);
    await engineA.triggerSync();

    // Now Worker B performs a pull: Worker B's unsynced medicalNotes must NOT be erased!
    await engineB.triggerSync();

    const protectedPatientB = await dbWorkerB.patients.get(testPatientId);
    assert.strictEqual(
      protectedPatientB?.medicalNotes,
      'CRITICAL OFFLINE NOTE: Follow-up required immediately',
      'Unsynchronized local edits must not be wiped out by remote pulls'
    );
    console.log('✅ 6. Test 7: Unsynchronized local edits were protected during remote pull');
  });
  await t.test('Normal sync automatically converges community counters and campaign tags across devices', async () => {
    const { ORSet } = await import('@syncbridge/shared');
    const { CounterModel } = await import('../../../backend/src/modules/crdt/counter.model.js');
    const { ORSetModel } = await import('../../../backend/src/modules/crdt/orset.routes.js');
    const isolatedClinic = `auto-crdt-${crypto.randomUUID()}`;
    const first = new SyncBridgeDatabase(`auto-a-${crypto.randomUUID()}`);
    const second = new SyncBridgeDatabase(`auto-b-${crypto.randomUUID()}`);
    try {
      await CounterModel.init(); await ORSetModel.init();
      await first.crdtCounters.put({ counterId: 'community_outreach_visits', counts: { first: 4 }, updatedAt: new Date().toISOString() });
      await second.crdtCounters.put({ counterId: 'community_outreach_visits', counts: { second: 3 }, updatedAt: new Date().toISOString() });
      const firstTags = new ORSet<string>('first'); firstTags.add('School outreach');
      const secondTags = new ORSet<string>('second'); secondTags.add('Village outreach');
      await first.crdtSets.put({ setId: 'community_campaign_tags', state: firstTags.getState(), updatedAt: new Date().toISOString() });
      await second.crdtSets.put({ setId: 'community_campaign_tags', state: secondTags.getState(), updatedAt: new Date().toISOString() });
      const firstEngine = new SyncEngine(first, apiUrl, isolatedClinic);
      const secondEngine = new SyncEngine(second, apiUrl, isolatedClinic);
      for (const engine of [firstEngine, secondEngine, firstEngine]) {
        const result = await engine.triggerSync();
        assert.ok(result.success, result.error);
      }
      for (const database of [first, second]) {
        const counts = (await database.crdtCounters.get('community_outreach_visits'))!.counts;
        assert.equal(Object.values(counts).reduce((sum, count) => sum + count, 0), 7);
        const tags = (await database.crdtSets.get('community_campaign_tags'))!.state;
        assert.deepEqual(new ORSet('viewer', tags).read().sort(), ['School outreach', 'Village outreach']);
        assert.ok(await database.syncMetadata.get('hlcCheckpoint'));
      }
    } finally {
      await CounterModel.deleteMany({ clinicId: isolatedClinic });
      await ORSetModel.deleteMany({ clinicId: isolatedClinic });
      await first.delete(); await second.delete();
    }
  });

});

