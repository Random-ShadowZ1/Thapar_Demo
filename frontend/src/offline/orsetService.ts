import { ORSet } from '@syncbridge/shared';
import { db } from './db.js';
import { getDeviceId } from './deviceId.js';
import { isSimulatedOffline } from './connectivity.js';

export class ORSetService {
  static async change(setId: string, element: string, action: 'add' | 'remove') {
    await db.transaction('rw', db.crdtSets, async () => {
      const record = await db.crdtSets.get(setId);
      const set = new ORSet<string>(getDeviceId(), record?.state);
      set[action](element);
      await db.crdtSets.put({ setId, state: set.getState(), updatedAt: new Date().toISOString() });
    });
  }

  static async sync(setId: string): Promise<void> {
    if (isSimulatedOffline() || !navigator.onLine) throw new Error('Offline. Tags stay on this device; reconnect and merge again.');
    const record = await db.crdtSets.get(setId);
    const response = await fetch(`/api/v1/orsets/${encodeURIComponent(setId)}/merge`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ state: record?.state || { addSet: [], removeSet: [] } }),
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new Error(`Merge failed (${response.status}). Local tags retained.`);
    const body = await response.json();
    // Re-read inside a transaction: edits made while HTTP was in flight must survive.
    await db.transaction('rw', db.crdtSets, async () => {
      const latest = await db.crdtSets.get(setId);
      const set = new ORSet<string>(getDeviceId(), latest?.state);
      set.merge(body.data.state);
      await db.crdtSets.put({ setId, state: set.getState(), updatedAt: new Date().toISOString() });
    });
  }
}
