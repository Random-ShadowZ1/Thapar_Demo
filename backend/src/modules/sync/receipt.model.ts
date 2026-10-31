import mongoose, { Schema, type Document, type Model } from 'mongoose';
import type { SyncEntityType, SyncOperationKind } from '@syncbridge/shared';

export interface SyncReceiptDocument extends Document {
  clinicId: string;
  operationId: string;
  deviceId: string;
  entityType: SyncEntityType;
  entityId: string;
  kind: SyncOperationKind;
  hlc?: import('@syncbridge/shared').HLCTimestamp;
  payloadHash: string; // Serialized JSON or hash of the operation changes
  status: 'applied' | 'duplicate' | 'conflict' | 'rejected';
  serverRevision?: number;
  conflictId?: string;
  resultRecord?: Record<string, unknown>;
  errorMessage?: string;
  processedAt: Date;
}

const SyncReceiptSchema = new Schema<SyncReceiptDocument>(
  {
    clinicId: {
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
    entityType: {
      type: String,
      enum: ['patient', 'observation'],
      required: true,
    },
    entityId: {
      type: String,
      required: true,
      trim: true,
    },
    kind: {
      type: String,
      required: true,
    },
    hlc: { type: Schema.Types.Mixed },
    payloadHash: {
      type: String,
      required: true,
    },
    status: {
      type: String,
      enum: ['applied', 'duplicate', 'conflict', 'rejected'],
      required: true,
    },
    serverRevision: {
      type: Number,
    },
    conflictId: {
      type: String,
    },
    resultRecord: {
      type: Schema.Types.Mixed,
    },
    errorMessage: {
      type: String,
    },
    processedAt: {
      type: Date,
      default: Date.now,
    },
  },
  {
    timestamps: false,
    versionKey: false,
  }
);

// Compound unique index ensuring idempotent receipts per clinic and operationId
SyncReceiptSchema.index({ clinicId: 1, operationId: 1 }, { unique: true });

export const SyncReceiptModel: Model<SyncReceiptDocument> =
  mongoose.models.SyncReceipt ||
  mongoose.model<SyncReceiptDocument>('SyncReceipt', SyncReceiptSchema);

