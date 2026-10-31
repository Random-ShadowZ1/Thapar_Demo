/**
 * Metrics Aggregation & Dashboard Query Service
 * BIOS PS05 Specification - Phase 4.1
 */

import { db, type SyncBridgeDatabase } from '../../offline/db.js';
import {
  calculatePercentileStats,
  calculateOperationAccounting,
  calculateConflictCorrectness,
  calculateRecoveryStats,
  calculateBytesTelemetryStats,
  calculateUtf8Bytes,
} from './telemetry.service.js';
import type { CompleteMetricsReport } from './telemetry.types.js';

export class MetricsService {
  private database: SyncBridgeDatabase;

  constructor(database: SyncBridgeDatabase = db) {
    this.database = database;
  }

  /**
   * Generates the comprehensive metrics report using actual Dexie state,
   * recorded telemetry events, and executed test scenarios.
   */
  async getMetricsReport(): Promise<CompleteMetricsReport> {
    // 1. Fetch raw telemetry events and test executions
    const telemetryEvents = await this.database.telemetryEvents.toArray();
    const testExecutions = await this.database.testExecutions.toArray();
    const pendingOps = await this.database.pendingOperations.toArray();
    const allConflicts = await this.database.conflicts.toArray();
    const cursorRecord = await this.database.syncMetadata.get('watermarkCursor');
    const lastSyncRecord = await this.database.syncMetadata.get('lastSyncedAt');

    // 2. Compute Operation Accounting
    // Count operations by status
    const pendingCount = pendingOps.filter((op) => op.status === 'pending' || op.status === 'sending').length;
    const acknowledgedCount = telemetryEvents.filter(
      (e) => e.eventType === 'PUSH_ACKNOWLEDGED' || e.status === 'success' && e.operationId
    ).length;
    const rejectedCount = telemetryEvents.filter(
      (e) => e.eventType === 'PUSH_FAILED' && e.status === 'failure'
    ).length;
    const conflictedCount = allConflicts.length;

    // Total operations registered = sum of all tracked categories
    // For test scenarios, we can also check if a defined test run logged an operation count
    const totalCreated = pendingCount + acknowledgedCount + rejectedCount + conflictedCount;

    const operationAccounting = calculateOperationAccounting({
      totalCreated,
      pending: pendingCount,
      acknowledged: acknowledgedCount,
      rejected: rejectedCount,
      conflicted: conflictedCount,
    });

    // 3. Compute Latency Percentiles
    const pushEvents = telemetryEvents.filter(
      (e) => (e.eventType === 'PUSH_ACKNOWLEDGED' || e.eventType === 'PUSH_STARTED') && e.durationMs !== undefined
    );
    const pushSamples = pushEvents.map((e) => e.durationMs!);
    const pushStats = calculatePercentileStats(
      pushSamples,
      pushSamples.length > 0 ? pushSamples[pushSamples.length - 1] : null
    );

    const pullEvents = telemetryEvents.filter(
      (e) => (e.eventType === 'PULL_COMPLETED' || e.eventType === 'PULL_STARTED') && e.durationMs !== undefined
    );
    const pullSamples = pullEvents.map((e) => e.durationMs!);
    const pullStats = calculatePercentileStats(
      pullSamples,
      pullSamples.length > 0 ? pullSamples[pullSamples.length - 1] : null
    );

    const syncCompletedEvents = telemetryEvents.filter(
      (e) => e.eventType === 'SYNC_COMPLETED' && e.durationMs !== undefined
    );
    const syncSamples = syncCompletedEvents.map((e) => e.durationMs!);
    const fullSyncStats = calculatePercentileStats(
      syncSamples,
      syncSamples.length > 0 ? syncSamples[syncSamples.length - 1] : null
    );

    // 4. Compute Bytes per Sync and Baseline Comparison
    // Compute current local snapshot size as a baseline
    let estimatedFullSnapshotBytes: number | null = null;
    try {
      const allPatients = await this.database.patients.toArray();
      const allObservations = await this.database.observations.toArray();
      if (allPatients.length > 0 || allObservations.length > 0) {
        estimatedFullSnapshotBytes = calculateUtf8Bytes({
          patients: allPatients,
          observations: allObservations,
        });
      }
    } catch {
      estimatedFullSnapshotBytes = null;
    }

    const bytesPerSync = calculateBytesTelemetryStats(telemetryEvents, estimatedFullSnapshotBytes);

    // 5. Compute Conflict Correctness from Executed Scenarios
    const conflictCorrectness = calculateConflictCorrectness(testExecutions);

    // 6. Compute Interrupted Recovery from Executed Scenarios
    const latestCursor = cursorRecord ? String(cursorRecord.value) : null;
    const recoveryStats = calculateRecoveryStats(testExecutions, latestCursor);

    // 7. Secondary Diagnostics
    const totalSyncAttempts = telemetryEvents.filter((e) => e.eventType === 'SYNC_STARTED').length;
    const duplicatesPrevented = telemetryEvents.filter((e) => e.eventType === 'OPERATION_DUPLICATE').length;
    const activeConflicts = allConflicts.filter((c) => c.status === 'open').length;
    const totalRetries = telemetryEvents.filter((e) => e.eventType === 'RETRY_ATTEMPTED').length;
    const lastSuccessfulSyncAt = lastSyncRecord ? String(lastSyncRecord.value) : null;

    return {
      timestamp: new Date().toISOString(),
      operationAccounting,
      pushLatency: pushStats,
      pullLatency: pullStats,
      fullSyncLatency: fullSyncStats,
      bytesPerSync,
      conflictCorrectness,
      recoveryStats,
      secondaryDiagnostics: {
        totalSyncAttempts,
        pendingOperations: pendingCount,
        duplicatesPrevented,
        activeConflicts,
        lastSuccessfulSyncAt,
        totalRetries,
      },
    };
  }
}

export const metricsService = new MetricsService();

