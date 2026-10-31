import React, { useState, useMemo, useRef, useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  Users,
  Clock,
  AlertTriangle,
  RefreshCw,
  PlusCircle,
  Database,
  ArrowRight,
  ShieldCheck,
  CheckCircle2,
  Calendar,
  Activity,
  TrendingUp,
  Zap,
  HardDrive,
  GitMerge,
  RotateCcw,
  RotateCw,
  PieChart,
  BarChart3,
  LineChart,
} from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../offline/db.js';

export const DashboardPage: React.FC = () => {
  // Interactive Dashboard Controls (React useState)
  const [dateRange, setDateRange] = useState<'7d' | '30d' | 'all'>('all');
  const [obsChartType, setObsChartType] = useState<'trend' | 'bar' | 'donut'>('trend');
  const [syncChartType, setSyncChartType] = useState<'pipeline' | 'donut' | 'queue'>('pipeline');
  const [refreshKey, setRefreshKey] = useState<number>(0);

  // Interactive Chart Hover & Mobile Tap Selection States
  const [hoveredTrendPoint, setHoveredTrendPoint] = useState<{
    x: number;
    y: number;
    isoDay: string;
    label: string;
    count: number;
  } | null>(null);

  const [hoveredSyncSlice, setHoveredSyncSlice] = useState<{
    label: string;
    count: number;
    percentage: number;
    hex: string;
  } | null>(null);

  const [hoveredCatSlice, setHoveredCatSlice] = useState<{
    type: string;
    label: string;
    count: number;
    percentage: number;
    colors: { bg: string; stroke: string; hex: string };
  } | null>(null);

  const [hoveredBarCat, setHoveredBarCat] = useState<string | null>(null);
  const [hoveredPipelineSegment, setHoveredPipelineSegment] = useState<'synced' | 'pending' | 'conflicts' | null>(null);

  const dashboardContainerRef = useRef<HTMLDivElement>(null);

  // Tap-outside listener for mobile touchscreen compatibility
  useEffect(() => {
    const handleOutsideDismiss = (e: MouseEvent | TouchEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && !target.closest('.interactive-chart-item')) {
        setHoveredTrendPoint(null);
        setHoveredSyncSlice(null);
        setHoveredCatSlice(null);
        setHoveredBarCat(null);
        setHoveredPipelineSegment(null);
      }
    };
    document.addEventListener('pointerdown', handleOutsideDismiss);
    return () => document.removeEventListener('pointerdown', handleOutsideDismiss);
  }, []);

  const formatTooltipDate = (isoDay: string) => {
    try {
      const d = new Date(isoDay + 'T00:00:00');
      return d.toLocaleDateString(undefined, {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      });
    } catch {
      return isoDay;
    }
  };

  const handleRefresh = () => {
    setRefreshKey((k) => k + 1);
  };

  // 1. Live Data Queries from Dexie IndexedDB
  const patientCount = useLiveQuery(
    async () => {
      const active = await db.patients.filter((p) => p.deletedAt === null).count();
      return active;
    },
    [refreshKey],
    0
  );

  const syncedPatientCount = useLiveQuery(
    () => db.patients.filter((p) => p.deletedAt === null && p.syncStatus === 'synced').count(),
    [refreshKey],
    0
  );

  const outboxStats = useLiveQuery(
    async () => {
      const ops = await db.pendingOperations
        .filter((op) => op.status === 'pending' || op.status === 'sending')
        .toArray();
      const patientOps = ops.filter((op) => op.entityType === 'patient').length;
      const observationOps = ops.filter((op) => op.entityType === 'observation').length;
      return {
        total: ops.length,
        patients: patientOps,
        observations: observationOps,
      };
    },
    [refreshKey],
    { total: 0, patients: 0, observations: 0 }
  );

  const outboxOperations = useLiveQuery(
    () => db.pendingOperations.filter((op) => op.status === 'pending' || op.status === 'sending').toArray(),
    [refreshKey],
    []
  );

  const allObservations = useLiveQuery(
    () => db.observations.toArray(),
    [refreshKey],
    []
  );

  const pendingObsCount = useLiveQuery(
    () => db.observations.where('syncStatus').equals('pending').count(),
    [refreshKey],
    0
  );

  const syncedObsCount = useLiveQuery(
    () => db.observations.where('syncStatus').equals('synced').count(),
    [refreshKey],
    0
  );

  const openConflictCount = useLiveQuery(
    () => db.conflicts.where('status').equals('open').count(),
    [refreshKey],
    0
  );

  const resolvedConflictCount = useLiveQuery(
    () => db.conflicts.where('status').equals('resolved').count(),
    [refreshKey],
    0
  );

  const recentObservations = useLiveQuery(
    () => db.observations.reverse().limit(5).toArray(),
    [refreshKey],
    []
  );

  const syncEvents = useLiveQuery(
    () => db.syncEvents.reverse().limit(5).toArray(),
    [refreshKey],
    []
  );

  const lastLocalMod = useLiveQuery(
    async () => {
      const latestOp = await db.pendingOperations.orderBy('createdAtClient').last();
      return latestOp ? new Date(latestOp.createdAtClient).toLocaleTimeString() : 'None';
    },
    [refreshKey],
    'Loading...'
  );

  // 2. Filter Observations by Date Range
  const filteredObservations = useMemo(() => {
    if (!allObservations || allObservations.length === 0) return [];
    if (dateRange === 'all') return allObservations;

    const timestamps = allObservations
      .map((o) => new Date(o.observedAt).getTime())
      .filter((t) => !isNaN(t));

    if (timestamps.length === 0) return allObservations;
    const latestTime = Math.max(...timestamps);
    const days = dateRange === '7d' ? 7 : 30;
    const cutoff = latestTime - days * 24 * 3600 * 1000;
    return allObservations.filter((o) => new Date(o.observedAt).getTime() >= cutoff);
  }, [allObservations, dateRange]);

  // 3. Clinical Category Breakdown
  const categoryStats = useMemo(() => {
    if (!filteredObservations || filteredObservations.length === 0) return [];
    const counts: Record<string, number> = {};
    for (const obs of filteredObservations) {
      const type = obs.observationType || 'other';
      counts[type] = (counts[type] || 0) + 1;
    }
    const labelMap: Record<string, string> = {
      blood_pressure: 'Blood Pressure',
      pulse: 'Pulse / Heart Rate',
      temperature: 'Body Temperature',
      blood_glucose: 'Blood Glucose',
      visit_note: 'Visit Notes',
      vaccination_event: 'Vaccination',
      respiratory_rate: 'Respiratory Rate',
    };
    const colorMap: Record<string, { bg: string; stroke: string; hex: string }> = {
      blood_pressure: { bg: 'bg-[#167C70]', stroke: '#167C70', hex: '#167C70' },
      pulse: { bg: 'bg-[#B7791F]', stroke: '#B7791F', hex: '#B7791F' },
      temperature: { bg: 'bg-[#C45B5B]', stroke: '#C45B5B', hex: '#C45B5B' },
      blood_glucose: { bg: 'bg-[#142333]', stroke: '#142333', hex: '#142333' },
      visit_note: { bg: 'bg-[#4A7C59]', stroke: '#4A7C59', hex: '#4A7C59' },
      vaccination_event: { bg: 'bg-[#52606D]', stroke: '#52606D', hex: '#52606D' },
    };

    const total = filteredObservations.length;
    return Object.entries(counts)
      .map(([type, count]) => ({
        type,
        label: labelMap[type] || type.replace(/_/g, ' '),
        count,
        percentage: Math.round((count / total) * 100),
        colors: colorMap[type] || { bg: 'bg-[#69756F]', stroke: '#69756F', hex: '#69756F' },
      }))
      .sort((a, b) => b.count - a.count);
  }, [filteredObservations]);

  // 4. Daily Observation Activity Time-Series for Area/Line Chart
  const dailyTimeline = useMemo(() => {
    if (!filteredObservations || filteredObservations.length === 0) return [];
    const dayCounts: Record<string, number> = {};
    for (const obs of filteredObservations) {
      const date = new Date(obs.observedAt);
      if (!isNaN(date.getTime())) {
        const key = date.toISOString().split('T')[0];
        dayCounts[key] = (dayCounts[key] || 0) + 1;
      }
    }
    const sortedDays = Object.keys(dayCounts).sort();
    const maxVal = Math.max(...Object.values(dayCounts), 1);
    return sortedDays.map((isoDay) => {
      const date = new Date(isoDay);
      const label = date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
      const count = dayCounts[isoDay];
      return {
        isoDay,
        label,
        count,
        heightPct: Math.round((count / maxVal) * 100),
      };
    });
  }, [filteredObservations]);

  // 5. SVG Area Trend Path Geometry
  const trendGeometry = useMemo(() => {
    if (dailyTimeline.length === 0) return null;
    const width = 500;
    const height = 150;
    const paddingX = 40;
    const paddingY = 25;
    const chartW = width - paddingX * 2;
    const chartH = height - paddingY * 2;

    const maxCount = Math.max(...dailyTimeline.map((d) => d.count), 1);
    const n = dailyTimeline.length;

    const points = dailyTimeline.map((d, i) => {
      const x = n === 1 ? width / 2 : paddingX + (i / (n - 1)) * chartW;
      const y = height - paddingY - (d.count / maxCount) * chartH;
      return { x, y, ...d };
    });

    const pathD = points.reduce((acc, p, i) => {
      return i === 0 ? `M ${p.x} ${p.y}` : `${acc} L ${p.x} ${p.y}`;
    }, '');

    const areaD = `${pathD} L ${points[points.length - 1].x} ${height - paddingY} L ${points[0].x} ${height - paddingY} Z`;

    return { width, height, points, pathD, areaD, maxCount, baselineY: height - paddingY };
  }, [dailyTimeline]);

  // 6. Synchronization & Storage Pipeline Statistics
  const syncPipeline = useMemo(() => {
    const totalSynced = (syncedPatientCount || 0) + (syncedObsCount || 0);
    const totalPending = outboxStats.total || 0;
    const totalConflicts = openConflictCount || 0;
    const grandTotal = totalSynced + totalPending + totalConflicts;

    return {
      totalSynced,
      totalPending,
      totalConflicts,
      grandTotal,
      syncedPct: grandTotal > 0 ? Math.round((totalSynced / grandTotal) * 100) : 100,
      pendingPct: grandTotal > 0 ? Math.round((totalPending / grandTotal) * 100) : 0,
      conflictPct: grandTotal > 0 ? Math.round((totalConflicts / grandTotal) * 100) : 0,
    };
  }, [syncedPatientCount, syncedObsCount, outboxStats.total, openConflictCount]);

  // SVG Donut Slices for Categories
  const categoryDonutSlices = useMemo(() => {
    const total = filteredObservations.length;
    if (total === 0) return [];
    const circumference = 2 * Math.PI * 45; // radius = 45 -> ~282.74
    let accumulated = 0;

    return categoryStats.map((cat) => {
      const fraction = cat.count / total;
      const strokeDasharray = `${fraction * circumference} ${circumference}`;
      const strokeDashoffset = -accumulated * circumference;
      accumulated += fraction;
      return {
        ...cat,
        strokeDasharray,
        strokeDashoffset,
      };
    });
  }, [categoryStats, filteredObservations]);

  // SVG Donut Slices for Synchronization Status
  const syncDonutSlices = useMemo(() => {
    const total = syncPipeline.grandTotal;
    if (total === 0) return [];
    const circumference = 2 * Math.PI * 45;
    const slices = [
      { label: 'Synced Local', count: syncPipeline.totalSynced, hex: '#167C70' },
      { label: 'Pending Outbox', count: syncPipeline.totalPending, hex: '#B7791F' },
      { label: 'Conflicts', count: syncPipeline.totalConflicts, hex: '#C45B5B' },
    ];
    let accumulated = 0;
    return slices.map((s) => {
      const fraction = s.count / total;
      const strokeDasharray = `${fraction * circumference} ${circumference}`;
      const strokeDashoffset = -accumulated * circumference;
      accumulated += fraction;
      return {
        ...s,
        strokeDasharray,
        strokeDashoffset,
        percentage: Math.round(fraction * 100),
      };
    });
  }, [syncPipeline]);

  return (
    <div ref={dashboardContainerRef} className="space-y-6">
      {/* Page Header & Global Analytics Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-2 border-b border-[#E2E8E3]">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-[#24332F]">Operations Analytics Dashboard</h2>
          <p className="text-xs text-[#69756F] mt-0.5">
            Demo East Clinic (CL-01) · Real-Time Healthcare Telemetry & Offline Verification
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          {/* Date Filter Toggle */}
          <div className="inline-flex bg-white p-0.5 rounded border border-[#E2E8E3] text-xs">
            <button
              onClick={() => setDateRange('7d')}
              className={`px-2.5 py-1 rounded text-xs font-medium transition-colors ${
                dateRange === '7d'
                  ? 'bg-[#167C70] text-white shadow-xs font-semibold'
                  : 'text-[#69756F] hover:text-[#24332F]'
              }`}
            >
              7 Days
            </button>
            <button
              onClick={() => setDateRange('30d')}
              className={`px-2.5 py-1 rounded text-xs font-medium transition-colors ${
                dateRange === '30d'
                  ? 'bg-[#167C70] text-white shadow-xs font-semibold'
                  : 'text-[#69756F] hover:text-[#24332F]'
              }`}
            >
              30 Days
            </button>
            <button
              onClick={() => setDateRange('all')}
              className={`px-2.5 py-1 rounded text-xs font-medium transition-colors ${
                dateRange === 'all'
                  ? 'bg-[#167C70] text-white shadow-xs font-semibold'
                  : 'text-[#69756F] hover:text-[#24332F]'
              }`}
            >
              All Time
            </button>
          </div>

          {/* Refresh Button */}
          <button
            onClick={handleRefresh}
            title="Recalculate analytics from live database"
            className="p-1.5 text-[#69756F] hover:text-[#24332F] hover:bg-white bg-[#F5F7F5] rounded border border-[#E2E8E3] transition-colors"
          >
            <RotateCw className="w-3.5 h-3.5" />
          </button>

          <Link
            to="/patients"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#167C70] hover:bg-[#12665c] text-white text-xs font-medium rounded shadow-xs transition-colors"
          >
            <PlusCircle className="w-3.5 h-3.5" />
            Add Patient
          </Link>
          <Link
            to="/sync-lab"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-[#F5F7F5] text-[#24332F] text-xs font-medium rounded border border-[#E2E8E3] shadow-xs transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5 text-[#69756F]" />
            Inspect Outbox ({outboxStats.total})
          </Link>
        </div>
      </div>

      {/* ROW 1: Four Main KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Card 1: Active Patients */}
        <div className="bg-white p-5 rounded-lg border border-[#E2E8E3] shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between text-[#69756F]">
              <span className="text-[12px] font-medium uppercase tracking-wider">Active Patients</span>
              <div className="p-1.5 bg-[#EBF4F3] rounded text-[#167C70]">
                <Users className="w-4 h-4" />
              </div>
            </div>
            <div className="text-3xl font-semibold text-[#24332F] font-mono tracking-tight mt-2">
              {patientCount}
            </div>
          </div>
          <div className="text-xs text-[#69756F] mt-4 pt-2.5 border-t border-[#F5F7F5] flex items-center justify-between">
            <span className="flex items-center gap-1.5">
              <Database className="w-3 h-3 text-[#167C70]" /> Local IndexedDB records
            </span>
            <span className="font-mono text-[11px] text-[#167C70] font-medium">100% Offline</span>
          </div>
        </div>

        {/* Card 2: Pending Outbox */}
        <div className="bg-white p-5 rounded-lg border border-[#E2E8E3] shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between text-[#69756F]">
              <span className="text-[12px] font-medium uppercase tracking-wider">Pending Outbox</span>
              <div className="p-1.5 bg-[#FDF8F0] rounded text-[#B7791F]">
                <Clock className="w-4 h-4" />
              </div>
            </div>
            <div className="text-3xl font-semibold text-[#24332F] font-mono tracking-tight mt-2">
              {outboxStats.total}
            </div>
          </div>
          <div className="text-xs text-[#69756F] mt-4 pt-2.5 border-t border-[#F5F7F5] flex items-center justify-between">
            <span>
              {outboxStats.total === 0 ? (
                <span className="text-[#167C70] font-medium flex items-center gap-1">
                  <CheckCircle2 className="w-3 h-3" /> Outbox clear
                </span>
              ) : (
                <span>
                  {outboxStats.patients} patient, {outboxStats.observations} observation
                </span>
              )}
            </span>
            <span className="font-mono text-[11px] text-[#B7791F] font-medium">Queued</span>
          </div>
        </div>

        {/* Card 3: Engine Status */}
        <div className="bg-white p-5 rounded-lg border border-[#E2E8E3] shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between text-[#69756F]">
              <span className="text-[12px] font-medium uppercase tracking-wider">Engine Status</span>
              <div className="p-1.5 bg-[#EBF4F3] rounded text-[#167C70]">
                <RefreshCw className="w-4 h-4" />
              </div>
            </div>
            <div className="text-sm font-semibold text-[#24332F] mt-3">
              {outboxStats.total > 0 ? (
                <span className="text-[#B7791F] flex items-center gap-1.5 font-medium">
                  <Clock className="w-3.5 h-3.5" /> Outbox Active ({outboxStats.total})
                </span>
              ) : (
                <span className="text-[#167C70] flex items-center gap-1.5 font-medium">
                  <CheckCircle2 className="w-3.5 h-3.5" /> Ready / Reconciled
                </span>
              )}
            </div>
          </div>
          <div className="text-[11px] text-[#69756F] mt-4 pt-2.5 border-t border-[#F5F7F5] flex items-center justify-between">
            <span>Last edit: {lastLocalMod}</span>
            <span className="font-mono text-[11px] text-[#167C70]">Atomic</span>
          </div>
        </div>

        {/* Card 4: Active Conflicts */}
        <div className="bg-white p-5 rounded-lg border border-[#E2E8E3] shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between text-[#69756F]">
              <span className="text-[12px] font-medium uppercase tracking-wider">Active Conflicts</span>
              <div className="p-1.5 bg-[#FDF3F3] rounded text-[#C45B5B]">
                <AlertTriangle className="w-4 h-4" />
              </div>
            </div>
            <div className="text-3xl font-semibold text-[#24332F] font-mono tracking-tight mt-2">
              {openConflictCount}
            </div>
          </div>
          <div className="text-xs text-[#69756F] mt-4 pt-2.5 border-t border-[#F5F7F5] flex items-center justify-between">
            <span>
              {openConflictCount > 0 ? (
                <span className="text-[#C45B5B] font-medium">Action required</span>
              ) : (
                'Zero collisions'
              )}
            </span>
            <span className="font-mono text-[11px] text-[#69756F]">{resolvedConflictCount} resolved</span>
          </div>
        </div>
      </div>

      {/* ROW 2: Primary Analytics Charts (Observation Activity & Synchronization Overview) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Panel A: Clinical Observation Analytics */}
        <div className="bg-white p-5 rounded-lg border border-[#E2E8E3] shadow-xs flex flex-col justify-between">
          <div>
            {/* Header & Chart Type Toggles */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between pb-3.5 border-b border-[#F5F7F5] gap-2.5">
              <div className="flex items-center gap-2">
                <Activity className="w-4 h-4 text-[#167C70]" />
                <h3 className="font-semibold text-sm text-[#24332F]">Clinical Observations Analytics</h3>
              </div>

              {/* Chart Mode Toggle */}
              <div className="inline-flex bg-[#F5F7F5] p-0.5 rounded border border-[#E2E8E3] text-xs">
                <button
                  onClick={() => setObsChartType('trend')}
                  title="Time-series area trend"
                  className={`px-2 py-1 rounded text-[11px] font-medium flex items-center gap-1 transition-colors ${
                    obsChartType === 'trend'
                      ? 'bg-white text-[#24332F] shadow-xs font-semibold'
                      : 'text-[#69756F] hover:text-[#24332F]'
                  }`}
                >
                  <LineChart className="w-3 h-3" /> Trend
                </button>
                <button
                  onClick={() => setObsChartType('bar')}
                  title="Category distribution bars"
                  className={`px-2 py-1 rounded text-[11px] font-medium flex items-center gap-1 transition-colors ${
                    obsChartType === 'bar'
                      ? 'bg-white text-[#24332F] shadow-xs font-semibold'
                      : 'text-[#69756F] hover:text-[#24332F]'
                  }`}
                >
                  <BarChart3 className="w-3 h-3" /> Categories
                </button>
                <button
                  onClick={() => setObsChartType('donut')}
                  title="Distribution donut ring"
                  className={`px-2 py-1 rounded text-[11px] font-medium flex items-center gap-1 transition-colors ${
                    obsChartType === 'donut'
                      ? 'bg-white text-[#24332F] shadow-xs font-semibold'
                      : 'text-[#69756F] hover:text-[#24332F]'
                  }`}
                >
                  <PieChart className="w-3 h-3" /> Donut
                </button>
              </div>
            </div>

            {filteredObservations.length === 0 ? (
              <div className="py-16 text-center text-xs text-[#69756F]">
                <Activity className="w-8 h-8 text-[#E2E8E3] mx-auto mb-2" />
                <p className="font-medium text-[#24332F]">No observations found in selected date range</p>
                <p className="text-[11px] text-[#69756F] mt-1">
                  Observations added for patients will immediately plot into this analytics panel.
                </p>
              </div>
            ) : obsChartType === 'trend' && trendGeometry ? (
              /* View 1: SVG Responsive Area / Line Trend */
              <div className="mt-4 space-y-2">
                <div className="flex items-center justify-between text-[11px] text-[#69756F]">
                  <span className="font-medium text-[#24332F]">Observation Records Over Time</span>
                  <span>{dailyTimeline.length} recorded dates · {filteredObservations.length} total entries</span>
                </div>

                <div
                  className="relative w-full bg-[#F5F7F5]/40 rounded-lg border border-[#E2E8E3] p-2.5 select-none"
                  onClick={(e) => {
                    if ((e.target as HTMLElement).tagName === 'svg' || (e.target as HTMLElement).tagName === 'DIV') {
                      setHoveredTrendPoint(null);
                    }
                  }}
                >
                  <svg
                    viewBox={`0 0 ${trendGeometry.width} ${trendGeometry.height}`}
                    className="w-full h-44 overflow-visible"
                  >
                    <defs>
                      <linearGradient id="trendAreaGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#167C70" stopOpacity="0.35" />
                        <stop offset="100%" stopColor="#167C70" stopOpacity="0.02" />
                      </linearGradient>
                    </defs>

                    {/* Horizontal Gridlines */}
                    <line x1="40" y1="25" x2="460" y2="25" stroke="#E2E8E3" strokeDasharray="3 3" />
                    <line x1="40" y1="75" x2="460" y2="75" stroke="#E2E8E3" strokeDasharray="3 3" />
                    <line x1="40" y1={trendGeometry.baselineY} x2="460" y2={trendGeometry.baselineY} stroke="#CBD5E1" />

                    {/* Vertical Crosshair Guide Line on Hover */}
                    {hoveredTrendPoint && (
                      <g className="transition-all duration-200 pointer-events-none">
                        <line
                          x1={hoveredTrendPoint.x}
                          y1="18"
                          x2={hoveredTrendPoint.x}
                          y2={trendGeometry.baselineY}
                          stroke="#167C70"
                          strokeWidth="1.5"
                          strokeDasharray="3 3"
                          opacity="0.7"
                        />
                        <circle
                          cx={hoveredTrendPoint.x}
                          cy={trendGeometry.baselineY}
                          r="2.5"
                          fill="#167C70"
                        />
                      </g>
                    )}

                    {/* Gradient Area Fill */}
                    <path
                      d={trendGeometry.areaD}
                      fill="url(#trendAreaGrad)"
                      className="transition-opacity duration-300"
                      opacity={hoveredTrendPoint ? 0.9 : 0.75}
                    />

                    {/* Line Stroke with Thickness Adjustment on Hover */}
                    <path
                      d={trendGeometry.pathD}
                      fill="none"
                      stroke="#167C70"
                      strokeWidth={hoveredTrendPoint ? '3.2' : '2.5'}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="transition-all duration-300"
                    />

                    {/* Hover Pulsing Halo Ring on Selected Data Point */}
                    {hoveredTrendPoint && (
                      <g className="pointer-events-none">
                        <circle
                          cx={hoveredTrendPoint.x}
                          cy={hoveredTrendPoint.y}
                          r="14"
                          fill="#167C70"
                          fillOpacity="0.18"
                          className="animate-ping"
                        />
                        <circle
                          cx={hoveredTrendPoint.x}
                          cy={hoveredTrendPoint.y}
                          r="9"
                          fill="#167C70"
                          fillOpacity="0.25"
                        />
                      </g>
                    )}

                    {/* Interactive Data Point Dots and Hit Columns */}
                    {trendGeometry.points.map((p) => {
                      const isSelected = hoveredTrendPoint?.isoDay === p.isoDay;
                      return (
                        <g key={p.isoDay} className="interactive-chart-item">
                          {/* Visible Dot */}
                          <circle
                            cx={p.x}
                            cy={p.y}
                            r={isSelected ? 6.5 : 4}
                            fill={isSelected ? '#167C70' : '#FFFFFF'}
                            stroke={isSelected ? '#FFFFFF' : '#167C70'}
                            strokeWidth={isSelected ? '2.5' : '2'}
                            className="transition-all duration-200 pointer-events-none"
                          />
                          {/* Count text above point */}
                          <text
                            x={p.x}
                            y={p.y - (isSelected ? 11 : 8)}
                            textAnchor="middle"
                            fontSize={isSelected ? '11' : '10'}
                            fontWeight={isSelected ? '700' : '600'}
                            fill={isSelected ? '#167C70' : '#24332F'}
                            className="select-none pointer-events-none transition-all duration-200"
                          >
                            {p.count}
                          </text>
                          {/* Date label at bottom */}
                          <text
                            x={p.x}
                            y={trendGeometry.height - 8}
                            textAnchor="middle"
                            fontSize={isSelected ? '10' : '9'}
                            fontWeight={isSelected ? '600' : '400'}
                            fill={isSelected ? '#142333' : '#69756F'}
                            className="select-none pointer-events-none transition-all duration-200"
                          >
                            {p.label}
                          </text>
                          {/* Invisible expanded hit area for 100% flicker-free hover and mobile tap */}
                          <rect
                            x={p.x - 22}
                            y={15}
                            width={44}
                            height={trendGeometry.height - 25}
                            fill="transparent"
                            className="cursor-pointer"
                            onMouseEnter={() => setHoveredTrendPoint(p)}
                            onMouseLeave={() =>
                              setHoveredTrendPoint((cur) => (cur?.isoDay === p.isoDay ? null : cur))
                            }
                            onClick={(e) => {
                              e.stopPropagation();
                              setHoveredTrendPoint((cur) => (cur?.isoDay === p.isoDay ? null : p));
                            }}
                            onTouchStart={(e) => {
                              e.stopPropagation();
                              setHoveredTrendPoint(p);
                            }}
                          />
                        </g>
                      );
                    })}
                  </svg>

                  {/* Floating Clean Premium Tooltip */}
                  {hoveredTrendPoint && (
                    <div
                      className="absolute pointer-events-none transition-all duration-150 ease-out z-30"
                      style={{
                        left: `${(hoveredTrendPoint.x / trendGeometry.width) * 100}%`,
                        top: `${(hoveredTrendPoint.y / trendGeometry.height) * 100}%`,
                        transform: 'translate(-50%, -100%)',
                        marginTop: '-16px',
                      }}
                    >
                      <div className="bg-[#142333] text-white px-3.5 py-2.5 rounded-lg shadow-xl border border-[#243c55] text-xs min-w-[150px] text-center select-none backdrop-blur-md">
                        <div className="text-[11px] text-slate-300 font-medium">
                          {formatTooltipDate(hoveredTrendPoint.isoDay)}
                        </div>
                        <div className="font-mono font-bold text-sm text-white mt-1 flex items-center justify-center gap-1.5">
                          <span className="text-[#167C70] font-black text-base">{hoveredTrendPoint.count}</span>
                          <span>{hoveredTrendPoint.count === 1 ? 'Observation' : 'Observations'}</span>
                        </div>
                        <div className="text-[9px] text-[#96BBC1] font-semibold tracking-wide uppercase mt-0.5">
                          Clinical Telemetry
                        </div>
                        {/* Tooltip Arrow */}
                        <div className="absolute left-1/2 -bottom-1.5 -translate-x-1/2 w-3 h-3 bg-[#142333] border-r border-b border-[#243c55] rotate-45" />
                      </div>
                    </div>
                  )}
                </div>
              </div>
            ) : obsChartType === 'bar' ? (
              /* View 2: Proportional Category Breakdown with Interactive Hover & Sync */
              <div className="mt-4 space-y-3.5">
                <div className="relative">
                  <div className="h-3.5 w-full bg-[#F5F7F5] rounded-full overflow-hidden flex shadow-inner">
                    {categoryStats.map((cat) => {
                      const isHovered = hoveredBarCat === cat.type;
                      return (
                        <div
                          key={cat.type}
                          className={`interactive-chart-item ${cat.colors.bg} cursor-pointer transition-all duration-200 ${
                            isHovered ? 'brightness-110 scale-y-110 shadow-sm' : 'hover:brightness-105'
                          }`}
                          style={{ width: `${cat.percentage}%` }}
                          onMouseEnter={() => setHoveredBarCat(cat.type)}
                          onMouseLeave={() => setHoveredBarCat((cur) => (cur === cat.type ? null : cur))}
                          onClick={(e) => {
                            e.stopPropagation();
                            setHoveredBarCat((cur) => (cur === cat.type ? null : cat.type));
                          }}
                          onTouchStart={(e) => {
                            e.stopPropagation();
                            setHoveredBarCat(cat.type);
                          }}
                        />
                      );
                    })}
                  </div>

                  {/* Tooltip for Hovered Bar Category */}
                  {hoveredBarCat && (() => {
                    const activeCat = categoryStats.find((c) => c.type === hoveredBarCat);
                    if (!activeCat) return null;
                    return (
                      <div className="absolute left-1/2 -top-12 -translate-x-1/2 pointer-events-none z-30 transition-all duration-150 ease-out">
                        <div className="bg-[#142333] text-white px-3 py-1.5 rounded-lg shadow-xl border border-[#243c55] text-xs text-center select-none whitespace-nowrap">
                          <div className="font-semibold flex items-center justify-center gap-1.5">
                            <span className="w-2 h-2 rounded-full" style={{ backgroundColor: activeCat.colors.hex }} />
                            <span>{activeCat.label}</span>
                          </div>
                          <div className="font-mono text-xs font-bold text-white mt-0.5">
                            {activeCat.count} records ({activeCat.percentage}%)
                          </div>
                          <div className="absolute left-1/2 -bottom-1 -translate-x-1/2 w-2 h-2 bg-[#142333] border-r border-b border-[#243c55] rotate-45" />
                        </div>
                      </div>
                    );
                  })()}
                </div>

                <div className="space-y-1.5 mt-2">
                  {categoryStats.map((cat) => {
                    const isHovered = hoveredBarCat === cat.type;
                    return (
                      <div
                        key={cat.type}
                        className={`interactive-chart-item flex items-center justify-between text-xs p-1.5 rounded transition-all duration-200 cursor-pointer ${
                          isHovered
                            ? 'bg-[#F5F7F5] ring-1 ring-[#167C70]/30 shadow-xs scale-[1.01]'
                            : 'hover:bg-[#F5F7F5]'
                        }`}
                        onMouseEnter={() => setHoveredBarCat(cat.type)}
                        onMouseLeave={() => setHoveredBarCat((cur) => (cur === cat.type ? null : cur))}
                        onClick={(e) => {
                          e.stopPropagation();
                          setHoveredBarCat((cur) => (cur === cat.type ? null : cat.type));
                        }}
                        onTouchStart={(e) => {
                          e.stopPropagation();
                          setHoveredBarCat(cat.type);
                        }}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`w-2.5 h-2.5 rounded-sm ${cat.colors.bg} shrink-0 transition-transform ${
                              isHovered ? 'scale-125' : ''
                            }`}
                          />
                          <span className={`truncate ${isHovered ? 'font-semibold text-[#142333]' : 'text-[#24332F] font-medium'}`}>
                            {cat.label}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 font-mono text-xs shrink-0">
                          <span className="text-[#69756F]">{cat.count} records</span>
                          <span className="font-semibold text-[#24332F] w-9 text-right">{cat.percentage}%</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              /* View 3: SVG Donut Chart with Interactive Segments & Legend Sync */
              <div className="mt-4 flex flex-col sm:flex-row items-center justify-around gap-4">
                <div className="relative w-36 h-36 flex items-center justify-center shrink-0">
                  <svg viewBox="0 0 120 120" className="w-full h-full -rotate-90 overflow-visible">
                    {categoryDonutSlices.map((slice) => {
                      const isSelected = hoveredCatSlice?.type === slice.type;
                      return (
                        <circle
                          key={slice.type}
                          cx="60"
                          cy="60"
                          r="45"
                          fill="transparent"
                          stroke={slice.colors.hex}
                          strokeWidth={isSelected ? 22 : 16}
                          strokeDasharray={slice.strokeDasharray}
                          strokeDashoffset={slice.strokeDashoffset}
                          opacity={hoveredCatSlice && !isSelected ? 0.45 : 1}
                          className="interactive-chart-item transition-all duration-300 cursor-pointer"
                          onMouseEnter={() => setHoveredCatSlice(slice)}
                          onMouseLeave={() =>
                            setHoveredCatSlice((cur) => (cur?.type === slice.type ? null : cur))
                          }
                          onClick={(e) => {
                            e.stopPropagation();
                            setHoveredCatSlice((cur) => (cur?.type === slice.type ? null : slice));
                          }}
                          onTouchStart={(e) => {
                            e.stopPropagation();
                            setHoveredCatSlice(slice);
                          }}
                        />
                      );
                    })}
                  </svg>

                  {/* Floating Tooltip for Hovered Category Segment */}
                  {hoveredCatSlice && (
                    <div
                      className="absolute pointer-events-none transition-all duration-150 ease-out z-30"
                      style={{
                        left: '50%',
                        top: '0%',
                        transform: 'translate(-50%, -100%)',
                        marginTop: '-8px',
                      }}
                    >
                      <div className="bg-[#142333] text-white px-3.5 py-2 rounded-lg shadow-xl border border-[#243c55] text-xs text-center select-none whitespace-nowrap backdrop-blur-md">
                        <div className="font-semibold text-white flex items-center justify-center gap-1.5">
                          <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: hoveredCatSlice.colors.hex }} />
                          <span>{hoveredCatSlice.label}</span>
                        </div>
                        <div className="font-mono text-sm font-bold text-white mt-1">
                          {hoveredCatSlice.count} <span className="text-[11px] font-normal text-slate-300">({hoveredCatSlice.percentage}%)</span>
                        </div>
                        <div className="text-[9px] text-slate-400 mt-0.5">
                          of {filteredObservations.length} total records
                        </div>
                        <div className="absolute left-1/2 -bottom-1.5 -translate-x-1/2 w-2.5 h-2.5 bg-[#142333] border-r border-b border-[#243c55] rotate-45" />
                      </div>
                    </div>
                  )}

                  {/* Donut Center Display: Always Keeps Total Clearly Visible */}
                  <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none text-center select-none p-2">
                    {hoveredCatSlice ? (
                      <div className="transition-all duration-200">
                        <span className="text-xl font-bold font-mono block leading-none" style={{ color: hoveredCatSlice.colors.hex }}>
                          {hoveredCatSlice.count}
                        </span>
                        <span className="text-[11px] font-semibold text-[#24332F] block mt-1 leading-tight truncate max-w-[80px]">
                          {hoveredCatSlice.label}
                        </span>
                        <span className="text-[10px] text-[#69756F] font-mono block mt-0.5">
                          {hoveredCatSlice.percentage}% of {filteredObservations.length} Total
                        </span>
                      </div>
                    ) : (
                      <div className="transition-all duration-200">
                        <span className="text-2xl font-bold font-mono text-[#24332F] block leading-none">
                          {filteredObservations.length}
                        </span>
                        <span className="text-[10px] text-[#69756F] uppercase tracking-wider block mt-1 font-semibold">
                          Total Records
                        </span>
                        <span className="text-[9px] text-[#167C70] font-mono font-medium block mt-0.5">
                          IndexedDB Store
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Synchronized Legend Items */}
                <div className="space-y-1.5 flex-1 max-w-xs text-xs">
                  {categoryStats.map((cat) => {
                    const isSelected = hoveredCatSlice?.type === cat.type;
                    return (
                      <div
                        key={cat.type}
                        className={`interactive-chart-item flex items-center justify-between p-1.5 rounded transition-all duration-200 cursor-pointer ${
                          isSelected
                            ? 'bg-[#F5F7F5] ring-1 ring-[#167C70]/40 shadow-xs font-semibold scale-[1.02]'
                            : 'hover:bg-[#F5F7F5]'
                        }`}
                        onMouseEnter={() => {
                          const slice = categoryDonutSlices.find((s) => s.type === cat.type);
                          if (slice) setHoveredCatSlice(slice);
                        }}
                        onMouseLeave={() =>
                          setHoveredCatSlice((cur) => (cur?.type === cat.type ? null : cur))
                        }
                        onClick={(e) => {
                          e.stopPropagation();
                          const slice = categoryDonutSlices.find((s) => s.type === cat.type);
                          if (slice) setHoveredCatSlice((cur) => (cur?.type === cat.type ? null : slice));
                        }}
                        onTouchStart={(e) => {
                          e.stopPropagation();
                          const slice = categoryDonutSlices.find((s) => s.type === cat.type);
                          if (slice) setHoveredCatSlice(slice);
                        }}
                      >
                        <div className="flex items-center gap-1.5 truncate">
                          <span
                            className={`w-2 h-2 rounded-full ${cat.colors.bg} shrink-0 transition-transform ${
                              isSelected ? 'scale-125' : ''
                            }`}
                          />
                          <span className={`truncate ${isSelected ? 'text-[#142333] font-semibold' : 'text-[#24332F]'}`}>
                            {cat.label}
                          </span>
                        </div>
                        <span className="font-mono text-[#69756F] font-medium">{cat.percentage}%</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <div className="text-[11px] text-[#69756F] pt-3 mt-4 border-t border-[#F5F7F5] flex items-center justify-between">
            <span>Source: Dexie observations table</span>
            <Link to="/observations" className="text-[#167C70] hover:underline font-medium">
              View all observations &rarr;
            </Link>
          </div>
        </div>

        {/* Panel B: Synchronization & Storage Analytics */}
        <div className="bg-white p-5 rounded-lg border border-[#E2E8E3] shadow-xs flex flex-col justify-between">
          <div>
            {/* Header & View Mode Switcher */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between pb-3.5 border-b border-[#F5F7F5] gap-2.5">
              <div className="flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-[#167C70]" />
                <h3 className="font-semibold text-sm text-[#24332F]">Synchronization & Storage State</h3>
              </div>

              <div className="inline-flex bg-[#F5F7F5] p-0.5 rounded border border-[#E2E8E3] text-xs">
                <button
                  onClick={() => setSyncChartType('pipeline')}
                  className={`px-2 py-1 rounded text-[11px] font-medium transition-colors ${
                    syncChartType === 'pipeline'
                      ? 'bg-white text-[#24332F] shadow-xs font-semibold'
                      : 'text-[#69756F] hover:text-[#24332F]'
                  }`}
                >
                  Pipeline
                </button>
                <button
                  onClick={() => setSyncChartType('donut')}
                  className={`px-2 py-1 rounded text-[11px] font-medium transition-colors ${
                    syncChartType === 'donut'
                      ? 'bg-white text-[#24332F] shadow-xs font-semibold'
                      : 'text-[#69756F] hover:text-[#24332F]'
                  }`}
                >
                  Donut
                </button>
                <button
                  onClick={() => setSyncChartType('queue')}
                  className={`px-2 py-1 rounded text-[11px] font-medium transition-colors ${
                    syncChartType === 'queue'
                      ? 'bg-white text-[#24332F] shadow-xs font-semibold'
                      : 'text-[#69756F] hover:text-[#24332F]'
                  }`}
                >
                  Queue ({outboxStats.total})
                </button>
              </div>
            </div>

            {syncChartType === 'pipeline' ? (
              <div className="mt-4 space-y-4">
                {/* Segmented Pipeline Bar with Hover Tooltips & Card Synchronization */}
                <div className="relative">
                  <div className="flex items-center justify-between text-xs text-[#69756F] mb-1.5">
                    <span className="font-medium text-[#24332F]">Store State Ratio</span>
                    <span className="font-mono text-[11px]">{syncPipeline.grandTotal} entities tracked</span>
                  </div>

                  <div className="relative">
                    <div className="h-3.5 w-full bg-[#F5F7F5] rounded-full overflow-hidden flex shadow-inner">
                      <div
                        className={`interactive-chart-item bg-[#167C70] cursor-pointer transition-all duration-200 ${
                          hoveredPipelineSegment === 'synced'
                            ? 'brightness-110 scale-y-110 shadow-sm'
                            : 'hover:brightness-105'
                        }`}
                        style={{ width: `${syncPipeline.syncedPct}%` }}
                        onMouseEnter={() => setHoveredPipelineSegment('synced')}
                        onMouseLeave={() => setHoveredPipelineSegment((cur) => (cur === 'synced' ? null : cur))}
                        onClick={(e) => {
                          e.stopPropagation();
                          setHoveredPipelineSegment((cur) => (cur === 'synced' ? null : 'synced'));
                        }}
                        onTouchStart={(e) => {
                          e.stopPropagation();
                          setHoveredPipelineSegment('synced');
                        }}
                      />
                      <div
                        className={`interactive-chart-item bg-[#B7791F] cursor-pointer transition-all duration-200 ${
                          hoveredPipelineSegment === 'pending'
                            ? 'brightness-110 scale-y-110 shadow-sm'
                            : 'hover:brightness-105'
                        }`}
                        style={{ width: `${syncPipeline.pendingPct}%` }}
                        onMouseEnter={() => setHoveredPipelineSegment('pending')}
                        onMouseLeave={() => setHoveredPipelineSegment((cur) => (cur === 'pending' ? null : cur))}
                        onClick={(e) => {
                          e.stopPropagation();
                          setHoveredPipelineSegment((cur) => (cur === 'pending' ? null : 'pending'));
                        }}
                        onTouchStart={(e) => {
                          e.stopPropagation();
                          setHoveredPipelineSegment('pending');
                        }}
                      />
                      <div
                        className={`interactive-chart-item bg-[#C45B5B] cursor-pointer transition-all duration-200 ${
                          hoveredPipelineSegment === 'conflicts'
                            ? 'brightness-110 scale-y-110 shadow-sm'
                            : 'hover:brightness-105'
                        }`}
                        style={{ width: `${syncPipeline.conflictPct}%` }}
                        onMouseEnter={() => setHoveredPipelineSegment('conflicts')}
                        onMouseLeave={() => setHoveredPipelineSegment((cur) => (cur === 'conflicts' ? null : cur))}
                        onClick={(e) => {
                          e.stopPropagation();
                          setHoveredPipelineSegment((cur) => (cur === 'conflicts' ? null : 'conflicts'));
                        }}
                        onTouchStart={(e) => {
                          e.stopPropagation();
                          setHoveredPipelineSegment('conflicts');
                        }}
                      />
                    </div>

                    {/* Tooltip for Hovered Pipeline Segment */}
                    {hoveredPipelineSegment && (() => {
                      const segMap = {
                        synced: { label: 'Synced Local', count: syncPipeline.totalSynced, pct: syncPipeline.syncedPct, hex: '#167C70' },
                        pending: { label: 'Pending Outbox', count: syncPipeline.totalPending, pct: syncPipeline.pendingPct, hex: '#B7791F' },
                        conflicts: { label: 'Conflicts', count: syncPipeline.totalConflicts, pct: syncPipeline.conflictPct, hex: '#C45B5B' },
                      };
                      const s = segMap[hoveredPipelineSegment];
                      return (
                        <div className="absolute left-1/2 -top-12 -translate-x-1/2 pointer-events-none z-30 transition-all duration-150 ease-out">
                          <div className="bg-[#142333] text-white px-3 py-1.5 rounded-lg shadow-xl border border-[#243c55] text-xs text-center select-none whitespace-nowrap">
                            <div className="font-semibold flex items-center justify-center gap-1.5">
                              <span className="w-2 h-2 rounded-full" style={{ backgroundColor: s.hex }} />
                              <span>{s.label}</span>
                            </div>
                            <div className="font-mono text-xs font-bold text-white mt-0.5">
                              {s.count} entities ({s.pct}%)
                            </div>
                            <div className="absolute left-1/2 -bottom-1 -translate-x-1/2 w-2 h-2 bg-[#142333] border-r border-b border-[#243c55] rotate-45" />
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                </div>

                {/* Status Breakdown Metrics with Synchronized Hover States */}
                <div className="grid grid-cols-3 gap-2.5 text-center">
                  <div
                    className={`interactive-chart-item p-3 rounded bg-[#F5F7F5] border border-[#E2E8E3] cursor-pointer transition-all duration-200 ${
                      hoveredPipelineSegment === 'synced'
                        ? 'ring-2 ring-[#167C70] shadow-sm scale-[1.03] bg-white'
                        : 'hover:border-[#167C70]/40'
                    }`}
                    onMouseEnter={() => setHoveredPipelineSegment('synced')}
                    onMouseLeave={() => setHoveredPipelineSegment((cur) => (cur === 'synced' ? null : cur))}
                    onClick={(e) => {
                      e.stopPropagation();
                      setHoveredPipelineSegment((cur) => (cur === 'synced' ? null : 'synced'));
                    }}
                    onTouchStart={(e) => {
                      e.stopPropagation();
                      setHoveredPipelineSegment('synced');
                    }}
                  >
                    <div className="text-[11px] font-semibold text-[#167C70] flex items-center justify-center gap-1">
                      <span className="w-2 h-2 rounded-full bg-[#167C70]" />
                      Synced Local
                    </div>
                    <div className="text-xl font-mono font-bold text-[#24332F] mt-1">
                      {syncPipeline.totalSynced}
                    </div>
                    <div className="text-[10px] text-[#69756F] mt-0.5">
                      {syncedPatientCount} pts · {syncedObsCount} obs
                    </div>
                  </div>

                  <div
                    className={`interactive-chart-item p-3 rounded bg-[#FDF8F0] border border-[#F1DEC0] cursor-pointer transition-all duration-200 ${
                      hoveredPipelineSegment === 'pending'
                        ? 'ring-2 ring-[#B7791F] shadow-sm scale-[1.03] bg-[#FCF6EC]'
                        : 'hover:border-[#B7791F]/50'
                    }`}
                    onMouseEnter={() => setHoveredPipelineSegment('pending')}
                    onMouseLeave={() => setHoveredPipelineSegment((cur) => (cur === 'pending' ? null : cur))}
                    onClick={(e) => {
                      e.stopPropagation();
                      setHoveredPipelineSegment((cur) => (cur === 'pending' ? null : 'pending'));
                    }}
                    onTouchStart={(e) => {
                      e.stopPropagation();
                      setHoveredPipelineSegment('pending');
                    }}
                  >
                    <div className="text-[11px] font-semibold text-[#B7791F] flex items-center justify-center gap-1">
                      <span className="w-2 h-2 rounded-full bg-[#B7791F]" />
                      Pending Outbox
                    </div>
                    <div className="text-xl font-mono font-bold text-[#B7791F] mt-1">
                      {syncPipeline.totalPending}
                    </div>
                    <div className="text-[10px] text-[#69756F] mt-0.5">
                      {outboxStats.patients} pts · {outboxStats.observations} obs
                    </div>
                  </div>

                  <div
                    className={`interactive-chart-item p-3 rounded bg-[#FDF3F3] border border-[#F2C8C8] cursor-pointer transition-all duration-200 ${
                      hoveredPipelineSegment === 'conflicts'
                        ? 'ring-2 ring-[#C45B5B] shadow-sm scale-[1.03] bg-[#FAEBEB]'
                        : 'hover:border-[#C45B5B]/50'
                    }`}
                    onMouseEnter={() => setHoveredPipelineSegment('conflicts')}
                    onMouseLeave={() => setHoveredPipelineSegment((cur) => (cur === 'conflicts' ? null : cur))}
                    onClick={(e) => {
                      e.stopPropagation();
                      setHoveredPipelineSegment((cur) => (cur === 'conflicts' ? null : 'conflicts'));
                    }}
                    onTouchStart={(e) => {
                      e.stopPropagation();
                      setHoveredPipelineSegment('conflicts');
                    }}
                  >
                    <div className="text-[11px] font-semibold text-[#C45B5B] flex items-center justify-center gap-1">
                      <span className="w-2 h-2 rounded-full bg-[#C45B5B]" />
                      Conflicts
                    </div>
                    <div className="text-xl font-mono font-bold text-[#C45B5B] mt-1">
                      {syncPipeline.totalConflicts}
                    </div>
                    <div className="text-[10px] text-[#69756F] mt-0.5">
                      {syncPipeline.totalConflicts === 0 ? 'Zero collisions' : 'Review open'}
                    </div>
                  </div>
                </div>

                {/* Atomic Guarantee Pill */}
                <div className="p-3 rounded border border-[#E2E8E3] bg-[#F5F7F5]/50 flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2.5">
                    <Database className="w-4 h-4 text-[#167C70] shrink-0" />
                    <div>
                      <span className="font-semibold text-[#24332F]">Atomic Local Outbox</span>
                      <p className="text-[11px] text-[#69756F]">Mutations committed locally before background push</p>
                    </div>
                  </div>
                  <span className="font-mono text-[11px] text-[#167C70] font-semibold bg-[#EBF4F3] px-2 py-0.5 rounded border border-[#C3E0DC]">
                    Active
                  </span>
                </div>
              </div>
            ) : syncChartType === 'donut' ? (
              /* Donut Visualization with Interactive Segments, Hover Tooltips & Legend Sync */
              <div className="mt-4 flex flex-col sm:flex-row items-center justify-around gap-4">
                <div className="relative w-36 h-36 flex items-center justify-center shrink-0">
                  <svg viewBox="0 0 120 120" className="w-full h-full -rotate-90 overflow-visible">
                    {syncDonutSlices.map((slice) => {
                      const isSelected = hoveredSyncSlice?.label === slice.label;
                      return (
                        <circle
                          key={slice.label}
                          cx="60"
                          cy="60"
                          r="45"
                          fill="transparent"
                          stroke={slice.hex}
                          strokeWidth={isSelected ? 22 : 16}
                          strokeDasharray={slice.strokeDasharray}
                          strokeDashoffset={slice.strokeDashoffset}
                          opacity={hoveredSyncSlice && !isSelected ? 0.45 : 1}
                          className="interactive-chart-item transition-all duration-300 cursor-pointer"
                          onMouseEnter={() => setHoveredSyncSlice(slice)}
                          onMouseLeave={() =>
                            setHoveredSyncSlice((cur) => (cur?.label === slice.label ? null : cur))
                          }
                          onClick={(e) => {
                            e.stopPropagation();
                            setHoveredSyncSlice((cur) => (cur?.label === slice.label ? null : slice));
                          }}
                          onTouchStart={(e) => {
                            e.stopPropagation();
                            setHoveredSyncSlice(slice);
                          }}
                        />
                      );
                    })}
                  </svg>

                  {/* Floating Tooltip for Hovered Donut Segment */}
                  {hoveredSyncSlice && (
                    <div
                      className="absolute pointer-events-none transition-all duration-150 ease-out z-30"
                      style={{
                        left: '50%',
                        top: '0%',
                        transform: 'translate(-50%, -100%)',
                        marginTop: '-8px',
                      }}
                    >
                      <div className="bg-[#142333] text-white px-3.5 py-2 rounded-lg shadow-xl border border-[#243c55] text-xs text-center select-none whitespace-nowrap backdrop-blur-md">
                        <div className="font-semibold text-white flex items-center justify-center gap-1.5">
                          <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: hoveredSyncSlice.hex }} />
                          <span>{hoveredSyncSlice.label}</span>
                        </div>
                        <div className="font-mono text-sm font-bold text-white mt-1">
                          {hoveredSyncSlice.count} <span className="text-[11px] font-normal text-slate-300">({hoveredSyncSlice.percentage}%)</span>
                        </div>
                        <div className="text-[9px] text-slate-400 mt-0.5">
                          of {syncPipeline.grandTotal} total entities
                        </div>
                        {/* Tooltip Arrow */}
                        <div className="absolute left-1/2 -bottom-1.5 -translate-x-1/2 w-2.5 h-2.5 bg-[#142333] border-r border-b border-[#243c55] rotate-45" />
                      </div>
                    </div>
                  )}

                  {/* Donut Center Display: Always Keeps Total Clearly Visible */}
                  <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none text-center select-none p-2">
                    {hoveredSyncSlice ? (
                      <div className="transition-all duration-200">
                        <span className="text-xl font-bold font-mono block leading-none" style={{ color: hoveredSyncSlice.hex }}>
                          {hoveredSyncSlice.count}
                        </span>
                        <span className="text-[11px] font-semibold text-[#24332F] block mt-1 leading-tight">
                          {hoveredSyncSlice.label}
                        </span>
                        <span className="text-[10px] text-[#69756F] font-mono block mt-0.5">
                          {hoveredSyncSlice.percentage}% of {syncPipeline.grandTotal} Total
                        </span>
                      </div>
                    ) : (
                      <div className="transition-all duration-200">
                        <span className="text-2xl font-bold font-mono text-[#24332F] block leading-none">
                          {syncPipeline.grandTotal}
                        </span>
                        <span className="text-[10px] text-[#69756F] uppercase tracking-wider block mt-1 font-semibold">
                          Total Entities
                        </span>
                        <span className="text-[9px] text-[#167C70] font-mono font-medium block mt-0.5">
                          Storage State
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Synchronized Legend Items */}
                <div className="space-y-2 flex-1 max-w-xs text-xs">
                  {syncDonutSlices.map((s) => {
                    const isSelected = hoveredSyncSlice?.label === s.label;
                    return (
                      <div
                        key={s.label}
                        className={`interactive-chart-item flex items-center justify-between p-2 rounded-md transition-all duration-200 cursor-pointer ${
                          isSelected
                            ? 'bg-[#F5F7F5] ring-1 ring-[#167C70]/40 shadow-xs scale-[1.02]'
                            : 'hover:bg-[#F5F7F5]'
                        }`}
                        onMouseEnter={() => setHoveredSyncSlice(s)}
                        onMouseLeave={() => setHoveredSyncSlice((cur) => (cur?.label === s.label ? null : cur))}
                        onClick={(e) => {
                          e.stopPropagation();
                          setHoveredSyncSlice((cur) => (cur?.label === s.label ? null : s));
                        }}
                        onTouchStart={(e) => {
                          e.stopPropagation();
                          setHoveredSyncSlice(s);
                        }}
                      >
                        <div className="flex items-center gap-2">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0 transition-transform duration-200"
                            style={{
                              backgroundColor: s.hex,
                              transform: isSelected ? 'scale(1.3)' : 'scale(1)',
                            }}
                          />
                          <span className={`text-xs ${isSelected ? 'text-[#142333] font-semibold' : 'text-[#24332F]'}`}>
                            {s.label}
                          </span>
                        </div>
                        <div className="font-mono text-right text-xs">
                          <span className={`font-bold ${isSelected ? 'text-[#142333]' : 'text-[#24332F]'}`}>
                            {s.count}
                          </span>
                          <span className="text-[10px] text-[#69756F] ml-1.5 font-medium">({s.percentage}%)</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              /* Raw Outbox Queue Operations List */
              <div className="mt-4 space-y-2">
                <div className="text-xs text-[#69756F] flex items-center justify-between">
                  <span className="font-medium text-[#24332F]">Queued Offline Operations</span>
                  <span className="font-mono">{outboxOperations.length} entries awaiting sync</span>
                </div>

                {outboxOperations.length === 0 ? (
                  <div className="p-6 text-center text-xs text-[#69756F] bg-[#F5F7F5] rounded-lg">
                    Outbox is empty. All local edits are synced.
                  </div>
                ) : (
                  <div className="max-h-48 overflow-y-auto divide-y divide-[#E2E8E3] border border-[#E2E8E3] rounded-lg">
                    {outboxOperations.map((op) => (
                      <div key={op.operationId} className="p-2.5 flex items-center justify-between text-xs hover:bg-[#F5F7F5]">
                        <div>
                          <div className="font-semibold text-[#24332F] flex items-center gap-1.5">
                            <span className="px-1.5 py-0.5 rounded text-[10px] bg-[#FDF8F0] text-[#B7791F] border border-[#F1DEC0] font-mono">
                              {op.kind}
                            </span>
                            <span className="font-mono text-[11px] text-[#69756F]">
                              {op.entityId.substring(0, 14)}...
                            </span>
                          </div>
                          <div className="text-[11px] text-[#69756F] mt-0.5">
                            Device: {op.deviceId}
                          </div>
                        </div>
                        <span className="text-[11px] font-mono text-[#69756F]">
                          {new Date(op.createdAtClient).toLocaleTimeString()}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="text-[11px] text-[#69756F] pt-3 mt-4 border-t border-[#F5F7F5] flex items-center justify-between">
            <span>Reconciliation engine: deterministic revisions</span>
            <Link to="/sync-lab" className="text-[#167C70] hover:underline font-medium">
              Open Sync Lab &rarr;
            </Link>
          </div>
        </div>
      </div>

      {/* ROW 3: Sync Performance Telemetry & Conflict Analytics (CyberShield Inspired 4-card Grid) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Metric A: Average Sync Latency */}
        <div className="bg-white p-4 rounded-lg border border-[#E2E8E3] shadow-xs flex flex-col justify-between space-y-2">
          <div className="flex items-center justify-between text-[#69756F]">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#24332F]">Sync Latency</span>
            <Zap className="w-3.5 h-3.5 text-[#167C70]" />
          </div>
          <div className="font-mono text-base font-bold text-[#69756F]">
            Not yet available
          </div>
          <p className="text-[11px] text-[#69756F] leading-tight">
            Round-trip fetch instrumentation pending active connection loop.
          </p>
          <div className="pt-2 border-t border-[#F5F7F5] flex items-center justify-between text-[10px] text-[#69756F]">
            <span>Benchmark target:</span>
            <span className="font-mono font-medium text-[#167C70]">&lt; 500ms (3G)</span>
          </div>
        </div>

        {/* Metric B: Data Transferred per Sync */}
        <div className="bg-white p-4 rounded-lg border border-[#E2E8E3] shadow-xs flex flex-col justify-between space-y-2">
          <div className="flex items-center justify-between text-[#69756F]">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#24332F]">Transfer Payload</span>
            <HardDrive className="w-3.5 h-3.5 text-[#167C70]" />
          </div>
          <div className="font-mono text-base font-bold text-[#69756F]">
            Not yet available
          </div>
          <p className="text-[11px] text-[#69756F] leading-tight">
            Wire byte length tracking per JSON delta sync page.
          </p>
          <div className="pt-2 border-t border-[#F5F7F5] flex items-center justify-between text-[10px] text-[#69756F]">
            <span>Benchmark target:</span>
            <span className="font-mono font-medium text-[#167C70]">&lt; 2 KB / delta</span>
          </div>
        </div>

        {/* Metric C: Conflict Resolution Status */}
        <div className="bg-white p-4 rounded-lg border border-[#E2E8E3] shadow-xs flex flex-col justify-between space-y-2">
          <div className="flex items-center justify-between text-[#69756F]">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#24332F]">Conflict Review</span>
            <GitMerge className="w-3.5 h-3.5 text-[#C45B5B]" />
          </div>
          <div className="font-mono text-base font-bold text-[#24332F]">
            {openConflictCount} Open / {resolvedConflictCount} Resolved
          </div>
          <p className="text-[11px] text-[#69756F] leading-tight">
            Field-level revision collisions surfaced explicitly without silent overwrites.
          </p>
          <div className="pt-2 border-t border-[#F5F7F5] flex items-center justify-between text-[10px] text-[#69756F]">
            <span>Policy:</span>
            <span className="font-mono font-medium text-[#167C70]">Case A/B/C Merging</span>
          </div>
        </div>

        {/* Metric D: Interrupted Sync Recovery */}
        <div className="bg-white p-4 rounded-lg border border-[#E2E8E3] shadow-xs flex flex-col justify-between space-y-2">
          <div className="flex items-center justify-between text-[#69756F]">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#24332F]">Interrupted Recovery</span>
            <RotateCcw className="w-3.5 h-3.5 text-[#167C70]" />
          </div>
          <div className="font-mono text-base font-bold text-[#167C70]">
            Idempotency Protected
          </div>
          <p className="text-[11px] text-[#69756F] leading-tight">
            Compound index <code>(clinicId, operationId)</code> prevents duplicate mutations.
          </p>
          <div className="pt-2 border-t border-[#F5F7F5] flex items-center justify-between text-[10px] text-[#69756F]">
            <span>Replay safety:</span>
            <span className="font-mono font-medium text-[#167C70]">100% Safe</span>
          </div>
        </div>
      </div>

      {/* ROW 4: Live Activity Streams (Recent Sync Events | Recent Clinical Observations) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Left Panel: Recent Synchronization Events */}
        <div className="bg-white rounded-lg border border-[#E2E8E3] shadow-xs overflow-hidden flex flex-col justify-between">
          <div>
            <div className="p-4 border-b border-[#E2E8E3] flex items-center justify-between">
              <div>
                <h3 className="font-semibold text-[#24332F] text-sm">Recent Synchronization Events</h3>
                <p className="text-[11px] text-[#69756F] mt-0.5">
                  Live audit trail from Dexie <code>syncEvents</code> telemetry
                </p>
              </div>
              <Link
                to="/sync-lab"
                className="text-xs font-medium text-[#167C70] hover:text-[#12665c] inline-flex items-center gap-1 transition-colors"
              >
                Sync Lab <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>

            <div className="divide-y divide-[#E2E8E3]">
              {syncEvents && syncEvents.length > 0 ? (
                syncEvents.map((evt) => (
                  <div key={evt.id ?? evt.eventId} className="p-3.5 flex items-center justify-between hover:bg-[#F5F7F5] transition-colors text-xs">
                    <div className="flex items-center gap-2.5">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-mono font-semibold ${
                          evt.type === 'push_applied' || evt.type === 'pull_applied'
                            ? 'bg-[#EBF4F3] text-[#167C70] border border-[#C3E0DC]'
                            : evt.type === 'push_duplicate'
                            ? 'bg-[#FDF8F0] text-[#B7791F] border border-[#F1DEC0]'
                            : 'bg-[#FDF3F3] text-[#C45B5B] border border-[#F2C8C8]'
                        }`}
                      >
                        {evt.type.replace('_', ' ')}
                      </span>
                      <div>
                        <div className="font-medium text-[#24332F]">{evt.message}</div>
                        {evt.entityId && (
                          <div className="text-[11px] text-[#69756F] font-mono">
                            Entity: {evt.entityId.substring(0, 16)}...
                          </div>
                        )}
                      </div>
                    </div>
                    <span className="text-[11px] font-mono text-[#69756F]">
                      {new Date(evt.timestamp).toLocaleTimeString()}
                    </span>
                  </div>
                ))
              ) : (
                <div className="p-8 text-center text-xs text-[#69756F]">
                  <RefreshCw className="w-6 h-6 text-[#E2E8E3] mx-auto mb-2" />
                  <p className="font-medium text-[#24332F]">No sync telemetry events recorded yet</p>
                  <p className="text-[11px] text-[#69756F] mt-1">
                    Trigger a synchronization cycle using "Sync Now" to generate live audit logs.
                  </p>
                </div>
              )}
            </div>
          </div>

          <div className="p-3 bg-[#F5F7F5]/50 border-t border-[#E2E8E3] text-[11px] text-[#69756F] flex items-center justify-between">
            <span>Replication protocol: Delta pull & push loop</span>
            <span className="font-mono text-[#167C70]">Watermark Sync</span>
          </div>
        </div>

        {/* Right Panel: Recent Clinical Observations */}
        <div className="bg-white rounded-lg border border-[#E2E8E3] shadow-xs overflow-hidden flex flex-col justify-between">
          <div>
            <div className="p-4 border-b border-[#E2E8E3] flex items-center justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="font-semibold text-[#24332F] text-sm">Recent Clinical Observations</h3>
                  {pendingObsCount > 0 && (
                    <span className="px-2 py-0.5 text-[10px] font-semibold rounded-full bg-[#FDF8F0] text-[#B7791F] border border-[#F1DEC0]">
                      {pendingObsCount} pending sync
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-[#69756F] mt-0.5">
                  Live feed from local Dexie IndexedDB records
                </p>
              </div>
              <Link
                to="/observations"
                className="text-xs font-medium text-[#167C70] hover:text-[#12665c] inline-flex items-center gap-1 transition-colors"
              >
                View all <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>

            <div className="divide-y divide-[#E2E8E3]">
              {recentObservations && recentObservations.length > 0 ? (
                recentObservations.map((obs) => (
                  <div key={obs.observationId} className="p-3.5 flex items-center justify-between hover:bg-[#F5F7F5] transition-colors">
                    <div className="flex items-center gap-3">
                      <span className="px-2 py-0.5 text-[11px] font-medium rounded bg-[#F5F7F5] text-[#24332F] border border-[#E2E8E3] uppercase tracking-wide">
                        {obs.observationType.replace('_', ' ')}
                      </span>
                      <div>
                        <div className="text-sm font-semibold text-[#24332F]">
                          {obs.value} {obs.unit || ''}
                        </div>
                        <div className="text-xs text-[#69756F]">
                          Patient ID: {obs.patientId.substring(0, 14)}... · {obs.notes || 'Routine check'}
                        </div>
                      </div>
                    </div>

                    <div className="text-right">
                      <span
                        className={`inline-block px-2 py-0.5 text-[11px] font-medium rounded-full ${
                          obs.syncStatus === 'synced'
                            ? 'bg-[#EBF4F3] text-[#167C70] border border-[#C3E0DC]'
                            : 'bg-[#FDF8F0] text-[#B7791F] border border-[#F1DEC0]'
                        }`}
                      >
                        {obs.syncStatus}
                      </span>
                      <div className="text-[11px] text-[#69756F] mt-1 flex items-center justify-end gap-1">
                        <Calendar className="w-3 h-3" />
                        {new Date(obs.observedAt).toLocaleTimeString()}
                      </div>
                    </div>
                  </div>
                ))
              ) : (
                <div className="p-8 text-center text-xs text-[#69756F]">
                  No recent observations recorded in local storage.
                </div>
              )}
            </div>
          </div>

          <div className="p-3 bg-[#F5F7F5]/50 border-t border-[#E2E8E3] text-[11px] text-[#69756F] flex items-center justify-between">
            <span>Storage: IndexedDB observations store</span>
            <span className="font-mono text-[#167C70]">Ready</span>
          </div>
        </div>
      </div>

      {/* ROW 5: Offline-First Architecture Banner - Compact & Professional */}
      <div className="bg-[#EBF4F3] border border-[#C3E0DC] rounded-lg p-4 flex items-start gap-3">
        <ShieldCheck className="w-4 h-4 text-[#167C70] shrink-0 mt-0.5" />
        <div className="space-y-0.5">
          <h3 className="font-semibold text-[#167C70] text-xs">
            Offline-First Data Storage & Replication Architecture
          </h3>
          <p className="text-xs text-[#24332F] leading-relaxed">
            All user operations (creating patients, updating records, soft deleting, and clinical observations) execute immediately against <strong>browser IndexedDB</strong> using <strong>atomic transactions</strong>. Every mutation is immutably staged in the local Outbox and reconciled with the central database when connectivity is detected.
          </p>
        </div>
      </div>
    </div>
  );
};
