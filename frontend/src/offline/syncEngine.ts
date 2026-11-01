import { db, type SyncBridgeDatabase } from './db.js';
import { tickClock } from './hlcClock.js';
import { CrdtService } from './crdtService.js';
import { ORSetService } from './orsetService.js';
import { isSimulatedOffline, subscribeOfflineSimulation } from './connectivity.js';
import type {
  PullChangesResponseData,
  BootstrapResponseData,
  PushOperationResultData,
} from '@syncbridge/shared';
import type { LocalPatient, LocalObservation, SyncEventRecord } from './types.js';
import { telemetryService, calculateUtf8Bytes } from '../features/metrics/telemetry.service.js';

export interface SyncEngineStatus {
  isSyncing: boolean;
  lastSyncedAt: string | null;
  lastError: string | null;
  pendingCount: number;
  conflictCount: number;
  appliedCount: number;
  duplicateCount: number;
  failedCount: number;
}

export type SyncStatusListener = (status: SyncEngineStatus) => void;

/**
 * SyncEngine coordinates bidirectional offline-first replication between
 * the client Dexie IndexedDB and the Express/MongoDB backend.
 */
export class SyncEngine {
  private database: SyncBridgeDatabase;
  private apiBaseUrl: string;
  private clinicId: string;
  private isSyncing: boolean = false;
  private lastSyncedAt: string | null = null;
  private lastError: string | null = null;
  private listeners: Set<SyncStatusListener> = new Set();
  private periodicTimer: ReturnType<typeof setInterval> | null = null;
  private retryBackoffMs: number = 5000;
  private maxBackoffMs: number = 60000;
  private stopSimulationListener?: () => void;
  private onlineHandler?: () => void;
  private focusHandler?: () => void;

  // Session cumulative telemetry counters
  private stats = {
    appliedCount: 0,
    duplicateCount: 0,
    conflictCount: 0,
    failedCount: 0,
    pulledCount: 0,
  };

  constructor(
    database: SyncBridgeDatabase = db,
    apiBaseUrl: string = '',
    clinicId: string = 'demo-clinic'
  ) {
    this.database = database;
    this.apiBaseUrl = apiBaseUrl;
    this.clinicId = clinicId;
  }

  /** Restore server-known records without replacing any locally queued entity. */
  async bootstrapFromRemote(): Promise<{ patients: number; observations: number }> {
    if (this.isSyncing) throw new Error('A sync is already running. Try again when it finishes.');
    if (isSimulatedOffline() || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
      throw new Error('Reconnect before downloading synced records.');
    }
    this.isSyncing = true;
    this.notify();
    try {
      return await this.reconcileRemoteSnapshot();
    } finally {
      this.isSyncing = false;
      this.notify();
    }
  }

  private async reconcileRemoteSnapshot(advanceCursor = false): Promise<{ patients: number; observations: number }> {
      const response = await fetch(`${this.apiBaseUrl}/api/v1/sync/bootstrap?clinicId=${encodeURIComponent(this.clinicId)}`, {
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) throw new Error(`Recovery failed (HTTP ${response.status}). Local records retained.`);
      const body: { data: BootstrapResponseData } = await response.json();
      const { patients, observations, watermarkCursor, conflicts } = body.data;
      if (!Array.isArray(patients) || !Array.isArray(observations) || typeof watermarkCursor !== 'string' ||
          patients.some(patient => patient.clinicId !== this.clinicId) || observations.some(observation => observation.clinicId !== this.clinicId) ||
          (conflicts !== undefined && (!Array.isArray(conflicts) || conflicts.some(conflict => conflict.clinicId !== this.clinicId)))) {
        throw new Error('Invalid recovery snapshot. Local records retained.');
      }
      if (body.data.serverHlc) await tickClock(this.database, body.data.serverHlc);
      let restoredPatients = 0;
      let restoredObservations = 0;
      await this.database.transaction('rw', [this.database.patients, this.database.observations, this.database.pendingOperations, this.database.syncMetadata, this.database.conflicts, this.database.operationLedger], async () => {
        let queue = await this.database.pendingOperations.toArray();
        // A decision made in another browser also acknowledges the conflicted operation here.
        // Otherwise that old outbox entry protects a stale patient forever.
        if (conflicts) {
          for (const operation of queue.filter(operation => operation.status === 'conflict')) {
            const reviews = conflicts.filter(conflict => conflict.operationId === operation.operationId);
            if (reviews.length > 0 && reviews.every(conflict => conflict.status === 'resolved')) {
              await this.database.pendingOperations.delete(operation.operationId);
              await this.database.operationLedger.put({ operationId: operation.operationId, acknowledged: true, createdAt: operation.createdAtClient });
            }
          }
          queue = await this.database.pendingOperations.toArray();
        }
        const protectedEntities = new Set(queue.map(op => op.entityId));
        const patientIds = new Set(patients.map(patient => patient.patientId));
        const observationIds = new Set(observations.map(observation => observation.observationId));
        // Only retire clean replicas absent from this complete clinic snapshot.
        await this.database.patients.filter(patient => patient.clinicId === this.clinicId && patient.syncStatus === 'synced' &&
          !protectedEntities.has(patient.patientId) && !patientIds.has(patient.patientId)).delete();
        await this.database.observations.filter(observation => observation.clinicId === this.clinicId && observation.syncStatus === 'synced' &&
          !protectedEntities.has(observation.observationId) && !observationIds.has(observation.observationId)).delete();
        for (const patient of patients) {
          if (protectedEntities.has(patient.patientId)) continue;
          await this.database.patients.put({ ...patient, syncStatus: 'synced' });
          restoredPatients++;
        }
        for (const observation of observations) {
          if (protectedEntities.has(observation.observationId)) continue;
          await this.database.observations.put({ ...observation, syncStatus: 'synced' });
          restoredObservations++;
        }
        if (conflicts) {
          await this.database.conflicts.bulkPut(conflicts);
          const legacy = await this.database.conflicts.get('cnf-demo-103');
          if (legacy?.clinicId === this.clinicId && !conflicts.some(conflict => conflict.conflictId === legacy.conflictId)) {
            await this.database.conflicts.delete(legacy.conflictId);
          }
        }
        // A skipped dirty record still needs delta replay after its queue is settled.
        // Advancing past it here would lose remote fields not included in local edits.
        if (advanceCursor || queue.length === 0) {
          await this.database.syncMetadata.put({ key: 'watermarkCursor', value: watermarkCursor, updatedAt: new Date().toISOString() });
        }
      });
      return { patients: restoredPatients, observations: restoredObservations };
  }

  /** The two community features share normal manual, periodic and reconnect sync. */
  private async syncCrdtState(): Promise<void> {
    const counters = new Set(['community_outreach_visits', ...await this.database.crdtCounters.toCollection().primaryKeys()]);
    const sets = new Set(['community_campaign_tags', ...await this.database.crdtSets.toCollection().primaryKeys()]);
    for (const id of counters) {
      const result = await CrdtService.syncCounter(id, this.apiBaseUrl, this.database, this.clinicId);
      if (!result.success) throw new Error('Community counter sync failed. Local state retained for retry.');
    }
    for (const id of sets) await ORSetService.sync(id, this.apiBaseUrl, this.database, this.clinicId);
  }

  /**
   * Subscribe to sync state changes.
   */
  subscribe(listener: SyncStatusListener): () => void {
    this.listeners.add(listener);
    this.notify();
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    const status = this.getStatus();
    for (const listener of this.listeners) {
      listener(status);
    }
  }

  getStatus(): SyncEngineStatus {
    return {
      isSyncing: this.isSyncing,
      lastSyncedAt: this.lastSyncedAt,
      lastError: this.lastError,
      pendingCount: 0, // dynamic in queries
      conflictCount: this.stats.conflictCount,
      appliedCount: this.stats.appliedCount,
      duplicateCount: this.stats.duplicateCount,
      failedCount: this.stats.failedCount,
    };
  }

  /**
   * Logs a durable synchronization event to IndexedDB for auditability in Sync Lab.
   */
  async logSyncEvent(
    type: SyncEventRecord['type'],
    message: string,
    operationId?: string,
    entityId?: string,
    details?: Record<string, unknown>
  ): Promise<void> {
    try {
      const event: SyncEventRecord = {
        eventId: `evt_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
        timestamp: new Date().toISOString(),
        type,
        message,
        operationId,
        entityId,
        details,
      };
      await this.database.syncEvents.add(event);
    } catch (e) {
      console.warn('Failed to log sync event to IndexedDB:', e);
    }
  }

  /**
   * Executes a complete synchronization run: Push pending outbox mutations first,
   * then pull remote delta changes from the server change-log.
   */
  async triggerSync(): Promise<{ success: boolean; pushed: number; pulled: number; error?: string }> {
    if (isSimulatedOffline()) {
      return { success: false, pushed: 0, pulled: 0, error: 'App is in simulated offline mode' };
    }

    if (this.isSyncing) {
      console.log('🔄 Sync is already in progress, skipping duplicate execution.');
      return { success: false, pushed: 0, pulled: 0, error: 'SYNC_ALREADY_IN_PROGRESS' };
    }

    this.isSyncing = true;
    this.lastError = null;
    this.notify();
    const syncStartTime = performance.now();
    await this.logSyncEvent('sync_started', 'Bi-directional synchronization session initiated.');
    await telemetryService.recordEvent({
      eventId: `tel_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      deviceId: this.clinicId,
      eventType: 'SYNC_STARTED',
      status: 'in_progress',
    });

    let pushedCount = 0;
    let pulledCount = 0;

    try {
      // ----------------------------------------------------
      // STEP 1: PUSH PHASE (Send local pending operations)
      // ----------------------------------------------------
      pushedCount = await this.pushPendingOperations();

      // Reconcile on every cycle, including decisions and records that have no new delta.
      // A startup-only snapshot leaves long-running normal/incognito sessions divergent.
      const restored = await this.reconcileRemoteSnapshot(true);
      pulledCount += restored.patients + restored.observations;

      // ----------------------------------------------------
      // STEP 2: PULL PHASE (Download delta changes)
      // ----------------------------------------------------
      pulledCount += await this.pullRemoteChanges();
      await this.syncCrdtState();

      this.lastSyncedAt = new Date().toISOString();
      await this.database.syncMetadata.put({
        key: 'lastSyncedAt',
        value: this.lastSyncedAt,
        updatedAt: this.lastSyncedAt,
      });

      this.retryBackoffMs = 5000; // Reset backoff on success
      const syncDurationMs = Math.round((performance.now() - syncStartTime) * 10) / 10;
      await this.logSyncEvent(
        'sync_completed',
        `Synchronization cycle completed successfully (Pushed: ${pushedCount}, Pulled: ${pulledCount}).`
      );
      await telemetryService.recordEvent({
        eventId: `tel_sync_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        deviceId: this.clinicId,
        eventType: 'SYNC_COMPLETED',
        durationMs: syncDurationMs,
        status: 'success',
        details: { pushed: pushedCount, pulled: pulledCount },
      });

      return { success: true, pushed: pushedCount, pulled: pulledCount };
    } catch (err: any) {
      const errorMessage = err?.message || String(err);
      this.lastError = errorMessage;
      const syncDurationMs = Math.round((performance.now() - syncStartTime) * 10) / 10;
      console.error('❌ Synchronization cycle encountered an error:', errorMessage);
      await this.logSyncEvent('sync_error', `Sync failed: ${errorMessage}`);
      await telemetryService.recordEvent({
        eventId: `tel_sync_err_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        deviceId: this.clinicId,
        eventType: 'SYNC_COMPLETED',
        durationMs: syncDurationMs,
        status: 'failure',
        errorCode: errorMessage,
      });

      // Exponential backoff for periodic retry
      this.retryBackoffMs = Math.min(this.retryBackoffMs * 2, this.maxBackoffMs);
      return { success: false, pushed: pushedCount, pulled: pulledCount, error: errorMessage };
    } finally {
      this.isSyncing = false;
      this.notify();
    }
  }

  /**
   * Pushes pending operations to the Express API.
   * Never deletes pending operations before explicit server acknowledgment.
   */
  private async pushPendingOperations(): Promise<number> {
    // Read oldest pending or sending operations from outbox
    const operations = await this.database.pendingOperations
      .filter((op) => op.status === 'pending' || op.status === 'sending')
      .sortBy('createdAtClient');

    let appliedCount = 0;

    for (const operation of operations) {
      // Mark as sending locally
      await this.database.pendingOperations.update(operation.operationId, { status: 'sending' });
      const pushReqPayload = { operation };
      const pushReqBytes = calculateUtf8Bytes(pushReqPayload);
      const pushStartTime = performance.now();

      try {
        const response = await fetch(`${this.apiBaseUrl}/api/v1/sync/push`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Device-Id': operation.deviceId,
          },
          body: JSON.stringify(pushReqPayload),
        });

        const rawResponseText = await response.text();
        const pushResBytes = calculateUtf8Bytes(rawResponseText);
        const pushDurationMs = Math.round((performance.now() - pushStartTime) * 10) / 10;
        let responseJson: any = null;
        try {
          responseJson = JSON.parse(rawResponseText);
        } catch {
          responseJson = null;
        }

        // 409 IDEMPOTENCY_KEY_REUSED or validation error
        if (response.status === 409 || response.status === 400 || response.status === 404) {
          const errBody = responseJson || {};
          await this.database.pendingOperations.update(operation.operationId, {
            status: 'rejected',
            lastError: errBody.error?.message || 'Server rejected operation',
          });
          this.stats.failedCount++;
          await this.logSyncEvent(
            'push_failed',
            `Operation rejected by server: ${errBody.error?.message}`,
            operation.operationId,
            operation.entityId
          );
          await telemetryService.recordEvent({
            eventId: `tel_rej_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
            deviceId: operation.deviceId,
            operationId: operation.operationId,
            eventType: 'PUSH_FAILED',
            durationMs: pushDurationMs,
            requestJsonUtf8Bytes: pushReqBytes,
            responseJsonUtf8Bytes: pushResBytes,
            status: 'failure',
            errorCode: errBody.error?.code || `HTTP_${response.status}`,
          });
          continue;
        }

        if (!response.ok) {
          throw new Error(`Server returned HTTP ${response.status} on sync push`);
        }

        const body: { success: boolean; data: PushOperationResultData } = responseJson;
        const result = body.data;
        if (result.serverHlc) await tickClock(this.database, result.serverHlc);

        // CASE 1: APPLIED or DUPLICATE -> Acknowledged!
        if (result.status === 'applied' || result.status === 'duplicate') {
          await this.database.transaction(
            'rw',
            [this.database.patients, this.database.observations, this.database.pendingOperations, this.database.operationLedger],
            async () => {
              // Safe deletion from outbox now that server has acknowledged it
              await this.database.pendingOperations.delete(operation.operationId);
              await this.database.operationLedger.put({ operationId: operation.operationId, acknowledged: true, createdAt: operation.createdAtClient });

              if (operation.entityType === 'patient') {
                const patient = await this.database.patients.get(operation.entityId);
                if (patient) {
                  const updated: LocalPatient = {
                    ...patient,
                    syncStatus: 'synced',
                    revision: result.serverRevision ?? patient.revision,
                  };
                  if (result.record && 'fieldRevisions' in result.record) {
                    updated.fieldRevisions = (result.record as any).fieldRevisions;
                  }
                  await this.database.patients.put(updated);
                }
              } else if (operation.entityType === 'observation') {
                const obs = await this.database.observations.get(operation.entityId);
                if (obs) {
                  await this.database.observations.put({
                    ...obs,
                    syncStatus: 'synced',
                  });
                }
              }
            }
          );

          if (result.status === 'applied') {
            this.stats.appliedCount++;
            appliedCount++;
            await this.logSyncEvent(
              'push_applied',
              `Mutation applied on server (revision ${result.serverRevision || 1})`,
              operation.operationId,
              operation.entityId
            );
            await telemetryService.recordEvent({
              eventId: `tel_ack_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
              deviceId: operation.deviceId,
              operationId: operation.operationId,
              eventType: 'PUSH_ACKNOWLEDGED',
              durationMs: pushDurationMs,
              requestJsonUtf8Bytes: pushReqBytes,
              responseJsonUtf8Bytes: pushResBytes,
              status: 'success',
            });
          } else {
            this.stats.duplicateCount++;
            await this.logSyncEvent(
              'push_duplicate',
              `Idempotent duplicate acknowledged by server`,
              operation.operationId,
              operation.entityId
            );
            await telemetryService.recordEvent({
              eventId: `tel_dup_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
              deviceId: operation.deviceId,
              operationId: operation.operationId,
              eventType: 'OPERATION_DUPLICATE',
              durationMs: pushDurationMs,
              requestJsonUtf8Bytes: pushReqBytes,
              responseJsonUtf8Bytes: pushResBytes,
              status: 'duplicate',
            });
          }
        } else if (result.status === 'conflict' && result.conflict) {
          // CASE 2: CONFLICT DETECTED -> Store conflict for reviewer
          this.stats.conflictCount++;
          await this.database.transaction(
            'rw',
            [this.database.conflicts, this.database.pendingOperations, this.database.patients],
            async () => {
              await this.database.conflicts.put({
                ...result.conflict!,
                localReviewNotes: `Server detected collision on ${result.conflict!.conflictingField}`,
              });

              await this.database.pendingOperations.update(operation.operationId, {
                status: 'conflict',
                lastError: `Conflicting field: ${result.conflict!.conflictingField}`,
              });

              const patient = await this.database.patients.get(operation.entityId);
              if (patient) {
                await this.database.patients.update(operation.entityId, {
                  syncStatus: 'conflict',
                });
              }
            }
          );

          await this.logSyncEvent(
            'push_conflict',
            `Conflict surfaced on ${result.conflict.conflictingField}. Server value: "${result.conflict.serverValue}", Proposed: "${result.conflict.proposedValue}"`,
            operation.operationId,
            operation.entityId
          );
          await telemetryService.recordEvent({
            eventId: `tel_cnf_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
            deviceId: operation.deviceId,
            operationId: operation.operationId,
            eventType: 'CONFLICT_DETECTED',
            durationMs: pushDurationMs,
            requestJsonUtf8Bytes: pushReqBytes,
            responseJsonUtf8Bytes: pushResBytes,
            status: 'conflict',
            details: { conflictingField: result.conflict.conflictingField },
          });
        }
      } catch (networkErr: any) {
        // Network failure / timeout: Restore to pending for safe retry with SAME operationId
        const pushDurationMs = Math.round((performance.now() - pushStartTime) * 10) / 10;
        await this.database.pendingOperations.update(operation.operationId, {
          status: 'pending',
          attemptCount: (operation.attemptCount || 0) + 1,
          lastError: networkErr.message || 'Network request failed',
        });
        await telemetryService.recordEvent({
          eventId: `tel_retry_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          deviceId: operation.deviceId,
          operationId: operation.operationId,
          eventType: 'RETRY_ATTEMPTED',
          durationMs: pushDurationMs,
          requestJsonUtf8Bytes: pushReqBytes,
          status: 'failure',
          errorCode: networkErr.message,
          retryCount: (operation.attemptCount || 0) + 1,
        });
        throw networkErr; // Re-throw to stop push loop and schedule backoff
      }
    }

    return appliedCount;
  }

  /**
   * Pulls remote changes from Express API using the cursor sequence.
   * Protects unsynchronized local edits from being overwritten.
   */
  private async pullRemoteChanges(): Promise<number> {
    const cursorRecord = await this.database.syncMetadata.get('watermarkCursor');
    const currentCursor = cursorRecord ? String(cursorRecord.value) : '0';

    const pullStartTime = performance.now();
    const pullUrl = `${this.apiBaseUrl}/api/v1/sync/pull?cursor=${encodeURIComponent(currentCursor)}&clinicId=${encodeURIComponent(this.clinicId)}&limit=50`;
    const pullReqBytes = calculateUtf8Bytes(pullUrl);

    let rawResponseText = '';
    let response: Response;
    try {
      response = await fetch(pullUrl);
      rawResponseText = await response.text();
    } catch (fetchErr: any) {
      const pullDurationMs = Math.round((performance.now() - pullStartTime) * 10) / 10;
      await telemetryService.recordEvent({
        eventId: `tel_pull_err_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        deviceId: this.clinicId,
        eventType: 'PULL_FAILED',
        durationMs: pullDurationMs,
        requestJsonUtf8Bytes: pullReqBytes,
        status: 'failure',
        errorCode: fetchErr.message,
      });
      throw fetchErr;
    }

    const pullResBytes = calculateUtf8Bytes(rawResponseText);
    const pullDurationMs = Math.round((performance.now() - pullStartTime) * 10) / 10;

    if (!response.ok) {
      await telemetryService.recordEvent({
        eventId: `tel_pull_fail_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        deviceId: this.clinicId,
        eventType: 'PULL_FAILED',
        durationMs: pullDurationMs,
        requestJsonUtf8Bytes: pullReqBytes,
        responseJsonUtf8Bytes: pullResBytes,
        status: 'failure',
        errorCode: `HTTP_${response.status}`,
      });
      throw new Error(`Failed to pull remote changes: HTTP ${response.status}`);
    }

    const body: { success: boolean; data: PullChangesResponseData } = JSON.parse(rawResponseText);
    const { changes, nextCursor, hasMore } = body.data;
    if (body.data.serverHlc) await tickClock(this.database, body.data.serverHlc);

    await telemetryService.recordEvent({
      eventId: `tel_pull_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      deviceId: this.clinicId,
      eventType: 'PULL_COMPLETED',
      durationMs: pullDurationMs,
      requestJsonUtf8Bytes: pullReqBytes,
      responseJsonUtf8Bytes: pullResBytes,
      status: 'success',
      details: { changeCount: changes ? changes.length : 0, nextCursor },
    });

    if (!changes || changes.length === 0) {
      return 0;
    }

    // Apply remote changes atomically
    await this.database.transaction(
      'rw',
      [this.database.patients, this.database.observations, this.database.pendingOperations, this.database.syncMetadata],
      async () => {
        for (const change of changes) {
          if (change.entityType === 'patient') {
            const remotePatient = change.record as any;

            // Check if there are active unsynchronized local edits for this patient!
            const pendingOps = await this.database.pendingOperations
              .where('entityId')
              .equals(change.entityId)
              .toArray();

            const hasActiveLocalEdits = pendingOps.some(
              (op) => op.status === 'pending' || op.status === 'sending'
            );

            if (hasActiveLocalEdits) {
              // Task 6 & Test 7: Do not overwrite unsynchronized local edits!
              // Keep the user's optimistic local edits, but advance the server base revision metadata.
              const localPatient = await this.database.patients.get(change.entityId);
              if (localPatient) {
                await this.database.patients.update(change.entityId, {
                  revision: change.revision,
                  fieldRevisions: remotePatient.fieldRevisions || localPatient.fieldRevisions,
                });
              }
            } else {
              // No pending local edits: Safe to apply authoritative remote snapshot
              const localRecord: LocalPatient = {
                ...remotePatient,
                syncStatus: 'synced',
              };
              await this.database.patients.put(localRecord);
            }
          } else if (change.entityType === 'observation') {
            const remoteObs = change.record as any;
            const localObs: LocalObservation = {
              ...remoteObs,
              syncStatus: 'synced',
            };
            await this.database.observations.put(localObs);
          }
        }

        // Commit updated cursor in same local transaction
        await this.database.syncMetadata.put({
          key: 'watermarkCursor',
          value: nextCursor,
          updatedAt: new Date().toISOString(),
        });
      }
    );

    this.stats.pulledCount += changes.length;
    await this.logSyncEvent(
      'pull_applied',
      `Applied ${changes.length} remote change-log delta updates (New cursor: ${nextCursor})`
    );

    // If more changes available, pull next batch recursively
    if (hasMore) {
      return changes.length + (await this.pullRemoteChanges());
    }

    return changes.length;
  }

  /**
   * Starts periodic sync polling when application is open.
   */
  startPeriodicSync(intervalMs: number = 30000): void {
    if (this.periodicTimer) return;
    const schedule = (delay: number) => {
      if (this.periodicTimer) clearTimeout(this.periodicTimer);
      this.periodicTimer = setTimeout(async () => {
        if (isSimulatedOffline() || (typeof navigator !== 'undefined' && navigator.onLine === false) || this.isSyncing) {
          schedule(intervalMs);
          return;
        }
        const result = await this.triggerSync();
        if (this.periodicTimer) schedule(result.success ? intervalMs : this.retryBackoffMs);
      }, delay);
    };
    schedule(intervalMs);
    this.stopSimulationListener = subscribeOfflineSimulation(offline => { if (!offline) schedule(0); });
    if (typeof window !== 'undefined') {
      this.onlineHandler = () => { if (!isSimulatedOffline()) schedule(0); };
      window.addEventListener('online', this.onlineHandler);
      this.focusHandler = () => {
        if (!isSimulatedOffline() && !this.isSyncing) schedule(0);
      };
      window.addEventListener('focus', this.focusHandler);
    }
  }

  stopPeriodicSync(): void {
    if (this.periodicTimer) clearTimeout(this.periodicTimer);
    this.periodicTimer = null;
    this.stopSimulationListener?.();
    this.stopSimulationListener = undefined;
    if (this.onlineHandler && typeof window !== 'undefined') window.removeEventListener('online', this.onlineHandler);
    this.onlineHandler = undefined;
    if (this.focusHandler && typeof window !== 'undefined') window.removeEventListener('focus', this.focusHandler);
    this.focusHandler = undefined;
  }

}

// Export singleton instance
export const syncEngine = new SyncEngine();
