import mongoose, { Schema, type Document, type Model } from 'mongoose';

export interface SyncSequenceDocument extends Document {
  clinicId: string;
  currentSequence: number;
}

const SyncSequenceSchema = new Schema<SyncSequenceDocument>(
  {
    clinicId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    currentSequence: {
      type: Number,
      required: true,
      default: 0,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

export const SyncSequenceModel: Model<SyncSequenceDocument> =
  mongoose.models.SyncSequence ||
  mongoose.model<SyncSequenceDocument>('SyncSequence', SyncSequenceSchema);

/**
 * Atomically advances and returns the next integer sequence cursor for a given clinic.
 */
export async function getNextSequence(clinicId: string): Promise<number> {
  const result = await SyncSequenceModel.findOneAndUpdate(
    { clinicId },
    { $inc: { currentSequence: 1 } },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );
  return result.currentSequence;
}

/**
 * Reads the current watermark sequence for a clinic without advancing it.
 */
export async function getCurrentSequence(clinicId: string): Promise<number> {
  const record = await SyncSequenceModel.findOne({ clinicId });
  return record ? record.currentSequence : 0;
}

