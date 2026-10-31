import mongoose, { Schema, type Document, type Model } from 'mongoose';
import type { Patient as IPatient, RiskTag } from '@syncbridge/shared';

export interface PatientDocument extends Omit<IPatient, 'createdAt' | 'updatedAt'>, Document {
  createdAt: Date;
  updatedAt: Date;
}

const PatientSchema = new Schema<PatientDocument>(
  {
    patientId: {
      type: String,
      required: true,
      trim: true,
    },
    clinicId: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    referenceCode: {
      type: String,
      required: true,
      trim: true,
    },
    fullName: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    dateOfBirth: {
      type: String,
      required: true,
      trim: true,
    },
    gender: {
      type: String,
      enum: ['male', 'female', 'other', 'undisclosed'],
      default: 'undisclosed',
    },
    phone: {
      type: String,
      required: true,
      trim: true,
    },
    address: {
      type: String,
      default: '',
    },
    village: {
      type: String,
      required: true,
      trim: true,
    },
    bloodGroup: {
      type: String,
      trim: true,
    },
    allergies: {
      type: [String],
      default: [],
    },
    medicalNotes: {
      type: String,
      default: '',
    },
    riskTag: {
      type: String,
      enum: ['routine', 'follow_up', 'urgent'],
      default: 'routine',
    },
    assignedWorkerId: {
      type: String,
      default: 'worker-A',
    },
    revision: {
      type: Number,
      required: true,
      default: 1,
      min: 0,
    },
    fieldRevisions: {
      type: Map,
      of: Number,
      default: () => new Map<string, number>(),
    },
    deletedAt: {
      type: String,
      default: null,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret) {
        // Return ISO strings for timestamps
        return {
          ...ret,
          createdAt: ret.createdAt ? new Date(ret.createdAt).toISOString() : undefined,
          updatedAt: ret.updatedAt ? new Date(ret.updatedAt).toISOString() : undefined,
          id: undefined,
          __v: undefined,
        };
      },
    },
  }
);

// Enforce unique patient ID within a clinic boundary
PatientSchema.index({ clinicId: 1, patientId: 1 }, { unique: true });

// Enforce unique human-readable reference code within a clinic boundary
PatientSchema.index({ clinicId: 1, referenceCode: 1 }, { unique: true });

// Secondary query indexes
PatientSchema.index({ clinicId: 1, fullName: 1 });
PatientSchema.index({ clinicId: 1, deletedAt: 1 });
PatientSchema.index({ clinicId: 1, updatedAt: -1 });

export const PatientModel: Model<PatientDocument> =
  mongoose.models.Patient || mongoose.model<PatientDocument>('Patient', PatientSchema);

