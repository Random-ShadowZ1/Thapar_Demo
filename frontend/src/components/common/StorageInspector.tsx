import React from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Database, Clock, HardDrive } from 'lucide-react';
import { db } from '../../offline/db.js';

export const StorageInspector: React.FC = () => {
  const snapshot = useLiveQuery(async () => {
    const tables = [
      db.patients,
      db.observations,
      db.pendingOperations,
      db.conflicts,
      db.crdtCounters,
      db.crdtSets,
      db.operationLedger,
    ];
    const counts = await Promise.all(
      tables.map(async (table) => ({ name: table.name, count: await table.count() }))
    );
    const operations = await db.pendingOperations
      .orderBy('createdAtClient')
      .reverse()
      .limit(5)
      .toArray();
    const cursor = await db.syncMetadata.get('watermarkCursor');
    return {
      counts,
      operations,
      cursor: String(cursor?.value ?? 'Synchronized to date'),
    };
  });

  return (
    <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
      <div className="flex items-center justify-between border-b border-slate-100 pb-3">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <Database className="h-4 w-4 text-emerald-600" />
            Local IndexedDB Storage Ledger
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Real-time local entity counts and synchronization sequence checkpoints.
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs text-slate-600 bg-slate-50 px-2.5 py-1 rounded-md border border-slate-200">
          <Clock className="w-3.5 h-3.5 text-emerald-600" />
          <span>Sync Cursor: <strong>{snapshot?.cursor ?? 'Loading...'}</strong></span>
        </div>
      </div>

      {/* Table Entity Counts */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        {snapshot?.counts.map((table) => (
          <div key={table.name} className="rounded-lg border border-slate-100 bg-slate-50/70 p-3">
            <p className="font-mono text-[11px] text-slate-500 truncate capitalize">
              {table.name}
            </p>
            <p className="mt-1 text-xl font-bold text-slate-900">{table.count}</p>
          </div>
        ))}
      </div>

      {/* Latest Queued Operations */}
      <div className="space-y-2 pt-2">
        <h4 className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
          <HardDrive className="w-3.5 h-3.5 text-slate-500" />
          Recent Outbox Operations
        </h4>
        <div className="overflow-x-auto rounded-lg border border-slate-200">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-500 uppercase tracking-wider text-[10px]">
              <tr>
                <th className="p-2.5 font-semibold">Operation ID</th>
                <th className="p-2.5 font-semibold">Kind</th>
                <th className="p-2.5 font-semibold">Status</th>
                <th className="p-2.5 font-semibold text-right">Attempts</th>
              </tr>
            </thead>
            <tbody>
              {snapshot?.operations.map((op) => (
                <tr key={op.operationId} className="border-t border-slate-100 hover:bg-slate-50/50">
                  <td className="p-2.5 font-mono text-[11px]" title={op.operationId}>
                    {op.operationId.slice(0, 16)}...
                  </td>
                  <td className="p-2.5 font-medium text-slate-800">{op.kind}</td>
                  <td className="p-2.5">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                        op.status === 'applied'
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          : op.status === 'pending'
                          ? 'bg-amber-50 text-amber-700 border border-amber-200'
                          : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {op.status}
                    </span>
                  </td>
                  <td className="p-2.5 text-right font-mono text-slate-600">{op.attemptCount}</td>
                </tr>
              ))}
              {!snapshot?.operations.length && (
                <tr>
                  <td colSpan={4} className="p-4 text-center text-xs text-slate-400">
                    No pending outbox operations. All local modifications synchronized.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
};
