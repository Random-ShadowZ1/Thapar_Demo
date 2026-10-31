/**
 * Strongly Typed Telemetry & Success Metrics Model
 * BIOS PS05 Specification - Phase 4.1
 * 
 * Strict Privacy Requirement:
 * Diagnostic telemetry events MUST NEVER contain patient names, phone numbers,
 * addresses, medical notes, or any other Protected Health Information (PHI).
 */

export type TelemetryEventType =
  | 'SYNC_STARTED'
  | 'PUSH_STARTED'
  | 'PUSH_ACKNOWLEDGED'
  | 'PUSH_FAILED'
  | 'PULL_STARTED'
  | 'PULL_COMPLETED'
  | 'PULL_FAILED'
  | 'OPERATION_DUPLICATE'
  | 'CONFLICT_DETECTED'
  | 'CONFLICT_RESOLVED'
  | 'RETRY_ATTEMPTED'
  | 'SYNC_COMPLETED';

export type TelemetryEventStatus =
  | 'success'
  | 'failure'
  | 'in_progress'
  | 'duplicate'
  | 'conflict';

export interface TelemetryEvent {
  id?: number; // Auto-increment primary key in Dexie
  eventId: string;
  testRunId?: string;
  deviceId: string;
  operationId?: string;
  eventType: TelemetryEventType;
  timestamp: string; // ISO 8601
  durationMs?: number;
  requestJsonUtf8Bytes?: number;
  responseJsonUtf8Bytes?: number;
  status: TelemetryEventStatus;
  errorCode?: string;
  retryCount?: number;
  details?: Record<string, unknown>; // Diagnostic metadata only (NO PHI)
}

export type TestScenarioId =
  | 'different_field_merge'
  | 'same_field_conflict'
  | 'same_value_convergence'
  | 'delete_vs_update_conflict'
  | 'concurrent_observation_creation'
  | 'stale_conflict_resolution'
  | 'duplicate_operation_delivery'
  | 'interrupted_sync_recovery';

export interface TestExecutionRecord {
  id?: number;
  executionId: string;
  testRunId: string;
  scenarioId: TestScenarioId;
  scenarioName: string;
  category: 'conflict' | 'recovery' | 'idempotency' | 'merge';
  expectedOutcome: string;
  actualOutcome: string;
  passed: boolean;
  durationMs: number;
  executedAt: string;
  error?: string;
  details?: Record<string, unknown>;
}

export interface OperationAccounting {
  totalCreated: number;
  pending: number;
  acknowledged: number;
  rejected: number;
  conflicted: number;
  unaccounted: number;
  unaccountedRate: number | null; // null when totalCreated === 0 ("Not measured")
  sampleCount: number;
}

export interface PercentileStats {
  count: number;
  latest: number | null;
  average: number | null;
  median: number | null;
  p95: number | null;
  min: number | null;
  max: number | null;
}

export interface BytesTelemetryStats {
  sampleCount: number;
  latestRequestBytes: number | null;
  latestResponseBytes: number | null;
  latestTotalBytes: number | null;
  avgTotalBytes: number | null;
  medianTotalBytes: number | null;
  p95TotalBytes: number | null;
  minTotalBytes: number | null;
  maxTotalBytes: number | null;
  estimatedFullSnapshotBytes: number | null;
  estimatedBandwidthSavedPercent: number | null;
}

export interface ConflictCorrectnessStats {
  totalExecuted: number;
  passed: number;
  failed: number;
  correctnessRate: number | null; // null when totalExecuted === 0
  latestRunId: string | null;
  lastExecutedAt: string | null;
  scenarios: Array<{
    scenarioId: TestScenarioId;
    name: string;
    passed: boolean;
    durationMs: number;
  }>;
}

export interface RecoveryStats {
  totalInterrupted: number;
  successfulRecoveries: number;
  unsuccessfulRecoveries: number;
  recoveryRate: number | null; // null when totalInterrupted === 0
  latestCursor: string | null;
  lastTestedAt: string | null;
}

export interface CompleteMetricsReport {
  timestamp: string;
  operationAccounting: OperationAccounting;
  pushLatency: PercentileStats;
  pullLatency: PercentileStats;
  fullSyncLatency: PercentileStats;
  bytesPerSync: BytesTelemetryStats;
  conflictCorrectness: ConflictCorrectnessStats;
  recoveryStats: RecoveryStats;
  secondaryDiagnostics: {
    totalSyncAttempts: number;
    pendingOperations: number;
    duplicatesPrevented: number;
    activeConflicts: number;
    lastSuccessfulSyncAt: string | null;
    totalRetries: number;
  };
}

