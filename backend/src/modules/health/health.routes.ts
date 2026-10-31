import { Router, type Request, type Response } from 'express';
import { getDatabaseStatus } from '../../config/db.js';
import { env } from '../../config/env.js';
import type { APISuccessResponse, APIErrorResponse } from '@syncbridge/shared';

export const healthRouter = Router();

/**
 * GET /health
 * Process liveness probe. Returns 200 if server process is running.
 * Does not check database connection.
 */
healthRouter.get('/health', (_req: Request, res: Response<APISuccessResponse<{
  status: string;
  uptime: number;
  timestamp: string;
  environment: string;
  version: string;
}>>) => {
  res.status(200).json({
    success: true,
    data: {
      status: 'healthy',
      uptime: process.uptime(),
      timestamp: new Date().toISOString(),
      environment: env.NODE_ENV,
      version: '0.1.0',
    },
  });
});

/**
 * GET /ready
 * Database readiness probe. Returns 200 if connected to MongoDB,
 * or 503 if disconnected or unconfigured.
 */
healthRouter.get('/ready', (_req: Request, res: Response<
  APISuccessResponse<{
    status: string;
    database: {
      state: string;
      host?: string;
      name?: string;
    };
    timestamp: string;
  }> | APIErrorResponse
>) => {
  const dbStatus = getDatabaseStatus();

  if (dbStatus.state === 'connected') {
    res.status(200).json({
      success: true,
      data: {
        status: 'ready',
        database: {
          state: dbStatus.state,
          host: dbStatus.host,
          name: dbStatus.name,
        },
        timestamp: new Date().toISOString(),
      },
    });
    return;
  }

  // Not ready: report accurate status
  res.status(503).json({
    success: false,
    error: {
      code: dbStatus.state === 'unconfigured' ? 'DATABASE_NOT_CONFIGURED' : 'DATABASE_NOT_READY',
      message: dbStatus.error || `Database is in ${dbStatus.state} state`,
      fields: {
        state: dbStatus.state,
      },
    },
  });
});

