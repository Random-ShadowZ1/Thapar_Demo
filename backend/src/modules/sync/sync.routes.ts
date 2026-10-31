import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { HybridLogicalClock } from '@syncbridge/shared';
import crypto from 'node:crypto';
import { SyncService } from './sync.service.js';
import { getDatabaseStatus } from '../../config/db.js';
import { env } from '../../config/env.js';
import type {
  APISuccessResponse,
  APIErrorResponse,
  BootstrapResponseData,
  PushOperationResultData,
  PullChangesResponseData,
  SyncOperation,
} from '@syncbridge/shared';

export const syncRouter = Router();
const syncService = new SyncService();
const serverClock = new HybridLogicalClock(`server-${crypto.randomUUID()}`);

const pushOperationSchema = z.object({
  operation: z.object({
    operationId: z.string().min(1, 'operationId is required'),
    deviceId: z.string().min(1, 'deviceId is required'),
    clinicId: z.string().min(1, 'clinicId is required'),
    entityId: z.string().min(1, 'entityId is required'),
    entityType: z.enum(['patient', 'observation']),
    kind: z.enum([
      'PATIENT_CREATE',
      'PATIENT_UPDATE',
      'PATIENT_DELETE',
      'OBSERVATION_CREATE',
      'OBSERVATION_ADD',
    ]),
    hlc: z.object({
      wallTimeMs: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
      logicalCounter: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
      replicaId: z.string().min(1).max(200),
    }).optional(),
    baseRevision: z.number().int().nonnegative(),
    changes: z.record(z.unknown()),
    createdAtClient: z.string().optional(),
    createdAt: z.string().optional(),
  }),
});

/**
 * GET /api/v1/sync/bootstrap
 * Provides initial snapshot of canonical records and watermark cursor.
 */
syncRouter.get(
  '/bootstrap',
  async (
    req: Request,
    res: Response<APISuccessResponse<BootstrapResponseData> | APIErrorResponse>
  ): Promise<void> => {
    const dbStatus = getDatabaseStatus();
    if (dbStatus.state !== 'connected') {
      res.status(503).json({
        success: false,
        error: {
          code: 'DATABASE_NOT_READY',
          message: 'Cannot bootstrap device while database is offline or unconfigured.',
        },
      });
      return;
    }

    const clinicId = (req.query.clinicId as string) || env.DEMO_CLINIC_ID;

    try {
      const data = await syncService.getBootstrapData(clinicId);
      res.status(200).json({
        success: true,
        data: { ...data, serverHlc: serverClock.now() },
      });
    } catch (err: any) {
      console.error('Error fetching bootstrap dataset:', err);
      res.status(500).json({
        success: false,
        error: {
          code: 'BOOTSTRAP_ERROR',
          message: err.message || 'Failed to retrieve initial bootstrap dataset from server.',
        },
      });
    }
  }
);

/**
 * POST /api/v1/sync/push
 * Mutation push with idempotency receipt and conflict detection.
 */
syncRouter.post(
  '/push',
  async (
    req: Request,
    res: Response<APISuccessResponse<PushOperationResultData> | APIErrorResponse>
  ): Promise<void> => {
    const dbStatus = getDatabaseStatus();
    if (dbStatus.state !== 'connected') {
      res.status(503).json({
        success: false,
        error: {
          code: 'DATABASE_NOT_READY',
          message: 'Cannot process sync push while database is disconnected.',
        },
      });
      return;
    }

    const parseResult = pushOperationSchema.safeParse(req.body);
    if (!parseResult.success) {
      const fieldErrors: Record<string, string> = {};
      for (const issue of parseResult.error.issues) {
        fieldErrors[issue.path.join('.')] = issue.message;
      }

      res.status(400).json({
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid sync operation payload structure.',
          fields: fieldErrors,
        },
      });
      return;
    }

    const operation: SyncOperation = {
      ...parseResult.data.operation,
      createdAtClient:
        parseResult.data.operation.createdAtClient ||
        parseResult.data.operation.createdAt ||
        new Date().toISOString(),
    };

    try {
      if (operation.hlc) serverClock.update(operation.hlc);
      const result = await syncService.processPushOperation(operation);

      if (!result.success && result.error) {
        res.status(result.statusCode).json({
          success: false,
          error: {
            code: result.error.code,
            message: result.error.message,
          },
        });
        return;
      }

      res.status(result.statusCode).json({
        success: true,
        data: { ...result.data!, serverHlc: serverClock.now() },
      });
    } catch (err: any) {
      console.error('Sync push execution error:', err);
      res.status(500).json({
        success: false,
        error: {
          code: 'SYNC_PUSH_ERROR',
          message: err.message || 'An unexpected error occurred during sync push execution.',
        },
      });
    }
  }
);

/**
 * GET /api/v1/sync/pull
 * Ordered delta change-log retrieval with stable cursor.
 */
syncRouter.get(
  '/pull',
  async (
    req: Request,
    res: Response<APISuccessResponse<PullChangesResponseData> | APIErrorResponse>
  ): Promise<void> => {
    const dbStatus = getDatabaseStatus();
    if (dbStatus.state !== 'connected') {
      res.status(503).json({
        success: false,
        error: {
          code: 'DATABASE_NOT_READY',
          message: 'Cannot process sync pull while database is disconnected.',
        },
      });
      return;
    }

    const clinicId = (req.query.clinicId as string) || env.DEMO_CLINIC_ID;
    const cursor = req.query.cursor as string | undefined;
    const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : 25;

    try {
      const data = await syncService.pullChanges(clinicId, cursor, limit);
      res.status(200).json({
        success: true,
        data: { ...data, serverHlc: serverClock.now() },
      });
    } catch (err: any) {
      console.error('Sync pull execution error:', err);
      res.status(500).json({
        success: false,
        error: {
          code: 'SYNC_PULL_ERROR',
          message: err.message || 'Failed to retrieve delta change-log.',
        },
      });
    }
  }
);
