import { env } from '../config/env.js';
import { PatientModel } from '../modules/patients/patient.model.js';
import { ConflictModel } from '../modules/conflicts/conflict.model.js';

/** Back the legacy browser demo card with a real, resolvable server record. */
export async function seedMissingDemoConflict(): Promise<void> {
  const patient = await PatientModel.findOne({
    clinicId: env.DEMO_CLINIC_ID,
    patientId: 'p-103-demo-stable',
  });

  // Never manufacture an old conflict over a patient that has since been edited.
  if (!patient || patient.deletedAt || patient.revision !== 2 || patient.phone !== '000-000-0103') return;

  await ConflictModel.updateOne(
    { conflictId: 'cnf-demo-103' },
    { $setOnInsert: {
      conflictId: 'cnf-demo-103',
      clinicId: patient.clinicId,
      entityType: 'patient',
      entityId: patient.patientId,
      operationId: '018f3a55-b44c-719e-9988-121212121212',
      deviceId: 'device-worker-b',
      conflictingField: 'phone',
      baseRevision: 1,
      serverRevision: patient.revision,
      serverValue: patient.phone,
      proposedValue: '000-999-9103',
      status: 'open',
      createdAt: new Date('2026-10-31T06:50:00.000Z'),
    } },
    { upsert: true }
  );
}
