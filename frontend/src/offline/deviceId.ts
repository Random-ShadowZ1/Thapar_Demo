/**
 * Persistent Device Identity Management
 * 
 * Guarantees:
 * 1. A unique deviceId is generated ONCE on initial setup.
 * 2. Persisted durably in IndexedDB (`syncMetadata`) and synchronized with `localStorage`.
 * 3. Survives browser restarts and page refreshes.
 * 4. Separate Chrome profiles receive isolated identities naturally through profile-partitioned storage.
 * 5. Reusable across all local operations and sync outbox entries.
 */

import { db } from './db.js';

const STORAGE_KEY = 'syncbridge_device_id';
let cachedDeviceId: string | null = null;

function generateStableId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `device-${crypto.randomUUID()}`;
  }
  // Fallback if crypto.randomUUID is unavailable
  return `device-${Date.now().toString(36)}-${Math.random().toString(36).substring(2, 9)}`;
}

/**
 * Synchronously retrieves the device ID, ensuring it is immediately available for renders.
 * Populates from localStorage if not yet cached in memory.
 */
export function getDeviceId(): string {
  if (cachedDeviceId) {
    return cachedDeviceId;
  }

  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored && stored.trim().length > 0) {
        cachedDeviceId = stored.trim();
        return cachedDeviceId;
      }
    }
  } catch {
    // LocalStorage might be restricted (e.g. strict privacy mode)
  }

  // Generate once and store
  const newId = generateStableId();
  cachedDeviceId = newId;

  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      localStorage.setItem(STORAGE_KEY, newId);
    }
  } catch {
    // Ignore storage write errors
  }

  // Asynchronously record into Dexie syncMetadata store
  db.syncMetadata
    .put({
      key: 'deviceId',
      value: newId,
      updatedAt: new Date().toISOString(),
    })
    .catch((err) => console.warn('Could not persist deviceId to Dexie syncMetadata:', err));

  return newId;
}

/**
 * Initializes and reconciles deviceId between Dexie IndexedDB and localStorage.
 */
export async function initializeDeviceId(): Promise<string> {
  try {
    // First check Dexie metadata
    const record = await db.syncMetadata.get('deviceId');
    if (record && typeof record.value === 'string' && record.value.trim().length > 0) {
      cachedDeviceId = record.value.trim();
      try {
        if (typeof window !== 'undefined' && window.localStorage) {
          localStorage.setItem(STORAGE_KEY, cachedDeviceId);
        }
      } catch {
        // Ignore localStorage error
      }
      return cachedDeviceId;
    }
  } catch (err) {
    console.warn('Could not read deviceId from Dexie metadata:', err);
  }

  // Fallback to synchronous getter (which checks localStorage or generates new)
  const id = getDeviceId();

  try {
    await db.syncMetadata.put({
      key: 'deviceId',
      value: id,
      updatedAt: new Date().toISOString(),
    });
  } catch (err) {
    console.warn('Could not store deviceId into Dexie metadata:', err);
  }

  return id;
}

