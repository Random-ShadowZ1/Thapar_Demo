import mongoose, { Document, Schema } from 'mongoose';

export interface CounterDocument extends Document {
  counterId: string;
  clinicId: string;
  counts: Map<string, number>;
  createdAt: Date;
  updatedAt: Date;
}

const CounterSchema = new Schema<CounterDocument>(
  {
    counterId: {
      type: String,
      required: true,
      index: true,
    },
    clinicId: {
      type: String,
      required: true,
      index: true,
    },
    counts: {
      type: Map,
      of: Number,
      default: {},
    },
  },
  {
    timestamps: true,
    optimisticConcurrency: true,
    collection: 'crdt_counters',
  }
);

CounterSchema.index({ clinicId: 1, counterId: 1 }, { unique: true });

export const CounterModel = mongoose.model<CounterDocument>('CrdtCounter', CounterSchema);

