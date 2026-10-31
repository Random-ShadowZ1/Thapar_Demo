import React, { useState } from 'react';
import {
  AlertTriangle,
  Server,
  Smartphone,
  HelpCircle,
  ShieldCheck,
  CheckCircle2,
  RotateCw,
} from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../offline/db.js';
import { resolveConflict } from '../offline/repository.js';
import type { LocalConflict } from '../offline/types.js';
import type { ConflictResolutionChoice } from '@syncbridge/shared';

export const ConflictsPage: React.FC = () => {
  const conflicts = useLiveQuery(() => db.conflicts.reverse().toArray(), [], []);
  const [selectedResolutions, setSelectedResolutions] = useState<Record<string, ConflictResolutionChoice>>({});
  const [customValues, setCustomValues] = useState<Record<string, string>>({});
  const [isResolving, setIsResolving] = useState<Record<string, boolean>>({});
  const [feedback, setFeedback] = useState<Record<string, { type: 'success' | 'error'; message: string }>>({});

  const handleResolve = async (conflict: LocalConflict) => {
    const choice = selectedResolutions[conflict.conflictId] || 'keepServer';
    const customVal = customValues[conflict.conflictId] || '';

    if (choice === 'customValue' && !customVal.trim()) {
      setFeedback((prev) => ({
        ...prev,
        [conflict.conflictId]: { type: 'error', message: 'Please specify a custom conciliated value.' },
      }));
      return;
    }

    setIsResolving((prev) => ({ ...prev, [conflict.conflictId]: true }));
    try {
      const res = await resolveConflict(
        conflict.conflictId,
        choice,
        choice === 'customValue' ? customVal.trim() : undefined
      );

      if (res.success) {
        setFeedback((prev) => ({
          ...prev,
          [conflict.conflictId]: { type: 'success', message: 'Resolution committed and synchronized to MongoDB Atlas!' },
        }));
      } else {
        setFeedback((prev) => ({
          ...prev,
          [conflict.conflictId]: { type: 'error', message: res.error || 'Resolution failed.' },
        }));
      }
    } catch (err: any) {
      setFeedback((prev) => ({
        ...prev,
        [conflict.conflictId]: { type: 'error', message: err.message || 'Error executing resolution.' },
      }));
    } finally {
      setIsResolving((prev) => ({ ...prev, [conflict.conflictId]: false }));
    }
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div>
        <h2 className="text-2xl font-bold tracking-tight text-slate-900">
          Conflict Reconciliation Lab
        </h2>
        <p className="text-sm text-slate-500 mt-1">
          Explicit field-level collision handling · Authoritative clinical reviewer commit interface
        </p>
      </div>

      {/* Information Banner */}
      <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 text-xs text-emerald-900 flex items-start gap-3">
        <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
        <div className="space-y-1">
          <div className="font-semibold text-emerald-950">
            Clinical Reviewer Conflict Authority
          </div>
          <p className="leading-relaxed">
            When concurrent modifications occur across disconnected field clinics, automated overwriting is strictly prevented to safeguard patient safety. Please review the conflicting clinical entries below and commit the authoritative medical record. All resolutions are cryptographically recorded and atomically applied.
          </p>
        </div>
      </div>

      {/* Conflicts List */}
      <div className="space-y-6">
        {conflicts.length > 0 ? (
          conflicts.map((conflict: LocalConflict) => {
            const isResolved = conflict.status === 'resolved';
            const selectedChoice = selectedResolutions[conflict.conflictId] || 'keepServer';
            const resolving = isResolving[conflict.conflictId];
            const currentFeedback = feedback[conflict.conflictId];

            return (
              <div
                key={conflict.conflictId}
                className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden"
              >
                {/* Conflict Header */}
                <div className="p-5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3 bg-slate-50/50">
                  <div className="flex items-center gap-3">
                    <span
                      className={`p-2 rounded-lg border ${
                        isResolved
                          ? 'bg-emerald-50 text-emerald-600 border-emerald-100'
                          : 'bg-rose-50 text-rose-600 border-rose-100'
                      }`}
                    >
                      {isResolved ? <CheckCircle2 className="w-5 h-5" /> : <AlertTriangle className="w-5 h-5" />}
                    </span>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-slate-900 text-sm">
                          Field Collision on: <code>{conflict.conflictingField}</code>
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-xs font-semibold uppercase ${
                            isResolved
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-rose-50 text-rose-700 border border-rose-200'
                          }`}
                        >
                          {conflict.status}
                        </span>
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        Entity: {conflict.entityType} · ID: <code>{conflict.entityId}</code> · Conflict ID: <code>{conflict.conflictId}</code>
                      </div>
                    </div>
                  </div>

                  <div className="text-xs text-slate-500 text-right font-mono">
                    Base Revision: {conflict.baseRevision} → Server Revision: {conflict.serverRevision}
                  </div>
                </div>

                {/* Side-by-Side Comparison Grid */}
                <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-6">
                  {/* Server State */}
                  <div className="p-5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3">
                    <div className="flex items-center justify-between text-xs font-semibold text-slate-600 uppercase tracking-wider">
                      <span className="flex items-center gap-1.5">
                        <Server className="w-4 h-4 text-slate-500" />
                        Canonical Server Value
                      </span>
                      <span className="bg-slate-200 px-2 py-0.5 rounded-sm text-slate-700 font-mono">
                        Rev {conflict.serverRevision}
                      </span>
                    </div>

                    <div className="p-4 bg-white rounded-lg border border-slate-200 font-mono text-sm font-semibold text-slate-900 break-all">
                      {typeof conflict.serverValue === 'object'
                        ? JSON.stringify(conflict.serverValue)
                        : String(conflict.serverValue)}
                    </div>

                    <p className="text-xs text-slate-500">
                      Authoritative value committed to MongoDB Atlas by prior replica.
                    </p>

                    {!isResolved && (
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedResolutions((prev) => ({
                            ...prev,
                            [conflict.conflictId]: 'keepServer',
                          }))
                        }
                        className={`w-full py-2 px-3 text-xs font-semibold rounded-lg border transition-colors ${
                          selectedChoice === 'keepServer'
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white hover:bg-slate-100 text-slate-700 border-slate-300'
                        }`}
                      >
                        {selectedChoice === 'keepServer' ? '✓ Selected: Keep Server Value' : 'Choose Server Value'}
                      </button>
                    )}
                  </div>

                  {/* Proposed Replica State */}
                  <div className="p-5 rounded-xl border border-rose-200 bg-rose-50/30 space-y-3">
                    <div className="flex items-center justify-between text-xs font-semibold text-rose-800 uppercase tracking-wider">
                      <span className="flex items-center gap-1.5">
                        <Smartphone className="w-4 h-4 text-rose-600" />
                        Proposed Replica Value ({conflict.deviceId})
                      </span>
                      <span className="bg-rose-100 text-rose-800 px-2 py-0.5 rounded-sm font-mono">
                        Base Rev {conflict.baseRevision}
                      </span>
                    </div>

                    <div className="p-4 bg-white rounded-lg border border-rose-200 font-mono text-sm font-semibold text-rose-900 break-all">
                      {typeof conflict.proposedValue === 'object'
                        ? JSON.stringify(conflict.proposedValue)
                        : String(conflict.proposedValue)}
                    </div>

                    <p className="text-xs text-rose-700">
                      Offline change submitted by {conflict.deviceId}.
                    </p>

                    {!isResolved && (
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedResolutions((prev) => ({
                            ...prev,
                            [conflict.conflictId]: 'useProposed',
                          }))
                        }
                        className={`w-full py-2 px-3 text-xs font-semibold rounded-lg border transition-colors ${
                          selectedChoice === 'useProposed'
                            ? 'bg-rose-600 text-white border-rose-600'
                            : 'bg-white hover:bg-rose-50 text-rose-700 border-rose-300'
                        }`}
                      >
                        {selectedChoice === 'useProposed'
                          ? '✓ Selected: Accept Proposed Value'
                          : 'Choose Proposed Value'}
                      </button>
                    )}
                  </div>
                </div>

                {/* Resolution Action Area */}
                {!isResolved ? (
                  <div className="px-6 pb-6 pt-2 space-y-3">
                    <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-3">
                      <div className="flex items-center gap-2 text-xs font-semibold uppercase text-slate-700">
                        <HelpCircle className="w-4 h-4 text-indigo-500" />
                        Or Enter Custom Conciliated Value
                      </div>
                      <div className="flex flex-col sm:flex-row gap-3">
                        <input
                          type="text"
                          placeholder="Enter reconciled custom field value..."
                          value={customValues[conflict.conflictId] || ''}
                          onChange={(e) => {
                            setCustomValues((prev) => ({
                              ...prev,
                              [conflict.conflictId]: e.target.value,
                            }));
                            setSelectedResolutions((prev) => ({
                              ...prev,
                              [conflict.conflictId]: 'customValue',
                            }));
                          }}
                          className="flex-1 text-sm px-3 py-2 bg-white border border-slate-300 rounded-lg focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                        />
                        <button
                          type="button"
                          onClick={() => handleResolve(conflict)}
                          disabled={resolving}
                          className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-lg shadow-sm flex items-center justify-center gap-2 disabled:opacity-50"
                        >
                          {resolving && <RotateCw className="w-3.5 h-3.5 animate-spin" />}
                          {resolving ? 'Applying...' : 'Commit Authoritative Resolution'}
                        </button>
                      </div>
                    </div>

                    {currentFeedback && (
                      <div
                        className={`p-3 rounded-lg text-xs ${
                          currentFeedback.type === 'success'
                            ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                            : 'bg-rose-50 text-rose-800 border border-rose-200'
                        }`}
                      >
                        {currentFeedback.message}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="px-6 pb-6 pt-2">
                    <div className="p-4 bg-emerald-50/60 rounded-xl border border-emerald-200 text-xs text-emerald-800 flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                        <span>
                          <strong>Resolved:</strong> Authoritative value set to{' '}
                          <code>{String(conflict.resolvedValue)}</code> on{' '}
                          {conflict.resolvedAt ? new Date(conflict.resolvedAt).toLocaleString() : 'recently'}.
                        </span>
                      </div>
                      <span className="font-mono text-[11px] text-emerald-600">Reconciled</span>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        ) : (
          <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-12 text-center space-y-3">
            <div className="inline-flex p-3 bg-emerald-50 text-emerald-600 rounded-full">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <h3 className="text-base font-semibold text-slate-900">Zero Active Conflicts</h3>
            <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
              All concurrent mutations have been cleanly synchronized. If two offline devices concurrently modify the same field with different values, an explicit conflict card will appear here for clinical review.
            </p>
          </div>
        )}
      </div>
    </div>
  );
};
