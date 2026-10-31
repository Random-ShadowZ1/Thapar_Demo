# SyncBridge — Phase 2 Engineering Progress Report

> **Project:** Offline-First Sync for Last-Mile Health and Education (BIOS Hackathon PS05)  
> **Phase:** 2 (Genuine Offline-First Local Data Management)  
> **Updated:** 31 October 2026  
> **Design Baseline:** `BIOS_PS05_MASTER_BLUEPRINT.md`  
> **API Contracts:** `docs/API_CONTRACT.md`

---

## 1. Status Matrix Overview

| Component | Status | Implementation Details / Scope |
|---|---|---|
| **Repository Structure** | ✅ **COMPLETE** | Modular monorepo with `backend/`, `frontend/`, `shared/`, `docs/`, workspaces, strict `.gitignore`. |
| **Shared Contracts** | ✅ **COMPLETE** | Canonical TypeScript interfaces for `Patient`, `Observation`, `SyncOperation`, `SyncStatus`, `Conflict`, `APIResponse` in `@syncbridge/shared`. |
| **Backend Express Server** | ✅ **COMPLETE** | Express, Helmet, CORS allowlist, Zod environment validation, central error handling, API v1 routing. |
| **Liveness Probe (`/health`)**| ✅ **COMPLETE** | Returns process uptime, environment, and 200 OK without database dependency. |
| **Readiness Probe (`/ready`)**| ✅ **COMPLETE** | Queries Mongoose connection state; reports `connected` (200) or `unconfigured`/`disconnected` (503). Never mocks MongoDB with in-memory replacement. Connected to live MongoDB Atlas cluster (`syncbridge`). |
| **Domain Models & Seed** | ✅ **COMPLETE** | Mongoose schemas for `Patient` and `Observation` with stable UUID identifiers, compound unique indexes `(clinicId, patientId)`, `revision`, `fieldRevisions`, and `deletedAt` tombstones. Idempotent seed script (`npm run seed:demo`) with 12 fictional patients and 7 observations. |
| **Dexie.js IndexedDB Integration** | ✅ **COMPLETE** | Client IndexedDB (`syncbridge_offline_db`) managed via Dexie.js v4 with typed tables: `patients`, `observations`, `pendingOperations`, `conflicts`, and `syncMetadata`. Reactive UI updates via `dexie-react-hooks` (`useLiveQuery`). |
| **Persistent Device Identity** | ✅ **COMPLETE** | Stable device ID generated once upon initial setup (`dev_<uuid>`), persisted synchronously to `localStorage` and asynchronously to IndexedDB `syncMetadata`. Survives page reloads and browser restarts; isolated across browser profiles. |
| **Local Data Repository** | ✅ **COMPLETE** | Clean repository abstraction (`repository.ts`) exposing `getAllPatients`, `getPatientById`, `createPatient`, `updatePatient`, `deletePatient`, `getPatientObservations`, `addObservation`, `getPendingOperations`, and `getLastLocalModification`. React components never touch Dexie tables directly. |
| **Atomic Local Transactions** | ✅ **COMPLETE** | Every patient mutation executes within a Dexie atomic transaction (`db.transaction('rw', ...)`). The local entity update and the outbox `SyncOperation` write commit together or roll back on failure. |
| **Persistent Operation Queue** | ✅ **COMPLETE** | Every mutation creates a durable `SyncOperation` in the `pendingOperations` table. The `operationId` is generated once at user action time and remains immutable across retries. |
| **Soft Delete / Tombstones** | ✅ **COMPLETE** | Local deletion sets `deletedAt` timestamp and marks `SyncOperation` with kind `PATIENT_DELETE`. Active list views filter out tombstones while preserving synchronization capability. |
| **Accurate Connectivity Probe** | ✅ **COMPLETE** | 3-state network connectivity monitor (`browser_offline`, `backend_unreachable`, `backend_reachable`) using timeout-guarded `fetch` to backend `/health`. Does not assume online merely from `navigator.onLine`. |
| **React UI Integration** | ✅ **COMPLETE** | Real IndexedDB-driven CRUD across Patients, Observations, Sync Lab, Dashboard, and Settings pages. Live queries immediately react to local transactions without waiting for network responses. |
| **Replication Protocol** | ⏳ **PENDING (Phase 3)** | Server push processing (`POST /api/v1/sync/push`), idempotency receipts, and pull change-log delta stream (`GET /api/v1/sync/pull`). |
| **Conflict Resolution Engine**| ⏳ **PENDING (Phase 3)** | Server-side field revision comparisons and conflict resolution commit API (`/conflicts/:id/resolve`). |
| **CRDTs / HLC** | ⏳ **PENDING (Phase 3/Stretch)** | Grow-only counter (G-counter) for non-clinical form submissions; Hybrid Logical Clock timestamps. |

---

## 2. Dexie.js & IndexedDB Architecture

### Database Connection (`frontend/src/offline/db.ts`)
* **Database Name:** `syncbridge_offline_db`
* **Version:** 1
* **Engine:** Dexie.js (v4.0.11), wrapping native browser IndexedDB.
* **Schema Definition:**
  ```typescript
  export class SyncBridgeDatabase extends Dexie {
    patients!: Table<LocalPatient, string>;
    observations!: Table<LocalObservation, string>;
    pendingOperations!: Table<SyncOperation, string>;
    conflicts!: Table<Conflict, string>;
    syncMetadata!: Table<SyncMetadata, string>;

    constructor() {
      super('syncbridge_offline_db');
      this.version(1).stores({
        patients: 'patientId, clinicId, referenceCode, fullName, status, syncStatus, createdAt, updatedAt, deletedAt',
        observations: 'observationId, patientId, clinicId, observationType, observedAt',
        pendingOperations: 'operationId, clinicId, entityType, entityId, status, createdAt',
        conflicts: 'conflictId, patientId, status, detectedAt',
        syncMetadata: 'key',
      });
    }
  }
  ```
* **Reactive Queries:** React components subscribe to IndexedDB tables using `useLiveQuery` from `dexie-react-hooks`. Any transactional write to `patients`, `observations`, or `pendingOperations` immediately re-renders connected components without requiring manual event dispatching, global state refreshes, or HTTP polling.

---

## 3. Offline CRUD Implementation Files

| File | Purpose |
|---|---|
| `frontend/src/offline/db.ts` | Dexie database class definition, schema indexing, and database singleton export (`db`). |
| `frontend/src/offline/deviceId.ts` | Persistent device identity management (`getOrCreateDeviceId`, `initializeDeviceId`). Uses dual persistence (`localStorage` + `syncMetadata`) with profile isolation. |
| `frontend/src/offline/repository.ts` | High-level data access service providing all CRUD methods and atomic Dexie transactions. Encapsulates business rules, tombstone filtering, and outbox creation. |
| `frontend/src/offline/connectivity.ts` | Connectivity monitor and React hook (`useConnectivity`) distinguishing `browser_offline`, `backend_unreachable`, and `backend_reachable` with 2500ms abort timeouts. |
| `frontend/src/offline/fixtures.ts` | Initial development fixture seeder for client IndexedDB. Preserves existing device identity and avoids overwriting user-generated operations. |
| `frontend/src/pages/PatientsPage.tsx` | UI for patient management: live list, search, status filter, Add Patient modal, Edit Patient modal, View Details dialog, and Soft Delete with confirmation. |
| `frontend/src/pages/ObservationsPage.tsx` | UI for clinical observations: live list, Add Observation modal with patient selector, and live Dexie observation feeds. |
| `frontend/src/pages/SyncLabPage.tsx` | Diagnostics and telemetry hub: live pending operations count, last local edit timestamp, local DB availability, backend reachability badge, persistent Device ID, and live Pending Operations outbox table. |
| `frontend/src/pages/DashboardPage.tsx` | Operational overview: live patient count, outbox queue count, and last modification time driven by reactive IndexedDB queries. |
| `frontend/src/pages/SettingsPage.tsx` | Diagnostic configuration: persistent Device ID display, local storage quota breakdown, and backend connectivity diagnostics. |

---

## 4. Operation Queue & Atomic Local Transactions

### Atomic Guarantee
In an offline-first architecture, local record state and the synchronization outbox must never diverge. If a user edits a patient, the local record cannot be updated without a corresponding pending operation, nor can an operation be enqueued if the local write fails.

SyncBridge achieves this using Dexie's two-table atomic transactions:
```typescript
await db.transaction('rw', [db.patients, db.pendingOperations], async () => {
  // 1. Durably update or insert local patient
  await db.patients.put(updatedPatient);

  // 2. Durably append mutation to outbox
  await db.pendingOperations.add(operation);
});
```
If an exception occurs at any point inside the transaction callback, Dexie automatically aborts the entire transaction, leaving IndexedDB in its previous consistent state.

### Operation Kinds Supported
1. `PATIENT_CREATE`: Enqueued when creating a new patient record locally. `baseRevision: 0`.
2. `PATIENT_UPDATE`: Enqueued when modifying patient fields (e.g. phone, address, notes, allergies). Preserves the patient's existing `revision` as `baseRevision`.
3. `PATIENT_DELETE`: Enqueued when deleting a patient. The local record is soft-deleted (`deletedAt` set to ISO timestamp) and excluded from active views while preserving historical auditability.
4. `OBSERVATION_ADD`: Enqueued when a clinical observation (vital signs, lab results) is recorded for a patient.

---

## 5. Why Operation Identifiers Remain Stable

* **Generation at Action Time:** Every `operationId` is generated exactly once using cryptographic UUIDv4 (`op_<uuid>`) at the moment the user confirms the action in the UI.
* **Outbox Persistence:** The `SyncOperation` object is immediately committed to the `pendingOperations` IndexedDB table inside the atomic transaction.
* **Network Independence:** Network retries, background workers, and future replication loops will read the exact `SyncOperation` record stored in IndexedDB.
* **No Regeneration on Retry:** The application strictly forbids generating new operation IDs during sync attempts. The invariant guarantees that the backend idempotency receipt mechanism `(clinicId, operationId)` will recognize duplicate transmissions and prevent duplicate application of changes.

---

## 6. Persistent Device Identity

* **Identifier Format:** `dev_<uuid>` (e.g. `dev_550e8400-e29b-41d4-a716-446655440000`).
* **Generation Strategy:**
  1. Checks synchronous `localStorage.getItem('syncbridge_device_id')`.
  2. If missing, checks asynchronous IndexedDB `syncMetadata` for key `'deviceId'`.
  3. If missing from both, generates a new stable UUID, writes it immediately to `localStorage`, and asynchronously stores it in `syncMetadata`.
* **Profile Isolation:** Modern browsers isolate both `localStorage` and `IndexedDB` per browser profile / user data directory. Different Chrome profiles automatically obtain distinct persistent identities.
* **Reload & Restart Survival:** Verified via headless Google Chrome with Chrome DevTools Protocol (`Page.reload`). The device ID remained identical before and after multiple browser reloads.

---

## 7. Connectivity & Reachability Handling

Rather than relying purely on `navigator.onLine` (which only checks whether the local network interface is up, ignoring dead routers, captive portals, and offline servers), SyncBridge implements a proactive 3-state reachability probe:

1. **`browser_offline`:** `navigator.onLine === false` (the device has no network adapter or is in airplane mode).
2. **`backend_unreachable`:** `navigator.onLine === true`, but a lightweight `GET /health` probe times out (2500ms abort signal) or returns a network error (e.g., DNS failure, server down).
3. **`backend_reachable`:** The backend responds with HTTP 200 and `{ status: 'ok' }`.

The system explicitly reports:
* **"Synchronization not yet implemented"** in the UI to maintain transparency with the user, strictly avoiding mock sync animations or premature deletion of outbox operations.

---

## 8. Verification & Test Suite

### Automated Unit & Integration Tests (18 passing)
* **Backend Test Suite (`backend/src/tests/`):**
  * `health.test.ts`: Liveness probe (`GET /health`) returns 200 OK without database connection.
  * `models.test.ts`: Readiness probe (`GET /ready`), Patient schema validation, Observation schema validation, compound indexes `(clinicId, patientId)`, soft deletes, and idempotent development seed script verified against live MongoDB Atlas cluster.
* **Frontend Test Suite (`frontend/src/tests/repository.test.ts`):**
  * Validated using `fake-indexeddb` and Vitest:
    * `should create a patient and queue a PATIENT_CREATE operation atomically`
    * `should update a patient and queue a PATIENT_UPDATE operation atomically`
    * `should soft delete a patient and queue a PATIENT_DELETE operation`
    * `should add an observation and queue an OBSERVATION_ADD operation`
    * `should roll back both patient and outbox if transaction fails`
    * `should keep operationId stable across multiple reads`
    * `should maintain stable deviceId across multiple invocations`

### Real Browser-Based Persistence Validation
Tested using headless Google Chrome connected via the Chrome DevTools Protocol (CDP) on `http://127.0.0.1:4173`:
1. **Creation:** Created test patient `Chhavi Sharma` (`PAT-TEST-001`). IndexedDB verified with 1 record and 1 queued `PATIENT_CREATE` operation (`op_c6d1d4d6...`).
2. **Reload #1 (`Page.reload`):** Executed full page reload. Patient record and queued `operationId` survived with 100% data integrity.
3. **Update:** Modified phone number to `+91 98765 00000` and village to `Sector 12, Chandigarh`. IndexedDB verified with updated fields and second queued `PATIENT_UPDATE` operation (`op_f6870d0d...`).
4. **Reload #2 (`Page.reload`):** Executed second full page reload. Both operations (`op_c6d1d4d6...` and `op_f6870d0d...`) remained unchanged in the outbox.
5. **Soft Deletion:** Deleted patient. Verified `deletedAt` timestamp set, patient excluded from active queries, and `PATIENT_DELETE` operation queued in outbox.
6. **Device Identity Stability:** Verified device ID remained 100% stable across all reload cycles.

---

## 9. Pending Capabilities for Phase 3

The following components are purposefully deferred to Phase 3 in compliance with the Phase 2 boundary restrictions:

1. **Replication Protocol Client & Server:**
   * `POST /api/v1/sync/push`: Server-side endpoint to receive batches of `SyncOperation` objects, check idempotency receipts, merge non-conflicting field updates, and return applied/conflict statuses.
   * `GET /api/v1/sync/pull`: Server-side change-log endpoint to return server-side updates newer than client's watermark cursor.
   * Frontend replication coordinator (`syncEngine.ts`) with exponential backoff and network resume listeners.
2. **Conflict Detection & Review Workflow:**
   * Server-side field revision comparisons detecting concurrent modifications to the same field across replicas.
   * Promotion of detected collisions into the `conflicts` collection.
   * `POST /api/v1/conflicts/:conflictId/resolve` endpoint enabling authorized clinicians to commit resolutions.
3. **Outbox Drainage:**
   * Safe removal of acknowledged operations from `pendingOperations` only after the server returns an explicit success receipt.
4. **Hybrid Logical Clock (HLC) & CRDT Counter:**
   * Causality tracking for distributed updates in multi-clinic mesh synchronization.
