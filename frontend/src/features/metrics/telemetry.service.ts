/**
 * Telemetry Service & Mathematical Calculation Engine
 * BIOS PS05 Specification - Phase 4.1
 * 
 * Strict Privacy Requirement:
 * Automatically strips or rejects Protected Health Information (PHI).
 */

import { db, type SyncBridgeDatabase } from '../../offline/db.js';
import type {
  TelemetryEvent,
  TestExecutionRecord,
  PercentileStats,
  OperationAccounting,
  ConflictCorrectnessStats,
  RecoveryStats,
  BytesTelemetryStats,
} from './telemetry.types.js';

const encoder = new TextEncoder();

/**
 * Strict PHI safety filter: Blacklists clinical and personal health identifiers
 * from ever being persisted in diagnostic telemetry records.
 */
const SENSITIVE_PHI_KEYS = new Set([
  'fullname',
  'name',
  'phone',
  'phonenumber',
  'address',
  'village',
  'dateofbirth',
  'dob',
  'medicalnotes',
  'allergies',
  'bloodgroup',
  'nationalid',
  'referencecode',
]);

export function sanitizeTelemetryDetails(details?: Record<string, unknown>): Record<string, unknown> | undefined {
  if (!details) return undefined;
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(details)) {
    const normalizedKey = key.toLowerCase().replace(/[^a-z]/g, '');
    if (SENSITIVE_PHI_KEYS.has(normalizedKey)) {
      clean[key] = '[REDACTED_PHI]';
    } else if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
      clean[key] = sanitizeTelemetryDetails(value as Record<string, unknown>);
    } else {
      clean[key] = value;
    }
  }
  return clean;
}

/**
 * Calculates accurate UTF-8 byte length of a string or JSON object.
 */
export function calculateUtf8Bytes(input: unknown): number {
  if (input === undefined || input === null) return 0;
  const str = typeof input === 'string' ? input : JSON.stringify(input);
  return encoder.encode(str).length;
}

/**
 * Calculates empirical percentiles, average, min, max without synthetic filler.
 * Returns null for statistical properties when no samples exist.
 */
export function calculatePercentileStats(samples: number[], latestSample: number | null = null): PercentileStats {
  if (!samples || samples.length === 0) {
    return {
      count: 0,
      latest: latestSample,
      average: null,
      median: null,
      p95: null,
      min: null,
      max: null,
    };
  }

  const sorted = [...samples].sort((a, b) => a - b);
  const n = sorted.length;
  const sum = sorted.reduce((acc, val) => acc + val, 0);
  const average = Math.round((sum / n) * 10) / 10;
  const min = sorted[0];
  const max = sorted[n - 1];

  // Median calculation
  let median: number;
  if (n % 2 === 1) {
    median = sorted[Math.floor(n / 2)];
  } else {
    median = Math.round(((sorted[n / 2 - 1] + sorted[n / 2]) / 2) * 10) / 10;
  }

  // 95th Percentile calculation (Nearest-rank method)
  const p95Index = Math.min(n - 1, Math.max(0, Math.ceil(0.95 * n) - 1));
  const p95 = sorted[p95Index];

  return {
    count: n,
    latest: latestSample ?? sorted[n - 1],
    average,
    median,
    p95,
    min,
    max,
  };
}

/**
 * Computes operation accounting and unaccounted operation rate.
 * Prevents treating pending or conflicted operations as automatically lost.
 */
export function calculateOperationAccounting(params: {
  totalCreated: number;
  pending: number;
  acknowledged: number;
  rejected: number;
  conflicted: number;
}): OperationAccounting {
  const { totalCreated, pending, acknowledged, rejected, conflicted } = params;

  // Unaccounted = total recorded actions that are neither pending, acknowledged,
  // explicitly rejected, nor placed into conflict quarantine.
  const accountedFor = pending + acknowledged + rejected + conflicted;
  const unaccounted = Math.max(0, totalCreated - accountedFor);

  const unaccountedRate =
    totalCreated > 0 ? Math.round((unaccounted / totalCreated) * 10000) / 100 : null;

  return {
    totalCreated,
    pending,
    acknowledged,
    rejected,
    conflicted,
    unaccounted,
    unaccountedRate,
    sampleCount: totalCreated,
  };
}

/**
 * Computes conflict correctness percentage strictly from executed tests.
 */
export function calculateConflictCorrectness(
  executions: TestExecutionRecord[]
): ConflictCorrectnessStats {
  const conflictTests = executions.filter(
    (e) => e.category === 'conflict' || e.category === 'merge' || e.category === 'idempotency'
  );

  if (conflictTests.length === 0) {
    return {
      totalExecuted: 0,
      passed: 0,
      failed: 0,
      correctnessRate: null,
      latestRunId: null,
      lastExecutedAt: null,
      scenarios: [],
    };
  }

  const passed = conflictTests.filter((e) => e.passed).length;
  const failed = conflictTests.length - passed;
  const correctnessRate = Math.round((passed / conflictTests.length) * 10000) / 100;

  const latestRunId = conflictTests[conflictTests.length - 1].testRunId;
  const lastExecutedAt = conflictTests[conflictTests.length - 1].executedAt;

  const scenarios = conflictTests.map((e) => ({
    scenarioId: e.scenarioId,
    name: e.scenarioName,
    passed: e.passed,
    durationMs: e.durationMs,
  }));

  return {
    totalExecuted: conflictTests.length,
    passed,
    failed,
    correctnessRate,
    latestRunId,
    lastExecutedAt,
    scenarios,
  };
}

/**
 * Computes interrupted-sync recovery rate strictly from executed recovery tests.
 */
export function calculateRecoveryStats(
  executions: TestExecutionRecord[],
  latestCursor: string | null = null
): RecoveryStats {
  const recoveryTests = executions.filter((e) => e.category === 'recovery');

  if (recoveryTests.length === 0) {
    return {
      totalInterrupted: 0,
      successfulRecoveries: 0,
      unsuccessfulRecoveries: 0,
      recoveryRate: null,
      latestCursor,
      lastTestedAt: null,
    };
  }

  const successful = recoveryTests.filter((e) => e.passed).length;
  const unsuccessful = recoveryTests.length - successful;
  const recoveryRate = Math.round((successful / recoveryTests.length) * 10000) / 100;
  const lastTestedAt = recoveryTests[recoveryTests.length - 1].executedAt;

  return {
    totalInterrupted: recoveryTests.length,
    successfulRecoveries: successful,
    unsuccessfulRecoveries: unsuccessful,
    recoveryRate,
    latestCursor,
    lastTestedAt,
  };
}

/**
 * Computes payload bytes statistics and compares delta against full-snapshot size.
 */
export function calculateBytesTelemetryStats(
  events: TelemetryEvent[],
  estimatedFullSnapshotBytes: number | null
): BytesTelemetryStats {
  const byteEvents = events.filter(
    (e) => (e.requestJsonUtf8Bytes !== undefined || e.responseJsonUtf8Bytes !== undefined)
  );

  if (byteEvents.length === 0) {
    return {
      sampleCount: 0,
      latestRequestBytes: null,
      latestResponseBytes: null,
      latestTotalBytes: null,
      avgTotalBytes: null,
      medianTotalBytes: null,
      p95TotalBytes: null,
      minTotalBytes: null,
      maxTotalBytes: null,
      estimatedFullSnapshotBytes,
      estimatedBandwidthSavedPercent: null,
    };
  }

  const totals = byteEvents.map(
    (e) => (e.requestJsonUtf8Bytes || 0) + (e.responseJsonUtf8Bytes || 0)
  );

  const stats = calculatePercentileStats(totals);
  const latestEvent = byteEvents[byteEvents.length - 1];
  const latestReq = latestEvent.requestJsonUtf8Bytes ?? null;
  const latestRes = latestEvent.responseJsonUtf8Bytes ?? null;
  const latestTotal = (latestReq ?? 0) + (latestRes ?? 0);

  let estimatedBandwidthSavedPercent: number | null = null;
  if (estimatedFullSnapshotBytes && stats.average && estimatedFullSnapshotBytes > 0) {
    const saved = Math.max(0, estimatedFullSnapshotBytes - stats.average);
    estimatedBandwidthSavedPercent = Math.round((saved / estimatedFullSnapshotBytes) * 10000) / 100;
  }

  return {
    sampleCount: byteEvents.length,
    latestRequestBytes: latestReq,
    latestResponseBytes: latestRes,
    latestTotalBytes: latestTotal > 0 ? latestTotal : null,
    avgTotalBytes: stats.average,
    medianTotalBytes: stats.median,
    p95TotalBytes: stats.p95,
    minTotalBytes: stats.min,
    maxTotalBytes: stats.max,
    estimatedFullSnapshotBytes,
    estimatedBandwidthSavedPercent,
  };
}

// ==============================================================================
// Persistent Telemetry Recorder with Bounded Retention
// ==============================================================================

const MAX_TELEMETRY_RETENTION = 500;

export class TelemetryService {
  private database: SyncBridgeDatabase;

  constructor(database: SyncBridgeDatabase = db) {
    this.database = database;
  }

  /**
   * Records a strongly-typed telemetry event into IndexedDB.
   * Enforces privacy sanitation and bounded retention.
   */
  async recordEvent(
    event: Omit<TelemetryEvent, 'id' | 'timestamp'> & { timestamp?: string }
  ): Promise<void> {
    try {
      const sanitizedDetails = sanitizeTelemetryDetails(event.details);
      const record: TelemetryEvent = {
        ...event,
        timestamp: event.timestamp || new Date().toISOString(),
        details: sanitizedDetails,
      };

      await this.database.telemetryEvents.add(record);

      // Periodically prune oldest events if collection exceeds retention limit
      const count = await this.database.telemetryEvents.count();
      if (count > MAX_TELEMETRY_RETENTION) {
        const toDeleteCount = count - MAX_TELEMETRY_RETENTION;
        const oldestKeys = await this.database.telemetryEvents
          .orderBy('id')
          .limit(toDeleteCount)
          .primaryKeys();
        await this.database.telemetryEvents.bulkDelete(oldestKeys);
      }
    } catch (err) {
      console.warn('⚠️ TelemetryService failed to persist event to IndexedDB:', err);
    }
  }

  /**
   * Records a formal test execution result (from unit test or verification runner).
   */
  async recordTestExecution(
    testRecord: Omit<TestExecutionRecord, 'id' | 'executedAt'> & { executedAt?: string }
  ): Promise<void> {
    try {
      const record: TestExecutionRecord = {
        ...testRecord,
        executedAt: testRecord.executedAt || new Date().toISOString(),
        details: sanitizeTelemetryDetails(testRecord.details),
      };
      await this.database.testExecutions.add(record);
    } catch (err) {
      console.warn('⚠️ TelemetryService failed to persist test execution:', err);
    }
  }

  /**
   * Clears all telemetry and test records (useful for fresh benchmark test runs).
   */
  async resetTelemetry(): Promise<void> {
    await this.database.telemetryEvents.clear();
    await this.database.testExecutions.clear();
  }
}

export const telemetryService = new TelemetryService();

