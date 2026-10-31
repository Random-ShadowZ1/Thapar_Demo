import React from 'react';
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
} from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../offline/db.js';

export const DashboardPage: React.FC = () => {
  // Active patients count (excluding soft-deleted)
  const patientCount = useLiveQuery(
    async () => {
      const active = await db.patients.filter((p) => p.deletedAt === null).count();
      return active;
    },
    [],
    0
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

  const recentObservations = useLiveQuery(
    () => db.observations.reverse().limit(5).toArray(),
    [],
    []
  );

  const lastLocalMod = useLiveQuery(
    async () => {
      const latestOp = await db.pendingOperations.orderBy('createdAtClient').last();
      return latestOp ? new Date(latestOp.createdAtClient).toLocaleTimeString() : 'None';
    },
    [],
    'Loading...'
  );

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">Operations Dashboard</h2>
          <p className="text-sm text-slate-500 mt-1">
            Clinic Overview · Demo East (CL-01) · Local-First IndexedDB State
          </p>
        </div>

        <div className="flex items-center gap-3">
          <Link
            to="/patients"
            className="inline-flex items-center gap-2 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium rounded-lg shadow-sm transition-colors"
          >
            <PlusCircle className="w-4 h-4" />
            Add Patient
          </Link>
          <Link
            to="/sync-lab"
            className="inline-flex items-center gap-2 px-4 py-2 bg-white hover:bg-slate-50 text-slate-700 text-sm font-medium rounded-lg border border-slate-300 shadow-xs transition-colors"
          >
            <RefreshCw className="w-4 h-4" />
            Inspect Outbox ({pendingCount})
          </Link>
        </div>
      </div>

      {/* KPI Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Total Active Patients */}
        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider">Active Patients</span>
            <Users className="w-5 h-5 text-emerald-600" />
          </div>
          <div className="text-2xl font-bold text-slate-900">{patientCount}</div>
          <p className="text-xs text-slate-500 mt-1 flex items-center gap-1">
            <Database className="w-3.5 h-3.5 text-emerald-500" />
            Active local records
          </p>
        </div>

        {/* Pending Outbox Operations */}
        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider">Pending Outbox</span>
            <Clock className="w-5 h-5 text-amber-500" />
          </div>
          <div className="text-2xl font-bold text-slate-900">{pendingCount}</div>
          <p className="text-xs text-slate-500 mt-1">
            {pendingCount === 0 ? 'Outbox is clear' : `${pendingCount} offline mutations queued`}
          </p>
        </div>

        {/* Sync Mode Status */}
        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider">Engine Status</span>
            <RefreshCw className="w-5 h-5 text-sky-600" />
          </div>
          <div className="text-base font-bold text-slate-800">
            {pendingCount > 0 ? (
              <span className="text-amber-600 flex items-center gap-1.5">
                <Clock className="w-4 h-4" /> Mutations Queued
              </span>
            ) : (
              <span className="text-emerald-600 flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4" /> Ready / Idle
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Last local edit: {lastLocalMod}
          </p>
        </div>

        {/* Active Conflicts */}
        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider">Active Conflicts</span>
            <AlertTriangle className="w-5 h-5 text-rose-500" />
          </div>
          <div className="text-2xl font-bold text-slate-900">{conflictCount}</div>
          <p className="text-xs text-slate-500 mt-1">
            {conflictCount > 0 ? 'Reviewer action required' : 'No merge collisions'}
          </p>
        </div>
      </div>

      {/* Architecture Context Banner */}
      <div className="bg-slate-900 text-slate-200 p-5 rounded-xl border border-slate-800 shadow-xs flex items-start gap-4">
        <ShieldCheck className="w-6 h-6 text-emerald-400 shrink-0 mt-0.5" />
        <div className="space-y-1">
          <h3 className="font-semibold text-white text-sm">
            Phase 2 Offline-First Local Data Architecture Active
          </h3>
          <p className="text-xs text-slate-300 leading-relaxed">
            All user operations (creating patients, updating details, soft deleting, and adding clinical observations) execute against <strong>browser IndexedDB</strong> using <strong>atomic transactions</strong>. Every mutation generates an immutable operation stored in the Outbox. The application functions completely offline without requiring backend network availability.
          </p>
        </div>
      </div>

      {/* Recent Observations Stream */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="p-5 border-b border-slate-100 flex items-center justify-between">
          <div>
            <h3 className="font-semibold text-slate-900 text-base">Recent Clinical Observations</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Live feed from local Dexie IndexedDB records
            </p>
          </div>
          <Link
            to="/observations"
            className="text-xs font-medium text-emerald-600 hover:text-emerald-700 flex items-center gap-1"
          >
            View all observations <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        <div className="divide-y divide-slate-100">
          {recentObservations && recentObservations.length > 0 ? (
            recentObservations.map((obs) => (
              <div key={obs.observationId} className="p-4 flex items-center justify-between hover:bg-slate-50">
                <div className="flex items-center gap-3">
                  <span className="px-2.5 py-1 text-xs font-medium rounded-md bg-slate-100 text-slate-700 uppercase tracking-wide">
                    {obs.observationType.replace('_', ' ')}
                  </span>
                  <div>
                    <div className="text-sm font-semibold text-slate-900">
                      {obs.value} {obs.unit || ''}
                    </div>
                    <div className="text-xs text-slate-500">
                      Patient ID: {obs.patientId.substring(0, 14)}... · {obs.notes || 'Routine check'}
                    </div>
                  </div>
                </div>

                <div className="text-right">
                  <span
                    className={`inline-block px-2 py-0.5 text-xs font-medium rounded-full ${
                      obs.syncStatus === 'synced'
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        : 'bg-amber-50 text-amber-700 border border-amber-200'
                    }`}
                  >
                    {obs.syncStatus}
                  </span>
                  <div className="text-[11px] text-slate-400 mt-1 flex items-center justify-end gap-1">
                    <Calendar className="w-3 h-3" />
                    {new Date(obs.observedAt).toLocaleTimeString()}
                  </div>
                </div>
              </div>
            ))
          ) : (
            <div className="p-8 text-center text-sm text-slate-500">
              No recent observations recorded.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
