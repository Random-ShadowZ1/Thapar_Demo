/**
 * Frontend persisted community G-Counter CRDT Service
 * BIOS PS05 Specification - Conflict-Free Replicated Data Types
 * 
 * Manages local IndexedDB storage and distributed synchronization for non-clinical
 * community activity counters (e.g. outreach visits, health campaigns).
 */

import { GCounter, type GCounterState } from '@syncbridge/shared';
import { db, type SyncBridgeDatabase } from './db.js';
import { isSimulatedOffline } from './connectivity.js';
import { getDeviceId } from './deviceId.js';

export class CrdtService {
  /**
   * Retrieves the current local G-Counter instance for the given counterId.
   */
  static async getCounter(counterId: string, database: SyncBridgeDatabase = db): Promise<GCounter> {
    const deviceId = getDeviceId();
    const record = await database.crdtCounters.get(counterId);
    const counts = record?.counts || {};
    return new GCounter(deviceId, { counts });
  }

  /**
   * Increments the local replica's count and persists atomically to IndexedDB.
   */
  static async increment(counterId: string, amount: number = 1): Promise<GCounter> {
    return db.transaction('rw', db.crdtCounters, async () => {
      const deviceId = getDeviceId();
      const record = await db.crdtCounters.get(counterId);
      const counts = { ...(record?.counts || {}) };

      const counter = new GCounter(deviceId, { counts });
      counter.increment(amount);

      const updatedState = counter.getState();
      await db.crdtCounters.put({
        counterId,
        counts: updatedState.counts,
        updatedAt: new Date().toISOString(),
      });

      return counter;
    });
  }

  /**
   * Synchronizes the G-Counter with the backend using component-wise max merge.
   */
  static async syncCounter(counterId: string, apiUrl: string = '', database: SyncBridgeDatabase = db, clinicId = 'demo-clinic'): Promise<{ success: boolean; total: number; state: GCounterState }> {
    const deviceId = getDeviceId();
    const local = await this.getCounter(counterId, database);

    try {
      if (isSimulatedOffline() || (typeof navigator !== 'undefined' && navigator.onLine === false)) throw new Error('Offline mode');
      const response = await fetch(`${apiUrl}/api/v1/counters/${encodeURIComponent(counterId)}/merge`, {
        method: 'POST',
        signal: AbortSignal.timeout(10000),
        headers: {
          'Content-Type': 'application/json',
          'X-Device-Id': deviceId,
          'X-Clinic-Id': clinicId,
        },
        body: JSON.stringify({ state: local.getState() }),
      });

      if (!response.ok) {
        throw new Error(`Counter sync failed with HTTP ${response.status}`);
      }

      const body = await response.json();
      const remoteState: GCounterState = body.data.state;

      // Preserve increments committed during the network request.
      const merged = await database.transaction('rw', database.crdtCounters, async () => {
        const latest = await this.getCounter(counterId, database);
        latest.merge(remoteState);
        await database.crdtCounters.put({ counterId, counts: latest.getState().counts, updatedAt: new Date().toISOString() });
        return latest;
      });

      return {
        success: true,
        total: merged.value(),
        state: merged.getState(),
      };
    } catch (err) {
      console.warn('⚠️ G-Counter sync failed (offline or network error):', err);
      return {
        success: false,
        total: local.value(),
        state: local.getState(),
      };
    }
  }
}
