import mongoose, { Schema, type Document, type Model } from 'mongoose';
import type { Conflict as IConflict, SyncEntityType, ConflictStatus } from '@syncbridge/shared';

export interface ConflictDocument extends Document {
  conflictId: string;
  clinicId: string;
  entityType: SyncEntityType;
  entityId: string;
  operationId: string;
  deviceId: string;
  conflictingField: string;
  baseRevision: number;
  serverRevision: number;
  serverValue: unknown;
  proposedValue: unknown;
  status: ConflictStatus;
  resolvedAt?: Date | null;
  resolvedBy?: string | null;
  resolvedValue?: unknown;
  createdAt: Date;
}

const ConflictSchema = new Schema<ConflictDocument>(
  {
    conflictId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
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
    operationId: {
      type: String,
      required: true,
      trim: true,
    },
    deviceId: {
      type: String,
      required: true,
      trim: true,
    },
    conflictingField: {
      type: String,
      required: true,
    },
    baseRevision: {
      type: Number,
      required: true,
    },
    serverRevision: {
      type: Number,
      required: true,
    },
    serverValue: {
      type: Schema.Types.Mixed,
    },
    proposedValue: {
      type: Schema.Types.Mixed,
    },
    status: {
      type: String,
      enum: ['open', 'resolved'],
      default: 'open',
      index: true,
    },
    resolvedAt: {
      type: Date,
      default: null,
    },
    resolvedBy: {
      type: String,
      default: null,
    },
    resolvedValue: {
      type: Schema.Types.Mixed,
      default: null,
    },
    createdAt: {
      type: Date,
      default: Date.now,
    },
  },
  {
    timestamps: false,
    versionKey: false,
  }
);

ConflictSchema.index({ clinicId: 1, status: 1 });
ConflictSchema.index({ clinicId: 1, entityId: 1 });

export const ConflictModel: Model<ConflictDocument> =
  mongoose.models.Conflict ||
  mongoose.model<ConflictDocument>('Conflict', ConflictSchema);

