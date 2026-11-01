import test from 'node:test';
import assert from 'node:assert';
import { PatientModel } from '../modules/patients/patient.model.js';
import { ObservationModel } from '../modules/observations/observation.model.js';
import { FICTIONAL_PATIENTS, FICTIONAL_OBSERVATIONS } from '../seed/seedDemo.js';
import { ConflictModel } from '../modules/conflicts/conflict.model.js';
import { seedMissingDemoConflict } from '../seed/seedDemoConflict.js';

test('Domain Models & Seed Data Validation', async (t) => {
  await t.test('All fictional seed patients pass Mongoose PatientModel schema validation', () => {
    assert.strictEqual(FICTIONAL_PATIENTS.length >= 10, true, 'At least 10 fictional patients required');

    for (const patient of FICTIONAL_PATIENTS) {
      const doc = new PatientModel(patient);
      const validationError = doc.validateSync();
      assert.strictEqual(
        validationError,
        undefined,
        `Patient ${patient.fullName} failed validation: ${validationError?.message}`
      );
      assert.strictEqual(typeof patient.revision, 'number');
      assert.strictEqual(typeof patient.fieldRevisions, 'object');
      assert.strictEqual(patient.clinicId, 'demo-clinic');
      assert.strictEqual(patient.deletedAt, null);
    }
    console.log(`✅ All ${FICTIONAL_PATIENTS.length} fictional patients validated successfully against Mongoose schema.`);
  });

  await t.test('All fictional seed observations pass Mongoose ObservationModel schema validation', () => {
    assert.strictEqual(FICTIONAL_OBSERVATIONS.length >= 4, true, 'At least 4 fictional observations required');

    for (const obs of FICTIONAL_OBSERVATIONS) {
      const doc = new ObservationModel(obs);
      const validationError = doc.validateSync();
      assert.strictEqual(
        validationError,
        undefined,
        `Observation ${obs.observationId} failed validation: ${validationError?.message}`
      );
      assert.strictEqual(obs.clinicId, 'demo-clinic');
      assert.strictEqual(typeof obs.observedAt, 'string');
    }
    console.log(`✅ All ${FICTIONAL_OBSERVATIONS.length} fictional observations validated successfully against Mongoose schema.`);
  });

  await t.test('Patient model enforces compound unique indices and required sync fields', () => {
    const indexes = PatientModel.schema.indexes();
    // Check that clinicId + patientId index is defined and unique
    const patientIdIndex = indexes.find(
      ([fields, opts]) => fields.clinicId === 1 && fields.patientId === 1 && opts?.unique === true
    );
    assert.ok(patientIdIndex, 'Compound unique index (clinicId, patientId) must exist');

    // Check that clinicId + referenceCode index is defined and unique
    const refCodeIndex = indexes.find(
      ([fields, opts]) => fields.clinicId === 1 && fields.referenceCode === 1 && opts?.unique === true
    );
    assert.ok(refCodeIndex, 'Compound unique index (clinicId, referenceCode) must exist');
    console.log('✅ Compound indexes verified on PatientModel.');
  });
});

test('Legacy demo conflict is backed by a server record without resetting reviews or patient edits', async (t) => {
  const baseline = FICTIONAL_PATIENTS.find(patient => patient.patientId === 'p-103-demo-stable')!;
  let patient: any = { ...baseline };
  let stored: any;
  let writes = 0;
  t.mock.method(PatientModel, 'findOne', async () => patient);
  t.mock.method(ConflictModel, 'updateOne', async (query: any, update: any, options: any) => {
    assert.deepStrictEqual(query, { conflictId: 'cnf-demo-103' });
    assert.strictEqual(options.upsert, true);
    assert.deepStrictEqual(Object.keys(update), ['$setOnInsert']);
    stored ??= { ...update.$setOnInsert };
    writes++;
    return { acknowledged: true };
  });

  await seedMissingDemoConflict();
  assert.strictEqual(writes, 1);
  assert.strictEqual(new ConflictModel(stored).validateSync(), undefined);
  assert.strictEqual(stored.entityId, baseline.patientId);
  assert.strictEqual(stored.serverRevision, baseline.revision);
  assert.strictEqual(stored.serverValue, baseline.phone);
  assert.strictEqual(stored.proposedValue, '000-999-9103');

  stored.status = 'resolved';
  stored.resolvedValue = baseline.phone;
  await seedMissingDemoConflict();
  assert.strictEqual(stored.status, 'resolved', 'Restart must preserve clinical decisions');

  for (const changed of [null, { ...baseline, revision: 3 }, { ...baseline, phone: 'changed' }, { ...baseline, deletedAt: new Date() }]) {
    patient = changed;
    await seedMissingDemoConflict();
  }
  assert.strictEqual(writes, 2, 'Missing, edited and deleted patients must not get an old demo conflict');
});

