import { connectDB, disconnectDB } from '../config/db.js';
import { env } from '../config/env.js';
import { PatientModel } from '../modules/patients/patient.model.js';
import { ObservationModel } from '../modules/observations/observation.model.js';
import { seedMissingDemoConflict } from './seedDemoConflict.js';

export const FICTIONAL_PATIENTS = [
  {
    patientId: 'p-101-demo-stable',
    clinicId: env.DEMO_CLINIC_ID,
    referenceCode: 'CL-0101',
    fullName: 'Aarav Mehta (fictional)',
    dateOfBirth: '2001-04-20',
    gender: 'male',
    phone: '000-000-0101',
    address: 'H.No 12, Main Street',
    village: 'Demo Village East',
    bloodGroup: 'B+',
    allergies: ['Penicillin'],
    medicalNotes: 'Annual general health examination, no chronic complaints reported.',
    riskTag: 'routine',
    assignedWorkerId: 'worker-A',
    revision: 4,
    fieldRevisions: {
      fullName: 1,
      dateOfBirth: 1,
      phone: 2,
      village: 4,
      riskTag: 1,
      assignedWorkerId: 1,
    },
    deletedAt: null,
  },
  {
    patientId: 'p-102-demo-stable',
    clinicId: env.DEMO_CLINIC_ID,
    referenceCode: 'CL-0102',
    fullName: 'Priya Sharma (fictional)',
    dateOfBirth: '1995-11-12',
    gender: 'female',
    phone: '000-000-0102',
    address: 'Near Old Water Tank',
    village: 'Demo Village East',
    bloodGroup: 'O+',
    allergies: [],
    medicalNotes: 'Postnatal checkup scheduled for next week.',
    riskTag: 'follow_up',
    assignedWorkerId: 'worker-A',
    revision: 3,
    fieldRevisions: {
      fullName: 1,
      dateOfBirth: 1,
      phone: 1,
      village: 2,
      riskTag: 3,
      assignedWorkerId: 1,
    },
    deletedAt: null,
  },
  {
    patientId: 'p-103-demo-stable',
    clinicId: env.DEMO_CLINIC_ID,
    referenceCode: 'CL-0103',
    fullName: 'Kavita Rao (fictional)',
    dateOfBirth: '1988-03-05',
    gender: 'female',
    phone: '000-000-0103',
    address: 'School Road, Plot 4',
    village: 'Demo Village West',
    bloodGroup: 'A+',
    allergies: ['Sulfa drugs'],
    medicalNotes: 'High fever and dehydration monitoring required.',
    riskTag: 'urgent',
    assignedWorkerId: 'worker-B',
    revision: 2,
    fieldRevisions: {
      fullName: 1,
      dateOfBirth: 1,
      phone: 1,
      village: 1,
      riskTag: 2,
      assignedWorkerId: 1,
    },
    deletedAt: null,
  },
  {
    patientId: 'p-104-demo-stable',
    clinicId: env.DEMO_CLINIC_ID,
    referenceCode: 'CL-0104',
    fullName: 'Rohan Das (fictional)',
    dateOfBirth: '2010-08-14',
    gender: 'male',
    phone: '000-000-0104',
    address: 'Riverbank Quarter',
    village: 'Demo Valley South',
    bloodGroup: 'AB+',
    allergies: [],
    medicalNotes: 'Childhood vaccination milestone tracker.',
    riskTag: 'routine',
    assignedWorkerId: 'worker-B',
    revision: 1,
    fieldRevisions: {
      fullName: 1,
      dateOfBirth: 1,
      phone: 1,
      village: 1,
      riskTag: 1,
      assignedWorkerId: 1,
    },
    deletedAt: null,
  },
  {
    patientId: 'p-105-demo-stable',
    clinicId: env.DEMO_CLINIC_ID,
    referenceCode: 'CL-0105',
    fullName: 'Sunita Devi (fictional)',
    dateOfBirth: '1972-02-28',
    gender: 'female',
    phone: '000-000-0105',
    address: 'Community Center Lane',
    village: 'Demo Village West',
    bloodGroup: 'B-',
    allergies: ['Aspirin'],
    medicalNotes: 'Hypertension management protocol.',
    riskTag: 'follow_up',
    assignedWorkerId: 'worker-A',
    revision: 5,
    fieldRevisions: {
      fullName: 1,
      dateOfBirth: 1,
      phone: 3,
      village: 1,
      riskTag: 5,
      assignedWorkerId: 2,
    },
    deletedAt: null,
  },
  {
    patientId: 'p-106-demo-stable',
    clinicId: env.DEMO_CLINIC_ID,
    referenceCode: 'CL-0106',
    fullName: 'Amitabh Patel (fictional)',
    dateOfBirth: '1965-07-19',
    gender: 'male',
    phone: '000-000-0106',
    address: 'Kalyan Farm Road',
    village: 'Demo Ridge North',
    bloodGroup: 'O-',
    allergies: [],
    medicalNotes: 'Diabetes fasting glucose monitoring.',
    riskTag: 'follow_up',
    assignedWorkerId: 'worker-B',
    revision: 2,
    fieldRevisions: {
      fullName: 1,
      dateOfBirth: 1,
      phone: 1,
      village: 1,
      riskTag: 2,
      assignedWorkerId: 1,
    },
    deletedAt: null,
  },
  {
    patientId: 'p-107-demo-stable',
    clinicId: env.DEMO_CLINIC_ID,
    referenceCode: 'CL-0107',
    fullName: 'Ananya Sen (fictional)',
    dateOfBirth: '1998-09-30',
    gender: 'female',
    phone: '000-000-0107',
    address: 'Post Office Road #8',
    village: 'Demo Village East',
    bloodGroup: 'A-',
    allergies: [],
    medicalNotes: 'Routine maternal wellness visit.',
    riskTag: 'routine',
    assignedWorkerId: 'worker-A',
    revision: 1,
    fieldRevisions: {
      fullName: 1,
      dateOfBirth: 1,
      phone: 1,
      village: 1,
      riskTag: 1,
      assignedWorkerId: 1,
    },
    deletedAt: null,
  },
  {
    patientId: 'p-108-demo-stable',
    clinicId: env.DEMO_CLINIC_ID,
    referenceCode: 'CL-0108',
    fullName: 'Deepak Verma (fictional)',
    dateOfBirth: '1982-12-01',
    gender: 'male',
    phone: '000-000-0108',
    address: 'Near Primary Health Sub-center',
    village: 'Demo Valley South',
    bloodGroup: 'B+',
    allergies: [],
    medicalNotes: 'Mild asthma, uses prescribed rescue inhaler.',
    riskTag: 'routine',
    assignedWorkerId: 'worker-B',
    revision: 2,
    fieldRevisions: {
      fullName: 1,
      dateOfBirth: 1,
      phone: 2,
      village: 1,
      riskTag: 1,
      assignedWorkerId: 1,
    },
    deletedAt: null,
  },
  {
    patientId: 'p-109-demo-stable',
    clinicId: env.DEMO_CLINIC_ID,
    referenceCode: 'CL-0109',
    fullName: 'Meera Nair (fictional)',
    dateOfBirth: '1991-06-17',
    gender: 'female',
    phone: '000-000-0109',
    address: 'Market Lane, House 45',
    village: 'Demo Ridge North',
    bloodGroup: 'O+',
    allergies: ['Latex'],
    medicalNotes: 'Routine anemia screening performed.',
    riskTag: 'routine',
    assignedWorkerId: 'worker-A',
    revision: 1,
    fieldRevisions: {
      fullName: 1,
      dateOfBirth: 1,
      phone: 1,
      village: 1,
      riskTag: 1,
      assignedWorkerId: 1,
    },
    deletedAt: null,
  },
  {
    patientId: 'p-110-demo-stable',
    clinicId: env.DEMO_CLINIC_ID,
    referenceCode: 'CL-0110',
    fullName: 'Rajesh Kumar (fictional)',
    dateOfBirth: '1979-05-23',
    gender: 'male',
    phone: '000-000-0110',
    address: 'Old Temple Street',
    village: 'Demo Village West',
    bloodGroup: 'A+',
    allergies: [],
    medicalNotes: 'Acute chest pain reported during visit. Immediate doctor consult advised.',
    riskTag: 'urgent',
    assignedWorkerId: 'worker-B',
    revision: 4,
    fieldRevisions: {
      fullName: 1,
      dateOfBirth: 1,
      phone: 1,
      village: 1,
      riskTag: 4,
      assignedWorkerId: 2,
    },
    deletedAt: null,
  },
  {
    patientId: 'p-111-demo-stable',
    clinicId: env.DEMO_CLINIC_ID,
    referenceCode: 'CL-0111',
    fullName: 'Neha Gupta (fictional)',
    dateOfBirth: '2004-01-10',
    gender: 'female',
    phone: '000-000-0111',
    address: 'Hill View Point',
    village: 'Demo Ridge North',
    bloodGroup: 'B+',
    allergies: [],
    medicalNotes: 'Adolescent health and nutrition counseling.',
    riskTag: 'routine',
    assignedWorkerId: 'worker-A',
    revision: 1,
    fieldRevisions: {
      fullName: 1,
      dateOfBirth: 1,
      phone: 1,
      village: 1,
      riskTag: 1,
      assignedWorkerId: 1,
    },
    deletedAt: null,
  },
  {
    patientId: 'p-112-demo-stable',
    clinicId: env.DEMO_CLINIC_ID,
    referenceCode: 'CL-0112',
    fullName: 'Vikas Joshi (fictional)',
    dateOfBirth: '1986-10-03',
    gender: 'male',
    phone: '000-000-0112',
    address: 'Bazaar Road #19',
    village: 'Demo Valley South',
    bloodGroup: 'O+',
    allergies: ['Peanuts'],
    medicalNotes: 'Follow-up on seasonal allergy treatment.',
    riskTag: 'follow_up',
    assignedWorkerId: 'worker-B',
    revision: 2,
    fieldRevisions: {
      fullName: 1,
      dateOfBirth: 1,
      phone: 1,
      village: 1,
      riskTag: 2,
      assignedWorkerId: 1,
    },
    deletedAt: null,
  },
];

export const FICTIONAL_OBSERVATIONS = [
  {
    observationId: 'obs-201-demo-stable',
    patientId: 'p-101-demo-stable',
    clinicId: env.DEMO_CLINIC_ID,
    observationType: 'temperature',
    value: 36.8,
    unit: '°C',
    notes: 'Normal body temperature recorded during routine checkup.',
    observedAt: '2026-10-30T09:15:00.000Z',
    createdBy: 'device-worker-a',
  },
  {
    observationId: 'obs-202-demo-stable',
    patientId: 'p-101-demo-stable',
    clinicId: env.DEMO_CLINIC_ID,
    observationType: 'blood_pressure',
    value: '120/80',
    unit: 'mmHg',
    notes: 'Resting blood pressure within standard optimal range.',
    observedAt: '2026-10-30T09:18:00.000Z',
    createdBy: 'device-worker-a',
  },
  {
    observationId: 'obs-203-demo-stable',
    patientId: 'p-103-demo-stable',
    clinicId: env.DEMO_CLINIC_ID,
    observationType: 'temperature',
    value: 39.1,
    unit: '°C',
    notes: 'High fever recorded. Cold compress applied and oral rehydration started.',
    observedAt: '2026-10-31T06:45:00.000Z',
    createdBy: 'device-worker-b',
  },
  {
    observationId: 'obs-204-demo-stable',
    patientId: 'p-103-demo-stable',
    clinicId: env.DEMO_CLINIC_ID,
    observationType: 'pulse',
    value: 108,
    unit: 'bpm',
    notes: 'Tachycardia secondary to pyrexia.',
    observedAt: '2026-10-31T06:50:00.000Z',
    createdBy: 'device-worker-b',
  },
  {
    observationId: 'obs-205-demo-stable',
    patientId: 'p-105-demo-stable',
    clinicId: env.DEMO_CLINIC_ID,
    observationType: 'blood_pressure',
    value: '142/92',
    unit: 'mmHg',
    notes: 'Stage 1 hypertension noted; advised salt reduction and dietary log.',
    observedAt: '2026-10-29T11:00:00.000Z',
    createdBy: 'device-worker-a',
  },
  {
    observationId: 'obs-206-demo-stable',
    patientId: 'p-106-demo-stable',
    clinicId: env.DEMO_CLINIC_ID,
    observationType: 'blood_glucose',
    value: 110,
    unit: 'mg/dL',
    notes: 'Fasting capillary blood glucose reading.',
    observedAt: '2026-10-30T07:30:00.000Z',
    createdBy: 'device-worker-b',
  },
  {
    observationId: 'obs-207-demo-stable',
    patientId: 'p-110-demo-stable',
    clinicId: env.DEMO_CLINIC_ID,
    observationType: 'visit_note',
    value: 'Urgent Referral',
    unit: 'alert',
    notes: 'Referred to district hospital ambulance dispatch for acute cardiac evaluation.',
    observedAt: '2026-10-31T08:00:00.000Z',
    createdBy: 'device-worker-b',
  },
];

export async function runSeed(): Promise<void> {
  console.log('🌱 Starting idempotent development seed...');

  const connected = await connectDB();
  if (!connected) {
    console.error(
      '❌ Cannot execute seed: Database is not connected.\n' +
      '   Please configure MONGODB_URI in backend/.env before running the seed script.'
    );
    process.exit(1);
  }

  try {
    let patientCount = 0;
    for (const patient of FICTIONAL_PATIENTS) {
      await PatientModel.findOneAndUpdate(
        { clinicId: patient.clinicId, patientId: patient.patientId },
        { $set: patient },
        { upsert: true, new: true, setDefaultsOnInsert: true }
      );
      patientCount++;
    }

    let observationCount = 0;
    for (const obs of FICTIONAL_OBSERVATIONS) {
      await ObservationModel.findOneAndUpdate(
        { clinicId: obs.clinicId, observationId: obs.observationId },
        { $set: obs },
        { upsert: true, new: true, setDefaultsOnInsert: true }
      );
      observationCount++;
    }

    await seedMissingDemoConflict();

    console.log(
      `✅ Seed completed successfully (idempotent):\n` +
      `   - Patients: ${patientCount} fictional records upserted\n` +
      `   - Observations: ${observationCount} fictional records upserted`
    );
  } catch (error) {
    console.error('❌ Error executing seed:', error);
    process.exit(1);
  } finally {
    await disconnectDB();
  }
}

// Execute directly if run as CLI script
if (process.argv[1]?.endsWith('seedDemo.ts') || process.argv[1]?.endsWith('seedDemo.js')) {
  runSeed().catch((err) => {
    console.error('Fatal error in seedDemo:', err);
    process.exit(1);
  });
}

