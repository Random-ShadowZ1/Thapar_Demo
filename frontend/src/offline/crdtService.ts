/**
 * Frontend G-Counter CRDT Service
 * BIOS PS05 Specification - Conflict-Free Replicated Data Types
 * 
 * Manages local IndexedDB storage and distributed synchronization for non-clinical
 * community activity counters (e.g. outreach visits, health campaigns).
 */

import { GCounter, type GCounterState } from '@syncbridge/shared';
import { db } from './db.js';
import { getDeviceId } from './deviceId.js';

export class CrdtService {
  /**
   * Retrieves the current local G-Counter instance for the given counterId.
   */
  static async getCounter(counterId: string): Promise<GCounter> {
    const deviceId = getDeviceId();
    const record = await db.crdtCounters.get(counterId);
    const counts = record?.counts || {};
    return new GCounter(deviceId, { counts });
  }

  /**
   * Increments the local replica's count and persists atomically to IndexedDB.
   */
  static async increment(counterId: string, amount: number = 1): Promise<GCounter> {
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
  }

  /**
   * Synchronizes the G-Counter with the backend using component-wise max merge.
   */
  static async syncCounter(counterId: string, apiUrl: string = ''): Promise<{ success: boolean; total: number; state: GCounterState }> {
    const deviceId = getDeviceId();
    const local = await this.getCounter(counterId);

    try {
      const response = await fetch(`${apiUrl}/api/v1/counters/${counterId}/merge`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Device-Id': deviceId,
        },
        body: JSON.stringify({ state: local.getState() }),
      });

      if (!response.ok) {
        throw new Error(`Counter sync failed with HTTP ${response.status}`);
      }

      const body = await response.json();
      const remoteState: GCounterState = body.data.state;

      // Merge remote state with local
      local.merge(remoteState);

      // Persist merged state to Dexie
      await db.crdtCounters.put({
        counterId,
        counts: local.getState().counts,
        updatedAt: new Date().toISOString(),
      });

      return {
        success: true,
        total: local.value(),
        state: local.getState(),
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
