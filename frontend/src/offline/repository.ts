/**
 * Local Data Repository & Atomic Transaction Manager
 * 
 * BIOS PS05 Phase 2 Specification:
 * - Direct table manipulation by UI components is prohibited.
 * - Every mutation creates a persistent SyncOperation with an immutable operationId.
 * - Patient state and Outbox operation are committed atomically in a single Dexie transaction.
 * - Soft-delete (tombstone) is enforced for synchronization safety.
 * - Authoritative server revisions are never artificially incremented locally.
 */

import { tickClock } from './hlcClock.js';
import { db } from './db.js';
import { getDeviceId } from './deviceId.js';
import { syncEngine } from './syncEngine.js';
import type { LocalPatient, LocalObservation, PendingOperation, LocalConflict, SyncEventRecord } from './types.js';
import {
  type ConflictResolutionChoice,
  type ResolveConflictRequest,
  type ResolveConflictResponseData,
  HybridLogicalClock,
} from '@syncbridge/shared';
import { telemetryService } from '../features/metrics/telemetry.service.js';

let localHlc: HybridLogicalClock | null = null;
export function getLocalHlc(): HybridLogicalClock {
  if (!localHlc) {
    localHlc = new HybridLogicalClock(getDeviceId());
  }
  return localHlc;
}

export interface CreatePatientInput {
  clinicId?: string;
  referenceCode?: string;
  fullName: string;
  dateOfBirth: string;
  gender?: 'male' | 'female' | 'other' | 'undisclosed';
  phone: string;
  address?: string;
  village: string;
  bloodGroup?: string;
  allergies?: string[];
  medicalNotes?: string;
  riskTag?: 'routine' | 'follow_up' | 'urgent';
  assignedWorkerId?: string;
}

export interface UpdatePatientInput {
  fullName?: string;
  phone?: string;
  village?: string;
  address?: string;
  medicalNotes?: string;
  riskTag?: 'routine' | 'follow_up' | 'urgent';
  allergies?: string[];
  bloodGroup?: string;
  dateOfBirth?: string;
  gender?: 'male' | 'female' | 'other' | 'undisclosed';
}

export interface AddObservationInput {
  patientId: string;
  clinicId?: string;
  observationType: LocalObservation['observationType'];
  value: number | string;
  unit?: string;
  notes?: string;
  observedAt?: string;
}

// ==============================================================================
// 1. Patient Queries
// ==============================================================================

/**
 * Retrieves all patients from local IndexedDB.
 * Defaults to filtering out soft-deleted (tombstoned) records.
 */
export async function getAllPatients(options?: { includeDeleted?: boolean }): Promise<LocalPatient[]> {
  const all = await db.patients.toArray();
  if (options?.includeDeleted) {
    return all;
  }
  return all.filter((p) => p.deletedAt === null);
}

/**
 * Retrieves a single patient by ID from local IndexedDB.
 */
export async function getPatientById(patientId: string): Promise<LocalPatient | undefined> {
  return await db.patients.get(patientId);
}

// ==============================================================================
// 2. Atomic Patient Mutations
// ==============================================================================

/**
 * Local-First Patient Creation
 * Atomically commits the patient record and PATIENT_CREATE outbox operation.
 */
export async function createPatient(input: CreatePatientInput): Promise<string> {
  const patientId = crypto.randomUUID();
  const operationId = crypto.randomUUID();
  const deviceId = getDeviceId();
  const now = new Date().toISOString();
  const clinicId = input.clinicId || 'demo-clinic';

  const newPatient: LocalPatient = {
    patientId,
    clinicId,
    referenceCode: input.referenceCode || `CL-${patientId}`,
    fullName: input.fullName.trim(),
    dateOfBirth: input.dateOfBirth,
    gender: input.gender || 'undisclosed',
    phone: input.phone.trim(),
    address: input.address?.trim() || '',
    village: input.village.trim(),
    bloodGroup: input.bloodGroup?.trim() || '',
    allergies: input.allergies || [],
    medicalNotes: input.medicalNotes?.trim() || '',
    riskTag: input.riskTag || 'routine',
    assignedWorkerId: input.assignedWorkerId || 'worker-A',
    revision: 0,
    fieldRevisions: {},
    deletedAt: null,
    syncStatus: 'pending',
    createdAt: now,
    updatedAt: now,
  };

  const operation: PendingOperation = {
    operationId,
    deviceId,
    clinicId,
    entityId: patientId,
    entityType: 'patient',
    kind: 'PATIENT_CREATE',
    baseRevision: 0,
    changes: { ...newPatient },
    createdAtClient: now,
    createdAt: now,
    status: 'pending',
    attemptCount: 0,
    lastError: null,
    hlc: await tickClock(),
  };

  // Atomic transaction across patients and pendingOperations
  await db.transaction('rw', db.patients, db.pendingOperations, db.operationLedger, async () => {
    await db.patients.put(newPatient);
    await db.pendingOperations.put(operation);
    await db.operationLedger.put({ operationId, acknowledged: false, createdAt: now });
  });

  return patientId;
}

/**
 * Local-First Patient Update
 * Atomically commits field modifications and PATIENT_UPDATE outbox operation with baseRevision.
 */
export async function updatePatient(
  patientId: string,
  changes: UpdatePatientInput,
  options?: { baseRevision: number }
): Promise<void> {
  const existing = await db.patients.get(patientId);
  if (!existing) {
    throw new Error(`Patient with ID "${patientId}" was not found in local IndexedDB.`);
  }

  if (existing.deletedAt !== null) {
    throw new Error(`Cannot update patient "${patientId}" because it has been deleted locally.`);
  }

  const operationId = crypto.randomUUID();
  const deviceId = getDeviceId();
  const now = new Date().toISOString();

  // Strip empty/undefined keys from changes payload
  const cleanChanges: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(changes)) {
    if (value !== undefined && JSON.stringify(value) !== JSON.stringify(existing[key as keyof LocalPatient])) {
      cleanChanges[key] = value;
    }
  }

  if (Object.keys(cleanChanges).length === 0) return;

  const updatedPatient: LocalPatient = {
    ...existing,
    ...cleanChanges,
    syncStatus: 'pending',
    updatedAt: now,
    // Note: Do not increment authoritative revision locally
  };

  const operation: PendingOperation = {
    operationId,
    deviceId,
    clinicId: existing.clinicId,
    entityId: patientId,
    entityType: 'patient',
    kind: 'PATIENT_UPDATE',
    baseRevision: options?.baseRevision ?? existing.revision,
    changes: cleanChanges,
    createdAtClient: now,
    createdAt: now,
    status: 'pending',
    attemptCount: 0,
    lastError: null,
    hlc: await tickClock(),
  };

  await db.transaction('rw', db.patients, db.pendingOperations, db.operationLedger, async () => {
    await db.patients.put(updatedPatient);
    await db.pendingOperations.put(operation);
    await db.operationLedger.put({ operationId, acknowledged: false, createdAt: now });
  });
}

/**
 * Local-First Soft Deletion (Tombstone)
 * Atomically marks deletedAt and records PATIENT_DELETE in the outbox.
 */
export async function deletePatient(patientId: string): Promise<void> {
  const existing = await db.patients.get(patientId);
  if (!existing) {
    throw new Error(`Patient with ID "${patientId}" was not found in local IndexedDB.`);
  }

  if (existing.deletedAt !== null) {
    // Already deleted
    return;
  }

  const operationId = crypto.randomUUID();
  const deviceId = getDeviceId();
  const now = new Date().toISOString();

  const softDeletedPatient: LocalPatient = {
    ...existing,
    deletedAt: now,
    syncStatus: 'pending',
    updatedAt: now,
  };

  const operation: PendingOperation = {
    operationId,
    deviceId,
    clinicId: existing.clinicId,
    entityId: patientId,
    entityType: 'patient',
    kind: 'PATIENT_DELETE',
    baseRevision: existing.revision,
    changes: { deletedAt: now },
    createdAtClient: now,
    createdAt: now,
    status: 'pending',
    attemptCount: 0,
    lastError: null,
    hlc: await tickClock(),
  };

  await db.transaction('rw', db.patients, db.pendingOperations, db.operationLedger, async () => {
    await db.patients.put(softDeletedPatient);
    await db.pendingOperations.put(operation);
    await db.operationLedger.put({ operationId, acknowledged: false, createdAt: now });
  });
}

// ==============================================================================
// 3. Observations
// ==============================================================================

/**
 * Retrieves all observations associated with a specific patient.
 */
export async function getPatientObservations(patientId: string): Promise<LocalObservation[]> {
  return await db.observations.where('patientId').equals(patientId).reverse().sortBy('observedAt');
}

/**
 * Local-First Observation Capture
 * Atomically commits the observation and OBSERVATION_ADD outbox operation.
 */
export async function addObservation(input: AddObservationInput): Promise<string> {
  const observationId = crypto.randomUUID();
  const operationId = crypto.randomUUID();
  const deviceId = getDeviceId();
  const now = new Date().toISOString();
  const clinicId = input.clinicId || 'demo-clinic';

  const newObs: LocalObservation = {
    observationId,
    patientId: input.patientId,
    clinicId,
    observationType: input.observationType,
    value: input.value,
    unit: input.unit || '',
    notes: input.notes?.trim() || '',
    observedAt: input.observedAt || now,
    createdBy: deviceId,
    createdAt: now,
    syncStatus: 'pending',
  };

  const operation: PendingOperation = {
    operationId,
    deviceId,
    clinicId,
    entityId: observationId,
    entityType: 'observation',
    kind: 'OBSERVATION_ADD',
    baseRevision: 0,
    changes: { ...newObs },
    createdAtClient: now,
    createdAt: now,
    status: 'pending',
    attemptCount: 0,
    lastError: null,
    hlc: await tickClock(),
  };

  await db.transaction('rw', db.observations, db.pendingOperations, db.operationLedger, async () => {
    await db.observations.put(newObs);
    await db.pendingOperations.put(operation);
    await db.operationLedger.put({ operationId, acknowledged: false, createdAt: now });
  });

  return observationId;
}

// Backward compatibility alias for createPatientLocally etc.
export const createPatientLocally = createPatient;
export const updatePatientLocally = updatePatient;
export const recordObservationLocally = addObservation;

// ==============================================================================
// 4. Operation Queue Queries & Synchronization
// ==============================================================================

/**
 * Retrieves all outbox operations currently pending synchronization.
 */
export async function getPendingOperations(): Promise<PendingOperation[]> {
  return await db.pendingOperations.where('status').equals('pending').sortBy('createdAtClient');
}

/**
 * Retrieves the timestamp of the last local mutation committed to IndexedDB.
 */
export async function getLastLocalModification(): Promise<string | null> {
  const latestOp = await db.pendingOperations.orderBy('createdAtClient').last();
  return latestOp ? latestOp.createdAtClient : null;
}

/**
 * Triggers a manual synchronization cycle via SyncEngine.
 */
export async function triggerSyncNow(): Promise<{ success: boolean; pushed: number; pulled: number; error?: string }> {
  return await syncEngine.triggerSync();
}

/**
 * Retrieves all recorded conflicts from IndexedDB.
 */
export async function getAllConflicts(): Promise<LocalConflict[]> {
  return await db.conflicts.toArray();
}

/** Refresh server review decisions and retire the old browser-only demo card. */
export async function refreshConflicts(): Promise<void> {
  const clinicId = String((await db.syncMetadata.get('clinicId'))?.value || 'demo-clinic');
  const response = await fetch(`/api/v1/conflicts?clinicId=${encodeURIComponent(clinicId)}`);
  if (!response.ok) throw new Error('Unable to refresh conflicts. Local records are preserved.');
  const body = await response.json();
  if (!body.success || !Array.isArray(body.data?.conflicts)) {
    throw new Error('Invalid conflict response. Local records are preserved.');
  }
  const conflicts: LocalConflict[] = body.data.conflicts;
  if (conflicts.some(conflict => conflict.clinicId !== clinicId)) {
    throw new Error('Conflict clinic mismatch. Local records are preserved.');
  }
  await db.transaction('rw', db.conflicts, async () => {
    await db.conflicts.bulkPut(conflicts);
    // This specific legacy fixture never represented a submitted sync operation.
    // Preserve all other local records, including offline review history.
    const legacy = await db.conflicts.get('cnf-demo-103');
    if (legacy?.clinicId === clinicId && !conflicts.some(conflict => conflict.conflictId === legacy.conflictId)) {
      await db.conflicts.delete(legacy.conflictId);
    }
  });
}

/**
 * Resolves an open conflict with a clinical decision.
 */
export async function resolveConflict(
  conflictId: string,
  choice: ConflictResolutionChoice,
  customValue?: unknown
): Promise<{ success: boolean; error?: string }> {
  const conflict = await db.conflicts.get(conflictId);
  if (!conflict) {
    return { success: false, error: 'Conflict not found in local database.' };
  }

  const patient = await db.patients.get(conflict.entityId);
  const expectedRevision = patient ? patient.revision : conflict.serverRevision;
  const resolutionOperationId = `op_res_${crypto.randomUUID()}`;

  const payload: ResolveConflictRequest = {
    resolutionOperationId,
    choice,
    expectedRevision,
    customValue,
  };

  try {
    const res = await fetch(`/api/v1/conflicts/${conflictId}/resolve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      const err = await res.json();
      return { success: false, error: err.error?.message || 'Conflict resolution failed.' };
    }

    const body: { success: boolean; data: ResolveConflictResponseData } = await res.json();

    // Mark conflict resolved locally
    await db.conflicts.update(conflictId, {
      status: 'resolved',
      resolvedAt: new Date().toISOString(),
      resolvedBy: 'clinical-reviewer',
      resolvedValue: body.data.record ? (body.data.record as any)[conflict.conflictingField] : customValue,
    });

    await telemetryService.recordEvent({
      eventId: `tel_res_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      deviceId: getDeviceId(),
      operationId: resolutionOperationId,
      eventType: 'CONFLICT_RESOLVED',
      status: 'success',
      details: { conflictId, choice, conflictingField: conflict.conflictingField },
    });

    // Trigger sync to pull updated canonical state
    await syncEngine.triggerSync();
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message || 'Network error during conflict resolution.' };
  }
}

/**
 * Retrieves recent synchronization events for the audit log in Sync Lab.
 */
export async function getSyncEvents(limit = 50): Promise<SyncEventRecord[]> {
  return await db.syncEvents.orderBy('id').reverse().limit(limit).toArray();
}

