import React, { useState, useEffect } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import {
  LayoutDashboard,
  Users,
  Activity,
  AlertTriangle,
  RefreshCw,
  BarChart3,
  Settings,
  Wifi,
  WifiOff,
  AlertCircle,
  Database,
  Building2,
  Smartphone,
  ShieldCheck,
  RotateCw,
} from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../offline/db.js';
import { getDeviceId } from '../../offline/deviceId.js';
import { useConnectivity } from '../../offline/connectivity.js';
import { syncEngine } from '../../offline/syncEngine.js';
import { triggerSyncNow } from '../../offline/repository.js';

export const AppLayout: React.FC = () => {
  const deviceId = getDeviceId();
  const connectivity = useConnectivity();
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncFeedback, setSyncFeedback] = useState<string | null>(null);

  useEffect(() => {
    return syncEngine.subscribe((status) => {
      setIsSyncing(status.isSyncing);
    });
  }, []);

  // Live subscription to Dexie outbox pending count
  const pendingCount = useLiveQuery(
    () => db.pendingOperations.where('status').equals('pending').count(),
    [],
    0
  );

  // Live subscription to unresolved conflicts
  const conflictCount = useLiveQuery(
    () => db.conflicts.where('status').equals('open').count(),
    [],
    0
  );

  const handleManualSync = async () => {
    if (isSyncing) return;
    setSyncFeedback('Syncing...');
    try {
      const res = await triggerSyncNow();
      if (res.success) {
        setSyncFeedback(`Synced: ↑${res.pushed} ↓${res.pulled}`);
      } else {
        setSyncFeedback(`Error: ${res.error || 'Sync failed'}`);
      }
    } catch (e: any) {
      setSyncFeedback('Sync failed');
    }
    setTimeout(() => setSyncFeedback(null), 4000);
  };

  const navItems = [
    { to: '/', label: 'Dashboard', icon: LayoutDashboard },
    { to: '/patients', label: 'Patients', icon: Users },
    { to: '/observations', label: 'Observations', icon: Activity },
    { to: '/conflicts', label: 'Conflicts', icon: AlertTriangle, badge: conflictCount },
    { to: '/sync-lab', label: 'Sync Lab', icon: RefreshCw, badge: pendingCount },
    { to: '/metrics', label: 'Metrics', icon: BarChart3 },
    { to: '/settings', label: 'Settings', icon: Settings },
  ];

  return (
    <div className="flex h-screen bg-slate-50 overflow-hidden">
      {/* Sidebar Navigation */}
      <aside className="w-64 bg-slate-900 text-slate-300 flex flex-col border-r border-slate-800">
        {/* Brand Header */}
        <div className="p-5 border-b border-slate-800 flex items-center gap-3">
          <div className="h-9 w-9 rounded-lg bg-emerald-600 flex items-center justify-center text-white font-bold text-lg shadow-md shadow-emerald-950">
            SB
          </div>
          <div>
            <h1 className="font-semibold text-white tracking-tight leading-none text-base">
              SyncBridge
            </h1>
            <p className="text-xs text-slate-400 mt-1">Offline Health Records</p>
          </div>
        </div>

        {/* Tenant & Device Identity Card */}
        <div className="mx-4 my-4 p-3 bg-slate-800/60 rounded-lg border border-slate-700/50 text-xs space-y-1.5">
          <div className="flex items-center gap-2 text-slate-300 font-medium">
            <Building2 className="w-3.5 h-3.5 text-emerald-400" />
            <span>Demo East Clinic</span>
          </div>
          <div className="flex items-center gap-2 text-slate-400">
            <Smartphone className="w-3.5 h-3.5 text-sky-400" />
            <span className="font-mono text-[11px] truncate" title={deviceId}>
              {deviceId.length > 20 ? `${deviceId.substring(0, 18)}...` : deviceId}
            </span>
          </div>
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 px-3 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                className={({ isActive }) =>
                  `flex items-center justify-between px-3.5 py-2.5 rounded-md text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-emerald-600 text-white font-semibold shadow-sm'
                      : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                  }`
                }
              >
                <div className="flex items-center gap-3">
                  <Icon className="w-4 h-4" />
                  <span>{item.label}</span>
                </div>
                {typeof item.badge === 'number' && item.badge > 0 && (
                  <span
                    className={`px-2 py-0.5 text-xs rounded-full font-semibold ${
                      item.label === 'Conflicts'
                        ? 'bg-amber-500 text-white'
                        : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </NavLink>
            );
          })}
        </nav>

        {/* Local Storage Indicator */}
        <div className="p-4 border-t border-slate-800 text-xs text-slate-400 space-y-2">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-slate-300">
              <Database className="w-3.5 h-3.5 text-emerald-400" />
              IndexedDB (Dexie)
            </span>
            <span className="text-emerald-400 font-mono text-[11px]">Ready</span>
          </div>
          <p className="text-[11px] text-slate-500 leading-tight">
            Bidirectional Replication & Conflict Engine Active
          </p>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col overflow-hidden">
        {/* Top Operational Bar */}
        <header className="h-14 bg-white border-b border-slate-200 px-6 flex items-center justify-between shadow-xs">
          <div className="flex items-center gap-3">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Last-Mile Healthcare Network
            </span>
            <span className="text-slate-300">|</span>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-emerald-50 text-emerald-800 border border-emerald-200">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
              End-to-End Secure Synchronization & Conflict Protection Active
            </span>
          </div>

          <div className="flex items-center gap-3">
            {/* Outbox Pending Indicator */}
            <div className="flex items-center gap-1.5 text-xs text-slate-600 bg-slate-100 px-3 py-1.5 rounded-md border border-slate-200">
              <span className="font-medium">Outbox:</span>
              <span className="font-semibold text-slate-900">{pendingCount ?? 0}</span>
              <span className="text-slate-400">pending</span>
            </div>

            {/* Manual Sync Now Button */}
            <button
              onClick={handleManualSync}
              disabled={isSyncing}
              className={`flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-md border transition-all ${
                isSyncing
                  ? 'bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed'
                  : 'bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-700 shadow-xs'
              }`}
              title="Trigger immediate push/pull synchronization cycle"
            >
              <RotateCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
              <span>{isSyncing ? 'Syncing...' : syncFeedback || 'Sync Now'}</span>
            </button>

            {/* Offline Simulator Switch */}
            <button
              onClick={connectivity.toggleSimulatedOffline}
              className={`flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-md border transition-all ${
                connectivity.isSimulatedOffline
                  ? 'bg-rose-50 text-rose-700 border-rose-300 hover:bg-rose-100'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
              title="Click to toggle between online and simulated offline mode"
            >
              {connectivity.isSimulatedOffline ? (
                <>
                  <WifiOff className="w-3.5 h-3.5 text-rose-600" />
                  <span>Simulated: Offline</span>
                </>
              ) : (
                <>
                  <Wifi className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Simulate Offline</span>
                </>
              )}
            </button>

            {/* Accurate 3-State Network Reachability Pill */}
            {connectivity.status === 'backend_reachable' ? (
              <div
                className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-full font-medium border bg-emerald-50 text-emerald-700 border-emerald-200"
                title="Browser is online and backend server responded"
              >
                <Wifi className="w-3.5 h-3.5 text-emerald-600" />
                <span>Backend Reachable</span>
              </div>
            ) : connectivity.status === 'backend_unreachable' ? (
              <div
                className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-full font-medium border bg-amber-50 text-amber-700 border-amber-200"
                title="Network active, but backend server is not responding"
              >
                <AlertCircle className="w-3.5 h-3.5 text-amber-600" />
                <span>Backend Unreachable</span>
              </div>
            ) : (
              <div
                className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-full font-medium border bg-rose-50 text-rose-700 border-rose-200"
                title="Browser network interface reports offline"
              >
                <WifiOff className="w-3.5 h-3.5 text-rose-600" />
                <span>Offline (Local Mode)</span>
              </div>
            )}
          </div>
        </header>

        {/* Page Content Viewport */}
        <main className="flex-1 overflow-y-auto p-8 bg-slate-50">
          <div className="max-w-7xl mx-auto">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
};
