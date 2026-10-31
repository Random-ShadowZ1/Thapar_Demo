import test from 'node:test';
import assert from 'node:assert';
import 'fake-indexeddb/auto';
import { SyncBridgeDatabase } from '../offline/db.js';
import {
  calculatePercentileStats,
  calculateUtf8Bytes,
  calculateOperationAccounting,
  calculateConflictCorrectness,
  calculateRecoveryStats,
  calculateBytesTelemetryStats,
  sanitizeTelemetryDetails,
  TelemetryService,
} from '../features/metrics/telemetry.service.js';
import type {
  TestExecutionRecord,
  TelemetryEvent,
} from '../features/metrics/telemetry.types.js';

test('Telemetry & Success Metrics Engine (BIOS PS05 - Phase 4.1)', async (t) => {
  // =========================================================================
  // 1. Latency & Percentile Calculations (Even, Odd, Outliers, Empty)
  // =========================================================================
  await t.test('1. Percentile calculations: Empty samples return null without synthetic values', () => {
    const emptyStats = calculatePercentileStats([]);
    assert.strictEqual(emptyStats.count, 0);
    assert.strictEqual(emptyStats.average, null);
    assert.strictEqual(emptyStats.median, null);
    assert.strictEqual(emptyStats.p95, null);
    assert.strictEqual(emptyStats.min, null);
    assert.strictEqual(emptyStats.max, null);
  });

  await t.test('2. Percentile calculations: Odd number of samples (7 samples)', () => {
    // Sorted: [10, 20, 30, 40, 50, 60, 70]
    const samples = [50, 20, 70, 10, 40, 60, 30];
    const stats = calculatePercentileStats(samples, 30);

    assert.strictEqual(stats.count, 7);
    assert.strictEqual(stats.min, 10);
    assert.strictEqual(stats.max, 70);
    assert.strictEqual(stats.average, 40); // (280 / 7)
    assert.strictEqual(stats.median, 40); // middle element
    assert.strictEqual(stats.latest, 30);
    // p95 index: ceil(0.95 * 7) - 1 = 7 - 1 = 6 -> sorted[6] = 70
    assert.strictEqual(stats.p95, 70);
  });

  await t.test('3. Percentile calculations: Even number of samples (6 samples)', () => {
    // Sorted: [10, 20, 30, 40, 50, 60]
    const samples = [10, 60, 20, 50, 30, 40];
    const stats = calculatePercentileStats(samples);

    assert.strictEqual(stats.count, 6);
    assert.strictEqual(stats.min, 10);
    assert.strictEqual(stats.max, 60);
    assert.strictEqual(stats.average, 35); // 210 / 6
    assert.strictEqual(stats.median, 35); // (30 + 40) / 2
    // p95 index: ceil(0.95 * 6) - 1 = 6 - 1 = 5 -> sorted[5] = 60
    assert.strictEqual(stats.p95, 60);
  });

  await t.test('4. Percentile calculations: Skewed distribution with heavy tail', () => {
    // 20 samples: nineteen 50ms samples and one 1500ms spike
    const samples = Array(19).fill(50).concat([1500]);
    const stats = calculatePercentileStats(samples);

    assert.strictEqual(stats.count, 20);
    assert.strictEqual(stats.min, 50);
    assert.strictEqual(stats.max, 1500);
    assert.strictEqual(stats.median, 50);
    // p95 index: ceil(0.95 * 20) - 1 = 19 - 1 = 18 -> sorted[18] = 50
    assert.strictEqual(stats.p95, 50);
  });

  // =========================================================================
  // 2. Byte Measurement via TextEncoder
  // =========================================================================
  await t.test('5. UTF-8 Byte measurement accuracy across ASCII and multi-byte Unicode', () => {
    // ASCII string: 5 bytes
    assert.strictEqual(calculateUtf8Bytes('hello'), 5);

    // Multi-byte Unicode (e.g. Hindi name 'सुनीता'): 18 UTF-8 bytes
    const hindiName = 'सुनीता';
    const expectedBytes = new TextEncoder().encode(hindiName).length;
    assert.strictEqual(calculateUtf8Bytes(hindiName), expectedBytes);

    // Object JSON serialization byte measurement
    const samplePayload = { operationId: 'op_123', kind: 'PATIENT_CREATE' };
    const expectedJsonBytes = new TextEncoder().encode(JSON.stringify(samplePayload)).length;
    assert.strictEqual(calculateUtf8Bytes(samplePayload), expectedJsonBytes);

    // Null and undefined safety
    assert.strictEqual(calculateUtf8Bytes(null), 0);
    assert.strictEqual(calculateUtf8Bytes(undefined), 0);
  });

  await t.test('6. Bytes telemetry calculation and delta vs full snapshot bandwidth comparison', () => {
    const dummyEvents: TelemetryEvent[] = [
      {
        eventId: 'evt_1',
        deviceId: 'dev_1',
        eventType: 'PUSH_ACKNOWLEDGED',
        timestamp: new Date().toISOString(),
        requestJsonUtf8Bytes: 500,
        responseJsonUtf8Bytes: 200,
        status: 'success',
      },
      {
        eventId: 'evt_2',
        deviceId: 'dev_1',
        eventType: 'PULL_COMPLETED',
        timestamp: new Date().toISOString(),
        requestJsonUtf8Bytes: 150,
        responseJsonUtf8Bytes: 1350,
        status: 'success',
      },
    ];

    // Estimated full snapshot: 10,000 bytes (10 KB)
    const fullSnapshotBytes = 10000;
    const stats = calculateBytesTelemetryStats(dummyEvents, fullSnapshotBytes);

    assert.strictEqual(stats.sampleCount, 2);
    // Sample 1 total = 700 bytes, Sample 2 total = 1500 bytes -> Avg = 1100 bytes
    assert.strictEqual(stats.avgTotalBytes, 1100);
    assert.strictEqual(stats.latestTotalBytes, 1500);
    // Bandwidth saved = ((10000 - 1100) / 10000) * 100 = 89%
    assert.strictEqual(stats.estimatedBandwidthSavedPercent, 89);
  });

  // =========================================================================
  // 3. Operation Accounting & Data Loss Detection
  // =========================================================================
  await t.test('7. Operation accounting: Zero unaccounted operations returns 0.00% rate', () => {
    const accounting = calculateOperationAccounting({
      totalCreated: 100,
      pending: 5,
      acknowledged: 85,
      rejected: 5,
      conflicted: 5,
    });

    assert.strictEqual(accounting.totalCreated, 100);
    assert.strictEqual(accounting.unaccounted, 0);
    assert.strictEqual(accounting.unaccountedRate, 0);
    assert.strictEqual(accounting.sampleCount, 100);
  });

  await t.test('8. Operation accounting: Detects unaccounted (lost) operations accurately', () => {
    const accounting = calculateOperationAccounting({
      totalCreated: 100,
      pending: 10,
      acknowledged: 80,
      rejected: 2,
      conflicted: 5, // Total accounted = 97
    });

    // 100 - 97 = 3 unaccounted operations (3.00%)
    assert.strictEqual(accounting.unaccounted, 3);
    assert.strictEqual(accounting.unaccountedRate, 3);
  });

  await t.test('9. Operation accounting: Zero operations returns null (Not measured)', () => {
    const emptyAccounting = calculateOperationAccounting({
      totalCreated: 0,
      pending: 0,
      acknowledged: 0,
      rejected: 0,
      conflicted: 0,
    });

    assert.strictEqual(emptyAccounting.totalCreated, 0);
    assert.strictEqual(emptyAccounting.unaccounted, 0);
    assert.strictEqual(emptyAccounting.unaccountedRate, null);
  });

  // =========================================================================
  // 4. Conflict Correctness & Interrupted-Sync Recovery Calculations
  // =========================================================================
  await t.test('10. Conflict correctness: Calculates empirical pass rate from test executions', () => {
    const dummyExecutions: TestExecutionRecord[] = [
      {
        executionId: 'e1',
        testRunId: 'run_1',
        scenarioId: 'different_field_merge',
        scenarioName: 'Case A',
        category: 'merge',
        expectedOutcome: 'clean',
        actualOutcome: 'clean',
        passed: true,
        durationMs: 45,
        executedAt: new Date().toISOString(),
      },
      {
        executionId: 'e2',
        testRunId: 'run_1',
        scenarioId: 'same_field_conflict',
        scenarioName: 'Case B',
        category: 'conflict',
        expectedOutcome: 'conflict',
        actualOutcome: 'conflict',
        passed: true,
        durationMs: 50,
        executedAt: new Date().toISOString(),
      },
      {
        executionId: 'e3',
        testRunId: 'run_1',
        scenarioId: 'delete_vs_update_conflict',
        scenarioName: 'Case C',
        category: 'conflict',
        expectedOutcome: 'tombstone hold',
        actualOutcome: 'tombstone hold',
        passed: true,
        durationMs: 55,
        executedAt: new Date().toISOString(),
      },
    ];

    const stats = calculateConflictCorrectness(dummyExecutions);
    assert.strictEqual(stats.totalExecuted, 3);
    assert.strictEqual(stats.passed, 3);
    assert.strictEqual(stats.failed, 0);
    assert.strictEqual(stats.correctnessRate, 100);
  });

  await t.test('11. Interrupted-sync recovery: Correctly calculates recovery rate from test executions', () => {
    const dummyRecoveryExecutions: TestExecutionRecord[] = [
      {
        executionId: 'r1',
        testRunId: 'run_rec',
        scenarioId: 'interrupted_sync_recovery',
        scenarioName: 'Drop at cursor 10',
        category: 'recovery',
        expectedOutcome: 'Resume at 10',
        actualOutcome: 'Resumed at 10',
        passed: true,
        durationMs: 80,
        executedAt: new Date().toISOString(),
      },
      {
        executionId: 'r2',
        testRunId: 'run_rec',
        scenarioId: 'interrupted_sync_recovery',
        scenarioName: 'Drop at cursor 25',
        category: 'recovery',
        expectedOutcome: 'Resume at 25',
        actualOutcome: 'Resumed at 25',
        passed: true,
        durationMs: 75,
        executedAt: new Date().toISOString(),
      },
    ];

    const recoveryStats = calculateRecoveryStats(dummyRecoveryExecutions, '25');
    assert.strictEqual(recoveryStats.totalInterrupted, 2);
    assert.strictEqual(recoveryStats.successfulRecoveries, 2);
    assert.strictEqual(recoveryStats.recoveryRate, 100);
    assert.strictEqual(recoveryStats.latestCursor, '25');
  });

  // =========================================================================
  // 5. Privacy & PHI Redaction Filter
  // =========================================================================
  await t.test('12. Privacy requirement: PHI keys are automatically sanitized/redacted', () => {
    const sensitiveDetails = {
      fullName: 'Aarav Sharma',
      phone: '9876543210',
      village: 'Kharar',
      medicalNotes: 'Patient has hypertension',
      allergies: ['Penicillin'],
      nonSensitiveField: 'sequence_42',
      metricPayload: {
        changeCount: 15,
        address: '123 Main St',
      },
    };

    const sanitized = sanitizeTelemetryDetails(sensitiveDetails);
    assert.strictEqual(sanitized?.fullName, '[REDACTED_PHI]');
    assert.strictEqual(sanitized?.phone, '[REDACTED_PHI]');
    assert.strictEqual(sanitized?.village, '[REDACTED_PHI]');
    assert.strictEqual(sanitized?.medicalNotes, '[REDACTED_PHI]');
    assert.strictEqual(sanitized?.allergies, '[REDACTED_PHI]');
    assert.strictEqual(sanitized?.nonSensitiveField, 'sequence_42');
    assert.strictEqual((sanitized?.metricPayload as any)?.changeCount, 15);
    assert.strictEqual((sanitized?.metricPayload as any)?.address, '[REDACTED_PHI]');
  });

  // =========================================================================
  // 6. Persistence & Bounded Retention Pruning
  // =========================================================================
  await t.test('13. Persistence & Bounded Pruning: Event recording persists to IndexedDB', async () => {
    const testDb = new SyncBridgeDatabase(`telemetry_test_${Date.now()}`);
    const service = new TelemetryService(testDb);

    // Record an event
    await service.recordEvent({
      eventId: 'evt_test_1',
      deviceId: 'dev_test',
      eventType: 'SYNC_STARTED',
      status: 'in_progress',
      durationMs: 120,
    });

    const storedEvents = await testDb.telemetryEvents.toArray();
    assert.strictEqual(storedEvents.length, 1);
    assert.strictEqual(storedEvents[0].eventId, 'evt_test_1');
    assert.strictEqual(storedEvents[0].durationMs, 120);

    // Record test execution
    await service.recordTestExecution({
      executionId: 'exec_test_1',
      testRunId: 'run_test',
      scenarioId: 'same_field_conflict',
      scenarioName: 'Test Same Field',
      category: 'conflict',
      expectedOutcome: 'Explicit conflict',
      actualOutcome: 'Explicit conflict',
      passed: true,
      durationMs: 30,
    });

    const storedExecutions = await testDb.testExecutions.toArray();
    assert.strictEqual(storedExecutions.length, 1);
    assert.strictEqual(storedExecutions[0].passed, true);

    await testDb.close();
  });
});

