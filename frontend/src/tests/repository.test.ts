import test from 'node:test';
import assert from 'node:assert';
import 'fake-indexeddb/auto';
import { db } from '../offline/db.js';
import {
  createPatient,
  updatePatient,
  deletePatient,
  addObservation,
  getAllPatients,
  getPatientById,
  getPatientObservations,
  getPendingOperations,
  refreshConflicts,
} from '../offline/repository.js';
import { FIXTURE_CONFLICT } from '../offline/fixtures.js';
import { getDeviceId } from '../offline/deviceId.js';

test('Dexie IndexedDB Offline Repository & Atomic Transactions', async (t) => {
  // Ensure fresh database state before test suite
  await db.open();
  await db.patients.clear();
  await db.observations.clear();
  await db.pendingOperations.clear();
  await db.syncMetadata.clear();

  t.after(async () => {
    await db.close();
  });

  let createdPatientId: string;
  let createOperationId: string;

  await t.test('1. Patient Creation - Atomic patient and outbox creation', async () => {
    createdPatientId = await createPatient({
      clinicId: 'demo-clinic',
      referenceCode: 'CL-0999',
      fullName: 'Anita Roy (test)',
      dateOfBirth: '1992-05-15',
      gender: 'female',
      phone: '000-111-2222',
      village: 'Demo Ridge North',
      bloodGroup: 'O+',
      allergies: ['Dust'],
      medicalNotes: 'Initial intake test note',
      riskTag: 'routine',
    });

    assert.ok(createdPatientId, 'Patient ID must be generated');

    // Verify patient in IndexedDB
    const patient = await getPatientById(createdPatientId);
    assert.ok(patient, 'Patient must exist in IndexedDB');
    assert.strictEqual(patient?.fullName, 'Anita Roy (test)');
    assert.strictEqual(patient?.phone, '000-111-2222');
    assert.strictEqual(patient?.revision, 0, 'Initial revision must be 0');
    assert.strictEqual(patient?.syncStatus, 'pending');
    assert.strictEqual(patient?.deletedAt, null);

    // Verify outbox operation in IndexedDB
    const pendingOps = await getPendingOperations();
    assert.strictEqual(pendingOps.length, 1, 'Exactly one pending operation should be queued');

    const op = pendingOps[0];
    createOperationId = op.operationId;
    assert.ok(op.operationId, 'Operation ID must be present');
    assert.strictEqual(op.kind, 'PATIENT_CREATE');
    assert.strictEqual(op.entityId, createdPatientId);
    assert.strictEqual(op.baseRevision, 0);
    assert.strictEqual(op.status, 'pending');
    assert.ok(op.deviceId, 'Device ID must be attached');
    console.log('✅ Patient creation and outbox verification passed');
  });

  await t.test('2. Patient Update - Atomic field update and PATIENT_UPDATE outbox entry', async () => {
    await updatePatient(createdPatientId, {
      phone: '000-999-8888',
      village: 'Demo Village West',
      medicalNotes: 'Updated follow-up note',
      riskTag: 'urgent',
    });

    // Verify updated patient in IndexedDB
    const updated = await getPatientById(createdPatientId);
    assert.strictEqual(updated?.phone, '000-999-8888');
    assert.strictEqual(updated?.village, 'Demo Village West');
    assert.strictEqual(updated?.riskTag, 'urgent');
    assert.strictEqual(updated?.revision, 0, 'Local revision must remain at base revision');
    assert.strictEqual(updated?.syncStatus, 'pending');

    // Verify outbox has now 2 operations
    const pendingOps = await getPendingOperations();
    assert.strictEqual(pendingOps.length, 2);

    const updateOp = pendingOps.find((o) => o.kind === 'PATIENT_UPDATE');
    assert.ok(updateOp, 'PATIENT_UPDATE operation must exist');
    assert.strictEqual(updateOp?.entityId, createdPatientId);
    assert.strictEqual(updateOp?.baseRevision, 0);
    assert.strictEqual((updateOp?.changes as any).phone, '000-999-8888');
    console.log('✅ Patient update and PATIENT_UPDATE operation verified');
  });

  await t.test('3. Observation Addition - Atomic observation and OBSERVATION_ADD outbox entry', async () => {
    const obsId = await addObservation({
      patientId: createdPatientId,
      clinicId: 'demo-clinic',
      observationType: 'temperature',
      value: 38.4,
      unit: '°C',
      notes: 'Pyrexia detected during test',
    });

    assert.ok(obsId, 'Observation ID must be generated');

    // Verify observation in IndexedDB
    const observations = await getPatientObservations(createdPatientId);
    assert.strictEqual(observations.length, 1);
    assert.strictEqual(observations[0].observationId, obsId);
    assert.strictEqual(observations[0].value, 38.4);
    assert.strictEqual(observations[0].syncStatus, 'pending');

    // Verify outbox has now 3 operations
    const pendingOps = await getPendingOperations();
    assert.strictEqual(pendingOps.length, 3);

    const obsOp = pendingOps.find((o) => o.kind === 'OBSERVATION_ADD');
    assert.ok(obsOp, 'OBSERVATION_ADD operation must exist');
    assert.strictEqual(obsOp?.entityId, obsId);
    console.log('✅ Observation addition and OBSERVATION_ADD operation verified');
  });

  await t.test('4. Local Soft Deletion - Tombstone and PATIENT_DELETE outbox entry', async () => {
    await deletePatient(createdPatientId);

    // Verify patient is soft-deleted
    const patientAfterDelete = await getPatientById(createdPatientId);
    assert.ok(patientAfterDelete?.deletedAt !== null, 'deletedAt must be set');
    assert.strictEqual(patientAfterDelete?.syncStatus, 'pending');

    // Verify getAllPatients excludes deleted by default
    const activePatients = await getAllPatients();
    const foundActive = activePatients.find((p) => p.patientId === createdPatientId);
    assert.strictEqual(foundActive, undefined, 'Soft-deleted patient must be excluded from active list');

    // Verify getAllPatients with includeDeleted includes it
    const allIncludingDeleted = await getAllPatients({ includeDeleted: true });
    const foundInAll = allIncludingDeleted.find((p) => p.patientId === createdPatientId);
    assert.ok(foundInAll, 'Must be included when includeDeleted is true');

    // Verify outbox has 4 operations
    const pendingOps = await getPendingOperations();
    assert.strictEqual(pendingOps.length, 4);

    const deleteOp = pendingOps.find((o) => o.kind === 'PATIENT_DELETE');
    assert.ok(deleteOp, 'PATIENT_DELETE operation must exist');
    assert.strictEqual(deleteOp?.entityId, createdPatientId);
    console.log('✅ Local soft deletion and PATIENT_DELETE operation verified');
  });

  await t.test('5. Atomic Transaction Rollback - Inconsistent state prevented', async () => {
    const preCountPatients = await db.patients.count();
    const preCountOps = await db.pendingOperations.count();

    const intentionalError = new Error('SIMULATED_TRANSACTION_FAILURE');

    // Attempt an atomic transaction that fails after partial mutation
    await assert.rejects(
      async () => {
        await db.transaction('rw', db.patients, db.pendingOperations, async () => {
          // 1. Write patient
          await db.patients.put({
            patientId: 'temp-rollback-patient',
            clinicId: 'demo-clinic',
            referenceCode: 'CL-FAIL',
            fullName: 'Rollback Tester',
            dateOfBirth: '2000-01-01',
            phone: '000',
            village: 'Fail Village',
            riskTag: 'routine',
            assignedWorkerId: 'worker-A',
            revision: 0,
            fieldRevisions: {},
            deletedAt: null,
            syncStatus: 'pending',
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          });

          // 2. Intentionally throw error before completing outbox
          throw intentionalError;
        });
      },
      /SIMULATED_TRANSACTION_FAILURE/
    );

    // Verify both tables rolled back completely
    const postCountPatients = await db.patients.count();
    const postCountOps = await db.pendingOperations.count();

    assert.strictEqual(postCountPatients, preCountPatients, 'Patient write must be completely rolled back');
    assert.strictEqual(postCountOps, preCountOps, 'Outbox write count must not change');

    const rollbackCheck = await db.patients.get('temp-rollback-patient');
    assert.strictEqual(rollbackCheck, undefined, 'Rolled-back patient must not exist in table');
    console.log('✅ Atomic transaction rollback verified: partial state prevented');
  });

  await t.test('6. Stable Operation Identifiers & Device Identity Persistence', async () => {
    // Check that createOperationId remained identical throughout all subsequent operations
    const ops = await getPendingOperations();
    const originalCreateOp = ops.find((o) => o.entityId === createdPatientId && o.kind === 'PATIENT_CREATE');
    assert.strictEqual(
      originalCreateOp?.operationId,
      createOperationId,
      'Operation ID must remain identical and never be regenerated'
    );

    // Check device identity stability
    const devId1 = getDeviceId();
    const devId2 = getDeviceId();
    assert.strictEqual(devId1, devId2, 'Device ID must remain stable across calls');
    assert.ok(devId1.startsWith('device-'), 'Device ID format must start with device-');
    console.log('✅ Stable operation identifiers and persistent device identity verified');
  });
});

test('Conflict refresh repairs legacy fixtures and preserves offline records', async (t) => {
  await db.open();
  const originalFetch = globalThis.fetch;
  t.after(async () => {
    globalThis.fetch = originalFetch;
    await db.close();
  });
  await db.conflicts.clear();
  await db.syncMetadata.put({ key: 'clinicId', value: 'demo-clinic', updatedAt: new Date().toISOString() });
  await db.conflicts.bulkPut([FIXTURE_CONFLICT, { ...FIXTURE_CONFLICT, conflictId: 'real-offline-conflict' }]);

  globalThis.fetch = async () => { throw new Error('Offline'); };
  await assert.rejects(refreshConflicts(), /Offline/);
  assert.ok(await db.conflicts.get(FIXTURE_CONFLICT.conflictId), 'Offline refresh must preserve the local card');

  globalThis.fetch = async () => new Response(JSON.stringify({ success: false }), { status: 500 });
  await assert.rejects(refreshConflicts());
  assert.ok(await db.conflicts.get(FIXTURE_CONFLICT.conflictId));

  globalThis.fetch = async () => new Response(JSON.stringify({ success: true, data: { conflicts: [] } }));
  await refreshConflicts();
  assert.strictEqual(await db.conflicts.get(FIXTURE_CONFLICT.conflictId), undefined, 'Confirmed missing legacy card must be removed');
  assert.ok(await db.conflicts.get('real-offline-conflict'), 'Real local conflicts must remain');

  const resolved = { ...FIXTURE_CONFLICT, status: 'resolved', resolvedValue: FIXTURE_CONFLICT.serverValue };
  globalThis.fetch = async () => new Response(JSON.stringify({ success: true, data: { conflicts: [resolved] } }));
  await refreshConflicts();
  assert.strictEqual((await db.conflicts.get(FIXTURE_CONFLICT.conflictId))?.status, 'resolved', 'Server review decisions must replace stale local status');
});

