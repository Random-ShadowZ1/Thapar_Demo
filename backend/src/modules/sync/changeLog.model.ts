import mongoose, { Schema, type Document, type Model } from 'mongoose';
import type { SyncEntityType, ChangeLogItem } from '@syncbridge/shared';

export interface ChangeLogDocument extends Document {
  changeId: string;
  sequence: number;
  clinicId: string;
  entityType: SyncEntityType;
  entityId: string;
  action: 'create' | 'update' | 'delete';
  record: Record<string, unknown>;
  revision: number;
  committedAt: Date;
}

const ChangeLogSchema = new Schema<ChangeLogDocument>(
  {
    changeId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    sequence: {
      type: Number,
      required: true,
      index: true,
    },
    clinicId: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    entityType: {
      type: String,
      enum: ['patient', 'observation'],
      required: true,
    },
    entityId: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    action: {
      type: String,
      enum: ['create', 'update', 'delete'],
      required: true,
    },
    record: {
      type: Schema.Types.Mixed,
      required: true,
    },
    revision: {
      type: Number,
      required: true,
    },
    committedAt: {
      type: Date,
      default: Date.now,
    },
  },
  {
    timestamps: false,
    versionKey: false,
  }
);

// Compound index for bounded ordered cursor queries
ChangeLogSchema.index({ clinicId: 1, sequence: 1 });

export const ChangeLogModel: Model<ChangeLogDocument> =
  mongoose.models.ChangeLog ||
  mongoose.model<ChangeLogDocument>('ChangeLog', ChangeLogSchema);

