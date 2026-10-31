import crypto from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import { ConflictModel } from './conflict.model.js';
import { PatientModel } from '../patients/patient.model.js';
import { SyncReceiptModel } from '../sync/receipt.model.js';
import { ChangeLogModel } from '../sync/changeLog.model.js';
import { getNextSequence } from '../sync/sequence.model.js';
import { formatPatient, formatConflict } from '../sync/sync.service.js';
import { env } from '../../config/env.js';
import type {
  APISuccessResponse,
  APIErrorResponse,
  ResolveConflictRequest,
  ResolveConflictResponseData,
  Conflict,
} from '@syncbridge/shared';

export const conflictRouter = Router();

/**
 * GET /api/v1/conflicts
 * Lists open or resolved conflicts for a clinic.
 */
conflictRouter.get(
  '/',
  async (
    req: Request,
    res: Response<APISuccessResponse<{ conflicts: Conflict[] }> | APIErrorResponse>
  ): Promise<void> => {
    const clinicId = (req.query.clinicId as string) || env.DEMO_CLINIC_ID;
    const status = req.query.status as string | undefined;

    try {
      const query: Record<string, unknown> = { clinicId };
      if (status) {
        query.status = status;
      }

      const conflicts = await ConflictModel.find(query).sort({ createdAt: -1 }).lean();
      res.status(200).json({
        success: true,
        data: {
          conflicts: conflicts.map(formatConflict),
        },
      });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        error: {
          code: 'FETCH_CONFLICTS_ERROR',
          message: err.message || 'Failed to retrieve conflicts.',
        },
      });
    }
  }
);

/**
 * POST /api/v1/conflicts/:conflictId/resolve
 * Explicit clinical reviewer decision for conflicting fields.
 */
conflictRouter.post(
  '/:conflictId/resolve',
  async (
    req: Request,
    res: Response<APISuccessResponse<ResolveConflictResponseData> | APIErrorResponse>
  ): Promise<void> => {
    const { conflictId } = req.params;
    const { resolutionOperationId, choice, expectedRevision, customValue } =
      req.body as ResolveConflictRequest;

    if (!resolutionOperationId || !choice || typeof expectedRevision !== 'number') {
      res.status(400).json({
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'resolutionOperationId, choice, and expectedRevision are required fields.',
        },
      });
      return;
    }

    try {
      const conflict = await ConflictModel.findOne({ conflictId });
      if (!conflict) {
        res.status(404).json({
          success: false,
          error: {
            code: 'CONFLICT_NOT_FOUND',
            message: `Conflict '${conflictId}' was not found.`,
          },
        });
        return;
      }

      if (conflict.status === 'resolved') {
        const patient = await PatientModel.findOne({
          clinicId: conflict.clinicId,
          patientId: conflict.entityId,
        });
        res.status(200).json({
          success: true,
          data: {
            conflictId,
            status: 'resolved',
            entityId: conflict.entityId,
            resolvedRevision: patient?.revision || conflict.serverRevision,
            record: patient ? formatPatient(patient) : ({} as any),
          },
        });
        return;
      }

      // Check receipt for resolutionOperationId
      const existingReceipt = await SyncReceiptModel.findOne({
        clinicId: conflict.clinicId,
        operationId: resolutionOperationId,
      });
      if (existingReceipt) {
        const patient = await PatientModel.findOne({
          clinicId: conflict.clinicId,
          patientId: conflict.entityId,
        });
        res.status(200).json({
          success: true,
          data: {
            conflictId,
            status: 'resolved',
            entityId: conflict.entityId,
            resolvedRevision: existingReceipt.serverRevision || conflict.serverRevision,
            record: patient ? formatPatient(patient) : ({} as any),
          },
        });
        return;
      }

      const patient = await PatientModel.findOne({
        clinicId: conflict.clinicId,
        patientId: conflict.entityId,
      });
      if (!patient) {
        res.status(404).json({
          success: false,
          error: {
            code: 'PATIENT_NOT_FOUND',
            message: `Patient '${conflict.entityId}' was not found.`,
          },
        });
        return;
      }

      // Section 5.6: "Backend validates that conflict is open and expected revision still matches;
      // if the patient changed again, return STALE_RESOLUTION and require re-review."
      if (patient.revision !== expectedRevision) {
        res.status(409).json({
          success: false,
          error: {
            code: 'STALE_RESOLUTION',
            message: `Patient revision (${patient.revision}) does not match expected revision (${expectedRevision}). Re-review is required.`,
          },
        });
        return;
      }

      // Determine resolved value
      let resolvedValue: unknown;
      if (choice === 'keepServer') {
        resolvedValue = conflict.serverValue;
      } else if (choice === 'useProposed') {
        resolvedValue = conflict.proposedValue;
      } else if (choice === 'customValue') {
        resolvedValue = customValue;
      } else {
        res.status(400).json({
          success: false,
          error: {
            code: 'INVALID_RESOLUTION_CHOICE',
            message: `Choice '${choice}' is invalid. Use 'keepServer', 'useProposed', or 'customValue'.`,
          },
        });
        return;
      }

      const now = new Date();
      const newRevision = patient.revision + 1;
      (patient as any)[conflict.conflictingField] = resolvedValue;

      const fieldRevisions =
        patient.fieldRevisions instanceof Map
          ? Object.fromEntries(patient.fieldRevisions)
          : { ...((patient.fieldRevisions as Record<string, number>) || {}) };

      fieldRevisions[conflict.conflictingField] = newRevision;
      patient.fieldRevisions = fieldRevisions;
      patient.revision = newRevision;
      patient.updatedAt = now;
      await patient.save();

      // Mark conflict as resolved
      conflict.status = 'resolved';
      conflict.resolvedAt = now;
      conflict.resolvedBy = 'clinical-reviewer';
      conflict.resolvedValue = resolvedValue;
      await conflict.save();

      const formattedPatient = formatPatient(patient);

      // Append to ChangeLog
      const sequence = await getNextSequence(conflict.clinicId);
      await ChangeLogModel.create({
        changeId: `chg_${crypto.randomUUID()}`,
        sequence,
        clinicId: conflict.clinicId,
        entityType: 'patient',
        entityId: conflict.entityId,
        action: 'update',
        record: formattedPatient,
        revision: newRevision,
        committedAt: now,
      });

      // Record receipt
      await SyncReceiptModel.create({
        clinicId: conflict.clinicId,
        operationId: resolutionOperationId,
        deviceId: 'clinical-reviewer',
        entityType: 'patient',
        entityId: conflict.entityId,
        kind: 'PATIENT_UPDATE',
        payloadHash: JSON.stringify({ choice, resolvedValue }),
        status: 'applied',
        serverRevision: newRevision,
        resultRecord: formattedPatient,
        processedAt: now,
      });

      res.status(200).json({
        success: true,
        data: {
          conflictId,
          status: 'resolved',
          entityId: conflict.entityId,
          resolvedRevision: newRevision,
          record: formattedPatient,
        },
      });
    } catch (err: any) {
      console.error('Error resolving conflict:', err);
      res.status(500).json({
        success: false,
        error: {
          code: 'RESOLUTION_ERROR',
          message: err.message || 'Failed to apply conflict resolution.',
        },
      });
    }
  }
);

