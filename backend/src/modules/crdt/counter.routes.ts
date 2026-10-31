import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { GCounter, type GCounterState } from '@syncbridge/shared';
import { CounterModel } from './counter.model.js';
import { mergeWithRetry } from './mergeWithRetry.js';
import { env } from '../../config/env.js';

export const counterRouter = Router();

const MergeRequestSchema = z.object({
  state: z.object({
    counts: z.record(z.string(), z.number().int().nonnegative()),
  }),
});

/**
 * GET /api/v1/counters/:counterId
 * Fetches the current canonical G-Counter state.
 */
counterRouter.get(
  '/:counterId',
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { counterId } = req.params;
      const clinicId = (req.query.clinicId as string) || env.DEMO_CLINIC_ID;

      const doc = await CounterModel.findOne({ clinicId, counterId });
      const counts: Record<string, number> = doc
        ? doc.counts instanceof Map
          ? Object.fromEntries(doc.counts)
          : (doc.counts as unknown as Record<string, number>) || {}
        : {};

      const gcounter = new GCounter('server', { counts });

      res.status(200).json({
        success: true,
        data: {
          counterId,
          clinicId,
          state: gcounter.getState(),
          total: gcounter.value(),
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * POST /api/v1/counters/:counterId/merge
 * Merges an incoming replica G-Counter state with the server authoritative state
 * using component-wise maximum.
 */
counterRouter.post(
  '/:counterId/merge',
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { counterId } = req.params;
      const clinicId = (req.headers['x-clinic-id'] as string) || env.DEMO_CLINIC_ID;

      const parseResult = MergeRequestSchema.safeParse(req.body);
      if (!parseResult.success) {
        res.status(400).json({
          success: false,
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Invalid G-Counter state payload.',
            fields: parseResult.error.flatten().fieldErrors,
          },
        });
        return;
      }

      const incomingState: GCounterState = parseResult.data.state;

      const mergedState = await mergeWithRetry(async () => {
        // Find or create
        let doc = await CounterModel.findOne({ clinicId, counterId });
        const currentCounts: Record<string, number> = doc
          ? doc.counts instanceof Map
            ? Object.fromEntries(doc.counts)
            : (doc.counts as unknown as Record<string, number>) || {}
          : {};

        const currentState: GCounterState = { counts: currentCounts };
        const mergedState = GCounter.mergeStates(currentState, incomingState);

        if (!doc) {
          doc = new CounterModel({
            clinicId,
            counterId,
            counts: mergedState.counts,
          });
        } else {
          doc.counts = new Map(Object.entries(mergedState.counts));
        }

        await doc.save();
        return mergedState;
      });

      const finalCounter = new GCounter('server', mergedState);

      res.status(200).json({
        success: true,
        data: {
          counterId,
          clinicId,
          state: finalCounter.getState(),
          total: finalCounter.value(),
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

