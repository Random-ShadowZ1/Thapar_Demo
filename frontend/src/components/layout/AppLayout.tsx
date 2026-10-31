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
  Building2,
  Smartphone,
  Wifi,
  WifiOff,
  AlertCircle,
  RotateCw,
  PanelLeftClose,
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

  // Persistent collapsible sidebar state
  const [isCollapsed, setIsCollapsed] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('relaynova_sidebar_collapsed') === 'true';
    }
    return false;
  });

  const toggleSidebar = () => {
    setIsCollapsed((prev) => {
      const next = !prev;
      if (typeof window !== 'undefined') {
        localStorage.setItem('relaynova_sidebar_collapsed', String(next));
      }
      return next;
    });
  };

  useEffect(() => {
    return syncEngine.subscribe((status) => {
      setIsSyncing(status.isSyncing);
    });
  }, []);

  // Keyboard shortcut Ctrl+B or Cmd+B to toggle sidebar
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        toggleSidebar();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Live subscription to Dexie outbox pending count
  const pendingCount = useLiveQuery(
    () => db.pendingOperations.filter((op) => op.status === 'pending' || op.status === 'sending').count(),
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
    <div className="flex h-screen bg-[#F5F7F5] overflow-hidden text-[#24332F]">
      {/* Sidebar Navigation */}
      <aside
        className={`${
          isCollapsed ? 'w-[72px]' : 'w-64'
        } bg-[#142333] text-slate-300 flex flex-col border-r border-[#1b2f44] shrink-0 transition-all duration-300 ease-in-out select-none`}
        aria-label="Sidebar navigation"
      >
        {/* Brand Header */}
        {isCollapsed ? (
          <div className="h-14 px-2 border-b border-[#1b2f44] flex items-center justify-center">
            <button
              onClick={toggleSidebar}
              title="Expand sidebar (Ctrl+B)"
              aria-label="Expand sidebar"
              className="p-1.5 rounded-md hover:bg-[#1b2f44] transition-colors flex items-center justify-center group"
            >
              <img
                src="/relaynova-cloud-icon.png"
                alt="RelayNova"
                className="h-6 w-auto object-contain select-none group-hover:scale-105 transition-transform"
              />
            </button>
          </div>
        ) : (
          <div className="h-14 px-4 border-b border-[#1b2f44] flex items-center justify-between">
            <div className="flex items-center min-w-0">
              <img
                src="/relaynova-logo.png"
                alt="RelayNova"
                className="h-6 w-auto max-w-[165px] object-contain select-none"
              />
            </div>
            <button
              onClick={toggleSidebar}
              title="Collapse sidebar (Ctrl+B)"
              aria-label="Collapse sidebar"
              className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-[#1b2f44] transition-colors shrink-0"
            >
              <PanelLeftClose className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Clinic & Device Identity Card */}
        {isCollapsed ? (
          <div className="mx-2 my-2.5 flex justify-center">
            <div
              className="p-2 bg-[#1b2f44]/60 rounded-md border border-[#243c55] text-slate-300 hover:text-white cursor-help transition-colors"
              title={`Demo East Clinic (CL-01)\nWorker ID: ${deviceId}\nEngine: Ready (offline-capable)`}
            >
              <Building2 className="w-4 h-4 text-[#167C70]" />
            </div>
          </div>
        ) : (
          <div className="mx-3 my-3 p-2.5 bg-[#1b2f44]/60 rounded-md border border-[#243c55] text-xs space-y-1.5">
            <div className="flex items-center gap-2 text-slate-200 font-medium">
              <Building2 className="w-3.5 h-3.5 text-[#167C70] shrink-0" />
              <span className="truncate">Demo East Clinic</span>
            </div>
            <div className="flex items-center gap-2 text-slate-400">
              <Smartphone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span className="font-mono text-[11px] truncate" title={`Worker ID: ${deviceId}`}>
                {deviceId.length > 20 ? `${deviceId.substring(0, 18)}...` : deviceId}
              </span>
            </div>
          </div>
        )}

        {/* Navigation Links */}
        <nav className="flex-1 px-2.5 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                title={isCollapsed ? `${item.label}${item.badge ? ` (${item.badge})` : ''}` : undefined}
                className={({ isActive }) =>
                  `relative flex items-center rounded-md text-xs font-medium transition-colors ${
                    isCollapsed ? 'justify-center p-2.5' : 'justify-between px-3 py-2'
                  } ${
                    isActive
                      ? 'bg-[#167C70] text-white font-medium shadow-xs'
                      : 'text-slate-300 hover:bg-[#1b2f44] hover:text-white'
                  }`
                }
              >
                <div className={`flex items-center ${isCollapsed ? 'justify-center' : 'gap-2.5'}`}>
                  <Icon className="w-4 h-4 shrink-0" />
                  {!isCollapsed && <span className="truncate">{item.label}</span>}
                </div>

                {/* Badge rendering: dot in collapsed mode, badge pill in expanded mode */}
                {typeof item.badge === 'number' && item.badge > 0 && (
                  isCollapsed ? (
                    <span
                      className={`absolute top-1.5 right-1.5 w-2 h-2 rounded-full ring-2 ring-[#142333] ${
                        item.label === 'Conflicts' ? 'bg-[#C45B5B]' : 'bg-[#B7791F]'
                      }`}
                      aria-label={`${item.badge} notifications`}
                    />
                  ) : (
                    <span
                      className={`px-2 py-0.5 text-[11px] rounded-full font-semibold ${
                        item.label === 'Conflicts'
                          ? 'bg-[#C45B5B] text-white'
                          : 'bg-[#B7791F]/20 text-[#e9b86f] border border-[#B7791F]/30'
                      }`}
                    >
                      {item.badge}
                    </span>
                  )
                )}
              </NavLink>
            );
          })}
        </nav>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col overflow-hidden min-w-0">
        {/* Top Operational Status Bar */}
        <header className="h-12 bg-white border-b border-[#E2E8E3] px-4 sm:px-6 flex items-center justify-between shrink-0 gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <div className="flex items-center gap-2 text-xs text-[#69756F] truncate">
              <span className="font-semibold text-[#24332F]">Operations Console</span>
              <span className="text-[#E2E8E3]">/</span>
              <span className="truncate">Demo East Clinic (CL-01)</span>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            {/* Outbox Pending Indicator */}
            <div className="flex items-center gap-1.5 text-xs text-[#24332F] bg-[#F5F7F5] px-2.5 py-1 rounded border border-[#E2E8E3]">
              <span className="text-[#69756F] hidden sm:inline">Outbox:</span>
              <span className="font-semibold">{pendingCount ?? 0}</span>
              <span className="text-[#69756F] hidden sm:inline">pending</span>
            </div>

            {/* Manual Sync Now Button */}
            <button
              onClick={handleManualSync}
              disabled={isSyncing}
              className={`flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded border transition-colors ${
                isSyncing
                  ? 'bg-[#F5F7F5] text-[#69756F] border-[#E2E8E3] cursor-not-allowed'
                  : 'bg-[#167C70] hover:bg-[#12665c] text-white border-[#167C70] shadow-xs'
              }`}
              title="Trigger immediate push/pull synchronization cycle"
            >
              <RotateCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
              <span>{isSyncing ? 'Syncing...' : syncFeedback || 'Sync Now'}</span>
            </button>

            {/* Offline Simulator Switch */}
            <button
              onClick={connectivity.toggleSimulatedOffline}
              className={`flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded border transition-colors ${
                connectivity.isSimulatedOffline
                  ? 'bg-[#FDF3F3] text-[#C45B5B] border-[#F2C8C8] hover:bg-[#fae6e6]'
                  : 'bg-white text-[#24332F] border-[#E2E8E3] hover:bg-[#F5F7F5]'
              }`}
              title="Click to toggle between online and simulated offline mode"
            >
              {connectivity.isSimulatedOffline ? (
                <>
                  <WifiOff className="w-3.5 h-3.5 text-[#C45B5B]" />
                  <span className="hidden sm:inline">Simulated: Offline</span>
                  <span className="sm:hidden">Offline</span>
                </>
              ) : (
                <>
                  <Wifi className="w-3.5 h-3.5 text-[#167C70]" />
                  <span className="hidden sm:inline">Simulate Offline</span>
                  <span className="sm:hidden">Online</span>
                </>
              )}
            </button>

            {/* 3-State Network Reachability Pill */}
            {connectivity.status === 'backend_reachable' ? (
              <div
                className="flex items-center gap-1.5 text-[11px] px-2.5 py-1 rounded-full font-medium border bg-[#EBF4F3] text-[#167C70] border-[#C3E0DC]"
                title="Browser is online and backend server responded"
              >
                <Wifi className="w-3 h-3 text-[#167C70]" />
                <span className="hidden md:inline">Backend Reachable</span>
              </div>
            ) : connectivity.status === 'backend_unreachable' ? (
              <div
                className="flex items-center gap-1.5 text-[11px] px-2.5 py-1 rounded-full font-medium border bg-[#FDF8F0] text-[#B7791F] border-[#F1DEC0]"
                title="Network active, but backend server is not responding"
              >
                <AlertCircle className="w-3 h-3 text-[#B7791F]" />
                <span className="hidden md:inline">Backend Unreachable</span>
              </div>
            ) : (
              <div
                className="flex items-center gap-1.5 text-[11px] px-2.5 py-1 rounded-full font-medium border bg-[#FDF3F3] text-[#C45B5B] border-[#F2C8C8]"
                title="Browser network interface reports offline"
              >
                <WifiOff className="w-3 h-3 text-[#C45B5B]" />
                <span className="hidden md:inline">Offline (Local Mode)</span>
              </div>
            )}
          </div>
        </header>

        {/* Page Content Viewport */}
        <main className="flex-1 overflow-y-auto p-4 sm:p-6 bg-[#F5F7F5] min-w-0">
          <div className="max-w-7xl mx-auto w-full">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
};
