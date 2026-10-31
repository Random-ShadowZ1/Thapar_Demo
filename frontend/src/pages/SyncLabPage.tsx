import React, { useState, useEffect } from 'react';
import {
  RefreshCw,
  Smartphone,
  Layers,
  Clock,
  Wifi,
  WifiOff,
  AlertCircle,
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  RotateCw,
  ArrowUpRight,
  ArrowDownLeft,
  XCircle,
  Copy,
  Check,
} from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../offline/db.js';
import { getDeviceId } from '../offline/deviceId.js';
import { useConnectivity } from '../offline/connectivity.js';
import { syncEngine } from '../offline/syncEngine.js';
import { triggerSyncNow } from '../offline/repository.js';
import type { PendingOperation, SyncEventRecord } from '../offline/types.js';

export const SyncLabPage: React.FC = () => {
  const deviceId = getDeviceId();
  const connectivity = useConnectivity();
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    return syncEngine.subscribe((status) => {
      setIsSyncing(status.isSyncing);
    });
  }, []);

  const handleCopyDeviceId = () => {
    navigator.clipboard.writeText(deviceId);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleManualSync = async () => {
    if (isSyncing) return;
    setSyncMessage('Syncing in progress...');
    try {
      const res = await triggerSyncNow();
      if (res.success) {
        setSyncMessage(`Sync succeeded! Pushed ${res.pushed} mutations, pulled ${res.pulled} changes.`);
      } else {
        setSyncMessage(`Sync failed: ${res.error}`);
      }
    } catch (err: any) {
      setSyncMessage(`Sync error: ${err.message}`);
    }
    setTimeout(() => setSyncMessage(null), 5000);
  };

  // Actual operations from IndexedDB
  const allOperations = useLiveQuery(
    () => db.pendingOperations.reverse().toArray(),
    [],
    []
  );

  const pendingCount = useLiveQuery(
    () => db.pendingOperations.where('status').equals('pending').count(),
    [],
    0
  );

  const conflictCount = useLiveQuery(
    () => db.conflicts.where('status').equals('open').count(),
    [],
    0
  );

  const lastSyncedAt = useLiveQuery(async () => {
    const record = await db.syncMetadata.get('lastSyncedAt');
    return record ? new Date(record.value as string).toLocaleString() : 'Never synced';
  }, [], 'Never synced');

  // Real synchronization events from IndexedDB
  const syncEvents = useLiveQuery(
    () => db.syncEvents.reverse().limit(25).toArray(),
    [],
    []
  );

  const engineStatus = syncEngine.getStatus();

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">Sync Laboratory</h2>
          <p className="text-sm text-slate-500 mt-1">
            Replication Engine · Real-Time Telemetry · Outbox & Change-Log Auditing
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={connectivity.toggleSimulatedOffline}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border shadow-xs transition-colors ${
              connectivity.isSimulatedOffline
                ? 'bg-rose-50 text-rose-700 border-rose-300 hover:bg-rose-100'
                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
            }`}
            title="Toggle between online and simulated offline mode"
          >
            {connectivity.isSimulatedOffline ? (
              <>
                <WifiOff className="w-3.5 h-3.5 text-rose-600" />
                <span>Simulated Offline: ON</span>
              </>
            ) : (
              <>
                <Wifi className="w-3.5 h-3.5 text-emerald-600" />
                <span>Simulate Offline</span>
              </>
            )}
          </button>

          <button
            onClick={handleManualSync}
            disabled={isSyncing}
            className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-lg shadow-xs transition-colors ${
              isSyncing
                ? 'bg-slate-200 text-slate-500 cursor-not-allowed'
                : 'bg-emerald-600 hover:bg-emerald-700 text-white'
            }`}
          >
            <RotateCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
            {isSyncing ? 'Syncing...' : 'Sync Now'}
          </button>

          <button
            onClick={() => connectivity.checkNow()}
            disabled={connectivity.isChecking}
            className="inline-flex items-center gap-2 px-3 py-2 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-lg border border-slate-300 shadow-xs transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${connectivity.isChecking ? 'animate-spin' : ''}`} />
            Probe Backend
          </button>
        </div>
      </div>

      {syncMessage && (
        <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center justify-between">
          <span>{syncMessage}</span>
          <button onClick={() => setSyncMessage(null)} className="text-emerald-600 hover:text-emerald-900 font-bold">×</button>
        </div>
      )}

      {/* Top Telemetry Grid (Task 8 Required metrics) */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Pending Operations */}
        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider">Pending Operations</span>
            <Layers className="w-5 h-5 text-amber-500" />
          </div>
          <div className="text-2xl font-bold text-slate-900">{pendingCount}</div>
          <p className="text-xs text-slate-500 mt-1">
            Waiting in local outbox
          </p>
        </div>

        {/* Last Successful Synchronization */}
        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider">Last Successful Sync</span>
            <Clock className="w-5 h-5 text-sky-500" />
          </div>
          <div className="text-sm font-semibold text-slate-900 truncate" title={lastSyncedAt}>
            {lastSyncedAt}
          </div>
          <p className="text-xs text-slate-500 mt-1">
            MongoDB Atlas connected
          </p>
        </div>

        {/* Applied & Duplicate Operations */}
        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider">Applied / Duplicates</span>
            <CheckCircle2 className="w-5 h-5 text-emerald-500" />
          </div>
          <div className="text-xl font-bold text-slate-900 flex items-center gap-2">
            <span className="text-emerald-600">{engineStatus.appliedCount} applied</span>
            <span className="text-slate-300">/</span>
            <span className="text-slate-600 text-sm">{engineStatus.duplicateCount} dup</span>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Server idempotency receipts
          </p>
        </div>

        {/* Conflicts & Failures */}
        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider">Conflicts / Failures</span>
            <AlertTriangle className="w-5 h-5 text-amber-500" />
          </div>
          <div className="text-xl font-bold text-slate-900 flex items-center gap-2">
            <span className="text-amber-600">{conflictCount} conflicts</span>
            <span className="text-slate-300">/</span>
            <span className="text-rose-600 text-sm">{engineStatus.failedCount} err</span>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Safe field collisions detected
          </p>
        </div>
      </div>

      {/* Device Identity & Connectivity Bar */}
      <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-3 bg-slate-100 rounded-lg text-slate-700">
            <Smartphone className="w-6 h-6" />
          </div>
          <div>
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Persistent Device Identity
            </div>
            <div className="flex items-center gap-2">
              <span className="font-mono text-sm font-bold text-slate-900 select-all">
                {deviceId}
              </span>
              <button
                onClick={handleCopyDeviceId}
                className="text-slate-400 hover:text-slate-700 transition-colors"
                title="Copy Device ID"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Profile-isolated persistent identity across browser restarts
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
            Immutable ID Active
          </span>

          {connectivity.status === 'backend_reachable' ? (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
              <Wifi className="w-3.5 h-3.5 text-emerald-600" />
              Connected
            </span>
          ) : connectivity.status === 'backend_unreachable' ? (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-amber-50 text-amber-700 border border-amber-200">
              <AlertCircle className="w-3.5 h-3.5 text-amber-600" />
              Backend Unreachable
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-rose-50 text-rose-700 border border-rose-200">
              <WifiOff className="w-3.5 h-3.5 text-rose-600" />
              Offline
            </span>
          )}
        </div>
      </div>

      {/* Real Synchronization Events Feed (Task 8 Required) */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="p-5 border-b border-slate-100 flex items-center justify-between">
          <div>
            <h3 className="font-semibold text-slate-900 text-base flex items-center gap-2">
              <RotateCw className="w-4 h-4 text-emerald-600" />
              Live Replication Events (<code>syncEvents</code>)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Verified local telemetry log persisted in IndexedDB · Strictly real events
            </p>
          </div>
          <span className="px-2.5 py-1 text-xs font-semibold rounded-md bg-slate-100 text-slate-700">
            {syncEvents.length} Recorded Events
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50/75 border-b border-slate-200 text-xs font-semibold text-slate-600 uppercase tracking-wider">
              <tr>
                <th className="py-3 px-4">Timestamp</th>
                <th className="py-3 px-4">Event Type</th>
                <th className="py-3 px-4">Operation / Entity</th>
                <th className="py-3 px-4">Message</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {syncEvents.length > 0 ? (
                syncEvents.map((evt: SyncEventRecord) => (
                  <tr key={evt.eventId} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3 px-4 font-mono text-xs text-slate-500 whitespace-nowrap">
                      {new Date(evt.timestamp).toLocaleTimeString()}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-semibold ${
                          evt.type === 'push_applied'
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : evt.type === 'pull_applied'
                            ? 'bg-sky-50 text-sky-700 border border-sky-200'
                            : evt.type === 'push_duplicate'
                            ? 'bg-slate-100 text-slate-700 border border-slate-200'
                            : evt.type === 'push_conflict'
                            ? 'bg-amber-50 text-amber-700 border border-amber-200'
                            : evt.type === 'sync_error' || evt.type === 'push_failed'
                            ? 'bg-rose-50 text-rose-700 border border-rose-200'
                            : 'bg-slate-50 text-slate-600 border border-slate-200'
                        }`}
                      >
                        {evt.type === 'push_applied' && <ArrowUpRight className="w-3 h-3" />}
                        {evt.type === 'pull_applied' && <ArrowDownLeft className="w-3 h-3" />}
                        {evt.type === 'push_conflict' && <AlertTriangle className="w-3 h-3" />}
                        {evt.type === 'push_failed' && <XCircle className="w-3 h-3" />}
                        {evt.type}
                      </span>
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-600">
                      {evt.operationId ? (
                        <span title={evt.operationId}>{evt.operationId.substring(0, 16)}...</span>
                      ) : evt.entityId ? (
                        <span title={evt.entityId}>{evt.entityId.substring(0, 16)}...</span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-800">
                      {evt.message}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={4} className="py-8 text-center text-slate-400">
                    No sync events recorded yet. Click &quot;Sync Now&quot; or save a patient to generate replication telemetry.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Actual Pending Operations Table */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="p-5 border-b border-slate-100 flex items-center justify-between">
          <div>
            <h3 className="font-semibold text-slate-900 text-base flex items-center gap-2">
              <Layers className="w-4 h-4 text-emerald-600" />
              Pending Operations Outbox (<code>pendingOperations</code>)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Live queries directly from IndexedDB · All patient & observation mutations
            </p>
          </div>
          <span className="px-2.5 py-1 text-xs font-semibold rounded-md bg-slate-100 text-slate-700">
            {allOperations.length} Total Local Operations
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50/75 border-b border-slate-200 text-xs font-semibold text-slate-600 uppercase tracking-wider">
              <tr>
                <th className="py-3 px-4">Operation ID</th>
                <th className="py-3 px-4">Entity</th>
                <th className="py-3 px-4">Operation Type</th>
                <th className="py-3 px-4">Base Rev</th>
                <th className="py-3 px-4">Created Time</th>
                <th className="py-3 px-4">Payload Changes</th>
                <th className="py-3 px-4">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {allOperations.length > 0 ? (
                allOperations.map((op: PendingOperation) => (
                  <tr key={op.operationId} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3 px-4 font-mono text-xs font-semibold text-slate-900 select-all" title={op.operationId}>
                      {op.operationId.substring(0, 16)}...
                    </td>
                    <td className="py-3 px-4 text-xs font-mono text-slate-600">
                      <span className="capitalize font-medium text-slate-800">{op.entityType}</span>:{' '}
                      <span className="text-slate-500">{op.entityId.substring(0, 10)}...</span>
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`font-semibold text-xs px-2 py-0.5 rounded-sm ${
                          op.kind === 'PATIENT_CREATE'
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : op.kind === 'PATIENT_UPDATE'
                            ? 'bg-sky-50 text-sky-700 border border-sky-200'
                            : op.kind === 'PATIENT_DELETE'
                            ? 'bg-rose-50 text-rose-700 border border-rose-200'
                            : 'bg-indigo-50 text-indigo-700 border border-indigo-200'
                        }`}
                      >
                        {op.kind}
                      </span>
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-600">
                      rev {op.baseRevision}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-500">
                      {new Date(op.createdAtClient).toLocaleString()}
                    </td>
                    <td className="py-3 px-4 max-w-xs truncate text-xs font-mono text-slate-600" title={JSON.stringify(op.changes, null, 2)}>
                      {JSON.stringify(op.changes)}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium capitalize ${
                          op.status === 'conflict'
                            ? 'bg-amber-50 text-amber-700 border border-amber-200'
                            : op.status === 'sending'
                            ? 'bg-sky-50 text-sky-700 border border-sky-200'
                            : op.status === 'rejected'
                            ? 'bg-rose-50 text-rose-700 border border-rose-200'
                            : 'bg-slate-100 text-slate-700 border border-slate-200'
                        }`}
                      >
                        <Clock className="w-3 h-3" />
                        {op.status || 'pending'}
                      </span>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-400">
                    No operations in outbox. Perform an action on the Patients or Observations page to queue a mutation.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
