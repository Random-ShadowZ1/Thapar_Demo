import { Router } from 'express';
import { Schema, model } from 'mongoose';
import { z } from 'zod';
import { ORSet, type ORSetState } from '@syncbridge/shared';
import { AppError } from '../../middleware/errorHandler.js';
import { env } from '../../config/env.js';
import { mergeWithRetry } from './mergeWithRetry.js';

const item = z.object({ element: z.string().trim().min(1).max(80), tag: z.string().min(1).max(200) });
const request = z.object({ state: z.object({ addSet: z.array(item).max(5000), removeSet: z.array(item).max(5000) }) }).superRefine(({ state }, context) => {
  const tags = new Map<string, string>();
  for (const entry of [...state.addSet, ...state.removeSet]) {
    if (tags.has(entry.tag) && tags.get(entry.tag) !== entry.element) context.addIssue({ code: 'custom', message: 'A tag must identify exactly one element.' });
    tags.set(entry.tag, entry.element);
  }
});
const schema = new Schema({
  clinicId: { type: String, required: true },
  setId: { type: String, required: true },
  state: { type: Schema.Types.Mixed, required: true },
}, { timestamps: true, optimisticConcurrency: true, collection: 'crdt_sets' });
schema.index({ clinicId: 1, setId: 1 }, { unique: true });
export const ORSetModel = model('CrdtSet', schema);
export const orsetRouter = Router();

orsetRouter.post('/:setId/merge', async (req, res, next) => {
  try {
    const parsed = request.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Invalid OR-Set state.' } });
      return;
    }
    const clinicId = req.get('X-Clinic-Id') || env.DEMO_CLINIC_ID;
    const setId = req.params.setId;
    const state = await mergeWithRetry(async () => {
      const doc = await ORSetModel.findOne({ clinicId, setId }) || new ORSetModel({ clinicId, setId });
      const current: ORSetState<string> = doc.state || { addSet: [], removeSet: [] };
      const combined = [...current.addSet, ...current.removeSet, ...parsed.data.state.addSet, ...parsed.data.state.removeSet];
      const tags = new Map<string, string>();
      for (const entry of combined) {
        if (tags.has(entry.tag) && tags.get(entry.tag) !== entry.element) {
          throw new AppError('An existing OR-Set tag cannot be reused for another element.', 400, 'INVALID_CRDT_TAG');
        }
        tags.set(entry.tag, entry.element);
      }
      doc.state = ORSet.mergeStates(current, parsed.data.state);
      doc.markModified('state');
      await doc.save();
      return doc.state as ORSetState<string>;
    });
    res.json({ success: true, data: { setId, clinicId, state, values: new ORSet('server', state).read() } });
  } catch (error) { next(error); }
});
