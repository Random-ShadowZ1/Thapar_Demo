import React from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Database } from 'lucide-react';
import { db } from '../../offline/db.js';

export const StorageInspector: React.FC = () => {
  const snapshot = useLiveQuery(async () => {
    const tables = [db.patients, db.observations, db.pendingOperations, db.conflicts, db.crdtCounters, db.crdtSets, db.operationLedger];
    const counts = await Promise.all(tables.map(async table => ({ name: table.name, count: await table.count() })));
    const operations = await db.pendingOperations.orderBy('createdAtClient').reverse().limit(5).toArray();
    const cursor = await db.syncMetadata.get('watermarkCursor');
    return { counts, operations, cursor: String(cursor?.value ?? 'Not synced yet') };
  });
  return <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
    <h3 className="flex items-center gap-2 text-sm font-bold"><Database className="h-4 w-4 text-emerald-600" />On-device storage inspector</h3>
    <p className="text-xs leading-relaxed text-slate-500">This is your browser database, updated live. Try offline mode, create a fictional patient, and return here: both patients and pendingOperations should increase. Refreshing the page keeps them.</p>
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{snapshot?.counts.map(table => <div key={table.name} className="rounded-lg border border-slate-100 bg-slate-50 p-3"><p className="break-all font-mono text-[11px] text-slate-500">{table.name}</p><p className="mt-1 text-xl font-semibold">{table.count}</p></div>)}</div>
    <p className="text-xs text-slate-600">Committed sync cursor: <code>{snapshot?.cursor ?? 'Loading…'}</code></p>
    <div className="overflow-x-auto"><table className="w-full text-left text-xs"><caption className="mb-2 text-left font-medium text-slate-700">Latest queued operations</caption><thead className="text-slate-500"><tr><th className="p-2">Operation</th><th className="p-2">Kind</th><th className="p-2">Status</th><th className="p-2">Attempts</th></tr></thead><tbody>{snapshot?.operations.map(op => <tr key={op.operationId} className="border-t border-slate-100"><td className="p-2 font-mono" title={op.operationId}>{op.operationId.slice(0, 12)}…</td><td className="p-2">{op.kind}</td><td className="p-2">{op.status}</td><td className="p-2">{op.attemptCount}</td></tr>)}</tbody></table>{!snapshot?.operations.length && <p className="p-2 text-xs text-slate-400">No queued operations.</p>}</div>
    <details className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600"><summary className="cursor-pointer font-semibold">See the actual IndexedDB in Chrome / Edge</summary><ol className="mt-3 list-inside list-decimal space-y-2"><li>Press F12 or Ctrl+Shift+I on this app.</li><li>Open Application (use the » menu if hidden).</li><li>Under Storage, expand IndexedDB → syncbridge_offline_db_v1.</li><li>Select patients, pendingOperations or syncMetadata. Click refresh in DevTools after changes.</li></ol><p className="mt-3">localStorage holds device ID and navigation preference. Patient records and outbox live in IndexedDB. Storage is scoped to this origin and browser profile.</p></details>
    <p className="text-xs text-amber-800">Demo storage: patient data is currently plaintext. The AES-GCM library is separate; a full encrypted storage migration is still pending.</p>
  </section>;
};
