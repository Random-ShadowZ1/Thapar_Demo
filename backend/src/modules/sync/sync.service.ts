import crypto from 'node:crypto';
import { PatientModel } from '../patients/patient.model.js';
import { ObservationModel } from '../observations/observation.model.js';
import { SyncReceiptModel } from './receipt.model.js';
import { ChangeLogModel } from './changeLog.model.js';
import { ConflictModel } from '../conflicts/conflict.model.js';
import { getNextSequence, getCurrentSequence } from './sequence.model.js';
import { evaluatePatientUpdateMerge } from './merge.service.js';
import type {
  SyncOperation,
  PushOperationResultData,
  ChangeLogItem,
  PullChangesResponseData,
  BootstrapResponseData,
  Patient,
  Observation,
  Conflict,
} from '@syncbridge/shared';

export interface PushResult {
  success: boolean;
  statusCode: number;
  data?: PushOperationResultData;
  error?: {
    code: string;
    message: string;
  };
}

/**
 * Service orchestrating push mutations, idempotency receipts, and pull change-log feeds.
 */
export class SyncService {
  /**
   * Processes an incoming SyncOperation with full idempotency and conflict checks.
   */
  async processPushOperation(operation: SyncOperation): Promise<PushResult> {
    const { clinicId, operationId, kind } = operation;
    const payloadHash = JSON.stringify(operation.changes || {});

    // 1. Idempotency Check: Check if receipt already exists
    const existingReceipt = await SyncReceiptModel.findOne({ clinicId, operationId }).lean();
    if (existingReceipt) {
      // If same operationId with different payload -> 409 IDEMPOTENCY_KEY_REUSED
      if (existingReceipt.payloadHash !== payloadHash) {
        return {
          success: false,
          statusCode: 409,
          error: {
            code: 'IDEMPOTENCY_KEY_REUSED',
            message: `Operation ID '${operationId}' was previously executed with a different mutation payload.`,
          },
        };
      }

      // Exact same payload retry -> Return stored result as duplicate
      return {
        success: true,
        statusCode: 200,
        data: {
          operationId,
          status: 'duplicate',
          entityId: existingReceipt.entityId,
          serverRevision: existingReceipt.serverRevision,
          record: existingReceipt.resultRecord as any,
          message: 'Operation was already applied previously; returning stored receipt.',
        },
      };
    }

    try {
      // 2. Route by operation kind
      if (kind === 'PATIENT_CREATE') {
        return await this.handlePatientCreate(operation, payloadHash);
      } else if (kind === 'PATIENT_UPDATE') {
        return await this.handlePatientUpdate(operation, payloadHash);
      } else if (kind === 'PATIENT_DELETE') {
        return await this.handlePatientDelete(operation, payloadHash);
      } else if (kind === 'OBSERVATION_ADD' || kind === 'OBSERVATION_CREATE') {
        return await this.handleObservationAdd(operation, payloadHash);
      } else {
        return {
          success: false,
          statusCode: 400,
          error: {
            code: 'UNKNOWN_OPERATION_KIND',
            message: `Unsupported operation kind: ${kind}`,
          },
        };
      }
    } catch (err: any) {
      // If race condition caused duplicate receipt or entity insert
      if (err.code === 11000) {
        for (let attempt = 0; attempt < 15; attempt++) {
          const raceReceipt = await SyncReceiptModel.findOne({ clinicId, operationId }).lean();
          if (raceReceipt) {
            return {
              success: true,
              statusCode: 200,
              data: {
                operationId,
                status: 'duplicate',
                entityId: raceReceipt.entityId,
                serverRevision: raceReceipt.serverRevision,
                record: raceReceipt.resultRecord as any,
                message: 'Concurrent duplicate detected and resolved via receipt.',
              },
            };
          }
          await new Promise((resolve) => setTimeout(resolve, 50));
        }
      }
      throw err;
    }
  }

  /**
   * Handles PATIENT_CREATE
   */
  private async handlePatientCreate(
    operation: SyncOperation,
    payloadHash: string
  ): Promise<PushResult> {
    const { clinicId, operationId, deviceId, entityId } = operation;
    const changes = operation.changes as any;

    // Check if patient already exists
    const existingPatient = await PatientModel.findOne({ clinicId, patientId: entityId });
    if (existingPatient) {
      for (let attempt = 0; attempt < 15; attempt++) {
        const existingReceipt = await SyncReceiptModel.findOne({ clinicId, operationId }).lean();
        if (existingReceipt) {
          return {
            success: true,
            statusCode: 200,
            data: {
              operationId,
              status: 'duplicate',
              entityId: existingReceipt.entityId,
              serverRevision: existingReceipt.serverRevision,
              record: existingReceipt.resultRecord as any,
              message: 'Operation was already applied previously; returning stored receipt.',
            },
          };
        }
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      return {
        success: false,
        statusCode: 409,
        error: {
          code: 'PATIENT_ALREADY_EXISTS',
          message: `A patient with ID '${entityId}' already exists in clinic '${clinicId}'.`,
        },
      };
    }

    const now = new Date();
    const initialRevision = 1;
    const initialFieldRevisions: Record<string, number> = {
      fullName: 1,
      dateOfBirth: 1,
      phone: 1,
      village: 1,
      riskTag: 1,
      assignedWorkerId: 1,
      address: 1,
      bloodGroup: 1,
      medicalNotes: 1,
    };

    const newPatient = new PatientModel({
      patientId: entityId,
      clinicId,
      referenceCode: changes.referenceCode || `CL-${entityId}`,
      fullName: changes.fullName,
      dateOfBirth: changes.dateOfBirth,
      gender: changes.gender || 'undisclosed',
      phone: changes.phone,
      address: changes.address || '',
      village: changes.village,
      bloodGroup: changes.bloodGroup || '',
      allergies: changes.allergies || [],
      medicalNotes: changes.medicalNotes || '',
      riskTag: changes.riskTag || 'routine',
      assignedWorkerId: changes.assignedWorkerId || deviceId,
      revision: initialRevision,
      fieldRevisions: initialFieldRevisions,
      deletedAt: null,
      createdAt: now,
      updatedAt: now,
    });

    await newPatient.save();
    const formattedPatient = formatPatient(newPatient);

    // Commit change-log entry
    const sequence = await getNextSequence(clinicId);
    await ChangeLogModel.create({
      changeId: `chg_${crypto.randomUUID()}`,
      sequence,
      clinicId,
      entityType: 'patient',
      entityId,
      action: 'create',
      record: formattedPatient,
      revision: initialRevision,
      committedAt: now,
    });

    // Record receipt
    await SyncReceiptModel.create({
      clinicId,
      operationId,
      deviceId,
      entityType: 'patient',
      entityId,
      kind: 'PATIENT_CREATE',
      payloadHash,
      hlc: operation.hlc,
      status: 'applied',
      serverRevision: initialRevision,
      resultRecord: formattedPatient,
      processedAt: now,
    });

    return {
      success: true,
      statusCode: 200,
      data: {
        operationId,
        status: 'applied',
        entityId,
        serverRevision: initialRevision,
        record: formattedPatient,
      },
    };
  }

  /**
   * Handles PATIENT_UPDATE
   */
  private async handlePatientUpdate(
    operation: SyncOperation,
    payloadHash: string
  ): Promise<PushResult> {
    const { clinicId, operationId, deviceId, entityId } = operation;

    const patient = await PatientModel.findOne({ clinicId, patientId: entityId });
    if (!patient) {
      return {
        success: false,
        statusCode: 404,
        error: {
          code: 'PATIENT_NOT_FOUND',
          message: `Patient with ID '${entityId}' was not found.`,
        },
      };
    }

    // Evaluate merge and conflicts
    const mergeResult = evaluatePatientUpdateMerge(patient, operation);

    if (mergeResult.hasConflict && mergeResult.conflictDetails) {
      const conflictId = `cnf_${crypto.randomUUID()}`;
      const now = new Date();

      const conflict = await ConflictModel.create({
        conflictId,
        clinicId,
        entityType: 'patient',
        entityId,
        operationId,
        deviceId,
        conflictingField: mergeResult.conflictDetails.conflictingField,
        baseRevision: mergeResult.conflictDetails.baseRevision,
        serverRevision: mergeResult.conflictDetails.serverRevision,
        serverValue: mergeResult.conflictDetails.serverValue,
        proposedValue: mergeResult.conflictDetails.proposedValue,
        status: 'open',
        createdAt: now,
      });

      // Record receipt with status: conflict
      await SyncReceiptModel.create({
        clinicId,
        operationId,
        deviceId,
        entityType: 'patient',
        entityId,
        kind: 'PATIENT_UPDATE',
        payloadHash,
        hlc: operation.hlc,
        status: 'conflict',
        conflictId,
        serverRevision: patient.revision,
        processedAt: now,
      });

      return {
        success: true,
        statusCode: 200,
        data: {
          operationId,
          status: 'conflict',
          entityId,
          serverRevision: patient.revision,
          conflict: formatConflict(conflict),
          message: `Conflict detected on field '${mergeResult.conflictDetails.conflictingField}'. Mutation held for review.`,
        },
      };
    }

    // Safe merge or convergent no-op
    const now = new Date();
    let finalRevision = patient.revision;

    if (!mergeResult.convergedNoOp && mergeResult.safeFieldsToUpdate) {
      finalRevision = patient.revision + 1;
      patient.revision = finalRevision;

      const currentFieldRevisions =
        patient.fieldRevisions instanceof Map
          ? Object.fromEntries(patient.fieldRevisions)
          : { ...((patient.fieldRevisions as Record<string, number>) || {}) };

      for (const [key, val] of Object.entries(mergeResult.safeFieldsToUpdate)) {
        (patient as any)[key] = val;
        currentFieldRevisions[key] = finalRevision;
      }

      patient.fieldRevisions = currentFieldRevisions;
      patient.updatedAt = now;
      await patient.save();

      // Commit to change-log
      const sequence = await getNextSequence(clinicId);
      const formattedPatient = formatPatient(patient);

      await ChangeLogModel.create({
        changeId: `chg_${crypto.randomUUID()}`,
        sequence,
        clinicId,
        entityType: 'patient',
        entityId,
        action: 'update',
        record: formattedPatient,
        revision: finalRevision,
        committedAt: now,
      });
    }

    const formattedPatient = formatPatient(patient);

    // Record receipt
    await SyncReceiptModel.create({
      clinicId,
      operationId,
      deviceId,
      entityType: 'patient',
      entityId,
      kind: 'PATIENT_UPDATE',
      payloadHash,
      hlc: operation.hlc,
      status: 'applied',
      serverRevision: finalRevision,
      resultRecord: formattedPatient,
      processedAt: now,
    });

    return {
      success: true,
      statusCode: 200,
      data: {
        operationId,
        status: 'applied',
        entityId,
        serverRevision: finalRevision,
        record: formattedPatient,
      },
    };
  }

  /**
   * Handles PATIENT_DELETE
   */
  private async handlePatientDelete(
    operation: SyncOperation,
    payloadHash: string
  ): Promise<PushResult> {
    const { clinicId, operationId, deviceId, entityId, baseRevision } = operation;

    const patient = await PatientModel.findOne({ clinicId, patientId: entityId });
    if (!patient) {
      return {
        success: false,
        statusCode: 404,
        error: {
          code: 'PATIENT_NOT_FOUND',
          message: `Patient with ID '${entityId}' was not found.`,
        },
      };
    }

    // If already soft-deleted: no-op
    if (patient.deletedAt !== null) {
      const formattedPatient = formatPatient(patient);
      await SyncReceiptModel.create({
        clinicId,
        operationId,
        deviceId,
        entityType: 'patient',
        entityId,
        kind: 'PATIENT_DELETE',
        payloadHash,
        hlc: operation.hlc,
        status: 'applied',
        serverRevision: patient.revision,
        resultRecord: formattedPatient,
        processedAt: new Date(),
      });

      return {
        success: true,
        statusCode: 200,
        data: {
          operationId,
          status: 'applied',
          entityId,
          serverRevision: patient.revision,
          record: formattedPatient,
        },
      };
    }

    // CASE C (Delete-vs-Edit): If server revision changed after baseRevision, edits occurred!
    if (patient.revision > baseRevision) {
      const conflictId = `cnf_${crypto.randomUUID()}`;
      const now = new Date();

      const conflict = await ConflictModel.create({
        conflictId,
        clinicId,
        entityType: 'patient',
        entityId,
        operationId,
        deviceId,
        conflictingField: 'deletedAt',
        baseRevision,
        serverRevision: patient.revision,
        serverValue: `active_revision_${patient.revision}`,
        proposedValue: 'deleted',
        status: 'open',
        createdAt: now,
      });

      await SyncReceiptModel.create({
        clinicId,
        operationId,
        deviceId,
        entityType: 'patient',
        entityId,
        kind: 'PATIENT_DELETE',
        payloadHash,
        hlc: operation.hlc,
        status: 'conflict',
        conflictId,
        serverRevision: patient.revision,
        processedAt: now,
      });

      return {
        success: true,
        statusCode: 200,
        data: {
          operationId,
          status: 'conflict',
          entityId,
          serverRevision: patient.revision,
          conflict: formatConflict(conflict),
          message: 'Patient was modified concurrently on server after client marked for deletion.',
        },
      };
    }

    // Safe delete
    const now = new Date();
    const newRevision = patient.revision + 1;
    patient.deletedAt = now.toISOString();
    patient.revision = newRevision;
    patient.updatedAt = now;
    await patient.save();

    const formattedPatient = formatPatient(patient);

    const sequence = await getNextSequence(clinicId);
    await ChangeLogModel.create({
      changeId: `chg_${crypto.randomUUID()}`,
      sequence,
      clinicId,
      entityType: 'patient',
      entityId,
      action: 'delete',
      record: formattedPatient,
      revision: newRevision,
      committedAt: now,
    });

    await SyncReceiptModel.create({
      clinicId,
      operationId,
      deviceId,
      entityType: 'patient',
      entityId,
      kind: 'PATIENT_DELETE',
      payloadHash,
      hlc: operation.hlc,
      status: 'applied',
      serverRevision: newRevision,
      resultRecord: formattedPatient,
      processedAt: now,
    });

    return {
      success: true,
      statusCode: 200,
      data: {
        operationId,
        status: 'applied',
        entityId,
        serverRevision: newRevision,
        record: formattedPatient,
      },
    };
  }

  /**
   * Handles OBSERVATION_ADD
   */
  private async handleObservationAdd(
    operation: SyncOperation,
    payloadHash: string
  ): Promise<PushResult> {
    const { clinicId, operationId, deviceId, entityId } = operation;
    const changes = operation.changes as any;

    const existingObs = await ObservationModel.findOne({ clinicId, observationId: entityId });
    if (existingObs) {
      const formattedObs = formatObservation(existingObs);
      await SyncReceiptModel.create({
        clinicId,
        operationId,
        deviceId,
        entityType: 'observation',
        entityId,
        kind: 'OBSERVATION_ADD',
        payloadHash,
        hlc: operation.hlc,
        status: 'applied',
        resultRecord: formattedObs,
        processedAt: new Date(),
      });

      return {
        success: true,
        statusCode: 200,
        data: {
          operationId,
          status: 'applied',
          entityId,
          record: formattedObs,
        },
      };
    }

    const now = new Date();
    const newObs = new ObservationModel({
      observationId: entityId,
      patientId: changes.patientId,
      clinicId,
      observationType: changes.observationType,
      value: changes.value,
      unit: changes.unit,
      notes: changes.notes,
      observedAt: changes.observedAt || now.toISOString(),
      createdBy: changes.createdBy || deviceId,
      createdAt: now,
    });

    await newObs.save();
    const formattedObs = formatObservation(newObs);

    const sequence = await getNextSequence(clinicId);
    await ChangeLogModel.create({
      changeId: `chg_${crypto.randomUUID()}`,
      sequence,
      clinicId,
      entityType: 'observation',
      entityId,
      action: 'create',
      record: formattedObs,
      revision: 1,
      committedAt: now,
    });

    await SyncReceiptModel.create({
      clinicId,
      operationId,
      deviceId,
      entityType: 'observation',
      entityId,
      kind: 'OBSERVATION_ADD',
      payloadHash,
      hlc: operation.hlc,
      status: 'applied',
      resultRecord: formattedObs,
      processedAt: now,
    });

    return {
      success: true,
      statusCode: 200,
      data: {
        operationId,
        status: 'applied',
        entityId,
        record: formattedObs,
      },
    };
  }

  /**
   * Pulls delta changes strictly newer than the given cursor.
   */
  async pullChanges(
    clinicId: string,
    cursorStr?: string,
    limit: number = 25
  ): Promise<PullChangesResponseData> {
    const cursor = cursorStr ? parseInt(cursorStr, 10) : 0;
    const safeCursor = Number.isNaN(cursor) ? 0 : cursor;
    const safeLimit = Math.min(Math.max(1, limit), 100);

    const logEntries = await ChangeLogModel.find({
      clinicId,
      sequence: { $gt: safeCursor },
    })
      .sort({ sequence: 1 })
      .limit(safeLimit + 1)
      .lean();

    const hasMore = logEntries.length > safeLimit;
    const sliced = hasMore ? logEntries.slice(0, safeLimit) : logEntries;

    const changes: ChangeLogItem[] = sliced.map((entry) => ({
      changeId: entry.changeId,
      entityType: entry.entityType,
      entityId: entry.entityId,
      action: entry.action,
      record: entry.record as any,
      revision: entry.revision,
      committedAt: new Date(entry.committedAt).toISOString(),
    }));

    const nextCursor =
      sliced.length > 0
        ? String(sliced[sliced.length - 1].sequence)
        : String(safeCursor);

    return {
      changes,
      nextCursor,
      hasMore,
    };
  }

  /**
   * Generates a conservative bootstrap watermark before scanning records; later writes replay on delta pull.
   */
  async getBootstrapData(clinicId: string): Promise<BootstrapResponseData> {
    const currentSeq = await getCurrentSequence(clinicId);
    const patients = await PatientModel.find({ clinicId }).lean();
    const observations = await ObservationModel.find({ clinicId }).lean();
    const conflicts = await ConflictModel.find({ clinicId }).lean();

    const formattedPatients = patients.map(formatPatient);
    const formattedObservations = observations.map(formatObservation);

    return {
      clinicId,
      serverTime: new Date().toISOString(),
      watermarkCursor: String(currentSeq),
      patients: formattedPatients,
      observations: formattedObservations,
      conflicts: conflicts.map(formatConflict),
    };
  }
}

export function formatPatient(p: any): Patient {
  return {
    patientId: p.patientId,
    clinicId: p.clinicId,
    referenceCode: p.referenceCode,
    fullName: p.fullName,
    dateOfBirth: p.dateOfBirth,
    gender: p.gender,
    phone: p.phone,
    address: p.address,
    village: p.village,
    bloodGroup: p.bloodGroup,
    allergies: p.allergies || [],
    medicalNotes: p.medicalNotes,
    riskTag: p.riskTag,
    assignedWorkerId: p.assignedWorkerId,
    revision: p.revision,
    fieldRevisions:
      p.fieldRevisions instanceof Map
        ? Object.fromEntries(p.fieldRevisions)
        : (p.fieldRevisions as Record<string, number>) || {},
    deletedAt: p.deletedAt || null,
    createdAt: new Date(p.createdAt).toISOString(),
    updatedAt: new Date(p.updatedAt).toISOString(),
  };
}

export function formatObservation(o: any): Observation {
  return {
    observationId: o.observationId,
    patientId: o.patientId,
    clinicId: o.clinicId,
    observationType: o.observationType,
    value: o.value,
    unit: o.unit,
    notes: o.notes,
    observedAt: o.observedAt,
    createdBy: o.createdBy,
    createdAt: new Date(o.createdAt).toISOString(),
  };
}

export function formatConflict(c: any): Conflict {
  return {
    conflictId: c.conflictId,
    clinicId: c.clinicId,
    entityType: c.entityType,
    entityId: c.entityId,
    operationId: c.operationId,
    deviceId: c.deviceId,
    conflictingField: c.conflictingField,
    baseRevision: c.baseRevision,
    serverRevision: c.serverRevision,
    serverValue: c.serverValue,
    proposedValue: c.proposedValue,
    status: c.status,
    resolvedAt: c.resolvedAt ? new Date(c.resolvedAt).toISOString() : null,
    resolvedBy: c.resolvedBy || null,
    resolvedValue: c.resolvedValue ?? null,
    createdAt: new Date(c.createdAt).toISOString(),
  };
}

