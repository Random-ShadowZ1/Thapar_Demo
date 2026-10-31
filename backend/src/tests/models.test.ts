import test from 'node:test';
import assert from 'node:assert';
import { PatientModel } from '../modules/patients/patient.model.js';
import { ObservationModel } from '../modules/observations/observation.model.js';
import { FICTIONAL_PATIENTS, FICTIONAL_OBSERVATIONS } from '../seed/seedDemo.js';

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

