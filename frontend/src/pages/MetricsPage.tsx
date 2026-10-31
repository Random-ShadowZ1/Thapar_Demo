import React, { useState } from 'react';
import {
  ShieldCheck,
  Zap,
  HardDrive,
  GitMerge,
  RotateCcw,
  Play,
  RotateCw,
  Trash2,
  Clock,
  Activity,
} from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../offline/db.js';
import { metricsService } from '../features/metrics/metrics.service.js';
import { telemetryService } from '../features/metrics/telemetry.service.js';
import savedReport from '../../../docs/demo/RELIABILITY_TEST_RESULTS.json';
import { triggerSyncNow } from '../offline/repository.js';

export const MetricsPage: React.FC = () => {
  const [showReport, setShowReport] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);

  // Live subscription to aggregated metrics report
  const report = useLiveQuery(() => metricsService.getMetricsReport(), []);

  const recentExecutions = savedReport.scenarios.filter(scenario => ['idempotency_sequential_replay', 'idempotency_lost_ack_recovery', 'resumable_pull_cursor_recovery', 'device_loss_bootstrap_recovery', 'conflict_case_a_disjoint_merge', 'conflict_case_b_same_field_collision'].includes(scenario.scenarioId)).map((scenario, index) => ({ ...scenario, id: index + 1, executionId: `${savedReport.testRunId}:${scenario.scenarioId}` }));

  // Live subscription to raw telemetry events
  const recentEvents = useLiveQuery(
    () => db.telemetryEvents.reverse().limit(12).toArray(),
    []
  ) || [];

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
  const pushLatency = report?.fullSyncLatency;
  const bytesStats = report?.bytesPerSync;
  const conflictCases = savedReport.scenarios.filter(scenario => scenario.category === 'conflict');
  const recoveredCases = savedReport.scenarios.filter(scenario => scenario.scenarioId === 'resumable_pull_cursor_recovery');
  const conflictStats = {
    totalExecuted: conflictCases.length, passed: conflictCases.filter(item => item.passed).length,
    failed: conflictCases.filter(item => !item.passed).length,
    correctnessRate: conflictCases.length ? conflictCases.filter(item => item.passed).length / conflictCases.length * 100 : null,
    latestRunId: savedReport.testRunId,
  };
  const recoveryStats = {
    totalInterrupted: recoveredCases.length, successfulRecoveries: recoveredCases.filter(item => item.passed).length,
    recoveryRate: recoveredCases.length ? recoveredCases.filter(item => item.passed).length / recoveredCases.length * 100 : null,
    latestCursor: report?.recoveryStats.latestCursor,
  };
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
            Live device measurements · Separately dated automated reliability report
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setShowReport(value => !value)}
            aria-expanded={showReport}
            className="inline-flex items-center gap-2 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-300 text-white text-xs font-semibold rounded-lg shadow-xs transition-colors"
          >
            <Play className="w-3.5 h-3.5" />
            {showReport ? 'Hide reliability report' : 'View reliability report'}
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

      <p className="rounded-lg border border-slate-200 bg-white p-3 text-xs leading-relaxed text-slate-600">
        The first three cards measure this device. Conflict and recovery results come from a saved automated test run: <strong>{savedReport.passed}/{savedReport.totalScenarios} passed</strong>, {new Date(savedReport.timestamp).toLocaleString()}. Viewing this report does not run new tests or interrupt your records.
      </p>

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
                2. Sync attempt duration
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
              Measured on this device and connection
            </span>

            <p className="text-xs text-slate-600 leading-relaxed">
              Elapsed time for a sync attempt, including patient changes and community data.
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
              <strong>Samples:</strong> {pushLatency?.count ?? 0} recorded sync attempts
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
              JSON payload estimate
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
              Pass rate for conflict scenarios in the dated automated report above.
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
              Result of the saved interrupted-download test. The cursor below belongs to this device, separately from that test.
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
      {showReport && <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="p-4 border-b border-slate-100 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Activity className="w-4 h-4 text-emerald-600" />
              Saved automated reliability scenarios
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Actual test output from the dated report above; these are not live browser simulations.
            </p>
          </div>
          <span className="text-xs font-mono text-slate-400">
            {recentExecutions.length} scenarios
          </span>
        </div>

        <div className="grid gap-3 p-4 md:grid-cols-2">
          {recentExecutions.map(item => <article key={item.executionId} className="rounded-lg border border-slate-200 p-3">
            <div className="flex items-start justify-between gap-3"><h4 className="text-xs font-semibold text-slate-900">{item.scenarioName}</h4><span className={`shrink-0 rounded px-2 py-0.5 text-[10px] font-bold ${item.passed ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'}`}>{item.passed ? 'PASS' : 'FAIL'}</span></div>
            <p className="mt-2 text-xs leading-relaxed text-slate-500">{item.expectedOutcome}</p>
            <p className="mt-2 text-xs leading-relaxed text-slate-700">{item.actualOutcome}</p>
          </article>)}
        </div>
      </div>}

      <details className="space-y-3"><summary className="cursor-pointer text-xs font-medium text-slate-500">Technical telemetry (optional)</summary>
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
      </details>
    </div>
  );
};
