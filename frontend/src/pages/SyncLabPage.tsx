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
  Compass,
  FastForward,
  Play,
  RotateCcw,
  BarChart3,
  Plus,
  GitMerge,
  Users,
} from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../offline/db.js';
import { getDeviceId } from '../offline/deviceId.js';
import { useConnectivity } from '../offline/connectivity.js';
import { syncEngine } from '../offline/syncEngine.js';
import { triggerSyncNow, getLocalHlc } from '../offline/repository.js';
import { CampaignTags } from '../components/common/CampaignTags.js';
import { CrdtService } from '../offline/crdtService.js';
import { HybridLogicalClock, type HLCTimestamp } from '@syncbridge/shared';
import type { PendingOperation, SyncEventRecord } from '../offline/types.js';

interface HLCDemoEvent {
  id: string;
  label: string;
  hlc: HLCTimestamp;
  physicalTimeUsed: string;
  notes: string;
}

export const SyncLabPage: React.FC = () => {
  const deviceId = getDeviceId();
  const connectivity = useConnectivity();
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  // =========================================================================
  // HLC Interactive Demonstration State
  // =========================================================================
  const [demoClock] = useState(() => new HybridLogicalClock(deviceId));
  const [currentHLC, setCurrentHLC] = useState<HLCTimestamp>(() => getLocalHlc().now());
  const [skewMinutes, setSkewMinutes] = useState<number>(0);
  const [hlcHistory, setHlcHistory] = useState<HLCDemoEvent[]>([]);

  // =========================================================================
  // G-Counter CRDT Interactive State
  // =========================================================================
  const counterRecord = useLiveQuery(() => db.crdtCounters?.get('community_outreach_visits'));
  const [isCounterSyncing, setIsCounterSyncing] = useState(false);
  const [counterSyncMsg, setCounterSyncMsg] = useState<string | null>(null);

  const localCounterCounts = counterRecord?.counts || {};
  const localCounterValue = localCounterCounts[deviceId] || 0;
  const globalCounterTotal = Object.values(localCounterCounts).reduce((sum, n) => sum + n, 0);

  const handleIncrementCounter = async (amount: number) => {
    try {
      await CrdtService.increment('community_outreach_visits', amount);
    } catch (err: any) {
      console.error('Failed to increment G-Counter:', err);
    }
  };

  const handleSyncCounter = async () => {
    if (isCounterSyncing) return;
    setIsCounterSyncing(true);
    setCounterSyncMsg('Merging G-Counter across replicas...');
    try {
      const res = await CrdtService.syncCounter('community_outreach_visits');
      if (res.success) {
        setCounterSyncMsg(`Merged successfully! Global total: ${res.total} visits across replicas.`);
      } else {
        setCounterSyncMsg('Counter retained locally. Reconnect, then click Synchronize Counter to retry.');
      }
    } catch (err: any) {
      setCounterSyncMsg(`Sync failed: ${err.message}`);
    } finally {
      setIsCounterSyncing(false);
      setTimeout(() => setCounterSyncMsg(null), 5000);
    }
  };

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

  // Trigger an event with current physical clock + simulated skew
  const handleGenerateHLCEvent = (label: string) => {
    const skewedPhysicalTime = Date.now() + skewMinutes * 60 * 1000;
    const newHlc = demoClock.now(skewedPhysicalTime);
    setCurrentHLC(newHlc);

    const eventRecord: HLCDemoEvent = {
      id: `hlc_evt_${Date.now()}`,
      label,
      hlc: newHlc,
      physicalTimeUsed: new Date(skewedPhysicalTime).toLocaleTimeString(),
      notes:
        skewMinutes < 0
          ? `Clock skewed backward by ${Math.abs(skewMinutes)} min! Logical counter incremented to ${newHlc.logicalCounter} to preserve strict causality.`
          : `Normal clock progression. Logical counter: ${newHlc.logicalCounter}.`,
    };

    setHlcHistory((prev) => [eventRecord, ...prev.slice(0, 9)]);
  };

  // Simulate receiving a remote message from Worker B
  const handleSimulateRemoteHLCReceive = () => {
    // Generate a remote timestamp from worker-B that has higher wall time or counter
    const remoteHlc: HLCTimestamp = {
      wallTimeMs: Date.now() + 15000, // 15 seconds in future
      logicalCounter: 2,
      replicaId: 'worker-B',
    };

    const mergedHlc = demoClock.update(remoteHlc, Date.now());
    setCurrentHLC(mergedHlc);

    const eventRecord: HLCDemoEvent = {
      id: `hlc_remote_${Date.now()}`,
      label: 'Received Remote Message from Worker B',
      hlc: mergedHlc,
      physicalTimeUsed: new Date().toLocaleTimeString(),
      notes: `Remote clock (${remoteHlc.replicaId}) merged. Local clock advanced to max(wallTime, remote) + logical increment.`,
    };

    setHlcHistory((prev) => [eventRecord, ...prev.slice(0, 9)]);
  };

  const handleResetHLC = () => {
    setSkewMinutes(0);
    const resetHlc = demoClock.now(Date.now());
    setCurrentHLC(resetHlc);
    setHlcHistory([]);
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
            Replication Engine · Real-Time Telemetry · Hybrid Logical Clock (HLC) & Causality
          </p>
        </div>

        <div className="flex items-center gap-2">
          {/* Simulate Offline Button */}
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

      {/* Top Telemetry Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Pending Operations */}
        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider">Pending Operations</span>
            <Layers className="w-5 h-5 text-amber-500" />
          </div>
          <div className="text-2xl font-bold text-slate-900">{pendingCount}</div>
          <p className="text-xs text-slate-500 mt-1">Waiting in local outbox</p>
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
          <p className="text-xs text-slate-500 mt-1">MongoDB Atlas connected</p>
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
          <p className="text-xs text-slate-500 mt-1">Server idempotency receipts</p>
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
          <p className="text-xs text-slate-500 mt-1">Safe field collisions detected</p>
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

      {/* ========================================================================= */}
      {/* HYBRID LOGICAL CLOCK (HLC) & CAUSALITY INSPECTOR                           */}
      {/* ========================================================================= */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-6 space-y-6">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 border-b border-slate-100 pb-5">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
              <Compass className="w-3.5 h-3.5 text-emerald-600" />
              Distributed Systems · Causality Engine (Kulkarni et al.)
            </div>
            <h3 className="text-xl font-bold tracking-tight text-slate-900 flex items-center gap-2">
              Hybrid Logical Clock (HLC) Live Inspector
            </h3>
            <p className="text-xs text-slate-500 max-w-2xl leading-relaxed">
              In last-mile rural clinics, device physical clocks can be wrong, desynchronized, or manipulated. RelayNova uses HLC to guarantee strict monotonic causal ordering across offline replicas without trusting client wall clocks.
            </p>
          </div>

          <div className="flex items-center gap-2 self-start md:self-auto">
            <button
              onClick={handleResetHLC}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-lg border border-slate-300 transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset Clock
            </button>
          </div>
        </div>

        {/* Current Active HLC Metric Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-1">
            <span className="text-[11px] uppercase tracking-wider text-slate-500 font-semibold">Physical Wall Time (pt)</span>
            <div className="text-lg font-mono font-bold text-slate-900">
              {new Date(currentHLC.wallTimeMs).toLocaleTimeString()}
            </div>
            <div className="text-[11px] font-mono text-slate-500">
              {currentHLC.wallTimeMs} ms
            </div>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-1">
            <span className="text-[11px] uppercase tracking-wider text-slate-500 font-semibold">Logical Counter (c)</span>
            <div className="text-lg font-mono font-bold text-amber-600">
              {currentHLC.logicalCounter}
            </div>
            <div className="text-[11px] text-slate-500">
              {currentHLC.logicalCounter === 0 ? 'Normal monotonic time' : 'Clock skew / sub-ms tick active'}
            </div>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-1">
            <span className="text-[11px] uppercase tracking-wider text-slate-500 font-semibold">Replica Identifier</span>
            <div className="text-sm font-mono font-bold text-emerald-700 truncate" title={currentHLC.replicaId}>
              {currentHLC.replicaId}
            </div>
            <div className="text-[11px] text-slate-500">
              Deterministic tie-breaker
            </div>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-1">
            <span className="text-[11px] uppercase tracking-wider text-slate-500 font-semibold">Full HLC Vector</span>
            <div className="text-xs font-mono font-semibold text-sky-700 truncate" title={HybridLogicalClock.format(currentHLC)}>
              {HybridLogicalClock.format(currentHLC)}
            </div>
            <div className="text-[11px] text-emerald-700 font-semibold">
              Strict total ordering: (l, c, id)
            </div>
          </div>
        </div>

        {/* Interactive Causality Simulation Controls */}
        <div className="bg-slate-50 rounded-xl p-5 border border-slate-200 space-y-4">
          <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
            <div>
              <div className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                <Play className="w-4 h-4 text-emerald-600" />
                Live Causality & Clock Skew Experiment
              </div>
              <p className="text-xs text-slate-500">
                Demonstrates how HLC handles physical clock skew and rewind without violating event causality.
              </p>
            </div>

            {/* Skew Selector */}
            <div className="flex items-center gap-2 bg-white p-1.5 rounded-lg border border-slate-200 text-xs shadow-xs">
              <span className="text-slate-600 font-medium px-2">Simulate Clock Skew:</span>
              <button
                onClick={() => setSkewMinutes(0)}
                className={`px-2.5 py-1 rounded font-semibold transition-colors ${
                  skewMinutes === 0 ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Normal (0)
              </button>
              <button
                onClick={() => setSkewMinutes(-10)}
                className={`px-2.5 py-1 rounded font-semibold transition-colors ${
                  skewMinutes === -10 ? 'bg-rose-600 text-white' : 'text-slate-600 hover:text-rose-600'
                }`}
              >
                -10 Min (Backward)
              </button>
              <button
                onClick={() => setSkewMinutes(10)}
                className={`px-2.5 py-1 rounded font-semibold transition-colors ${
                  skewMinutes === 10 ? 'bg-sky-600 text-white' : 'text-slate-600 hover:text-sky-600'
                }`}
              >
                +10 Min (Forward)
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              onClick={() => handleGenerateHLCEvent('Action A: Vitals Recorded')}
              className="inline-flex items-center gap-2 px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-lg shadow-xs transition-colors"
            >
              <Play className="w-3.5 h-3.5" />
              1. Generate Local Event (Tick HLC)
            </button>

            <button
              onClick={() => handleSimulateRemoteHLCReceive()}
              className="inline-flex items-center gap-2 px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold rounded-lg shadow-xs transition-colors"
            >
              <FastForward className="w-3.5 h-3.5" />
              2. Merge Remote Message from Worker B
            </button>
          </div>

          {/* Event Stream History */}
          {hlcHistory.length > 0 && (
            <div className="mt-4 pt-3 border-t border-slate-200 space-y-2">
              <div className="text-xs font-semibold uppercase text-slate-500 tracking-wider">
                Generated HLC Sequence (Most recent first)
              </div>
              <div className="space-y-1.5 max-h-48 overflow-y-auto font-mono text-xs">
                {hlcHistory.map((item, index) => (
                  <div
                    key={item.id}
                    className="p-2.5 bg-white rounded-lg border border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-2 shadow-xs"
                  >
                    <div className="flex items-center gap-2 text-slate-900">
                      <span className="w-5 h-5 rounded-full bg-slate-100 flex items-center justify-center text-[10px] text-slate-600 font-bold">
                        {index + 1}
                      </span>
                      <span className="font-semibold">{item.label}</span>
                      <span className="text-slate-400 text-[11px]">[{item.physicalTimeUsed}]</span>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="px-2 py-0.5 rounded bg-sky-50 text-sky-700 text-[11px] border border-sky-200">
                        {HybridLogicalClock.format(item.hlc)}
                      </span>
                      <span className="text-amber-700 text-[11px] font-sans font-medium">
                        {item.notes}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Key Architecture Callout */}
          <div className="p-3.5 bg-amber-50 rounded-lg border border-amber-200 text-xs text-amber-900 space-y-1">
            <div className="font-semibold text-amber-950 flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-emerald-600" />
              Clinical Safety & Causality Invariant:
            </div>
            <p className="leading-relaxed text-amber-900">
              <strong>Why HLC alone does not resolve clinical conflicts:</strong> HLC preserves the order of causally related events (A &rarr; B); it does not identify concurrency. However, if two practitioners offline concurrently edit the same allergy field, choosing the higher HLC is dangerous in healthcare (&quot;last-write-wins is unsafe for clinical records&quot;). Thus, RelayNova uses HLC for causal audit logging, but enforces <strong>per-field server revisions and explicit clinical reconciliation</strong> for patient safety.
            </p>
          </div>
        </div>
      </div>

      <CampaignTags />

      {/* G-Counter CRDT Interactive Demonstration */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="p-5 border-b border-slate-100 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-indigo-100 text-indigo-800">
                CRDT Component
              </span>
              <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-emerald-100 text-emerald-800">
                Component-Wise Maximum Merge
              </span>
            </div>
            <h3 className="font-semibold text-slate-900 text-lg flex items-center gap-2 mt-1">
              <BarChart3 className="w-5 h-5 text-indigo-600" />
              Non-Clinical Community Healthcare Activity Tracker (G-Counter CRDT)
            </h3>
            <p className="text-xs text-slate-500 max-w-2xl leading-relaxed mt-0.5">
              Tracks outreach visits and health campaign tallies across offline health workers without merge conflicts. Each worker increments their local replica vector component; synchronizing computes component-wise maximum <code>max(A[r], B[r])</code>. Replays and duplicate merges are strictly idempotent.
            </p>
          </div>

          <div className="flex items-center gap-2 self-start md:self-auto">
            <button
              onClick={handleSyncCounter}
              disabled={isCounterSyncing}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold rounded-lg shadow-xs transition-colors"
            >
              <GitMerge className={`w-3.5 h-3.5 ${isCounterSyncing ? 'animate-spin' : ''}`} />
              {isCounterSyncing ? 'Merging...' : 'Synchronize Counter'}
            </button>
          </div>
        </div>

        {counterSyncMsg && (
          <div className="mx-5 mt-4 p-3 bg-indigo-50 border border-indigo-200 text-indigo-900 text-xs rounded-lg flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-indigo-600 shrink-0" />
            <span>{counterSyncMsg}</span>
          </div>
        )}

        <div className="p-5 space-y-4">
          {/* Active Counters Metric Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-indigo-50/50 border border-indigo-100 rounded-xl p-4 space-y-1">
              <span className="text-[11px] uppercase tracking-wider text-indigo-600 font-semibold">Total Community Visits</span>
              <div className="text-2xl font-mono font-bold text-indigo-950">
                {globalCounterTotal} <span className="text-sm font-sans font-normal text-indigo-700">visits</span>
              </div>
              <div className="text-[11px] text-indigo-600">
                Converged sum across all replicas: &sum; counts[r]
              </div>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-1">
              <span className="text-[11px] uppercase tracking-wider text-slate-500 font-semibold">This Device Local Component</span>
              <div className="text-2xl font-mono font-bold text-slate-900">
                {localCounterValue} <span className="text-sm font-sans font-normal text-slate-500">recorded</span>
              </div>
              <div className="text-[11px] text-slate-500 font-mono truncate" title={deviceId}>
                Replica: {deviceId.substring(0, 16)}...
              </div>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-1">
              <span className="text-[11px] uppercase tracking-wider text-slate-500 font-semibold">Active Replica Vectors</span>
              <div className="text-2xl font-mono font-bold text-emerald-700">
                {Object.keys(localCounterCounts).length || 1} <span className="text-sm font-sans font-normal text-slate-500">replicas</span>
              </div>
              <div className="text-[11px] text-slate-500">
                Participating independent workers
              </div>
            </div>
          </div>

          {/* Interactive Local Increment Controls */}
          <div className="bg-slate-50 rounded-xl p-4 border border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                <Users className="w-4 h-4 text-indigo-600" />
                Record Offline Field Outreach (Local Mutation)
              </div>
              <div className="text-[11px] text-slate-500">
                Increments your local replica counter immediately in IndexedDB without waiting for server connectivity.
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={() => handleIncrementCounter(1)}
                className="inline-flex items-center gap-1 px-3 py-1.5 bg-white hover:bg-slate-100 text-slate-800 text-xs font-semibold rounded-lg border border-slate-300 shadow-xs transition-colors"
              >
                <Plus className="w-3.5 h-3.5 text-indigo-600" />
                +1 Local Visit
              </button>
              <button
                onClick={() => handleIncrementCounter(5)}
                className="inline-flex items-center gap-1 px-3 py-1.5 bg-white hover:bg-slate-100 text-slate-800 text-xs font-semibold rounded-lg border border-slate-300 shadow-xs transition-colors"
              >
                <Plus className="w-3.5 h-3.5 text-indigo-600" />
                +5 Campaign Visits
              </button>
            </div>
          </div>

          {/* Breakdown Vector Table */}
          {Object.keys(localCounterCounts).length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-700 flex items-center justify-between">
                <span>Per-Replica State Vector (State-Based CvRDT Component Breakdown)</span>
                <span className="font-mono text-[11px] text-slate-500">counts[replicaId]</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                {Object.entries(localCounterCounts).map(([replica, count]) => (
                  <div
                    key={replica}
                    className={`p-2.5 rounded-lg border text-xs flex items-center justify-between ${
                      replica === deviceId
                        ? 'bg-indigo-50/70 border-indigo-200 text-indigo-950 font-semibold'
                        : 'bg-white border-slate-200 text-slate-800'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 truncate">
                      <span className={`w-2 h-2 rounded-full ${replica === deviceId ? 'bg-indigo-600' : 'bg-slate-400'}`} />
                      <span className="font-mono truncate" title={replica}>
                        {replica === deviceId ? 'This Device (Local)' : replica.substring(0, 16) + '...'}
                      </span>
                    </div>
                    <span className="font-mono font-bold text-sm px-2 py-0.5 rounded bg-white/80 border border-slate-200">
                      {count}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Clinical Isolation Callout */}
          <div className="p-3.5 bg-indigo-50/60 rounded-lg border border-indigo-200 text-xs text-indigo-950 space-y-1">
            <div className="font-semibold flex items-center gap-1.5 text-indigo-900">
              <ShieldCheck className="w-4 h-4 text-indigo-600" />
              Clinical Data Safety Boundary:
            </div>
            <p className="leading-relaxed text-indigo-900/90">
              <strong>CRDT Safety Guarantee:</strong> Automatic CRDT state merging is limited to non-clinical activity counters and campaign tags. Patient clinical fields (diagnosis, blood group, allergies, medications) never use automatic CRDT or Last-Write-Wins merging; they are governed by explicit field-revision conflict detection and clinical reviewer reconciliation.
            </p>
          </div>
        </div>
      </div>

      {/* Real Synchronization Events Feed */}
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

      {/* Actual Pending Operations Table with HLC Timestamps */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="p-5 border-b border-slate-100 flex items-center justify-between">
          <div>
            <h3 className="font-semibold text-slate-900 text-base flex items-center gap-2">
              <Layers className="w-4 h-4 text-emerald-600" />
              Pending Operations Outbox (<code>pendingOperations</code>)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Live queries directly from IndexedDB · Carries persistent operationId and HLC vector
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
                <th className="py-3 px-4">HLC / Base Rev</th>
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
                      {op.hlc ? (
                        <span className="text-indigo-600 font-semibold" title={HybridLogicalClock.format(op.hlc)}>
                          {op.hlc.logicalCounter > 0 ? `HLC:${op.hlc.logicalCounter}` : 'HLC:0'} (rev {op.baseRevision})
                        </span>
                      ) : (
                        `rev ${op.baseRevision}`
                      )}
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
