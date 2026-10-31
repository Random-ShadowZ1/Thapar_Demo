import mongoose, { Schema, type Document, type Model } from 'mongoose';
import type { Observation as IObservation, ObservationType } from '@syncbridge/shared';

export interface ObservationDocument extends Omit<IObservation, 'createdAt'>, Document {
  createdAt: Date;
}

const ObservationSchema = new Schema<ObservationDocument>(
  {
    observationId: {
      type: String,
      required: true,
      trim: true,
    },
    patientId: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    clinicId: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    observationType: {
      type: String,
      enum: [
        'temperature',
        'blood_pressure',
        'pulse',
        'respiratory_rate',
        'blood_glucose',
        'visit_note',
        'vaccination_event',
      ],
      required: true,
    },
    value: {
      type: Schema.Types.Mixed,
      required: true,
    },
    unit: {
      type: String,
      trim: true,
    },
    notes: {
      type: String,
      default: '',
    },
    observedAt: {
      type: String,
      required: true,
    },
    createdBy: {
      type: String,
      required: true,
      default: 'device-worker-a',
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    toJSON: {
      transform(_doc, ret) {
        return {
          ...ret,
          createdAt: ret.createdAt ? new Date(ret.createdAt).toISOString() : undefined,
          id: undefined,
          __v: undefined,
        };
      },
    },
  }
);

// Enforce unique observation ID within a clinic boundary
ObservationSchema.index({ clinicId: 1, observationId: 1 }, { unique: true });

// Timeline retrieval by patient
ObservationSchema.index({ clinicId: 1, patientId: 1, observedAt: -1 });

export const ObservationModel: Model<ObservationDocument> =
  mongoose.models.Observation || mongoose.model<ObservationDocument>('Observation', ObservationSchema);

