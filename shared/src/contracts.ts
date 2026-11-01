/**
 * SyncBridge / HealthSync - Shared API & Data Contracts
 * Problem Statement 05: Offline-First Sync for Last-Mile Health and Education
 * 
 * These contracts serve as the canonical type definitions across backend and frontend.
 */

// ==========================================
// 1. Domain Entities
// ==========================================

export type RiskTag = 'routine' | 'follow_up' | 'urgent';

export interface FieldRevisions {
  [fieldName: string]: number;
}

export interface Patient {
  patientId: string; // Client-generated stable UUID
  clinicId: string;
  referenceCode: string; // Human-facing synthetic ID (e.g., CL-0101)
  fullName: string;
  dateOfBirth: string; // YYYY-MM-DD
  gender?: 'male' | 'female' | 'other' | 'undisclosed';
  phone: string;
  address?: string;
  village: string;
  bloodGroup?: string;
  allergies?: string[];
  medicalNotes?: string;
  riskTag: RiskTag;
  assignedWorkerId: string;
  revision: number;
  fieldRevisions: FieldRevisions;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export type ObservationType =
  | 'temperature'
  | 'blood_pressure'
  | 'pulse'
  | 'respiratory_rate'
  | 'blood_glucose'
  | 'visit_note'
  | 'vaccination_event';

export interface Observation {
  observationId: string; // Client-generated stable UUID
  patientId: string;
  clinicId: string;
  observationType: ObservationType;
  value: number | string;
  unit?: string;
  notes?: string;
  observedAt: string; // ISO 8601 string
  createdBy: string; // Device ID or Worker ID
  createdAt: string; // Server recorded timestamp
}

// ==========================================
// 2. Synchronization Primitives
// ==========================================

export type SyncOperationKind =
  | 'PATIENT_CREATE'
  | 'PATIENT_UPDATE'
  | 'PATIENT_DELETE'
  | 'OBSERVATION_CREATE'
  | 'OBSERVATION_ADD';

export type SyncEntityType = 'patient' | 'observation';

export type SyncOperationStatus =
  | 'pending'
  | 'sending'
  | 'applied'
  | 'duplicate'
  | 'conflict'
  | 'rejected';

import type { HLCTimestamp } from './hlc.js';

export interface SyncOperation<TChanges = Record<string, unknown>> {
  operationId: string; // Stable UUID generated once on user intent
  deviceId: string;
  clinicId: string;
  entityId: string;
  entityType: SyncEntityType;
  kind: SyncOperationKind;
  baseRevision: number;
  changes: TChanges;
  createdAtClient: string;
  createdAt?: string; // Ergonomic alias for createdAtClient
  status?: SyncOperationStatus;
  attemptCount?: number;
  lastError?: string | null;
  hlc?: HLCTimestamp;
}

export type SyncStatusState = 'synced' | 'pending' | 'conflict' | 'error' | 'offline';

export interface SyncStatus {
  state: SyncStatusState;
  pendingCount: number;
  conflictCount: number;
  lastSyncedAt: string | null;
  isOnline: boolean;
}

// ==========================================
// 3. Conflict Definitions
// ==========================================

export type ConflictResolutionChoice = 'keepServer' | 'useProposed' | 'customValue';
export type ConflictStatus = 'open' | 'resolved';

export interface Conflict {
  conflictId: string;
  clinicId: string;
  entityType: SyncEntityType;
  entityId: string;
  operationId: string;
  deviceId: string;
  conflictingField: string;
  baseRevision: number;
  serverRevision: number;
  serverValue: unknown;
  proposedValue: unknown;
  status: ConflictStatus;
  resolvedAt?: string | null;
  resolvedBy?: string | null;
  resolvedValue?: unknown;
  createdAt: string;
}

// ==========================================
// 4. API Standard Responses
// ==========================================

export interface APIErrorDetail {
  code: string;
  message: string;
  fields?: Record<string, string>;
}

export interface APISuccessResponse<T> {
  success: true;
  data: T;
  meta?: {
    timestamp: string;
    [key: string]: unknown;
  };
}

export interface APIErrorResponse {
  success: false;
  error: APIErrorDetail;
}

export type APIResponse<T> = APISuccessResponse<T> | APIErrorResponse;

// ==========================================
// 5. Sync Protocol DTOs
// ==========================================

export interface BootstrapResponseData {
  conflicts?: Conflict[];
  serverHlc?: import('./hlc.js').HLCTimestamp;
  clinicId: string;
  serverTime: string;
  watermarkCursor: string;
  patients: Patient[];
  observations: Observation[];
}

export interface PushOperationRequest {
  operation: SyncOperation;
}

export interface PushOperationResultData {
  serverHlc?: import('./hlc.js').HLCTimestamp;
  operationId: string;
  status: 'applied' | 'duplicate' | 'conflict' | 'rejected';
  entityId: string;
  serverRevision?: number;
  record?: Patient | Observation;
  conflict?: Conflict;
  message?: string;
}

export interface PullChangesRequestQuery {
  cursor?: string;
  limit?: number;
  clinicId?: string;
}

export interface ChangeLogItem {
  changeId: string;
  entityType: SyncEntityType;
  entityId: string;
  action: 'create' | 'update' | 'delete';
  record: Patient | Observation;
  revision: number;
  committedAt: string;
}

export interface PullChangesResponseData {
  serverHlc?: import('./hlc.js').HLCTimestamp;
  changes: ChangeLogItem[];
  nextCursor: string;
  hasMore: boolean;
}

export interface ResolveConflictRequest {
  resolutionOperationId: string;
  choice: ConflictResolutionChoice;
  expectedRevision: number;
  customValue?: unknown;
}

export interface ResolveConflictResponseData {
  conflictId: string;
  status: 'resolved';
  entityId: string;
  resolvedRevision: number;
  record: Patient;
}

export interface SyncTelemetryEvent {
  eventId: string;
  timestamp: string;
  type:
    | 'push_applied'
    | 'push_duplicate'
    | 'push_conflict'
    | 'push_failed'
    | 'pull_applied'
    | 'sync_error'
    | 'sync_started'
    | 'sync_completed';
  operationId?: string;
  entityId?: string;
  message: string;
  details?: Record<string, unknown>;
}


