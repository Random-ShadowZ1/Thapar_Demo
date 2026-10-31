/**
 * SyncBridge - Client-Side Offline Database Initialization
 */

import Dexie, { type Table } from 'dexie';
import type {
  LocalPatient,
  LocalObservation,
  PendingOperation,
  LocalConflict,
  SyncMetadataRecord,
  SyncEventRecord,
} from './types.js';
import type { TelemetryEvent, TestExecutionRecord } from '../features/metrics/telemetry.types.js';

export class SyncBridgeDatabase extends Dexie {
  patients!: Table<LocalPatient, string>;
  observations!: Table<LocalObservation, string>;
  pendingOperations!: Table<PendingOperation, string>;
  conflicts!: Table<LocalConflict, string>;
  syncMetadata!: Table<SyncMetadataRecord, string>;
  syncEvents!: Table<SyncEventRecord, number>;
  telemetryEvents!: Table<TelemetryEvent, number>;
  testExecutions!: Table<TestExecutionRecord, number>;
  crdtCounters!: Table<CrdtCounterRecord, string>;

  constructor(databaseName = 'syncbridge_offline_db_v1') {
    super(databaseName);

    // Schema version 1 definition
    this.version(1).stores({
      patients: 'patientId, clinicId, referenceCode, fullName, syncStatus, revision, updatedAt',
      observations: 'observationId, patientId, clinicId, observationType, observedAt, syncStatus',
      pendingOperations: 'operationId, entityId, entityType, kind, status, createdAtClient',
      conflicts: 'conflictId, entityId, entityType, status, createdAt',
      syncMetadata: 'key, updatedAt',
    });

    // Schema version 2 adds syncEvents for telemetry
    this.version(2).stores({
      syncEvents: '++id, eventId, type, timestamp, operationId, entityId',
    });

    // Schema version 3 adds strongly-typed telemetry events and test execution ledger
    this.version(3).stores({
      telemetryEvents: '++id, eventId, eventType, timestamp, operationId, testRunId, status',
      testExecutions: '++id, executionId, testRunId, scenarioId, category, passed, executedAt',
    });

    // Schema version 4 adds non-clinical CRDT state storage
    this.version(4).stores({
      crdtCounters: 'counterId, updatedAt',
    });
  }
}

export interface CrdtCounterRecord {
  counterId: string;
  counts: Record<string, number>;
  updatedAt: string;
}

// Singleton database instance for the application
export const db = new SyncBridgeDatabase();

/**
 * Initialize and verify IndexedDB storage availability
 */
export async function initializeDatabase(): Promise<{ success: boolean; error?: string }> {
  try {
    await db.open();
    console.log('📦 Dexie IndexedDB initialized successfully (syncbridge_offline_db_v1)');
    return { success: true };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error('❌ Failed to open Dexie IndexedDB:', message);
    return { success: false, error: message };
  }
}
