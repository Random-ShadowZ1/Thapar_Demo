import type { Patient, Observation, SyncOperation, Conflict } from '@syncbridge/shared';

export type LocalSyncState = 'synced' | 'pending' | 'conflict';

export interface LocalPatient extends Patient {
  syncStatus: LocalSyncState;
}

export interface LocalObservation extends Observation {
  syncStatus: LocalSyncState;
}

export type PendingOperation = SyncOperation;

export interface LocalConflict extends Conflict {
  localReviewNotes?: string;
}

export interface SyncMetadataRecord {
  key: string;
  value: string | number | boolean | Record<string, unknown>;
  updatedAt: string;
}

export interface SyncEventRecord {
  id?: number; // auto-increment primary key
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
