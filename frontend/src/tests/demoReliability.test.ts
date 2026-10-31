import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import { db } from '../offline/db.js';
import { CrdtService } from '../offline/crdtService.js';
import { ORSetService } from '../offline/orsetService.js';
import { ORSet } from '@syncbridge/shared';
import { getDeviceId } from '../offline/deviceId.js';
import { createPatient } from '../offline/repository.js';
import { SyncEngine } from '../offline/syncEngine.js';
import { MetricsService } from '../features/metrics/metrics.service.js';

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

});
