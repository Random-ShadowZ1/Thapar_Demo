import React, { useState } from 'react';
import {
  ShieldCheck,
  Zap,
  HardDrive,
  GitMerge,
  RotateCcw,
  Play,
  RotateCw,
  RefreshCw,
  Trash2,
  CheckCircle2,
  XCircle,
  Clock,
  Activity,
} from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../offline/db.js';
import { metricsService } from '../features/metrics/metrics.service.js';
import { telemetryService } from '../features/metrics/telemetry.service.js';
import { verificationRunner } from '../features/metrics/verificationRunner.js';
import { triggerSyncNow } from '../offline/repository.js';

export const MetricsPage: React.FC = () => {
  const [isRunningSuite, setIsRunningSuite] = useState(false);
  const [suiteStatus, setSuiteStatus] = useState<string | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);

  // Live subscription to aggregated metrics report
  const report = useLiveQuery(() => metricsService.getMetricsReport(), []);

  // Live subscription to recent test scenario executions
  const recentExecutions = useLiveQuery(
    () => db.testExecutions.reverse().limit(8).toArray(),
    []
  ) || [];

  // Live subscription to raw telemetry events
  const recentEvents = useLiveQuery(
    () => db.telemetryEvents.reverse().limit(12).toArray(),
    []
  ) || [];

  const handleRunVerificationSuite = async () => {
    if (isRunningSuite) return;
    setIsRunningSuite(true);
    setSuiteStatus('Initializing system verification test matrix...');

    const unsubscribe = verificationRunner.subscribe((progress) => {
      if (progress.currentScenario) {
        setSuiteStatus(`Running: ${progress.currentScenario} (${progress.completedCount + 1}/${progress.totalCount})`);
      }
    });

    try {
      const summary = await verificationRunner.runAllScenarios();
      setSuiteStatus(
        `Suite completed: ${summary.passed}/${summary.total} scenarios verified successfully (Run ID: ${summary.runId.slice(-6)})`
      );
    } catch (err: any) {
      setSuiteStatus(`Verification suite error: ${err.message}`);
    } finally {
      unsubscribe();
      setIsRunningSuite(false);
      setTimeout(() => setSuiteStatus(null), 8000);
    }
  };

  const handleManualSync = async () => {
    if (isSyncing) return;
    setIsSyncing(true);
    try {
      await triggerSyncNow();
    } catch (err: any) {
      console.warn('Manual sync failed:', err);
    } finally {
      setIsSyncing(false);
    }
  };

  const handleClearTelemetry = async () => {
    if (window.confirm('Reset all recorded telemetry and test execution benchmarks?')) {
      await telemetryService.resetTelemetry();
    }
  };

  const opAccounting = report?.operationAccounting;
  const pushLatency = report?.pushLatency;
  const bytesStats = report?.bytesPerSync;
  const conflictStats = report?.conflictCorrectness;
  const recoveryStats = report?.recoveryStats;
  const secondary = report?.secondaryDiagnostics;

  return (
    <div className="space-y-6">
      {/* Header & Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between pb-2 border-b border-[#E2E8E3] gap-4">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-[#24332F]">
            Engine Verification & Quality Metrics
          </h2>
          <p className="text-xs text-[#69756F] mt-1">
            Empirical sync telemetry · Monotonic microsecond timers · Real-time operational verification
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={handleRunVerificationSuite}
            disabled={isRunningSuite}
            className="inline-flex items-center gap-2 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-300 text-white text-xs font-semibold rounded-lg shadow-xs transition-colors"
          >
            {isRunningSuite ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Play className="w-3.5 h-3.5" />
            )}
            {isRunningSuite ? 'Executing Test Matrix...' : 'Run In-Browser Verification'}
          </button>

          <button
            onClick={handleManualSync}
            disabled={isSyncing}
            className="inline-flex items-center gap-2 px-3.5 py-2 bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 text-white text-xs font-semibold rounded-lg shadow-xs transition-colors"
          >
            <RotateCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
            Sync Now
          </button>

          <button
            onClick={handleClearTelemetry}
            className="inline-flex items-center gap-1.5 px-3 py-2 bg-white hover:bg-slate-100 text-slate-600 hover:text-rose-600 text-xs font-semibold rounded-lg border border-slate-300 transition-colors"
            title="Reset telemetry counters"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Reset
          </button>
        </div>
      </div>

      {/* Progress / Status Alert */}
      {suiteStatus && (
        <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-medium text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{suiteStatus}</span>
        </div>
      )}

      {/* Secondary Diagnostics Bar */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="bg-white p-3 rounded-lg border border-slate-200 shadow-xs">
          <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Sync Attempts</span>
          <div className="text-lg font-bold text-slate-900 mt-1">
            {secondary?.totalSyncAttempts ?? 0}
          </div>
        </div>

        <div className="bg-white p-3 rounded-lg border border-slate-200 shadow-xs">
          <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Outbox Pending</span>
          <div className="text-lg font-bold text-amber-600 mt-1">
            {secondary?.pendingOperations ?? 0}
          </div>
        </div>

        <div className="bg-white p-3 rounded-lg border border-slate-200 shadow-xs">
          <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Duplicates Filtered</span>
          <div className="text-lg font-bold text-emerald-600 mt-1">
            {secondary?.duplicatesPrevented ?? 0}
          </div>
        </div>

        <div className="bg-white p-3 rounded-lg border border-slate-200 shadow-xs">
          <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Active Conflicts</span>
          <div className="text-lg font-bold text-rose-600 mt-1">
            {secondary?.activeConflicts ?? 0}
          </div>
        </div>

        <div className="bg-white p-3 rounded-lg border border-slate-200 shadow-xs">
          <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Retries Logged</span>
          <div className="text-lg font-bold text-sky-600 mt-1">
            {secondary?.totalRetries ?? 0}
          </div>
        </div>

        <div className="bg-white p-3 rounded-lg border border-slate-200 shadow-xs">
          <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Last Sync</span>
          <div className="text-xs font-mono font-semibold text-slate-700 truncate mt-1.5" title={secondary?.lastSuccessfulSyncAt || 'Never'}>
            {secondary?.lastSuccessfulSyncAt ? new Date(secondary.lastSuccessfulSyncAt).toLocaleTimeString() : 'Never'}
          </div>
        </div>
      </div>

      {/* 5 Core Success Metric Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {/* Metric 1: Data-Loss Accounting */}
        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs flex flex-col justify-between space-y-4">
          <div>
            <div className="flex items-center justify-between text-slate-500 mb-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-700">
                1. Unaccounted Operation Rate
              </span>
              <ShieldCheck className="w-4 h-4 text-emerald-600" />
            </div>

            <div className="text-2xl font-bold font-mono tracking-tight my-2">
              {opAccounting?.unaccountedRate !== null && opAccounting?.unaccountedRate !== undefined ? (
                <span className={opAccounting.unaccountedRate === 0 ? 'text-emerald-600' : 'text-rose-600'}>
                  {opAccounting.unaccountedRate.toFixed(2)}%
                </span>
              ) : (
                <span className="text-slate-400 text-lg">Not measured (0 ops)</span>
              )}
            </div>

            <span className="inline-block px-2.5 py-0.5 rounded-full text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200 mb-3">
              Target: 0.00% unaccounted rate
            </span>

            <p className="text-xs text-slate-600 leading-relaxed">
              Tracks operations recorded since ledger tracking began. Missing operations are detected against an independent creation ledger; this is not proof against whole-device loss.
            </p>
          </div>

          <div className="pt-3 border-t border-slate-100 space-y-1.5 text-[11px] text-slate-500">
            <div className="grid grid-cols-2 gap-1 font-mono text-[10px]">
              <div>Total: {opAccounting?.totalCreated ?? 0}</div>
              <div>Pending: {opAccounting?.pending ?? 0}</div>
              <div>Acked: {opAccounting?.acknowledged ?? 0}</div>
              <div>Conflicts: {opAccounting?.conflicted ?? 0}</div>
              <div>Rejected: {opAccounting?.rejected ?? 0}</div>
              <div className="font-bold text-slate-900">Unaccounted: {opAccounting?.unaccounted ?? 0}</div>
            </div>
            <div className="pt-1 text-[10px] text-slate-400">
              <strong>Formula:</strong> <code>unaccounted / totalCreated * 100</code>
            </div>
          </div>
        </div>

        {/* Metric 2: Sync Latency */}
        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs flex flex-col justify-between space-y-4">
          <div>
            <div className="flex items-center justify-between text-slate-500 mb-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-700">
                2. Round-Trip Sync Latency
              </span>
              <Zap className="w-4 h-4 text-amber-500" />
            </div>

            <div className="text-2xl font-bold font-mono tracking-tight my-2">
              {pushLatency?.median !== null && pushLatency?.median !== undefined ? (
                <span className="text-slate-900">
                  {pushLatency.median} ms <span className="text-xs font-sans text-slate-500 font-normal">median</span>
                </span>
              ) : (
                <span className="text-slate-400 text-lg">Not measured</span>
              )}
            </div>

            <span className="inline-block px-2.5 py-0.5 rounded-full text-xs font-medium bg-amber-50 text-amber-700 border border-amber-200 mb-3">
              Target: &lt; 500ms median over 3G
            </span>

            <p className="text-xs text-slate-600 leading-relaxed">
              Monotonic performance.now() elapsed duration for push operation acknowledgment from Express/MongoDB.
            </p>
          </div>

          <div className="pt-3 border-t border-slate-100 space-y-1 text-[11px] text-slate-500">
            <div className="grid grid-cols-2 gap-1 font-mono text-[10px]">
              <div>P95: {pushLatency?.p95 !== null && pushLatency?.p95 !== undefined ? `${pushLatency.p95} ms` : '—'}</div>
              <div>Avg: {pushLatency?.average !== null && pushLatency?.average !== undefined ? `${pushLatency.average} ms` : '—'}</div>
              <div>Min: {pushLatency?.min !== null && pushLatency?.min !== undefined ? `${pushLatency.min} ms` : '—'}</div>
              <div>Max: {pushLatency?.max !== null && pushLatency?.max !== undefined ? `${pushLatency.max} ms` : '—'}</div>
            </div>
            <div className="pt-1 text-[10px] text-slate-400">
              <strong>Samples:</strong> {pushLatency?.count ?? 0} measured HTTP requests
            </div>
          </div>
        </div>

        {/* Metric 3: Estimated Bytes Per Sync */}
        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs flex flex-col justify-between space-y-4">
          <div>
            <div className="flex items-center justify-between text-slate-500 mb-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-700">
                3. Estimated Bytes Per Sync
              </span>
              <HardDrive className="w-4 h-4 text-sky-500" />
            </div>

            <div className="text-2xl font-bold font-mono tracking-tight my-2">
              {bytesStats?.avgTotalBytes !== null && bytesStats?.avgTotalBytes !== undefined ? (
                <span className="text-slate-900">
                  {(bytesStats.avgTotalBytes / 1024).toFixed(2)} KB <span className="text-xs font-sans text-slate-500 font-normal">avg</span>
                </span>
              ) : (
                <span className="text-slate-400 text-lg">Not measured</span>
              )}
            </div>

            <span className="inline-block px-2.5 py-0.5 rounded-full text-xs font-medium bg-sky-50 text-sky-700 border border-sky-200 mb-3">
              Target: &lt; 2 KB per delta page
            </span>

            <p className="text-xs text-slate-600 leading-relaxed">
              UTF-8 JSON request + response payload size estimated via TextEncoder (excluding transport headers).
            </p>
          </div>

          <div className="pt-3 border-t border-slate-100 space-y-1 text-[11px] text-slate-500">
            <div className="font-mono text-[10px] space-y-0.5">
              <div>Latest Req / Res: {bytesStats?.latestRequestBytes ?? '—'} B / {bytesStats?.latestResponseBytes ?? '—'} B</div>
              {bytesStats?.estimatedFullSnapshotBytes && (
                <div className="text-emerald-700 font-semibold">
                  Saved {bytesStats.estimatedBandwidthSavedPercent ?? 0}% vs {(bytesStats.estimatedFullSnapshotBytes / 1024).toFixed(1)} KB full snapshot
                </div>
              )}
            </div>
            <div className="pt-1 text-[10px] text-slate-400">
              <strong>Samples:</strong> {bytesStats?.sampleCount ?? 0} sync transfers
            </div>
          </div>
        </div>

        {/* Metric 4: Conflict Correctness */}
        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs flex flex-col justify-between space-y-4">
          <div>
            <div className="flex items-center justify-between text-slate-500 mb-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-700">
                4. Conflict Correctness
              </span>
              <GitMerge className="w-4 h-4 text-indigo-500" />
            </div>

            <div className="text-2xl font-bold font-mono tracking-tight my-2">
              {conflictStats?.correctnessRate !== null && conflictStats?.correctnessRate !== undefined ? (
                <span className={conflictStats.correctnessRate === 100 ? 'text-emerald-600' : 'text-amber-600'}>
                  {conflictStats.correctnessRate.toFixed(1)}%
                </span>
              ) : (
                <span className="text-slate-400 text-lg">Not measured</span>
              )}
            </div>

            <span className="inline-block px-2.5 py-0.5 rounded-full text-xs font-medium bg-indigo-50 text-indigo-700 border border-indigo-200 mb-3">
              Target: 100% on tested matrix
            </span>

            <p className="text-xs text-slate-600 leading-relaxed">
              Empirical verification pass rate across disjoint merges, same-field conflicts, delete-vs-edits, and idempotent replays.
            </p>
          </div>

          <div className="pt-3 border-t border-slate-100 space-y-1 text-[11px] text-slate-500">
            <div className="font-mono text-[10px]">
              <div>Executed: {conflictStats?.totalExecuted ?? 0} scenarios</div>
              <div>Passed / Failed: <span className="text-emerald-600 font-bold">{conflictStats?.passed ?? 0}</span> / <span className="text-rose-600 font-bold">{conflictStats?.failed ?? 0}</span></div>
            </div>
            <div className="pt-1 text-[10px] text-slate-400 truncate">
              <strong>Run ID:</strong> {conflictStats?.latestRunId || 'None'}
            </div>
          </div>
        </div>

        {/* Metric 5: Interrupted-Sync Recovery */}
        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs flex flex-col justify-between space-y-4">
          <div>
            <div className="flex items-center justify-between text-slate-500 mb-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-700">
                5. Interrupted-Sync Recovery
              </span>
              <RotateCcw className="w-4 h-4 text-teal-500" />
            </div>

            <div className="text-2xl font-bold font-mono tracking-tight my-2">
              {recoveryStats?.recoveryRate !== null && recoveryStats?.recoveryRate !== undefined ? (
                <span className="text-emerald-600">
                  {recoveryStats.recoveryRate.toFixed(1)}%
                </span>
              ) : (
                <span className="text-slate-400 text-lg">Not measured</span>
              )}
            </div>

            <span className="inline-block px-2.5 py-0.5 rounded-full text-xs font-medium bg-teal-50 text-teal-700 border border-teal-200 mb-3">
              Target: 100% cursor resumption
            </span>

            <p className="text-xs text-slate-600 leading-relaxed">
              Validates that network drops mid-stream resume exactly from the last committed change-log sequence cursor without data duplication.
            </p>
          </div>

          <div className="pt-3 border-t border-slate-100 space-y-1 text-[11px] text-slate-500">
            <div className="font-mono text-[10px]">
              <div>Interrupted Cases: {recoveryStats?.totalInterrupted ?? 0}</div>
              <div>Successful Resumptions: {recoveryStats?.successfulRecoveries ?? 0}</div>
            </div>
            <div className="pt-1 text-[10px] text-slate-400">
              <strong>Committed Cursor:</strong> {recoveryStats?.latestCursor || '0 (Initial)'}
            </div>
          </div>
        </div>
      </div>

      {/* Verified Scenario Test Matrix Table */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="p-4 border-b border-slate-100 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Activity className="w-4 h-4 text-emerald-600" />
              Empirically Executed Verification Scenarios
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Results recorded from in-browser benchmark runs and automated integration tests
            </p>
          </div>
          <span className="text-xs font-mono text-slate-400">
            {recentExecutions.length} recorded runs
          </span>
        </div>

        {recentExecutions.length === 0 ? (
          <div className="p-8 text-center text-slate-400 text-xs">
            No test executions recorded in this session. Click &quot;Run In-Browser Verification&quot; above to run the automated verification scenarios.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase tracking-wider text-[10px]">
                <tr>
                  <th className="py-2.5 px-4 font-semibold">Scenario</th>
                  <th className="py-2.5 px-4 font-semibold">Category</th>
                  <th className="py-2.5 px-4 font-semibold">Expected Outcome</th>
                  <th className="py-2.5 px-4 font-semibold">Actual Outcome</th>
                  <th className="py-2.5 px-4 font-semibold">Duration</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Result</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {recentExecutions.map((exec) => (
                  <tr key={exec.id || exec.executionId} className="hover:bg-slate-50/60 transition-colors">
                    <td className="py-2.5 px-4 font-medium text-slate-900">
                      {exec.scenarioName}
                    </td>
                    <td className="py-2.5 px-4">
                      <span className="capitalize px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-slate-600">
                        {exec.category}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-slate-500 max-w-xs truncate" title={exec.expectedOutcome}>
                      {exec.expectedOutcome}
                    </td>
                    <td className="py-2.5 px-4 text-slate-700 max-w-xs truncate" title={exec.actualOutcome}>
                      {exec.actualOutcome}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[11px] text-slate-600">
                      {exec.durationMs} ms
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      {exec.passed ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                          <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                          PASS
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold bg-rose-50 text-rose-700 border border-rose-200">
                          <XCircle className="w-3 h-3 text-rose-600" />
                          FAIL
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Raw Telemetry Event Stream Table */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="p-4 border-b border-slate-100 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Clock className="w-4 h-4 text-sky-600" />
              Live Diagnostic Telemetry Stream
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Granular event records capturing payload sizes, monotonic latency, and protocol status (PHI redacted)
            </p>
          </div>
          <span className="text-xs font-mono text-slate-400">
            {recentEvents.length} events logged
          </span>
        </div>

        {recentEvents.length === 0 ? (
          <div className="p-8 text-center text-slate-400 text-xs">
            No telemetry events recorded yet. Perform a patient edit or click &quot;Sync Now&quot; to emit live diagnostic events.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs font-mono">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase tracking-wider text-[10px] font-sans">
                <tr>
                  <th className="py-2 px-4 font-semibold">Event Type</th>
                  <th className="py-2 px-4 font-semibold">Time</th>
                  <th className="py-2 px-4 font-semibold">Duration</th>
                  <th className="py-2 px-4 font-semibold">Req / Res Bytes</th>
                  <th className="py-2 px-4 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-[11px]">
                {recentEvents.map((evt) => (
                  <tr key={evt.id || evt.eventId} className="hover:bg-slate-50/60 transition-colors">
                    <td className="py-2 px-4 font-bold text-slate-900">
                      {evt.eventType}
                    </td>
                    <td className="py-2 px-4 text-slate-500 font-sans text-xs">
                      {new Date(evt.timestamp).toLocaleTimeString()}
                    </td>
                    <td className="py-2 px-4 text-slate-600">
                      {evt.durationMs !== undefined ? `${evt.durationMs} ms` : '—'}
                    </td>
                    <td className="py-2 px-4 text-slate-600">
                      {evt.requestJsonUtf8Bytes !== undefined || evt.responseJsonUtf8Bytes !== undefined
                        ? `${evt.requestJsonUtf8Bytes ?? 0} B / ${evt.responseJsonUtf8Bytes ?? 0} B`
                        : '—'}
                    </td>
                    <td className="py-2 px-4">
                      <span
                        className={`inline-block px-2 py-0.5 rounded text-[10px] font-semibold font-sans ${
                          evt.status === 'success'
                            ? 'bg-emerald-50 text-emerald-700'
                            : evt.status === 'duplicate'
                            ? 'bg-slate-100 text-slate-700'
                            : evt.status === 'conflict'
                            ? 'bg-amber-50 text-amber-700'
                            : evt.status === 'in_progress'
                            ? 'bg-sky-50 text-sky-700'
                            : 'bg-rose-50 text-rose-700'
                        }`}
                      >
                        {evt.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
