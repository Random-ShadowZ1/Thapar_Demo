import { Router, type Request, type Response } from 'express';
import { PatientModel } from '../patients/patient.model.js';
import { ObservationModel } from '../observations/observation.model.js';
import { getDatabaseStatus } from '../../config/db.js';
import { env } from '../../config/env.js';
import type { APISuccessResponse, APIErrorResponse } from '@syncbridge/shared';

export const demoRouter = Router();

/**
 * GET /api/v1/demo/seed-status
 * Development-only inspection of whether MongoDB contains seeded test records.
 */
demoRouter.get(
  '/seed-status',
  async (
    _req: Request,
    res: Response<
      APISuccessResponse<{
        databaseConnected: boolean;
        seeded: boolean;
        patientCount: number;
        observationCount: number;
        clinicId: string;
      }> | APIErrorResponse
    >
  ): Promise<void> => {
    const dbStatus = getDatabaseStatus();

    if (dbStatus.state !== 'connected') {
      res.status(200).json({
        success: true,
        data: {
          databaseConnected: false,
          seeded: false,
          patientCount: 0,
          observationCount: 0,
          clinicId: env.DEMO_CLINIC_ID,
        },
      });
      return;
    }

    try {
      const patientCount = await PatientModel.countDocuments({ clinicId: env.DEMO_CLINIC_ID });
      const observationCount = await ObservationModel.countDocuments({ clinicId: env.DEMO_CLINIC_ID });

      res.status(200).json({
        success: true,
        data: {
          databaseConnected: true,
          seeded: patientCount > 0,
          patientCount,
          observationCount,
          clinicId: env.DEMO_CLINIC_ID,
        },
      });
    } catch (err) {
      res.status(500).json({
        success: false,
        error: {
          code: 'STATUS_CHECK_FAILED',
          message: err instanceof Error ? err.message : 'Failed to query seed status',
        },
      });
    }
  }
);

