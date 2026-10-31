import React, { useState, useEffect } from 'react';
import {
  Smartphone,
  HardDrive,
  Server,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  XCircle,
  RotateCcw,
} from 'lucide-react';
import { seedLocalDatabaseWithFixtures } from '../offline/fixtures.js';
import { StorageInspector } from '../components/common/StorageInspector.js';
import { syncEngine } from '../offline/syncEngine.js';
import { db } from '../offline/db.js';
import { getDeviceId } from '../offline/deviceId.js';

interface BackendStatus {
  health: {
    status: string;
    uptime?: number;
    timestamp?: string;
  } | null;
  ready: {
    status: string;
    database?: {
      state: string;
      host?: string;
      name?: string;
    };
    error?: string;
  } | null;
  loading: boolean;
  error?: string;
}

export const SettingsPage: React.FC = () => {
  const deviceId = getDeviceId();
  const [recovering, setRecovering] = useState(false);
  const [recoveryMessage, setRecoveryMessage] = useState('');
  const recover = async () => {
    setRecovering(true);
    try {
      const result = await syncEngine.bootstrapFromRemote();
      setRecoveryMessage(`Downloaded ${result.patients} patients and ${result.observations} observations. Locally queued records were preserved.`);
    } catch (error) { setRecoveryMessage(error instanceof Error ? error.message : 'Recovery failed'); }
    finally { setRecovering(false); }
  };

  const [storageEstimate, setStorageEstimate] = useState<{
    usage?: number;
    quota?: number;
    persisted?: boolean;
  }>({});

  const [backendStatus, setBackendStatus] = useState<BackendStatus>({
    health: null,
    ready: null,
    loading: false,
  });

  const checkStorage = async () => {
    if (typeof navigator !== 'undefined' && navigator.storage) {
      try {
        const estimate = await navigator.storage.estimate();
        const persisted = await navigator.storage.persisted();
        setStorageEstimate({
          usage: estimate.usage ? Math.round(estimate.usage / (1024 * 1024)) : 0,
          quota: estimate.quota ? Math.round(estimate.quota / (1024 * 1024)) : 0,
          persisted,
        });
      } catch (e) {
        console.warn('Storage estimate failed:', e);
      }
    }
  };

  const checkBackend = async () => {
    setBackendStatus((prev) => ({ ...prev, loading: true, error: undefined }));
    try {
      // Check /health
      const healthRes = await fetch('/health', { headers: { 'Cache-Control': 'no-cache' } }).catch(() => null);
      let healthData = null;
      if (healthRes && healthRes.ok) {
        const json = await healthRes.json();
        healthData = json.data;
      }

      // Check /ready
      const readyRes = await fetch('/ready', { headers: { 'Cache-Control': 'no-cache' } }).catch(() => null);
      let readyData = null;
      if (readyRes) {
        const json = await readyRes.json();
        readyData = json.data || json.error;
      }

      setBackendStatus({
        health: healthData,
        ready: readyData,
        loading: false,
      });
    } catch (err) {
      setBackendStatus({
        health: null,
        ready: null,
        loading: false,
        error: err instanceof Error ? err.message : 'Failed to reach backend',
      });
    }
  };

  const handleRequestPersistence = async () => {
    if (navigator.storage && navigator.storage.persist) {
      const granted = await navigator.storage.persist();
      alert(`Storage persistence request: ${granted ? 'Granted ✅' : 'Denied / Best-effort ⚠️'}`);
      checkStorage();
    }
  };

  const handleResetFixtures = async () => {
    if (
      confirm(
        'Are you sure you want to restore the local Dexie IndexedDB with initial development baseline?'
      )
    ) {
      await db.transaction('rw', db.tables, async () => {
        for (const table of db.tables) {
          if (table.name !== 'syncMetadata') await table.clear();
        }
        await db.syncMetadata.delete('watermarkCursor');
        await db.syncMetadata.delete('lastSyncedAt');
        await seedLocalDatabaseWithFixtures();
      });
      alert('Local IndexedDB successfully restored to fixture baseline.');
    }
  };

  useEffect(() => {
    checkStorage();
    checkBackend();
  }, []);

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between pb-2 border-b border-[#E2E8E3] gap-3">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-[#24332F]">System Settings</h2>
          <p className="text-xs text-[#69756F] mt-1">
            Device telemetry · Browser storage quotas · Backend service readiness
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Device & Profile Details */}
        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Smartphone className="w-4 h-4 text-emerald-600" />
              Persistent Device Identity
            </h3>
            <span className="text-xs font-mono text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
              Active Identity
            </span>
          </div>

          <div className="space-y-3 text-xs text-slate-600">
            <div className="flex justify-between items-center py-1 border-b border-slate-50">
              <span className="text-slate-400">Stable Device ID:</span>
              <span className="font-mono font-semibold text-slate-900 select-all">{deviceId}</span>
            </div>
            <div className="flex justify-between items-center py-1 border-b border-slate-50">
              <span className="text-slate-400">Persistence Mechanism:</span>
              <span className="font-semibold text-slate-800">IndexedDB + localStorage</span>
            </div>
            <div className="flex justify-between items-center py-1 border-b border-slate-50">
              <span className="text-slate-400">Operating Clinic ID:</span>
              <span className="font-semibold text-slate-800">demo-clinic</span>
            </div>
            <div className="flex justify-between items-center py-1 border-b border-slate-50">
              <span className="text-slate-400">Assigned Worker:</span>
              <span className="font-medium text-slate-800">Worker A (Community Health)</span>
            </div>
            <div className="flex justify-between items-center py-1 border-b border-slate-50">
              <span className="text-slate-400">Browser Environment:</span>
              <span className="text-slate-700 truncate max-w-xs">{navigator.userAgent}</span>
            </div>
            <div className="flex justify-between items-center py-1">
              <span className="text-slate-400">Profile Isolation:</span>
              <span className="text-emerald-700 font-medium">Independent IndexedDB per Profile</span>
            </div>
          </div>
        </div>

        {/* Local Browser Storage Quota */}
        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <HardDrive className="w-4 h-4 text-indigo-600" />
              Browser IndexedDB Storage
            </h3>
            <button
              onClick={checkStorage}
              className="text-xs text-slate-500 hover:text-slate-800 flex items-center gap-1"
            >
              <RefreshCw className="w-3 h-3" /> Refresh
            </button>
          </div>

          <div className="space-y-3 text-xs text-slate-600">
            <div className="flex justify-between items-center py-1 border-b border-slate-50">
              <span className="text-slate-400">Estimated Space Used:</span>
              <span className="font-mono font-semibold text-slate-800">
                {storageEstimate.usage ?? 0} MB
              </span>
            </div>
            <div className="flex justify-between items-center py-1 border-b border-slate-50">
              <span className="text-slate-400">Estimated Total Quota:</span>
              <span className="font-mono font-semibold text-slate-800">
                {storageEstimate.quota ? `${storageEstimate.quota} MB` : 'Browser-managed'}
              </span>
            </div>
            <div className="flex justify-between items-center py-1 border-b border-slate-50">
              <span className="text-slate-400">Persistent Storage Status:</span>
              <span
                className={`font-semibold ${
                  storageEstimate.persisted ? 'text-emerald-600' : 'text-amber-600'
                }`}
              >
                {storageEstimate.persisted ? 'Persisted (Protected)' : 'Best-effort (Not protected)'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 pt-2">
            <button
              onClick={handleRequestPersistence}
              className="flex-1 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-medium rounded-lg transition-colors"
            >
              Request Storage Protection
            </button>
            <button
              onClick={handleResetFixtures}
              className="px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-medium rounded-lg border border-rose-200 transition-colors flex items-center gap-1"
            >
              <RotateCcw className="w-3 h-3" /> Reset Local Data
            </button>
          </div>
        </div>
      </div>

      <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
        <h3 className="text-sm font-bold">Recover synced records on this device</h3>
        <p className="text-xs text-slate-500">Download server-known patients and observations. Local queued records are preserved. Unsent records on a lost device and the separate CRDT demos are not included.</p>
        <button onClick={recover} disabled={recovering} className="rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">{recovering ? 'Downloading…' : 'Download synced records'}</button>
        {recoveryMessage && <p role="status" className="text-xs text-slate-600">{recoveryMessage}</p>}
      </section>
      <StorageInspector />

      {/* Backend & Database Configuration Status */}
      <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
          <div>
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Server className="w-4 h-4 text-emerald-600" />
              Express Backend & MongoDB Atlas Connectivity
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Live inspection via <code>/health</code> (liveness) and <code>/ready</code> (readiness)
            </p>
          </div>
          <button
            onClick={checkBackend}
            disabled={backendStatus.loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${backendStatus.loading ? 'animate-spin' : ''}`} />
            Check Connection
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          {/* Liveness Check Card */}
          <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-700">Server Liveness (GET /health)</span>
              {backendStatus.health ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                  <CheckCircle2 className="w-3 h-3" /> 200 Healthy
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-rose-50 text-rose-700 border border-rose-200">
                  <XCircle className="w-3 h-3" /> Unreachable
                </span>
              )}
            </div>
            {backendStatus.health ? (
              <div className="space-y-1 text-slate-600 font-mono text-[11px]">
                <div>Status: {backendStatus.health.status}</div>
                <div>Uptime: {Math.round(backendStatus.health.uptime || 0)}s</div>
                <div>Timestamp: {backendStatus.health.timestamp}</div>
              </div>
            ) : (
              <p className="text-slate-500 text-[11px]">
                Express server is not responding at <code>http://localhost:5000</code>.
              </p>
            )}
          </div>

          {/* Readiness Check Card */}
          <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-700">Database Readiness (GET /ready)</span>
              {backendStatus.ready?.database?.state === 'connected' ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                  <CheckCircle2 className="w-3 h-3" /> Connected
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                  <AlertCircle className="w-3 h-3" />{' '}
                  {backendStatus.ready?.database?.state || 'Disconnected'}
                </span>
              )}
            </div>
            {backendStatus.ready?.database?.state === 'connected' ? (
              <div className="space-y-1 text-slate-600 font-mono text-[11px]">
                <div>Database State: Connected</div>
                <div>Host: {backendStatus.ready.database.host}</div>
                <div>Database: {backendStatus.ready.database.name}</div>
              </div>
            ) : (
              <div className="space-y-1 text-slate-500 text-[11px]">
                <div>State: {backendStatus.ready?.database?.state || 'Not Connected'}</div>
                <p>
                  To connect MongoDB Atlas, set <code>MONGODB_URI</code> in{' '}
                  <code>backend/.env</code>.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
