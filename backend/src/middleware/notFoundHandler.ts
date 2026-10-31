import type { Request, Response } from 'express';
import type { APIErrorResponse } from '@syncbridge/shared';

export function notFoundHandler(req: Request, res: Response<APIErrorResponse>): void {
  res.status(404).json({
    success: false,
    error: {
      code: 'ROUTE_NOT_FOUND',
      message: `The requested endpoint ${req.method} ${req.originalUrl} does not exist.`,
    },
  });
}

