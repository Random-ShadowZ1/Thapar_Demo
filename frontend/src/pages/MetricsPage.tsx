import React from 'react';
import {
  ShieldCheck,
  Zap,
  Activity,
  HardDrive,
  GitMerge,
  RotateCcw,
} from 'lucide-react';

export const MetricsPage: React.FC = () => {
  const plannedMetrics = [
    {
      id: 'data-loss',
      name: 'Unaccounted Operation Rate',
      icon: ShieldCheck,
      value: 'Not measured yet',
      target: 'Target: 0.00% after reconciliation',
      formula: 'unaccounted valid actions / total valid actions * 100',
      source: 'Client action ledger vs server receipts & unresolved conflicts',
      description:
        'Verifies that no user action is silently discarded during network partitions or concurrent write races.',
    },
    {
      id: 'push-latency',
      name: 'Push Sync Round-Trip Latency',
      icon: Zap,
      value: 'Not measured yet',
      target: 'Target: < 500ms over 3G profile',
      formula: 'ackReceivedAt - requestStartedAt (median & p95)',
      source: 'Browser performance.now() instrumentation around fetch',
      description:
        'Measures the elapsed duration for a client outbox mutation to be acknowledged by the Express sync protocol.',
    },
    {
      id: 'e2e-propagation',
      name: 'End-to-End Replica Convergence',
      icon: Activity,
      value: 'Not measured yet',
      target: 'Target: Immediate on delta pull',
      formula: 'remoteDeviceAppliedAt - localActionCommittedAt',
      source: 'Multi-profile benchmark harness timestamps',
      description:
        'Duration for an accepted mutation on Profile A to be visible in Profile B after delta synchronization.',
    },
    {
      id: 'wire-bytes',
      name: 'Transfer Payload Volume',
      icon: HardDrive,
      value: 'Not measured yet',
      target: 'Target: < 2 KB per standard delta page',
      formula: 'UTF-8 byte length of request + response JSON',
      source: 'TextEncoder().encode(JSON.stringify(payload)).length',
      description:
        'Tracks serialization efficiency over low-bandwidth last-mile cellular links.',
    },
    {
      id: 'conflict-correctness',
      name: 'Conflict Detection Accuracy',
      icon: GitMerge,
      value: 'Not measured yet',
      target: 'Target: 100% on tested test matrix',
      formula: 'correct scenario outcomes / executed conflict tests * 100',
      source: 'Automated test suite (TEST_MATRIX.md)',
      description:
        'Ensures that overlapping same-field concurrent edits are consistently surfaced without unsafe overwrites.',
    },
    {
      id: 'recovery-rate',
      name: 'Interrupted Sync Recovery',
      icon: RotateCcw,
      value: 'Not measured yet',
      target: 'Target: 100% cursor resumption',
      formula: 'recovered cases / injected interruption cases * 100',
      source: 'Fault injection test runner',
      description:
        'Validates that network drops mid-transfer do not cause missed records or corrupted replication cursors.',
    },
  ];

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div>
        <h2 className="text-2xl font-bold tracking-tight text-slate-900">
          Engine Verification & Quality Metrics
        </h2>
        <p className="text-sm text-slate-500 mt-1">
          Empirical instrumentation · Strictly measured data only · Zero invented statistics
        </p>
      </div>

      {/* Engineering Standards Banner */}
      <div className="bg-slate-900 text-slate-200 p-5 rounded-xl border border-slate-800 shadow-xs flex items-start gap-4">
        <ShieldCheck className="w-6 h-6 text-emerald-400 shrink-0 mt-0.5" />
        <div className="space-y-1">
          <h3 className="font-semibold text-white text-sm">
            Measurement Integrity Policy (BIOS PS05)
          </h3>
          <p className="text-xs text-slate-300 leading-relaxed">
            In accordance with engineering integrity standards, <strong>SyncBridge does not display fabricated performance statistics or decorative graphs</strong>. The cards below indicate "Not measured yet". Real numerical benchmarks will be collected in Phase 3 using the automated test suite and live Chrome DevTools network throttling.
          </p>
        </div>
      </div>

      {/* Metrics Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {plannedMetrics.map((metric) => {
          const Icon = metric.icon;
          return (
            <div
              key={metric.id}
              className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs flex flex-col justify-between space-y-4"
            >
              <div>
                <div className="flex items-center justify-between text-slate-500 mb-2">
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-700">
                    {metric.name}
                  </span>
                  <Icon className="w-4 h-4 text-slate-400" />
                </div>

                <div className="text-xl font-bold text-slate-400 font-mono tracking-tight my-2">
                  {metric.value}
                </div>

                <span className="inline-block px-2.5 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-600 border border-slate-200 mb-3">
                  {metric.target}
                </span>

                <p className="text-xs text-slate-600 leading-relaxed">
                  {metric.description}
                </p>
              </div>

              <div className="pt-3 border-t border-slate-100 space-y-1 text-[11px] text-slate-400">
                <div>
                  <strong className="text-slate-600">Formula:</strong>{' '}
                  <code className="text-slate-700">{metric.formula}</code>
                </div>
                <div>
                  <strong className="text-slate-600">Source:</strong> {metric.source}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

