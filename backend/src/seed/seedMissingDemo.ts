import { PatientModel } from '../modules/patients/patient.model.js';
import { ObservationModel } from '../modules/observations/observation.model.js';
import { FICTIONAL_PATIENTS, FICTIONAL_OBSERVATIONS } from './seedDemo.js';

/** Startup seed inserts only missing fictional fixtures; redeploys never reset edited records. */
export async function seedMissingDemoRecords(): Promise<void> {
  for (const patient of FICTIONAL_PATIENTS) {
    await PatientModel.updateOne({ clinicId: patient.clinicId, patientId: patient.patientId }, { $setOnInsert: { ...patient, createdAt: new Date(), updatedAt: new Date() } }, { upsert: true, timestamps: false });
  }
  for (const observation of FICTIONAL_OBSERVATIONS) {
    await ObservationModel.updateOne({ clinicId: observation.clinicId, observationId: observation.observationId }, { $setOnInsert: { ...observation, createdAt: new Date() } }, { upsert: true, timestamps: false });
  }
  console.log('Fictional demo baseline ensured; existing edits preserved.');
}
