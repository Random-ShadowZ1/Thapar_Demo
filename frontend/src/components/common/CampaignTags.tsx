import React, { useState } from 'react';
import { Tags, Plus, X, GitMerge } from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { ORSet } from '@syncbridge/shared';
import { db } from '../../offline/db.js';
import { ORSetService } from '../../offline/orsetService.js';

const setId = 'community_campaign_tags';
export const CampaignTags: React.FC = () => {
  const record = useLiveQuery(() => db.crdtSets.get(setId));
  const tags = new ORSet<string>('viewer', record?.state).read();
  const [input, setInput] = useState('Village outreach');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const change = async (element: string, action: 'add' | 'remove') => {
    try {
      if (!element.trim()) return;
      await ORSetService.change(setId, element.trim(), action);
      if (action === 'add') setInput('');
      setMessage('Saved on this device. Normal sync shares tags automatically; Merge tags sends them now.');
    } catch (error) { setMessage(String(error)); }
  };
  const sync = async () => {
    setBusy(true);
    try { await ORSetService.sync(setId); setMessage('Merged with server. Merge on the other device too to see the same tags.'); }
    catch (error) { setMessage(error instanceof Error ? error.message : 'Merge failed'); }
    finally { setBusy(false); }
  };
  return <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><p className="text-[10px] font-bold uppercase tracking-widest text-emerald-700">OR-Set CRDT · Saved community data</p><h3 className="mt-1 flex items-center gap-2 font-semibold text-slate-900"><Tags className="h-5 w-5 text-emerald-600" />Campaign labels</h3><p className="mt-1 max-w-2xl text-xs leading-relaxed text-slate-500">Use labels such as School camp or Village outreach. Add and remove them offline; sync shares changes with other devices. A new concurrent addition survives an older removal. These labels do not edit patient allergies.</p></div>
      <button onClick={sync} disabled={busy} className="flex items-center gap-2 rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"><GitMerge className="h-4 w-4" />{busy ? 'Merging…' : 'Merge tags'}</button>
    </div>
    <form onSubmit={event => { event.preventDefault(); void change(input, 'add'); }} className="flex gap-2">
      <input aria-label="Campaign tag" maxLength={80} value={input} onChange={event => setInput(event.target.value)} placeholder="e.g. School health camp" className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm" />
      <button disabled={!input.trim()} className="flex items-center gap-1 rounded-lg border border-slate-200 px-3 text-xs font-medium disabled:opacity-50"><Plus className="h-4 w-4" />Add tag</button>
    </form>
    <div className="flex min-h-9 flex-wrap gap-2">{tags.length ? tags.map(tag => <span key={tag} className="flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs text-emerald-800">{tag}<button aria-label={`Remove ${tag}`} onClick={() => void change(tag, 'remove')}><X className="h-3.5 w-3.5" /></button></span>) : <p className="text-xs text-slate-400">No campaign tags on this device yet.</p>}</div>
    {message && <p role="status" className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">{message}</p>}
  </section>;
};
