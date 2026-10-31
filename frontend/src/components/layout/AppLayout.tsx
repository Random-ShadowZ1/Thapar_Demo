import React, { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { LayoutDashboard, Users, Activity, AlertTriangle, RefreshCw, BarChart3, Settings, Wifi, WifiOff, Database, Building2, PanelLeftClose, PanelLeftOpen, Menu, X } from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../offline/db.js';
import { getDeviceId } from '../../offline/deviceId.js';
import { useConnectivity } from '../../offline/connectivity.js';
import { syncEngine } from '../../offline/syncEngine.js';
import { triggerSyncNow } from '../../offline/repository.js';
import { RelayNovaLogo } from '../common/RelayNovaLogo.js';

export const AppLayout: React.FC = () => {
  const deviceId = getDeviceId();
  const connectivity = useConnectivity();
  const location = useLocation();
  const [isSyncing, setIsSyncing] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [isMobile, setIsMobile] = useState(() => window.matchMedia('(max-width: 767px)').matches);
  const [collapsed, setCollapsed] = useState(() => {
    try { return localStorage.getItem('relaynova_sidebar_collapsed') === 'true'; } catch { return false; }
  });
  const compact = !isMobile && collapsed;
  useEffect(() => {
    const media = window.matchMedia('(max-width: 767px)');
    const update = () => { setIsMobile(media.matches); setMobileOpen(false); };
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  useEffect(() => { setMobileOpen(false); }, [location.pathname]);
  useEffect(() => {
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') setMobileOpen(false); };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, []);
  useEffect(() => syncEngine.subscribe(status => setIsSyncing(status.isSyncing)), []);
  useEffect(() => {
    if (!feedback) return;
    const timer = window.setTimeout(() => setFeedback(null), 5000);
    return () => window.clearTimeout(timer);
  }, [feedback]);
  const toggle = () => {
    if (isMobile) { setMobileOpen(value => !value); return; }
    setCollapsed(value => {
      try { localStorage.setItem('relaynova_sidebar_collapsed', String(!value)); } catch {}
      return !value;
    });
  };
  const pending = useLiveQuery(() => db.pendingOperations.filter(op => op.status === 'pending' || op.status === 'sending').count(), [], 0);
  const conflicts = useLiveQuery(() => db.conflicts.where('status').equals('open').count(), [], 0);
  const nav = [
    { to: '/', label: 'Overview', icon: LayoutDashboard },
    { to: '/patients', label: 'Patients', icon: Users },
    { to: '/observations', label: 'Observations', icon: Activity },
    { to: '/conflicts', label: 'Conflict review', icon: AlertTriangle, badge: conflicts },
    { to: '/sync-lab', label: 'Sync Lab', icon: RefreshCw, badge: pending },
    { to: '/metrics', label: 'Success metrics', icon: BarChart3 },
    { to: '/settings', label: 'Device & storage', icon: Settings },
  ];
  const sync = async () => {
    if (isSyncing) return;
    setIsSyncing(true);
    try {
      const result = await triggerSyncNow();
      setFeedback(result.success ? `Synced: ${result.pushed} sent, ${result.pulled} received` : result.error || 'Sync failed. Local changes retained.');
    } catch { setFeedback('Sync failed. Local changes retained.'); }
    finally { setIsSyncing(false); }
  };
  const expanded = isMobile ? mobileOpen : !collapsed;
  return <div className="flex h-dvh overflow-hidden bg-slate-50 text-slate-900">
    {isMobile && mobileOpen && <button className="fixed inset-0 z-30 bg-slate-950/50" aria-label="Close navigation overlay" onClick={() => setMobileOpen(false)} />}
    <aside id="main-navigation" aria-label="Main navigation" className={`z-40 flex shrink-0 flex-col border-r border-slate-800 bg-slate-900 text-slate-300 transition-[width,transform] duration-200 motion-reduce:transition-none ${isMobile ? `fixed inset-y-0 left-0 w-64 shadow-2xl ${mobileOpen ? 'translate-x-0 visible' : '-translate-x-full invisible'}` : compact ? 'w-20' : 'w-64'}`}>
      <div className={`flex h-24 shrink-0 items-center ${compact ? 'justify-center px-3' : 'justify-between px-5'}`}>
        <RelayNovaLogo collapsed={compact} />
        {isMobile && <button onClick={() => setMobileOpen(false)} className="p-2 rounded-lg hover:bg-slate-800" aria-label="Close navigation"><X className="h-5 w-5" /></button>}
      </div>
      <div className={`mx-3 mb-5 rounded-xl border border-slate-700/60 bg-slate-800/60 ${compact ? 'p-3 text-center' : 'p-3.5'}`} title={`Demo East Clinic · ${deviceId}`}>
        <div className={`flex items-center gap-2 ${compact ? 'justify-center' : ''}`}><Building2 className="h-4 w-4 shrink-0 text-emerald-300" />{!compact && <span className="text-xs font-medium text-slate-100">Demo East Clinic</span>}</div>
        {!compact && <p className="mt-2 truncate font-mono text-[10px] text-slate-400">{deviceId}</p>}
      </div>
      <nav className="flex-1 space-y-1 overflow-y-auto px-3">
        {nav.map(({ to, label, icon: Icon, badge }) => <NavLink key={to} to={to} end={to === '/'} aria-label={label} title={compact ? label : undefined} className={({ isActive }) => `relative flex h-11 items-center rounded-lg text-sm transition-colors ${compact ? 'justify-center' : 'gap-3 px-3'} ${isActive ? 'bg-emerald-400/15 text-emerald-200 ring-1 ring-inset ring-emerald-400/20' : 'text-slate-400 hover:bg-slate-800 hover:text-white'}`}>
          <Icon className="h-[18px] w-[18px] shrink-0" strokeWidth={1.8} aria-hidden="true" />
          {!compact && <span className="flex-1 whitespace-nowrap">{label}</span>}
          {!!badge && <span className={`${compact ? 'absolute -right-1 -top-1' : ''} rounded-full bg-amber-300 px-1.5 text-[10px] font-bold leading-5 text-slate-900`}>{badge > 99 ? '99+' : badge}</span>}
        </NavLink>)}
      </nav>
      <div className={`mt-4 border-t border-slate-800 p-4 ${compact ? 'text-center' : ''}`}>
        <Database className={`h-4 w-4 text-emerald-300 ${compact ? 'mx-auto' : 'mb-2'}`} aria-hidden="true" />
        {!compact && <><p className="text-xs text-slate-200">Records saved on this device</p><p className="mt-1 text-[11px] text-slate-500">IndexedDB · Works offline</p></>}
      </div>
    </aside>
    <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3 lg:px-7">
        <div className="flex items-center gap-3">
          <button onClick={toggle} aria-controls="main-navigation" aria-expanded={expanded} aria-label={isMobile ? 'Open navigation' : compact ? 'Expand navigation' : 'Collapse navigation'} title={compact ? 'Expand navigation' : 'Collapse navigation'} className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50">{isMobile ? <Menu className="h-[18px] w-[18px]" /> : compact ? <PanelLeftOpen className="h-[18px] w-[18px]" /> : <PanelLeftClose className="h-[18px] w-[18px]" />}</button>
          <div><h1 className="text-sm font-semibold">{nav.find(item => item.to === location.pathname)?.label || 'RelayNova'}</h1><p className="hidden text-[11px] text-slate-500 sm:block">Offline-first community care</p></div>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="hidden text-slate-500 lg:inline">{pending} pending</span>
          <button onClick={connectivity.toggleSimulatedOffline} aria-pressed={connectivity.isSimulatedOffline} className={`flex items-center gap-2 rounded-lg border px-3 py-2 font-medium ${connectivity.isSimulatedOffline ? 'border-amber-300 bg-amber-50 text-amber-800' : 'border-slate-200 text-slate-600 hover:bg-slate-50'}`}><WifiOff className="h-4 w-4" />{connectivity.isSimulatedOffline ? 'Go online' : 'Try offline'}</button>
          <button onClick={sync} disabled={isSyncing || connectivity.status === 'browser_offline'} className="flex items-center gap-2 rounded-lg bg-emerald-700 px-3 py-2 font-medium text-white hover:bg-emerald-800 disabled:opacity-50"><RefreshCw className={`h-4 w-4 ${isSyncing ? 'animate-spin' : ''}`} />{isSyncing ? 'Syncing…' : 'Sync now'}</button>
          <span className={`flex items-center gap-1.5 rounded-full px-2 py-1.5 text-[11px] ${connectivity.reachable ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'}`} title={connectivity.error}>{connectivity.reachable ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}{connectivity.reachable ? 'Connected' : connectivity.status === 'browser_offline' ? 'Offline' : 'Server unavailable'}</span>
        </div>
      </header>
      {feedback && <div role="status" className="border-b border-slate-200 bg-slate-100 px-5 py-2 text-xs text-slate-700">{feedback}</div>}
      <main className="min-w-0 flex-1 overflow-auto p-4 lg:p-7"><div className="mx-auto max-w-7xl"><Outlet /></div></main>
    </div>
  </div>;
};
