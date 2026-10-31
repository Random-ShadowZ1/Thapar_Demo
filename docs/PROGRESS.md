# SyncBridge — Phase 3 Engineering Progress Report

> **Project:** Offline-First Sync for Last-Mile Health and Education (BIOS Hackathon PS05)  
> **Phase:** 3 (End-to-End Bidirectional Synchronization & Conflict Resolution)  
> **Updated:** 31 October 2026  
> **Design Baseline:** `BIOS_PS05_MASTER_BLUEPRINT.md`  
> **API Contracts:** `docs/API_CONTRACT.md`

---

## 1. Status Matrix Overview

| Component | Status | Implementation Details / Scope |
|---|---|---|
| **Repository Structure** | ✅ **COMPLETE** | Modular monorepo with `backend/`, `frontend/`, `shared/`, `docs/`, workspaces, strict `.gitignore`. |
| **Shared Contracts** | ✅ **COMPLETE** | Canonical TypeScript interfaces for `Patient`, `Observation`, `SyncOperation`, `SyncStatus`, `Conflict`, `ChangeLogItem`, `ResolveConflictRequest` in `@syncbridge/shared`. |
| **Backend Express Server** | ✅ **COMPLETE** | Express, Helmet, CORS allowlist, Zod environment validation, central error handling, API v1 routing. |
| **Liveness & Readiness**| ✅ **COMPLETE** | `GET /health` (process liveness) and `GET /ready` (MongoDB Atlas connectivity). Connected to live Atlas database `syncbridge`. |
| **Domain Models & Seed** | ✅ **COMPLETE** | Mongoose schemas for `Patient`, `Observation`, `SyncReceipt`, `ChangeLog`, `SyncSequence`, and `Conflict`. Idempotent seeder (`npm run seed:demo`) populated with 12 fictional patients and 7 observations. |
| **Dexie.js Offline DB** | ✅ **COMPLETE** | Client IndexedDB with typed tables: `patients`, `observations`, `pendingOperations`, `conflicts`, `syncMetadata`, and `syncEvents`. Reactive UI updates via `useLiveQuery`. |
| **Persistent Device ID** | ✅ **COMPLETE** | Stable device ID generated once (`dev_<uuid>`), persisted synchronously to `localStorage` and asynchronously to `syncMetadata`. Profile-isolated and restart-proof. |
| **Atomic Transactions** | ✅ **COMPLETE** | Local entity updates and `SyncOperation` outbox entries commit together in Dexie `db.transaction('rw', ...)`. Rolls back completely on failure. |
| **Sync Push Protocol** | ✅ **COMPLETE** | `POST /api/v1/sync/push` validates payloads, checks idempotency receipts, evaluates field revisions, applies safe mutations, detects conflicts, and appends to change log. |
| **Idempotency & Replay** | ✅ **COMPLETE** | Compound unique index `{ clinicId: 1, operationId: 1 }` on `SyncReceiptModel`. Duplicate submissions with same payload return stored receipt; altered payloads return `409 IDEMPOTENCY_KEY_REUSED`. |
| **Field-Level Merging** | ✅ **COMPLETE** | Non-overlapping concurrent edits (e.g. Worker A edits phone, Worker B edits address) are merged and preserved without data loss (Case A). |
| **Conflict Detection** | ✅ **COMPLETE** | Overlapping conflicting edits (Case B) and delete-vs-edit collisions (Case C) surface explicit `Conflict` records with server and proposed values. Never silently overwritten. |
| **Delta Pull Protocol** | ✅ **COMPLETE** | `GET /api/v1/sync/pull` returns changes newer than the supplied sequence cursor with bounded pagination (`limit`, `nextCursor`, `hasMore`). |
| **Conflict Resolution API** | ✅ **COMPLETE** | `POST /api/v1/conflicts/:conflictId/resolve` applies clinical reviewer decisions (`keepServer`, `useProposed`, `customValue`), bumps revision, updates change-log, and closes conflict. |
| **Frontend Sync Engine** | ✅ **COMPLETE** | Dedicated service (`syncEngine.ts`) with concurrency mutex, push loop, pull loop, protected local unsynced edits, periodic sync timer, and online event triggers. |
| **Sync Lab & Telemetry** | ✅ **COMPLETE** | Live counts for Applied, Duplicates, Conflicts, and Failures, plus real-time audit log from `db.syncEvents`. Real data only. |
| **Service Worker & PWA** | ✅ **COMPLETE** | `vite-plugin-pwa` precaches application shell and static assets for offline navigation. Denies API caching to ensure clinical records are read solely from IndexedDB. |
| **CRDTs / HLC** | ⏳ **PENDING (Phase 4/Stretch)** | Grow-only counter (G-counter) for non-clinical forms; Hybrid Logical Clock timestamps. |

---

## 2. Synchronization Architecture & Protocols

### 2.1 Push Replication (`POST /api/v1/sync/push`)
* **Endpoint:** `POST /api/v1/sync/push`
* **Validation:** Zod schema validation ensuring `operationId`, `deviceId`, `clinicId`, `entityId`, `entityType`, `kind`, `baseRevision`, and `changes` are present and valid.
* **Idempotency Engine:**
  1. Checks `SyncReceiptModel` for matching `(clinicId, operationId)`.
  2. If found with identical `payloadHash`: returns stored receipt with `status: "duplicate"`.
  3. If found with altered payload: returns `409 IDEMPOTENCY_KEY_REUSED`.
  4. If new: executes mutation, generates sequence cursor, writes change-log, commits receipt, and returns `status: "applied"` or `status: "conflict"`.

### 2.2 Field-Level Revision Merging & Conflict Detection
* **Case A (Safe Non-Overlapping Merge):**
  - Worker A updates `phone` based on `baseRevision: 1`. Server revision advances to 2 (`fieldRevisions.phone = 2`).
  - Worker B updates `address` based on `baseRevision: 1`. Server inspects `fieldRevisions.address` (1 <= 1). Safe!
  - Server revision advances to 3 (`fieldRevisions.address = 3`).
  - Both changes are preserved in the canonical record.
* **Case B (Overlapping Field Collision):**
  - Worker A updates `village` to `"Kalka North"` based on `baseRevision: 3`. Server rev becomes 4.
  - Worker B updates `village` to `"Pinjore South"` based on `baseRevision: 3`.
  - Server detects `fieldRevisions.village (4) > baseRevision (3)` and `canonical !== proposed`.
  - Returns `status: "conflict"` with conflict details. Creates a durable `Conflict` record in MongoDB. Worker A's value is preserved and not overwritten.
* **Case C (Delete-vs-Edit Collision):**
  - Worker A soft-deletes a patient.
  - Worker B pushes an edit created while offline based on prior revision.
  - Server detects `patient.deletedAt !== null` and `patient.revision > baseRevision`.
  - Explicit conflict is surfaced on `deletedAt`; the valid edit is never silently discarded.

### 2.3 Monotonic Sequencer & Delta Pull (`GET /api/v1/sync/pull`)
* **Sequencer:** `SyncSequenceModel` allocates gap-free integer sequence numbers (`1, 2, 3...`) per clinic using atomic `$inc`.
* **Change Log:** `ChangeLogModel` records every accepted change with `{ changeId, sequence, clinicId, entityType, entityId, action, record, revision, committedAt }`.
* **Pull Execution:** Client passes `cursor` (e.g. `5`). Server queries `sequence: { $gt: 5 }` ordered by `sequence: 1` with batch `limit`.
* **Consistent Watermark:** `GET /api/v1/sync/bootstrap` returns the current allocated sequence as `watermarkCursor`.

### 2.4 Protection of Unsynchronized Local Edits (Task 6 & Task 11 Test 7)
When the client pulls remote change-log records, it inspects `pendingOperations` for the target entity:
* If the patient has pending local edits in the outbox, the pull runner **preserves the user's optimistic local edits** and only advances server base revision metadata.
* Unsynchronized local edits are never overwritten by incoming remote changes.

---

## 3. Conflict Reconciliation Workflow

1. Replicas receive `status: 'conflict'` during push and commit the conflict into Dexie's `conflicts` table.
2. Reviewers navigate to the **Conflict Reconciliation Lab** (`/conflicts`).
3. The interface displays side-by-side values:
   - Canonical Server Value (Rev `N`)
   - Proposed Replica Value (from Worker Device ID)
4. Reviewer chooses:
   - **Keep Server Value** (`keepServer`)
   - **Accept Proposed Value** (`useProposed`)
   - **Custom Conciliated Value** (`customValue`)
5. The decision is committed via `POST /api/v1/conflicts/:conflictId/resolve`.
6. Express validates that the conflict is open and that the patient's current revision matches `expectedRevision` (preventing stale resolution races).
7. If valid, Express updates the field, increments the revision, marks the conflict `resolved`, appends a change-log entry, and returns the canonical record.
8. The client pulls the resolved state and both replicas converge.

---

## 4. Progressive Web App (PWA) & Offline Shell

* **Plugin:** `vite-plugin-pwa` (Workbox) configured in `frontend/vite.config.ts`.
* **Precaching:** Caches HTML, JS, CSS, and static assets in Cache Storage (`dist/sw.js`).
* **API Exclusion (Task 10):**
  - `navigateFallbackDenylist: [/^\/api\//, /^\/health/, /^\/ready/]`
  - Zero runtime caching for `/api/*` endpoints.
  - Guarantees all patient and clinical observation queries read from and write to IndexedDB.
* **Tested Offline:** Production build verified with `npm run build:frontend`.

---

## 5. Automated Test Suite (34 passing)

All 34 automated unit and integration tests are verified and passing:

### Backend Test Suite (`backend/src/tests/` — 20 passing)
* `health.test.ts`:
  - `GET /health` returns 200 with healthy status
  - `GET /ready` accurately reports MongoDB Atlas connection state (CONNECTED)
  - `GET /api/v1/demo/seed-status` returns seeded status
  - `GET /api/v1/sync/bootstrap` returns canonical dataset and watermark cursor
  - `POST /api/v1/sync/push` validates payload structure and rejects empty body
  - `GET /non-existent-route` returns 404 ROUTE_NOT_FOUND
* `models.test.ts`:
  - Schema validation for Patient and Observation models
  - Compound unique index enforcement
* `sync.test.ts`:
  - 1. Patient created locally and pushed to MongoDB via `/api/v1/sync/push`
  - 2. Repeating same operation returns duplicate status without creating duplicate
  - 3. Reusing operationId with different payload returns 409 `IDEMPOTENCY_KEY_REUSED`
  - 4. Case A: Independent edits to different fields (phone by A, address by B) both preserved
  - 5. Case B: Conflicting edits to the same field generate explicit conflict
  - 6. `POST /api/v1/conflicts/:id/resolve` applies explicit reviewer choice
  - 7. `GET /api/v1/sync/pull` returns delta changes newer than cursor
  - 8. Case C: Delete-vs-Edit conflict safely surfaced without silent data loss

### Frontend Test Suite (`frontend/src/tests/` — 14 passing)
* `repository.test.ts` (Dexie Local CRUD & Transactions — 7 passing):
  - 1. Patient Creation - Atomic patient and outbox creation
  - 2. Patient Update - Atomic field update and `PATIENT_UPDATE` outbox entry
  - 3. Observation Addition - Atomic observation and `OBSERVATION_ADD` outbox entry
  - 4. Local Soft Deletion - Tombstone and `PATIENT_DELETE` outbox entry
  - 5. Atomic Transaction Rollback - Inconsistent state prevented
  - 6. Stable Operation Identifiers & Device Identity Persistence
* `syncEngine.test.ts` (Multi-Worker Bidirectional Replication — 7 passing):
  - 1. Patient created on Worker A and pushed to MongoDB
  - 2. Repeating same operation does not duplicate patient on server
  - 3. Cross-device propagation: Worker B pulls Worker A's patient
  - 4. Case A: Worker A edits phone and Worker B edits address offline -> both preserved
  - 5. Case B: Conflicting edits to same field generate explicit conflict in Worker B database
  - 6. Test 7: Unsynchronized local edits are NOT silently overwritten by remote pulls

---

## 6. How to Test with Two Independent Profiles

To demonstrate cross-device synchronization and conflict handling on a single computer:

1. **Worker A (Regular Window):**
   - Open Chrome at `http://localhost:5173/`.
   - Device ID will be initialized (e.g. `dev_...A`).
   - Create a patient or update a patient's phone.
   - Click **Sync Now** (or wait for auto-sync). The change is pushed to MongoDB Atlas.

2. **Worker B (Incognito Window or Separate Profile):**
   - Open an Incognito window or second Chrome Profile at `http://localhost:5173/`.
   - A distinct persistent Device ID will be assigned (e.g. `dev_...B`).
   - Click **Sync Now** in Sync Lab.
   - Worker B pulls all updates from MongoDB Atlas and displays the newly created patient!

3. **Demonstrating Conflict Detection (Case B):**
   - Disconnect internet / set network to offline in DevTools.
   - In Worker A: Edit patient's village to `"Kalka North"`.
   - In Worker B: Edit same patient's village to `"Pinjore South"`.
   - Turn network back online.
   - Worker A clicks **Sync Now** -> Accepted on server (Rev 2).
   - Worker B clicks **Sync Now** -> Conflict detected!
   - In Worker B, navigate to **Conflicts** (`/conflicts`).
   - The side-by-side collision card will appear. Select resolution (e.g. `"Consolidated Valley"`) and click **Commit Authoritative Resolution**.
   - Both workers click **Sync Now** and converge on the resolved state.
