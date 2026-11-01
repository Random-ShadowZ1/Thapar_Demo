import React, { useState, useMemo, useEffect } from 'react';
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
import { resolveConflict, refreshConflicts } from '../offline/repository.js';
import type { LocalConflict } from '../offline/types.js';
import type { ConflictResolutionChoice } from '@syncbridge/shared';

export const ConflictsPage: React.FC = () => {
  useEffect(() => {
    void refreshConflicts().catch(error => console.warn('Conflict refresh failed:', error));
  }, []);
  const conflicts = useLiveQuery(() => db.conflicts.reverse().toArray(), [], []);
  const [statusFilter, setStatusFilter] = useState<'all' | 'open' | 'resolved'>('all');
  const [selectedResolutions, setSelectedResolutions] = useState<Record<string, ConflictResolutionChoice>>({});
  const [customValues, setCustomValues] = useState<Record<string, string>>({});
  const [isResolving, setIsResolving] = useState<Record<string, boolean>>({});
  const [feedback, setFeedback] = useState<Record<string, { type: 'success' | 'error'; message: string }>>({});

  // Filter conflicts using genuine React state
  const filteredConflicts = useMemo(() => {
    if (!conflicts) return [];
    if (statusFilter === 'all') return conflicts;
    return conflicts.filter((c) => c.status === statusFilter);
  }, [conflicts, statusFilter]);

  const openCount = useMemo(() => conflicts.filter((c) => c.status === 'open').length, [conflicts]);
  const resolvedCount = useMemo(() => conflicts.filter((c) => c.status === 'resolved').length, [conflicts]);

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
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between pb-2 border-b border-[#E2E8E3] gap-3">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-[#24332F]">
            Conflict Reconciliation Lab
          </h2>
          <p className="text-xs text-[#69756F] mt-1">
            Explicit field-level collision handling · Authoritative clinical reviewer commit interface
          </p>
        </div>

        {/* Status Filter Toggles */}
        <div className="inline-flex bg-white p-1 rounded-md border border-[#E2E8E3] text-xs">
          <button
            onClick={() => setStatusFilter('all')}
            className={`px-3 py-1.5 rounded text-xs font-medium transition-colors ${
              statusFilter === 'all'
                ? 'bg-[#167C70] text-white shadow-xs font-semibold'
                : 'text-[#69756F] hover:text-[#24332F]'
            }`}
          >
            All ({conflicts.length})
          </button>
          <button
            onClick={() => setStatusFilter('open')}
            className={`px-3 py-1.5 rounded text-xs font-medium transition-colors ${
              statusFilter === 'open'
                ? 'bg-[#C45B5B] text-white shadow-xs font-semibold'
                : 'text-[#69756F] hover:text-[#24332F]'
            }`}
          >
            Open ({openCount})
          </button>
          <button
            onClick={() => setStatusFilter('resolved')}
            className={`px-3 py-1.5 rounded text-xs font-medium transition-colors ${
              statusFilter === 'resolved'
                ? 'bg-[#167C70] text-white shadow-xs font-semibold'
                : 'text-[#69756F] hover:text-[#24332F]'
            }`}
          >
            Resolved ({resolvedCount})
          </button>
        </div>
      </div>

      {/* Information Banner */}
      <div className="bg-[#EBF4F3] border border-[#C3E0DC] rounded-lg p-4 text-xs text-[#24332F] flex items-start gap-3">
        <ShieldCheck className="w-5 h-5 text-[#167C70] shrink-0 mt-0.5" />
        <div className="space-y-1">
          <div className="font-semibold text-[#167C70] text-xs">
            Deterministic Collision Handling Guarantee
          </div>
          <p className="leading-relaxed">
            When two replicas concurrently edit the same sensitive medical record field while offline, automatic merge is refused. An explicit conflict record is surfaced for clinical review. Decisions committed here are validated centrally and atomically synchronized with central MongoDB Atlas.
          </p>
        </div>
      </div>

      {/* Conflicts List */}
      <div className="space-y-5">
        {filteredConflicts.length > 0 ? (
          filteredConflicts.map((conflict: LocalConflict) => {
            const isResolved = conflict.status === 'resolved';
            const selectedChoice = selectedResolutions[conflict.conflictId] || 'keepServer';
            const resolving = isResolving[conflict.conflictId];
            const currentFeedback = feedback[conflict.conflictId];

            return (
              <div
                key={conflict.conflictId}
                className="bg-white rounded-lg border border-[#E2E8E3] shadow-xs overflow-hidden"
              >
                {/* Conflict Header */}
                <div className="p-4 border-b border-[#E2E8E3] flex flex-wrap items-center justify-between gap-3 bg-[#F5F7F5]/50">
                  <div className="flex items-center gap-3">
                    <span
                      className={`p-2 rounded-md border ${
                        isResolved
                          ? 'bg-[#EBF4F3] text-[#167C70] border-[#C3E0DC]'
                          : 'bg-[#FDF3F3] text-[#C45B5B] border-[#F2C8C8]'
                      }`}
                    >
                      {isResolved ? <CheckCircle2 className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
                    </span>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-[#24332F] text-sm">
                          Field Collision on: <code className="bg-white px-1.5 py-0.5 rounded border border-[#E2E8E3] text-[#167C70] font-mono text-xs">{conflict.conflictingField}</code>
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase ${
                            isResolved
                              ? 'bg-[#EBF4F3] text-[#167C70] border border-[#C3E0DC]'
                              : 'bg-[#FDF3F3] text-[#C45B5B] border border-[#F2C8C8]'
                          }`}
                        >
                          {conflict.status}
                        </span>
                      </div>
                      <div className="text-[11px] text-[#69756F] mt-0.5">
                        Entity: {conflict.entityType} · ID: <code>{conflict.entityId}</code> · Conflict ID: <code>{conflict.conflictId}</code>
                      </div>
                    </div>
                  </div>

                  <div className="text-[11px] text-[#69756F] text-right font-mono">
                    Base Rev {conflict.baseRevision} → Server Rev {conflict.serverRevision}
                  </div>
                </div>

                {/* Local Review Context if available */}
                {conflict.localReviewNotes && (
                  <div className="px-5 py-2.5 bg-[#FDF8F0] border-b border-[#F1DEC0] text-xs text-[#B7791F]">
                    <strong>Review Context:</strong> {conflict.localReviewNotes}
                  </div>
                )}

                {/* Side-by-Side Comparison Grid */}
                <div className="p-5 grid grid-cols-1 md:grid-cols-2 gap-5">
                  {/* Server Canonical State */}
                  <div className="p-4 rounded-lg border border-[#E2E8E3] bg-[#F5F7F5] space-y-3">
                    <div className="flex items-center justify-between text-xs font-semibold text-[#24332F] uppercase tracking-wider">
                      <span className="flex items-center gap-1.5">
                        <Server className="w-4 h-4 text-[#167C70]" />
                        Canonical Server Value
                      </span>
                      <span className="bg-white px-2 py-0.5 rounded text-[#24332F] font-mono border border-[#E2E8E3] text-[11px]">
                        Rev {conflict.serverRevision}
                      </span>
                    </div>

                    <div className="p-3.5 bg-white rounded border border-[#E2E8E3] font-mono text-sm font-semibold text-[#24332F] break-all">
                      {typeof conflict.serverValue === 'object'
                        ? JSON.stringify(conflict.serverValue)
                        : String(conflict.serverValue)}
                    </div>

                    <p className="text-[11px] text-[#69756F]">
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
                        className={`w-full py-2 px-3 text-xs font-semibold rounded border transition-colors ${
                          selectedChoice === 'keepServer'
                            ? 'bg-[#142333] text-white border-[#142333]'
                            : 'bg-white hover:bg-[#F5F7F5] text-[#24332F] border-[#E2E8E3]'
                        }`}
                      >
                        {selectedChoice === 'keepServer' ? '✓ Selected: Keep Server Value' : 'Choose Server Value'}
                      </button>
                    )}
                  </div>

                  {/* Proposed Replica State */}
                  <div className="p-4 rounded-lg border border-[#F2C8C8] bg-[#FDF3F3]/40 space-y-3">
                    <div className="flex items-center justify-between text-xs font-semibold text-[#C45B5B] uppercase tracking-wider">
                      <span className="flex items-center gap-1.5">
                        <Smartphone className="w-4 h-4 text-[#C45B5B]" />
                        Proposed Replica Value ({conflict.deviceId})
                      </span>
                      <span className="bg-white text-[#C45B5B] px-2 py-0.5 rounded font-mono border border-[#F2C8C8] text-[11px]">
                        Base Rev {conflict.baseRevision}
                      </span>
                    </div>

                    <div className="p-3.5 bg-white rounded border border-[#F2C8C8] font-mono text-sm font-semibold text-[#24332F] break-all">
                      {typeof conflict.proposedValue === 'object'
                        ? JSON.stringify(conflict.proposedValue)
                        : String(conflict.proposedValue)}
                    </div>

                    <p className="text-[11px] text-[#69756F]">
                      Offline mutation submitted by device {conflict.deviceId}.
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
                        className={`w-full py-2 px-3 text-xs font-semibold rounded border transition-colors ${
                          selectedChoice === 'useProposed'
                            ? 'bg-[#C45B5B] text-white border-[#C45B5B]'
                            : 'bg-white hover:bg-[#FDF3F3] text-[#C45B5B] border-[#F2C8C8]'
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
                  <div className="px-5 pb-5 pt-1 space-y-3">
                    <div className="p-3.5 bg-[#F5F7F5] rounded-lg border border-[#E2E8E3] space-y-2.5">
                      <div className="flex items-center gap-2 text-xs font-semibold uppercase text-[#24332F]">
                        <HelpCircle className="w-4 h-4 text-[#167C70]" />
                        Or Enter Custom Conciliated Value
                      </div>
                      <div className="flex flex-col sm:flex-row gap-2.5">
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
                          className="flex-1 text-xs px-3 py-2 bg-white border border-[#E2E8E3] rounded focus:ring-1 focus:ring-[#167C70] focus:border-[#167C70]"
                        />
                        <button
                          type="button"
                          onClick={() => handleResolve(conflict)}
                          disabled={resolving}
                          className="px-4 py-2 bg-[#167C70] hover:bg-[#12665c] text-white text-xs font-medium rounded shadow-xs flex items-center justify-center gap-1.5 disabled:opacity-50 transition-colors"
                        >
                          {resolving && <RotateCw className="w-3.5 h-3.5 animate-spin" />}
                          {resolving ? 'Applying...' : 'Commit Authoritative Resolution'}
                        </button>
                      </div>
                    </div>

                    {currentFeedback && (
                      <div
                        className={`p-3 rounded text-xs ${
                          currentFeedback.type === 'success'
                            ? 'bg-[#EBF4F3] text-[#167C70] border border-[#C3E0DC]'
                            : 'bg-[#FDF3F3] text-[#C45B5B] border border-[#F2C8C8]'
                        }`}
                      >
                        {currentFeedback.message}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="px-5 pb-5 pt-1">
                    <div className="p-3.5 bg-[#EBF4F3] rounded-lg border border-[#C3E0DC] text-xs text-[#167C70] flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 text-[#167C70]" />
                        <span>
                          <strong>Resolved:</strong> Authoritative value set to{' '}
                          <code>{String(conflict.resolvedValue)}</code> on{' '}
                          {conflict.resolvedAt ? new Date(conflict.resolvedAt).toLocaleString() : 'recently'}.
                        </span>
                      </div>
                      <span className="font-mono text-[11px] text-[#167C70] font-semibold">Reconciled</span>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        ) : (
          <div className="bg-white rounded-lg border border-[#E2E8E3] shadow-xs p-12 text-center space-y-3">
            <div className="inline-flex p-3 bg-[#EBF4F3] text-[#167C70] rounded-full">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <h3 className="text-sm font-semibold text-[#24332F]">
              {statusFilter === 'all'
                ? 'Zero Active Conflicts'
                : `No ${statusFilter} conflicts found`}
            </h3>
            <p className="text-xs text-[#69756F] max-w-md mx-auto leading-relaxed">
              All concurrent mutations have been cleanly synchronized. If two offline devices concurrently modify the same field with different values, an explicit conflict card will appear here for clinical review.
            </p>
          </div>
        )}
      </div>
    </div>
  );
};
