/**
 * Accurate Connectivity & Backend Reachability Service
 * 
 * Supports:
 * 1. Native browser offline (DevTools or disconnected WiFi)
 * 2. Active backend probe via AbortController
 * 3. In-App Demo Simulation Toggle ("Go Offline" / "Go Online")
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
  isSimulatedOffline: boolean;
}

let simulatedOffline = typeof window !== 'undefined'
  ? window.sessionStorage.getItem('syncbridge_simulate_offline') === 'true'
  : false;

const listeners = new Set<(isOffline: boolean) => void>();

export function subscribeOfflineSimulation(listener: (offline: boolean) => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function isSimulatedOffline(): boolean {
  return simulatedOffline;
}

export function setSimulatedOffline(value: boolean): void {
  simulatedOffline = value;
  if (typeof window !== 'undefined') {
    window.sessionStorage.setItem('syncbridge_simulate_offline', String(value));
  }
  for (const listener of listeners) {
    listener(value);
  }
}

/**
 * Actively probes the backend readiness / health endpoint with a strict timeout.
 */
export async function checkBackendReachability(timeoutMs = 2500): Promise<ReachabilityResult> {
  const now = new Date().toISOString();

  // 1. Check in-app simulation toggle
  if (simulatedOffline) {
    return {
      status: 'browser_offline',
      reachable: false,
      error: 'Simulated offline mode enabled by user',
      timestamp: now,
      isSimulatedOffline: true,
    };
  }

  // 2. Check browser-level network status
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return {
      status: 'browser_offline',
      reachable: false,
      error: 'Browser network interface reports offline',
      timestamp: now,
      isSimulatedOffline: false,
    };
  }

  // 3. Active HTTP probe with timeout
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch('/health', {
      method: 'GET',
      signal: controller.signal,
      headers: { 'Cache-Control': 'no-cache' },
    });
    clearTimeout(timer);

    return {
      status: response.ok ? 'backend_reachable' : 'backend_unreachable',
      reachable: response.ok,
      statusCode: response.status,
      timestamp: now,
      isSimulatedOffline: false,
    };
  } catch (err: unknown) {
    clearTimeout(timer);
    const message = err instanceof Error ? err.message : String(err);
    return {
      status: 'backend_unreachable',
      reachable: false,
      error: message,
      timestamp: now,
      isSimulatedOffline: false,
    };
  }
}

/**
 * Reactive React hook monitoring browser, backend reachability, and simulation mode.
 */
export function useConnectivity(pollIntervalMs = 15000) {
  const [result, setResult] = useState<ReachabilityResult>({
    status: simulatedOffline || (typeof navigator !== 'undefined' && !navigator.onLine)
      ? 'browser_offline'
      : 'backend_unreachable',
    reachable: false,
    timestamp: new Date().toISOString(),
    isSimulatedOffline: simulatedOffline,
  });
  const [isChecking, setIsChecking] = useState<boolean>(false);

  const checkNow = useCallback(async () => {
    setIsChecking(true);
    const res = await checkBackendReachability();
    setResult(res);
    setIsChecking(false);
  }, []);

  const toggleSimulatedOffline = useCallback(() => {
    const nextState = !simulatedOffline;
    setSimulatedOffline(nextState);
    checkNow();
  }, [checkNow]);

  useEffect(() => {
    checkNow();

    const handleSimulationChange = () => checkNow();
    listeners.add(handleSimulationChange);

    const handleOnline = () => checkNow();
    const handleOffline = () => {
      setResult({
        status: 'browser_offline',
        reachable: false,
        timestamp: new Date().toISOString(),
        isSimulatedOffline: simulatedOffline,
      });
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    const interval = setInterval(checkNow, pollIntervalMs);

    return () => {
      listeners.delete(handleSimulationChange);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      clearInterval(interval);
    };
  }, [checkNow, pollIntervalMs]);

  return {
    ...result,
    isChecking,
    checkNow,
    toggleSimulatedOffline,
  };
}
