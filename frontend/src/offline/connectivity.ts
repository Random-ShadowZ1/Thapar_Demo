/**
 * Accurate Connectivity & Backend Reachability Service
 * 
 * BIOS PS05 Phase 2 Specification:
 * - Does not rely exclusively on navigator.onLine.
 * - Actively probes backend with lightweight AbortController timeout.
 * - Accurately distinguishes:
 *     1. Browser appears offline (no network interface)
 *     2. Backend unreachable (network active, but API server down)
 *     3. Backend reachable (API responded)
 * - Highlights that Synchronization protocol is not yet active (no fake sync).
 */

import { useState, useEffect, useCallback } from 'react';

export type ConnectivityStatus =
  | 'browser_offline'
  | 'backend_unreachable'
  | 'backend_reachable';

export interface ReachabilityResult {
  status: ConnectivityStatus;
  reachable: boolean;
  statusCode?: number;
  error?: string;
  timestamp: string;
}

/**
 * Actively probes the backend readiness / health endpoint with a strict timeout.
 */
export async function checkBackendReachability(timeoutMs = 2500): Promise<ReachabilityResult> {
  const now = new Date().toISOString();

  // 1. Check browser-level network status first
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return {
      status: 'browser_offline',
      reachable: false,
      error: 'Browser network interface reports offline',
      timestamp: now,
    };
  }

  // 2. Active HTTP probe with timeout
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch('/health', {
      method: 'GET',
      signal: controller.signal,
      headers: { 'Cache-Control': 'no-cache' },
    });
    clearTimeout(timer);

    // If backend answered (even if non-200), the network reachability to server is proven
    return {
      status: 'backend_reachable',
      reachable: true,
      statusCode: response.status,
      timestamp: now,
    };
  } catch (err: unknown) {
    clearTimeout(timer);
    const message = err instanceof Error ? err.message : String(err);
    return {
      status: 'backend_unreachable',
      reachable: false,
      error: message,
      timestamp: now,
    };
  }
}

/**
 * Reactive React hook monitoring browser and backend reachability.
 */
export function useConnectivity(pollIntervalMs = 15000) {
  const [result, setResult] = useState<ReachabilityResult>({
    status: typeof navigator !== 'undefined' && !navigator.onLine ? 'browser_offline' : 'backend_unreachable',
    reachable: false,
    timestamp: new Date().toISOString(),
  });
  const [isChecking, setIsChecking] = useState<boolean>(false);

  const checkNow = useCallback(async () => {
    setIsChecking(true);
    const res = await checkBackendReachability();
    setResult(res);
    setIsChecking(false);
  }, []);

  useEffect(() => {
    // Initial check
    checkNow();

    const handleOnline = () => checkNow();
    const handleOffline = () => {
      setResult({
        status: 'browser_offline',
        reachable: false,
        timestamp: new Date().toISOString(),
      });
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    // Periodic reachability heartbeat
    const interval = setInterval(checkNow, pollIntervalMs);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      clearInterval(interval);
    };
  }, [checkNow, pollIntervalMs]);

  return {
    ...result,
    isChecking,
    checkNow,
    syncEngineStatus: 'Synchronization not yet implemented (Phase 2 Local Mode)',
  };
}

