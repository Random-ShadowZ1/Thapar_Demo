import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import { db } from '../offline/db.js';
import { CrdtService } from '../offline/crdtService.js';
import { ORSetService } from '../offline/orsetService.js';
import { ORSet } from '@syncbridge/shared';
import { getDeviceId } from '../offline/deviceId.js';
import { createPatient } from '../offline/repository.js';
import { patientEditPatch } from '../offline/patientEdit.js';
import { updatePatient } from '../offline/repository.js';
import { evaluatePatientUpdateMerge } from '../../../backend/src/modules/sync/merge.service.js';
import { tickClock } from '../offline/hlcClock.js';
import { HybridLogicalClock } from '@syncbridge/shared';
import { setSimulatedOffline } from '../offline/connectivity.js';
import { SyncBridgeDatabase } from '../offline/db.js';
import { SyncEngine } from '../offline/syncEngine.js';
import { MetricsService } from '../features/metrics/metrics.service.js';
import { FIXTURE_PATIENTS, FIXTURE_CONFLICT } from '../offline/fixtures.js';

test('Durable operation accounting and concurrent CRDT edits', async t => {
  await db.open();
  getDeviceId();
  const oldFetch = globalThis.fetch;
  const online = Object.getOwnPropertyDescriptor(navigator, 'onLine');
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
  t.after(async () => {
    globalThis.fetch = oldFetch;
    if (online) Object.defineProperty(navigator, 'onLine', online); else Reflect.deleteProperty(navigator, 'onLine');
    await db.delete();
  });
  await t.test('Missing outbox entry is detected independently of status totals', async () => {
    await createPatient({ fullName: 'Fictional Test', phone: '000', village: 'Demo', dateOfBirth: '2000-01-01' });
    const op = (await db.pendingOperations.toArray())[0];
    assert.equal((await new MetricsService(db).getMetricsReport()).operationAccounting.unaccounted, 0);
    await db.pendingOperations.delete(op.operationId);
    const accounting = (await new MetricsService(db).getMetricsReport()).operationAccounting;
    assert.equal(accounting.totalCreated, 1);
    assert.equal(accounting.unaccounted, 1);
    assert.equal(accounting.unaccountedRate, 100);
  });
  await t.test('Parallel local increments are serialized without losing visits', async () => {
    await Promise.all(Array.from({ length: 20 }, () => CrdtService.increment('race')));
    assert.equal((await CrdtService.getCounter('race')).value(), 20);
  });
  await t.test('Increment during HTTP merge survives response persistence', async () => {
    let release!: (response: Response) => void;
    let started!: () => void;
    const requestStarted = new Promise<void>(resolve => { started = resolve; });
    globalThis.fetch = async () => { started(); return new Promise<Response>(resolve => { release = resolve; }); };
    const merging = CrdtService.syncCounter('race');
    await requestStarted;
    await CrdtService.increment('race', 3);
    release(new Response(JSON.stringify({ data: { state: { counts: { remote: 5 } } } }), { status: 200 }));
    assert.equal((await merging).total, 28);
    assert.equal((await CrdtService.getCounter('race')).value(), 28);
  });
  await t.test('OR-Set preserves local add made during remote merge', async () => {
    await ORSetService.change('tags', 'Outreach', 'add');
    let release!: (response: Response) => void;
    let started!: () => void;
    const requestStarted = new Promise<void>(resolve => { started = resolve; });
    globalThis.fetch = async () => { started(); return new Promise<Response>(resolve => { release = resolve; }); };
    const merging = ORSetService.sync('tags');
    await requestStarted;
    await ORSetService.change('tags', 'School camp', 'add');
    release(new Response(JSON.stringify({ data: { state: { addSet: [], removeSet: [] } } }), { status: 200 }));
    await merging;
    const record = await db.crdtSets.get('tags');
    assert.deepEqual(new ORSet('viewer', record!.state).read().sort(), ['Outreach', 'School camp']);
  });
  await t.test('Recovery preserves queued patient and retains cursor until skipped records can replay', async () => {
    await createPatient({ fullName: 'Local fictional edit', phone: '000', village: 'Demo', dateOfBirth: '2000-01-01' });
    const queued = (await db.pendingOperations.toArray())[0];
    const local = await db.patients.get(queued.entityId);
    globalThis.fetch = async () => new Response(JSON.stringify({ data: {
      patients: [{ ...local, fullName: 'Older server value' }, { ...local, patientId: 'recovered-clean', fullName: 'Server fictional record' }],
      observations: [], watermarkCursor: '42',
    } }), { status: 200 });
    const result = await new SyncEngine(db).bootstrapFromRemote();
    assert.equal(result.patients, 1);
    assert.equal((await db.patients.get(queued.entityId))!.fullName, 'Local fictional edit');
    assert.equal((await db.patients.get('recovered-clean'))!.fullName, 'Server fictional record');
    assert.equal(await db.syncMetadata.get('watermarkCursor'), undefined);
    assert.ok(await db.pendingOperations.get(queued.operationId));
    await db.pendingOperations.clear();
    await new SyncEngine(db).bootstrapFromRemote();
    assert.equal((await db.syncMetadata.get('watermarkCursor'))!.value, '42');
  });

  await t.test('Persistent HLC survives reopening, backward clocks, remote receipt and concurrent tabs', async () => {
    const name = `clock-${crypto.randomUUID()}`;
    const firstDb = new SyncBridgeDatabase(name);
    const first = await tickClock(firstDb, undefined, 1000);
    firstDb.close();
    const reopened = new SyncBridgeDatabase(name);
    const next = await tickClock(reopened, undefined, 900);
    assert.ok(HybridLogicalClock.compare(next, first) > 0);
    const remote = { wallTimeMs: 2000, logicalCounter: 9, replicaId: 'remote' };
    const observed = await tickClock(reopened, remote, 800);
    assert.ok(HybridLogicalClock.compare(observed, remote) > 0);
    const parallel = await Promise.all(Array.from({ length: 10 }, () => tickClock(reopened, undefined, 800)));
    assert.equal(new Set(parallel.map(stamp => `${stamp.wallTimeMs}:${stamp.logicalCounter}`)).size, 10);
    await reopened.delete();
  });
  await t.test('Normal sync includes both CRDT types and receives a real server HLC', async () => {
    const isolated = new SyncBridgeDatabase(`auto-${crypto.randomUUID()}`);
    const seen: string[] = [];
    const serverHlc = { wallTimeMs: Date.now() + 10000, logicalCounter: 3, replicaId: 'server' };
    globalThis.fetch = async (input) => {
      const url = String(input); seen.push(url);
      const data = url.includes('/sync/bootstrap') ? { patients: [], observations: [], conflicts: [], watermarkCursor: '0' }
        : url.includes('/sync/pull') ? { changes: [], nextCursor: '0', hasMore: false, serverHlc }
        : url.includes('/counters/') ? { state: { counts: { other: 7 } } }
        : { state: { addSet: [{ element: 'Remote campaign', tag: 'remote-tag' }], removeSet: [] } };
      return new Response(JSON.stringify({ data }), { status: 200 });
    };
    const result = await new SyncEngine(isolated).triggerSync();
    assert.ok(result.success, result.error);
    assert.equal((await isolated.crdtCounters.get('community_outreach_visits'))!.counts.other, 7);
    assert.deepEqual(new ORSet('viewer', (await isolated.crdtSets.get('community_campaign_tags'))!.state).read(), ['Remote campaign']);
    const checkpoint = (await isolated.syncMetadata.get('hlcCheckpoint'))!.value as any;
    assert.ok(HybridLogicalClock.compare(checkpoint, serverHlc) > 0);
    assert.ok(seen.some(url => url.includes('/counters/')) && seen.some(url => url.includes('/orsets/')));
    await isolated.delete();
  });
  await t.test('Separate browser replicas converge after snapshot repair without losing offline edits', async () => {
    const normal = new SyncBridgeDatabase(`normal-${crypto.randomUUID()}`);
    const incognito = new SyncBridgeDatabase(`incognito-${crypto.randomUUID()}`);
    const patient = { ...FIXTURE_PATIENTS[0], syncStatus: 'synced' as const };
    const deleted = { ...patient, patientId: 'deleted-server-patient', deletedAt: new Date().toISOString() };
    await normal.patients.bulkPut([
      patient,
      { ...patient, patientId: 'old-test-record' },
      { ...deleted, deletedAt: null },
      { ...patient, patientId: 'other-clinic-record', clinicId: 'other-clinic' },
    ]);
    await normal.conflicts.put(FIXTURE_CONFLICT);
    globalThis.fetch = async () => new Response(JSON.stringify({ data: {
      patients: [patient, deleted], observations: [], conflicts: [{ ...FIXTURE_CONFLICT, status: 'resolved' }], watermarkCursor: '42',
    } }));
    await new SyncEngine(normal).bootstrapFromRemote();
    await new SyncEngine(incognito).bootstrapFromRemote();
    const active = (database: SyncBridgeDatabase) => database.patients.filter(record => record.clinicId === 'demo-clinic' && record.deletedAt === null).count();
    assert.equal(await active(normal), await active(incognito));
    assert.equal(await active(normal), 1);
    assert.equal(await normal.patients.get('old-test-record'), undefined);
    assert.ok(await normal.patients.get('other-clinic-record'));
    assert.equal((await normal.conflicts.get(FIXTURE_CONFLICT.conflictId))!.status, 'resolved');
    assert.equal(await normal.conflicts.count(), await incognito.conflicts.count());

    await normal.patients.put({ ...patient, patientId: 'unsent-edit', syncStatus: 'pending' });
    await new SyncEngine(normal).bootstrapFromRemote();
    assert.ok(await normal.patients.get('unsent-edit'), 'Unsent local records must survive reconciliation');
    globalThis.fetch = async () => new Response(JSON.stringify({ data: { patients: [], observations: [] } }));
    await assert.rejects(new SyncEngine(normal).bootstrapFromRemote(), /Invalid recovery snapshot/);
    assert.ok(await normal.patients.get(patient.patientId), 'Incomplete snapshots must not remove data');
    await normal.delete();
    await incognito.delete();
  });
  await t.test('Running replicas receive later snapshots and remote reviews without reloading', async () => {
    const first = new SyncBridgeDatabase(`live-first-${crypto.randomUUID()}`);
    const second = new SyncBridgeDatabase(`live-second-${crypto.randomUUID()}`);
    const firstEngine = new SyncEngine(first);
    const secondEngine = new SyncEngine(second);
    let patient = { ...FIXTURE_PATIENTS[2], syncStatus: 'synced' as const };
    let conflicts = [{ ...FIXTURE_CONFLICT }];
    let snapshotRequests = 0;
    globalThis.fetch = async (input) => {
      const url = String(input);
      const data = url.includes('/sync/bootstrap') ? (++snapshotRequests, { patients: [patient], observations: [], conflicts, watermarkCursor: '42' })
        : url.includes('/sync/pull') ? { changes: [], nextCursor: '42', hasMore: false }
        : url.includes('/counters/') ? { state: { counts: {} } }
        : { state: { addSet: [], removeSet: [] } };
      return new Response(JSON.stringify({ data }));
    };
    try {
      for (const engine of [firstEngine, secondEngine]) assert.ok((await engine.triggerSync()).success);
      assert.ok(await first.patients.get(patient.patientId), 'An open conflict on another worker must not hide the canonical patient');
      await second.patients.update(patient.patientId, { phone: FIXTURE_CONFLICT.proposedValue as string, syncStatus: 'conflict' });
      await second.pendingOperations.put({
        operationId: FIXTURE_CONFLICT.operationId, entityId: patient.patientId, entityType: 'patient', kind: 'PATIENT_UPDATE',
        deviceId: FIXTURE_CONFLICT.deviceId, clinicId: patient.clinicId, baseRevision: 1,
        changes: { phone: FIXTURE_CONFLICT.proposedValue }, createdAtClient: new Date().toISOString(), status: 'conflict',
      });
      patient = { ...patient, phone: 'resolved-on-first-worker', revision: patient.revision + 1 };
      conflicts = [{ ...FIXTURE_CONFLICT, status: 'resolved', resolvedValue: patient.phone }];
      await first.patients.put({ ...patient, patientId: 'stale-after-startup' });
      for (const engine of [firstEngine, secondEngine]) {
        const result = await engine.triggerSync();
        assert.ok(result.success, result.error);
      }
      assert.equal(snapshotRequests, 4, 'Every sync must reconcile, including long-running sessions');
      assert.equal(await first.patients.get('stale-after-startup'), undefined);
      assert.equal(await second.pendingOperations.get(FIXTURE_CONFLICT.operationId), undefined);
      assert.equal((await second.operationLedger.get(FIXTURE_CONFLICT.operationId))!.acknowledged, true);
      assert.deepEqual(await first.patients.get(patient.patientId), await second.patients.get(patient.patientId));
      assert.equal((await second.conflicts.get(FIXTURE_CONFLICT.conflictId))!.status, 'resolved');
      assert.equal((await second.syncMetadata.get('watermarkCursor'))!.value, '42');
    } finally {
      await first.delete();
      await second.delete();
    }
  });
  await t.test('Scheduler uses backoff, reconnects from simulated offline and removes listeners on stop', async child => {
    const delays: number[] = [];
    const callbacks: Array<() => Promise<void>> = [];
    child.mock.method(globalThis, 'setTimeout', (callback: () => Promise<void>, delay: number) => {
      delays.push(delay); callbacks.push(callback); return callbacks.length;
    });
    child.mock.method(globalThis, 'clearTimeout', () => {});
    const engine = new SyncEngine(db);
    child.mock.method(engine, 'triggerSync', async () => ({ success: false, pushed: 0, pulled: 0 }));
    engine.startPeriodicSync(30000);
    assert.equal(delays.at(-1), 30000);
    await callbacks[0]();
    assert.equal(delays.at(-1), 5000);
    setSimulatedOffline(true); setSimulatedOffline(false);
    assert.equal(delays.at(-1), 0);
    engine.stopPeriodicSync();
    const size = delays.length;
    setSimulatedOffline(true); setSimulatedOffline(false);
    assert.equal(delays.length, size);
    child.mock.restoreAll();
  });

  await t.test('Full edit forms emit only changed fields and preserve the original form revision', async () => {
    const original = { ...(await db.patients.toArray())[0], revision: 5 };
    const form = { fullName: original.fullName, phone: original.phone, village: 'New village', address: original.address, medicalNotes: original.medicalNotes, riskTag: original.riskTag, bloodGroup: original.bloodGroup };
    const patch = patientEditPatch(original, form);
    assert.deepEqual(patch, { village: 'New village' });
    const remote = { ...original, phone: 'New remote phone', revision: 6, fieldRevisions: { phone: 6, village: 5 }, deletedAt: null };
    const operation = { baseRevision: 5, changes: patch } as any;
    assert.equal(evaluatePatientUpdateMerge(remote as any, operation).hasConflict, false);
    assert.equal(evaluatePatientUpdateMerge(remote as any, { ...operation, changes: { phone: 'Different phone' } }).hasConflict, true);
    await db.patients.put(remote);
    await db.pendingOperations.clear();
    await updatePatient(original.patientId, patch, { baseRevision: original.revision });
    const queued = (await db.pendingOperations.toArray())[0];
    assert.equal(queued.baseRevision, 5);
    assert.deepEqual(queued.changes, { village: 'New village' });
    assert.equal((await db.patients.get(original.patientId))!.phone, 'New remote phone');
    const before = await db.pendingOperations.count();
    await updatePatient(original.patientId, patientEditPatch(original, { phone: original.phone }));
    assert.equal(await db.pendingOperations.count(), before, 'Saving an unchanged form must not queue an operation');
  });

});
