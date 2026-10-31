import type { PatientDocument } from '../patients/patient.model.js';
import type { SyncOperation, Conflict } from '@syncbridge/shared';

export interface FieldMergeCheckResult {
  hasConflict: boolean;
  conflictDetails?: {
    conflictingField: string;
    serverValue: unknown;
    proposedValue: unknown;
    baseRevision: number;
    serverRevision: number;
  };
  safeFieldsToUpdate?: Record<string, unknown>;
  convergedNoOp?: boolean;
}

/**
 * Checks whether an incoming field mutation conflicts with server-authoritative state.
 * Implements the field-level revision inspection specified in BIOS PS05 Master Blueprint Section 5.1.
 */
export function evaluatePatientUpdateMerge(
  patient: PatientDocument,
  operation: SyncOperation
): FieldMergeCheckResult {
  const baseRevision = operation.baseRevision;
  const serverRevision = patient.revision;

  // CASE C: Delete-vs-Edit check
  // If the server record is already tombstoned/deleted, editing it while offline is a conflict.
  if (patient.deletedAt !== null) {
    return {
      hasConflict: true,
      conflictDetails: {
        conflictingField: 'deletedAt',
        serverValue: patient.deletedAt,
        proposedValue: operation.changes,
        baseRevision,
        serverRevision,
      },
    };
  }

  const fieldRevisions =
    patient.fieldRevisions instanceof Map
      ? Object.fromEntries(patient.fieldRevisions)
      : (patient.fieldRevisions as Record<string, number>) || {};

  const changes = operation.changes || {};
  const ignoredFields = new Set([
    'patientId',
    'clinicId',
    'createdAt',
    'updatedAt',
    'revision',
    'fieldRevisions',
    'deletedAt',
    'referenceCode',
    'syncStatus',
  ]);

  const safeFieldsToUpdate: Record<string, unknown> = {};
  let nonNoOpCount = 0;

  for (const [field, proposedVal] of Object.entries(changes)) {
    if (ignoredFields.has(field)) continue;

    const fieldRev = fieldRevisions[field] ?? 1;
    const canonicalVal = (patient as any)[field];

    // Case 1: Field has NOT changed on server after client's base snapshot
    if (fieldRev <= baseRevision) {
      if (!isEqualValue(canonicalVal, proposedVal)) {
        safeFieldsToUpdate[field] = proposedVal;
        nonNoOpCount++;
      }
      continue;
    }

    // Case 2: Field HAS changed on server after client's base snapshot (fieldRev > baseRevision)
    // Check for convergence (both set same value)
    if (isEqualValue(canonicalVal, proposedVal)) {
      // Convergent no-op: canonical already holds proposed value
      continue;
    }

    // Case 3: Field changed concurrently to DIFFERENT value -> Explicit CONFLICT! (CASE B)
    return {
      hasConflict: true,
      conflictDetails: {
        conflictingField: field,
        serverValue: canonicalVal,
        proposedValue: proposedVal,
        baseRevision,
        serverRevision,
      },
    };
  }

  return {
    hasConflict: false,
    safeFieldsToUpdate,
    convergedNoOp: nonNoOpCount === 0,
  };
}

/**
 * Checks equality between two values, handling primitives and simple arrays/dates.
 */
function isEqualValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a == null && b == null) return true;
  if (a == null || b == null) return false;

  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (a[i] !== b[i]) return false;
    }
    return true;
  }

  if (a instanceof Date && b instanceof Date) {
    return a.getTime() === b.getTime();
  }

  if (typeof a === 'object' && typeof b === 'object') {
    return JSON.stringify(a) === JSON.stringify(b);
  }

  return false;
}

