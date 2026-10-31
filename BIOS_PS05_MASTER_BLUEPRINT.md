# BIOS Hackathon — PS05 Master Engineering Blueprint

> **Working name:** SyncBridge / HealthSync (final brand TBD)  
> **Problem statement:** 05 — Offline-First Sync for Last-Mile Health and Education  
> **Team:** 4 developers · **Hackathon:** 24 hours · **Strategy:** backend-contract-first, parallel implementation  
> **Status:** DESIGN BASELINE — not an assertion that features are implemented  
> **Last planning update:** 31 October 2026  
> **Primary repository document:** `README.md` may link to this file as `docs/BIOS_PS05_MASTER_BLUEPRINT.md`. If the team wants the complete plan at repository root, name this file `PROJECT_BLUEPRINT.md`.

---

## How to use this document

**This is the single source of truth for scope, API contracts, folder ownership, workflows, tests, metrics, and demonstration.** Do not interpret the checklist as completed work. Check off an item only after it passes its acceptance test. All sample patients are **fictional**. Do **not** enter real health information in a hackathon prototype.

**Document lineage.** Adapted from the team's supplied *Full-Stack Project Blueprint & Prompt Sheet*, v2.2: preserve the MERN + TypeScript organization, version-safety practice, modular Express architecture, strict validation, standard API errors, Git hygiene, environment templates, Postman testing, and security reviews. **Intentional PS05 departures:** local IndexedDB is the primary UI read/write database; all substantive writes go through a synchronization protocol; optional tools such as OAuth, Socket.IO, Sentry, cron, email, and TanStack Query are **not** prerequisites for the 24-hour build. A generic online-first MERN template is not sufficient here.

**Important principle:** A healthcare dashboard is the **demonstration domain**. The **actual product** is an offline-first replication and conflict-management engine.

### Contents

1. The two confusions to clear up first
2. Exact problem and definition of success
3. MVP scope and architecture
4. Domain models and reproducible sample records
5. Synchronization protocol and algorithms
6. APIs and response contracts
7. Backend structure and implementation order
8. Frontend, Dexie, service worker, and screen navigation
9. Four-developer allocation and Git workflow
10. First six hours: minute-by-minute execution
11. Remaining phases and go/no-go gates
12. Instrumentation, metrics, and quality tests
13. Two-profile/two-laptop offline demonstration
14. Advanced core challenges: when/how to implement
15. Security, deployment, and failure scenarios
16. Definition of done, demo script, and anti-scope list
17. Reusable coding-agent prompts and documentation rules
18. Authoritative technical references

---

# 1. The two confusions to clear up first

## 1.1 localStorage vs IndexedDB vs Cache Storage vs the service worker

**Correction:** `localStorage` **does survive normal browser restarts**. That is **not** the reason to choose IndexedDB. `sessionStorage` generally ends with the tab/session; both localStorage and IndexedDB normally persist across reloads and restarts, but either can be deleted by the user, browser privacy mode, storage eviction, browser profile removal, or device loss.

| Mechanism | Stores what? | Survives ordinary restart? | Primary use here | Limitation |
|---|---|---|---|---|
| `localStorage` | Small string key/value pairs | Yes | Non-sensitive UI preferences, e.g., theme | Synchronous; JSON serialization; small quota; poor for collections and transactional writes |
| `IndexedDB` | Structured local records and indexed collections | Yes | Patients, local working copies, operation outbox, sync cursor, conflicts | Requires database code; storage is still not guaranteed forever |
| **Dexie** | No separate storage; a JavaScript library **on top of IndexedDB** | Same as IndexedDB | Easier queries, schema, transactions, React live updates | Not a server, not a cloud service, not automatic synchronization |
| **Cache Storage** | HTTP responses/assets | Typically yes | Cache HTML, built JS, CSS, icons/fonts | Does **not** replace patient database |
| **Service worker** | A background browser script | Registration usually persists | Intercept navigation/asset requests; serve cached app shell while offline | Does not automatically provide backend sync or cache patient updates |
| MongoDB Atlas | Server-side records, change history, operation receipts | Yes, subject to backup/service reliability | Shared authoritative state and recovery after device loss | Cannot be reached without connectivity |

### Think of it as two different offline requirements

```text
OFFLINE REQUIREMENT A — OPEN THE WEBSITE
Previously loaded React HTML / JS / CSS / icons
         <-- service worker + Cache Storage -->

OFFLINE REQUIREMENT B — USE THE WEBSITE
Patients / observations / outbox / sync state
         <-- IndexedDB, accessed via Dexie -->
```

**Scenario:** You visit the site once while online, and it installs a service worker and caches required application assets. Later, you open or reload the site while offline. The service worker supplies the React app, and React reads records from IndexedDB. Without a service worker, an already-loaded tab might keep working offline, but a **fresh reload or reopen** may fail. Without IndexedDB, the UI may load but have no usable records.

**What happens when storage disappears?** Previously synchronized data can be restored from MongoDB on a new device after authentication. **Never-synchronized changes cannot be recovered from the server**; show the number of pending/unbacked-up changes honestly. Consider `navigator.storage.persist()` (it is a request, not a guarantee) and `navigator.storage.estimate()` to monitor pressure. Explicitly warn against clearing site data in the demo.

## 1.2 The idempotent-replay confusion: why doesn't retry create a new operation ID?

**A user action and a network attempt are NOT the same thing.**

```text
User clicks "Save new patient" ONCE
         |
         v
Generate patientId = UUID-P and operationId = UUID-O  <-- ONLY HERE
         |
         v
Atomic local transaction:
  save local patient P + save outbox operation O
         |
         v
POST operation O (network attempt #1)
         |
         X  server saved it, but acknowledgement was lost
         |
         v
Read SAME operation O from IndexedDB
         |
         v
POST operation O (network attempt #2)
         |
         v
Server recognizes O, returns saved result, does not create twice
```

**Wrong implementation:** generate `crypto.randomUUID()` inside `syncPendingChanges()` for every fetch/retry. That changes the ID each time and defeats idempotency.

**Correct implementation:** generate an immutable `operationId` **when the user commits the action**, store it with the exact payload, and reuse both unchanged on all retries. Mark it acknowledged only **after receiving a definitive server response**. Preserve the ID even after page refresh.

**Another distinction: double-clicking Save** can be two genuine user actions with two IDs. Disable Save while the first local transaction completes; assign a stable **patientId generated on the client** and enforce a unique index on `(clinicId, patientId)` (and optionally a clinic-specific patient reference number). The server must reject duplicate record creation even when distinct operation IDs target the same patientId. Two unrelated UUID patientIds referring to the same human cannot be reliably deduplicated without a stable domain identifier or manual matching.

**Backend requirement:** the processed-operation receipt, the patient change, and the server change-log entry must be committed atomically (MongoDB transaction on an appropriate deployment), or follow an explicitly proven atomic single-document alternative. A plain `findOne({ operationId })` followed by separate inserts is race-prone. Put a unique index on `(clinicId, operationId)`; verify your MongoDB deployment supports your chosen transaction design.

---

# 2. What PS05 actually requires

> **Official statement:** Design a fully offline system for clinics, community health workers, or village schools that later merges concurrent edits over weak links without silently losing a valid record. Unsafe automatic merges must surface an explicit conflict.

**Expected field:** Distributed Systems · Database Engineering · SDG 3, 4, 10.

| Official challenge | Plain-English meaning | Prototype demonstration | MVP? |
|---|---|---|---|
| Offline-first | Read/write records without server | Disable network, edit, refresh, inspect local outbox | **Yes** |
| Concurrent edits | Two replicas edit independently | Profile A and Profile B edit the same initial patient | **Yes** |
| Domain-aware merges | Safe changes combine; unsafe changes do not | Different fields auto-merge; same field conflicts | **Yes** |
| Idempotent replay | Retrying the same command cannot duplicate its effect | Intentionally re-send saved `operationId` | **Yes** |
| Resumable delta sync | Transfer only changes and resume from committed cursor | Pull paginated changes, interrupt after one batch | **Yes, minimal** |
| CRDTs | Specific data types converge by defined math | G-counter for **forms submitted**, not clinical truth | Stretch |
| Hybrid Logical Clocks | Event timestamps carry physical + logical ordering | HLC metadata per operation, causality test | Stretch |
| Device-loss recovery | New device rebuilds last synced state | New profile bootstraps from server | **Yes, scoped** |
| Encryption at rest | Data encrypted on disk locally and/or server-side | Real encrypted local fields with key strategy; verify | Stretch/security workstream |

**Success metrics named by organizers:** data-loss rate (target zero), sync latency, bytes per sync, conflict-resolution correctness, interrupted-sync recovery. **Claim only values obtained from real tests**, not invented dashboard numbers.

### Three non-negotiable engineering guarantees

1. **No lost accepted work:** a user action remains stored as pending, accepted, rejected with an explicit reason, or unresolved as a visible conflict; never silently disappear.
2. **Retry safety:** duplicate delivery of one operation has the same durable effect as delivery once.
3. **Convergence:** when all pending operations are acknowledged/resolved and synchronization completes, all authorized devices display the same canonical records.

**Never promise literal zero data loss under device destruction before sync.** Clarify the measurable claim: *zero unaccounted operations in the tested reconciliation scenarios*.

---

# 3. Architecture and scope

## 3.1 Target architecture

```text
             DEVICE A / CHROME PROFILE A            DEVICE B / CHROME PROFILE B
                Worker A                                  Worker B
  +-----------------------------------+   +-----------------------------------+
  | React UI                          |   | React UI                          |
  |  dashboard / patients / conflicts |   |  dashboard / patients / conflicts |
  +----------------+------------------+   +----------------+------------------+
                   |                                       |
  +----------------v------------------+   +----------------v------------------+
  | Dexie -> IndexedDB                |   | Dexie -> IndexedDB                |
  |  records, observations, outbox    |   |  independent records + outbox     |
  |  conflicts, cursor, audit events  |   |  independent cursor               |
  +----------------+------------------+   +----------------+------------------+
                   |                                       |
                   v                                       v
  +-------------------------------+  HTTPS  +-------------------------------+
  | Sync client: push, pull,      +---------+ Sync client: push, pull,      |
  | retry, reconcile, measure     |         | retry, reconcile, measure     |
  +-------------------------------+         +-------------------------------+
                     \                           /
                      \                         /
                       v                       v
                           EXPRESS API
                validation / auth / idempotency
                field revisions / domain merges
                authoritative conflict records
                                |
                                v
                           MONGODB ATLAS
             patients | observations | operationReceipts
                  changeLog | conflicts | workers

  SERVICE WORKER + CACHE STORAGE (each profile):
  cache React application shell so it can reload offline.
  DO NOT blindly cache the JSON sync API as the source of truth.
```

## 3.2 Deliberate 24-hour constraints

- **Domain:** one fictional rural clinic, two health workers, 8–15 seeded patients.
- **Client:** React + Vite + TypeScript, React Router, Tailwind, Dexie + `dexie-react-hooks`, PWA via `vite-plugin-pwa`.
- **Server:** Node.js supported LTS + Express + TypeScript + Mongoose + Zod, MongoDB Atlas.
- **Source of truth:** server's canonical records, updated **only through the synchronization mutation protocol**. Client's source of UI truth is local IndexedDB.
- **Identity:** demo workers A/B with distinct stable device IDs; **demo identity is not production authentication**. Add a minimal authenticated worker login only if time allows, and do not expose real data.
- **Connectivity:** `navigator.onLine` is only a hint. Real reachability is determined by calls to `/ready` and actual sync requests, with timeouts/backoff.
- **No auto-merge** for conflicting independent modifications of the same sensitive field.
- **No full-text CRDT, AI chatbot, hospital billing, appointment booking, map, or school module** in the MVP.
- **Visual goal:** technical sync observability rather than an elaborate hospital management interface.

## 3.3 One consistency rule for all developers

> **All frontend create/update/delete actions are local first.** UI components never directly `POST /patients` to bypass the outbox; they call a local repository function that performs one IndexedDB transaction and then schedules synchronization.

---

# 4. Domain data model: enough fields to trigger every challenge

## 4.1 Why these exact fields?

Choose fields that support **different-field auto-merge**, **same-field conflict**, **record delete-vs-edit**, **immutable append-only observation**, **offline creation**, and **device restore**. Avoid excessive medical complexity.

### Patient (canonical MongoDB `patients`)

| Field | Type | Purpose / demo |
|---|---|---|
| `patientId` | UUID string, generated client-side | Stable global identifier even when created offline |
| `clinicId` | string | Scope and authorization boundary |
| `referenceCode` | string, clinic-scoped unique | Human-facing synthetic patient number (`CL-0101`) |
| `fullName` | string | Editable field for safe merge/conflict |
| `dateOfBirth` | ISO date `YYYY-MM-DD` | Prefer birth date rather than storing mutable age |
| `phone` | string | Same-field conflict demonstration |
| `village` | string | Independent-field safe merge demonstration |
| `riskTag` | enum `routine|follow_up|urgent` | Domain-aware conflict demonstration; **not medical advice** |
| `assignedWorkerId` | string | Audit/context; no real access policy in demo mode |
| `revision` | nonnegative integer | Monotonically rising canonical record revision |
| `fieldRevisions` | map from editable field to integer | When each field last changed (supports safe independent-field merge) |
| `deletedAt` | ISO timestamp or null | Tombstone; never hard-delete for sync |
| `createdAt`, `updatedAt` | ISO timestamps | Display/audit, **not** the conflict authority |

**Keep names/phones fictional.** Do not collect blood group, diagnosis, or medication details just to make the demo look real.

### Observation (MongoDB `observations`, append-only)

| Field | Type | Purpose |
|---|---|---|
| `observationId` | client-generated UUID | Idempotent create; unique per observation |
| `patientId`, `clinicId` | strings | Parent and scope |
| `type` | enum `temperature|visit_note|vaccination_event` | Simple demonstration of unique events |
| `value` | number or string | Fictional clinical/visit value |
| `unit` | optional string | e.g. `°C` for synthetic data |
| `observedAt` | ISO string | When event was observed (client reported) |
| `recordedByDeviceId` | string | Provenance |
| `createdAt` | server timestamp | Audit order (not clinical truth) |

**Rule:** distinct observation IDs are preserved as separate events, even if two devices add them while offline. An observation correction creates a new correction record or explicit review; don't overwrite historical events silently.

### Local outbox operation (Dexie `outbox`)

```json
{
  "operationId": "stable-uuid-generated-once",
  "deviceId": "profile-A-uuid",
  "clinicId": "demo-clinic",
  "entityType": "patient",
  "entityId": "patient-uuid",
  "kind": "PATIENT_UPDATE",
  "baseRevision": 4,
  "changes": { "phone": "9999999999" },
  "createdAtClient": "2026-10-31T06:00:00.000Z",
  "status": "pending",
  "attemptCount": 0,
  "lastError": null
}
```

**Immutable send rule:** an operation's ID and mutation payload must stay identical across network retries. Counters like `attemptCount` and `lastError` may change locally. **Do not accept arbitrary `baseRevision` from the user as trusted medical history**; the server must use authoritative field revisions and authorized scope. If the same operation ID arrives with a different payload, reject with `IDEMPOTENCY_KEY_REUSED`.

### Local stores (Dexie)

| Store | Key/index strategy | Purpose |
|---|---|---|
| `patients` | `patientId`, indexes for `fullName`, `clinicId` | Projected local UI view |
| `serverPatients` | `patientId` | Last server-confirmed snapshot; never overwrite user modifications directly |
| `observations` | `observationId`, `patientId` | Locally visible immutable observations |
| `outbox` | `operationId`, `status`, `entityId`, `createdAtClient` | Durable mutation queue |
| `conflicts` | `conflictId`, `entityId`, `status` | Pending/reconciled conflicts |
| `syncMeta` | `key` | Pull cursor, known server state, deviceId |
| `syncEvents` | auto ID + time | Metrics/debug logging (redact sensitive data) |

**Projection rule:** local UI state = server-confirmed snapshots **plus optimistic pending operations**. When remote changes arrive, refresh server snapshots and **replay the client's still-pending changes** to rebuild the local view; never overwrite unsent work. For the simplest MVP, block editing of a record while its operation has been sent but not acknowledged, and coalesce edits only **before first send** (or simply allow one pending update per record).

## 4.2 Example seeded patient

```json
{
  "patientId": "p-101-demo-stable",
  "clinicId": "demo-clinic",
  "referenceCode": "CL-0101",
  "fullName": "Aarav Mehta (fictional)",
  "dateOfBirth": "2001-04-20",
  "phone": "0000000101",
  "village": "Demo Village East",
  "riskTag": "routine",
  "assignedWorkerId": "worker-A",
  "revision": 4,
  "fieldRevisions": {
    "fullName": 1,
    "dateOfBirth": 1,
    "phone": 2,
    "village": 4,
    "riskTag": 1,
    "assignedWorkerId": 1
  },
  "deletedAt": null
}
```

Seed **8–15 patients with varied fields**, **4 fictional observations**, and **two demo workers**. Backend seeds only on explicit `npm run seed:demo` — never auto-reset data on server restarts. Do not seed operations as already acknowledged unless tests require it.

## 4.3 Example experiments mapped to fields

| Test case | Actions | Correct result |
|---|---|---|
| Safe merge | A changes `phone`, B changes `village` offline | Both accepted; latest canonical record contains both changes |
| Unsafe merge | A and B set `phone` to different values offline | One accepted; other creates visible conflict with both values/history |
| Delete-vs-edit | A deletes patient, B changes `riskTag` | Tombstone preserved; conflicting edit surfaced; no silent resurrection |
| Append-only | A and B add different `observationId`s | Both observations remain |
| Idempotent create | One creation operation retried 3 times | Exactly one patient; exactly one authoritative creation effect |
| Duplicate distinct actions | Two `operationId`s create same `patientId` | Second rejected or reported as already-existing; no duplicate |
| Device restore | Open a clean profile, bootstrap from server | All **synced** patients/observations return |
| Data loss warning | Device has 3 unsynced edits | UI shows 3 unbacked-up edits |

---

# 5. The sync protocol — the most important design section

## 5.1 Design decision: revision + per-field last-changed revision

**MVP conflict authority:** `patient.revision` and `patient.fieldRevisions[field]` stored on the server. This lets the server decide whether a field changed after the client's `baseRevision` without trusting device clock times. HLC can be attached later for event ordering, **not** used as a replacement for conflict detection.

For an UPDATE to fields `{ f1, f2 }` with `baseRevision = r`:

1. Confirm clinic authorization, valid fields, operation payload, patient existence, and not deleted.
2. Check unique `(clinicId, operationId)` receipt; return stored response if already applied.
3. For every changed field `f`: if `fieldRevisions[f] <= r`, it is independent of intervening updates and potentially safe.
4. If `fieldRevisions[f] > r` **but current canonical value already equals requested value**, treat that field as converged/no-op.
5. If `fieldRevisions[f] > r` and canonical value differs from desired value, **conflict**. Keep the operation and both values for review. **Do not partially apply** the multi-field operation.
6. For accepted non-no-op fields, increment `revision` and set their `fieldRevisions` to the new revision.
7. Write canonical mutation, immutable change-log entry, and processed-operation receipt atomically.
8. Return `{status:'applied'|'duplicate'|'conflict'|'rejected'}` and authoritative current record/conflict reference.

**Concurrency caution:** wrap the read/check/write and operation receipt in a transaction **and** use a conditional revision update or retry the transaction on write conflict. Transactions alone are not permission to perform stale read-modify-write without race handling.

### Example: safe merge

```text
Original server patient: revision 4
phone -> last changed revision 2
village -> last changed revision 4

A offline: set phone="0000000999", baseRevision=4
B offline: set village="Demo Village West", baseRevision=4

A pushes first: phone passes -> server rev 5, phone.fieldRevision=5
B pushes next: village.fieldRevision=4 <= base 4 -> safe, server rev 6
Final: BOTH changes preserved.
```

### Example: unsafe merge

```text
A and B both start from revision 4.
A requests phone="0000000111" -> accepted rev 5.
B requests phone="0000000222" -> phone.fieldRevision=5 > base 4.
Current canonical phone != B's proposed phone -> create CONFLICT.
B's pending intent is retained; UI offers explicit resolution.
```

## 5.2 Outbox state machine

```text
          USER SAVES
              |
              v
           PENDING <-------------+
              |                  |
              v                  | timeout / unknown result
          SENDING ----------------+
              |
       +------+------+------------+
       |             |            |
       v             v            v
   ACKNOWLEDGED   CONFLICT     REJECTED
   safe to prune  keep intent   show reason
                 until resolved  (never silently discard)
```

`SENDING` is a transient local state; after a crash, restore it to **retryable pending**, using the same operation ID. The server may have applied it already; duplicate acknowledgment is expected and safe. For `CONFLICT`, keep the attempted payload and a server conflict ID. For explicit validation rejection, show the reason and retain a user-visible audit item.

**Important sequencing:** process updates for the **same record** in order, not concurrently. A safe 24-hour policy is one pending/in-flight patient update per patient; disable or queue further edits until it settles. Parallel operations for different patient IDs are optional after the basic algorithm works.

## 5.3 Push algorithm (client)

```text
If server reachable and sync mutex is free:
  1. Read oldest pending operation(s) from Dexie.
  2. Set local status SENDING; do not mutate operation payload.
  3. POST immutable operationId + payload to /api/v1/sync/push.
  4. For each server result:
       APPLIED or DUPLICATE -> update server snapshot, remove/mark outbox ACK
       CONFLICT             -> persist conflict; retain intent, stop dependent edits
       REJECTED             -> persist explicit failure; do not pretend success
  5. On timeout/network error -> restore PENDING and retry SAME ID with backoff.
  6. Only AFTER safe outbox handling, perform pull and rebuild projected local view.
```

For simplicity, begin with **one operation per HTTP request**; add batches later if needed. Never assume a failed HTTP response means the server failed to apply the operation.

## 5.4 Pull algorithm (server and client)

The server stores a durable ordered `changeLog` with a per-clinic increasing **cursor/sequence**. A per-clinic sequence allocator must generate gap-free ordering **for committed changes**, or the client must use a cursor protocol safe with gaps and in-flight commits. Do **not** use `skip/limit` offsets or wall-clock timestamps as a durable replication cursor.

```text
GET /api/v1/sync/pull?cursor=<opaque-token>&limit=25
  -> changes: [ ... ], nextCursor: "opaque-cursor", hasMore: true/false

Client IndexedDB transaction:
  1. Apply received changes to server snapshots.
  2. Rebuild affected local projections, preserving optimistic outbox edits.
  3. Save nextCursor in the SAME local transaction.

If crash before commit: replay batch, make application idempotent.
If crash after commit: continue from saved cursor; no skipped changes.
```

**Simple implementation option:** append a MongoDB `changeLog` document with a monotonically ordered log position via a single sequencer transaction. If a robust per-clinic sequencer is difficult within 24h, use an ordered durable log identifier and a conservative cursor protocol that never skips committed concurrent writes; test concurrent logging specifically. For the first 3–4 hours, implement **full bootstrap + push**; add cursor pull after the first vertical slice works.

## 5.5 Bootstrap on a new device

1. User connects and authenticates (demo: selects a worker profile; real system requires authenticated authorization).
2. `GET /api/v1/sync/bootstrap` returns current active/tombstoned records, observations, a **consistent snapshot watermark/cursor**, and clinic identity. Server must ensure snapshot and cursor correspond to the same logical point in the change history, or use a snapshot-and-catch-up protocol.
3. In one IndexedDB transaction, store canonical snapshots and cursor; rebuild local view.
4. Subsequent `pull` requests use that cursor. Do not reset a device with unacknowledged outbox changes.
5. Show recovered **synced** records. Device-local unsynced work from a destroyed device is not recoverable.

## 5.6 Explicit conflict resolution

- UI displays **original/base revision**, **current server value**, **proposed device value**, who edited it, and relevant timestamps as context (not conflict authority).
- Worker chooses `keepServer`, `useProposed`, or `customValue`. For a two-person demo, only a designated reviewer can finalize resolution.
- `POST /api/v1/conflicts/:conflictId/resolve` carries a **new, unique resolution-operation ID**, expected canonical revision, and choice. Retries of this **same resolution action** reuse the same ID.
- Backend validates that conflict is open and expected revision still matches; if the patient changed again, return `STALE_RESOLUTION` and require re-review.
- Resolution writes a fresh canonical revision, a change-log event, closes the conflict, and logs receipt atomically.
- Clients pull and converge. Never resolve conflicts only in React state.

## 5.7 Deletions and tombstones

`DELETE` is a soft-delete operation with base revision. When edits occurred after that base revision, do **not** delete silently; create an explicit delete-vs-edit conflict. When deletion is accepted, keep a tombstone in the change log and server until all relevant devices can learn about the deletion; no naive permanent deletion that resurrects stale replicas.

---

# 6. HTTP API contract — freeze this before coding

**Prefix:** `/api/v1`; **canonical success:** `{ "success": true, "data": {...} }`; **canonical failure:** `{ "success": false, "error": { "code": "...", "message": "...", "fields": {...} } }`.

| Endpoint | Method | Caller / intent | First phase? |
|---|---|---|---|
| `/health` | GET | Process liveness; no DB check | Yes |
| `/ready` | GET | Can this service reach MongoDB? | Yes |
| `/api/v1/demo/seed-status` | GET | Development-only seeded state info | Optional |
| `/api/v1/sync/bootstrap` | GET | First-device restore/current dataset + cursor | Yes |
| `/api/v1/sync/push` | POST | Send **one immutable operation** (batch later) | Yes |
| `/api/v1/sync/pull?cursor=...&limit=25` | GET | Download newer durable changes | Phase 2 |
| `/api/v1/conflicts` | GET | List authorized unresolved conflicts | Phase 2 |
| `/api/v1/conflicts/:id/resolve` | POST | Explicit reviewer decision | Phase 2 |
| `/api/v1/metrics/summary` | GET | Optional server metrics; **real event counts only** | Phase 3 |

**Avoid standard direct-write endpoints** `POST /patients`, `PATCH /patients/:id`, `DELETE /patients/:id` for the final client, because they bypass the outbox contract. Optional GET list/admin seed endpoints may exist for debugging but must not silently mutate canonical data.

### POST `/api/v1/sync/push`

```json
{
  "operation": {
    "operationId": "op-A-001",
    "deviceId": "device-A",
    "clinicId": "demo-clinic",
    "entityType": "patient",
    "entityId": "p-101-demo-stable",
    "kind": "PATIENT_UPDATE",
    "baseRevision": 4,
    "changes": { "phone": "0000000999" }
  }
}
```

**Applied response** (normal `200`):

```json
{
  "success": true,
  "data": {
    "operationId": "op-A-001",
    "status": "applied",
    "entityId": "p-101-demo-stable",
    "serverRevision": 5,
    "record": { "patientId": "p-101-demo-stable", "revision": 5 }
  }
}
```

**Duplicate response:** `status: "duplicate"`, return the authoritative receipt/result for the same ID and payload. An optional payload-size metric must come from measured real data; **never populate it with a fake value**. Conflict is a **domain result** (`status:"conflict"` with `conflictId`, proposed/current values) rather than an uncaught server failure. Invalid payload: `400 VALIDATION_ERROR`; unauthenticated: `401`; unauthorized clinic: `403/404` per policy; same ID with different body: `409 IDEMPOTENCY_KEY_REUSED`; stale resolution: `409 STALE_RESOLUTION`.

### GET `/api/v1/sync/pull`

```json
{
  "success": true,
  "data": {
    "changes": [
      { "changeId": "change-152", "entityType": "patient", "entityId": "p-101-demo-stable", "action": "upsert", "record": { "patientId": "p-101-demo-stable", "revision": 5 } }
    ],
    "nextCursor": "opaque-cursor-152",
    "hasMore": false
  }
}
```

**Protocol rules:** `limit` bounded, cursor validated, no cross-clinic data, no sensitive data in error logs, cursor advances only with confirmed local apply. Bootstrap and pull must agree on snapshot cut/watermark. In early development, use predictable seed data and Postman tests for every status; update the contract immediately when implementation changes.

---

# 7. Backend: exact directory and coding sequence

## 7.1 Monorepo structure with **file ownership**

```text
syncbridge/
├── README.md                        # Project overview (owner A; others PR)
├── PROJECT_BLUEPRINT.md             # This file (owner A; protocol edits reviewed A+B+C)
├── .gitignore                       # Owner A
├── docs/
│   ├── API_CONTRACT.md              # Owners A+B approve; freeze by hour 1
│   ├── TEST_MATRIX.md               # Owner D (tests cross-reviewed)
│   ├── METRICS.md                   # Owner D
│   └── DECISIONS.md                 # Everyone appends scoped decisions in PRs
├── shared/
│   └── src/
│       ├── contracts.ts             # A creates, A+B+C review; frozen types
│       └── schemas.ts               # A creates Zod DTOs if shared builds permit
├── backend/
│   ├── src/
│   │   ├── app.ts                   # A: middleware and route mounts
│   │   ├── server.ts                # A: listen, startup, ready
│   │   ├── config/
│   │   │   ├── env.ts               # A: Zod env validation
│   │   │   └── db.ts                # A: mongoose connection
│   │   ├── middleware/
│   │   │   ├── errorHandler.ts      # A
│   │   │   └── demoScope.ts         # A: demo-only clinic scoping; no production claim
│   │   ├── modules/
│   │   │   ├── patients/
│   │   │   │   ├── patient.model.ts  # A
│   │   │   │   └── patient.schema.ts # A
│   │   │   ├── observations/
│   │   │   │   └── observation.model.ts # A
│   │   │   ├── sync/
│   │   │   │   ├── sync.routes.ts    # B
│   │   │   │   ├── sync.controller.ts # B
│   │   │   │   ├── sync.service.ts  # B: transaction/orchestration
│   │   │   │   ├── merge.service.ts # B: field revisions
│   │   │   │   ├── changeLog.model.ts # B
│   │   │   │   ├── receipt.model.ts # B
│   │   │   │   └── cursor.service.ts # B
│   │   │   └── conflicts/
│   │   │       ├── conflict.model.ts # B
│   │   │       └── conflict.routes.ts # B
│   │   ├── seed/
│   │   │   └── seedDemo.ts          # A
│   │   └── tests/
│   │       ├── idempotency.test.ts  # B, reviewed A
│   │       └── merge.test.ts        # B, reviewed C
│   ├── .env.example                  # A
│   ├── package.json                  # A owns changes
│   └── tsconfig.json                 # A
├── frontend/
│   ├── src/
│   │   ├── App.tsx                   # D
│   │   ├── main.tsx                  # D
│   │   ├── pages/                   # D
│   │   │   ├── DashboardPage.tsx
│   │   │   ├── PatientsPage.tsx
│   │   │   ├── PatientDetailPage.tsx
│   │   │   ├── ConflictsPage.tsx
│   │   │   ├── SyncLabPage.tsx
│   │   │   └── MetricsPage.tsx
│   │   ├── components/              # D; purely presentational
│   │   ├── offline/                 # C ONLY
│   │   │   ├── db.ts                # Dexie schema
│   │   │   ├── patientRepository.ts # local-first writes
│   │   │   ├── projection.ts        # server snapshot + optimistic queue
│   │   │   ├── syncEngine.ts        # push/pull and retry logic
│   │   │   ├── network.ts           # connectivity / backoff
│   │   │   ├── metrics.ts           # client-side event measurements
│   │   │   └── hooks.ts             # React-facing Dexie hooks
│   │   ├── api/
│   │   │   └── syncClient.ts        # C; endpoints from shared contracts
│   │   ├── types/                   # Imported from shared, not redeclared
│   │   └── styles/                  # D
│   ├── vite.config.ts               # D: PWA plugin; coordinate with C
│   ├── .env.example                  # D
│   └── package.json                  # D; C requests new deps through PR
└── .github/
    └── workflows/
        └── ci.yml                   # A initial; optional if time
```

**Why no Redux/TanStack Query as the data authority?** The displayed patient state lives in IndexedDB and needs a replayable mutation queue. Dexie `useLiveQuery` can subscribe to changes. Redux is optional for UI-only state; online server cache layers must not bypass offline data. Do not install extra state libraries without a defined need.

## 7.2A Kickstart commands for the first backend hour

> These are **package names and scaffolding commands, not version recommendations**. Verify the current supported Node LTS and package advisories at installation time; use npm to resolve compatible versions. Developer A executes the baseline once; teammates clone/pull rather than independently re-scaffolding it.

```bash
# From an empty project root (created/owned by A)
mkdir syncbridge
cd syncbridge
git init
mkdir backend frontend shared docs
cd backend
npm init -y
npm install express mongoose zod helmet cors dotenv
npm install -D typescript tsx @types/node @types/express @types/cors
npx tsc --init
mkdir -p src/config src/middleware src/modules/patients src/modules/observations src/seed
# Windows PowerShell alternative to "mkdir -p":
# New-Item -ItemType Directory -Force src/config,src/middleware,src/modules/patients,src/modules/observations,src/seed
```

**Developer A:** update backend `package.json` scripts for development (`tsx watch src/server.ts`), build (`tsc`), and production (`node dist/server.js`) using a consistent TypeScript module configuration and build output. Validate `npm run dev`, `npm run build`, `GET /health`, and `GET /ready` before adding patients. Add `.gitignore` **before any commit**.

**Developer D:** after pulling A's baseline, scaffold `frontend/` with the official Vite React + TypeScript template (the command may require an empty frontend directory):

```bash
# Run from project root; if the folder is already present and empty:
npm create vite@latest frontend -- --template react-ts
cd frontend
npm install
# Install routing/styling only as needed after official setup verification.
```

**Developer C:** request `dexie` and `dexie-react-hooks` via agreed `frontend/package.json` change; do not concurrently modify D's `package.json`. Commit lockfiles, but never `node_modules` or `.env`. **Atlas credentials go only in A's local `backend/.env` and the deployment secret store.** Use `backend/.env.example` with placeholders for teammates.

**Pro tip on Windows/VS Code:** Keep two terminals open: backend running Express and frontend running Vite. Test API responses in Postman/Thunder Client while D's UI is still a fixture shell. A live database connection is not proof that the offline queue works; the first real test is POST push + replay of the same persisted operation ID.

## 7.2 Backend-first does NOT mean everyone waits

**Backend-first = agree on schemas and build the backend vertical slice first; frontend runs concurrently against frozen contracts and fixture data.** If everyone waits for the backend, you lose 4-person parallelism.

**Critical sequencing:**

1. A defines shared patient/operation schema and route contracts (30–60 min).
2. A starts Express + MongoDB and seeds a patient.
3. B builds receipt, merge, push, and conflict handling against A's models.
4. C implements Dexie and local-save/outbox using the same shared DTOs — no backend required yet.
5. D builds navigable UI and disconnected fixtures using C's repository interface or a temporary mocked adapter — no backend required yet.
6. When `/sync/push` and `/sync/bootstrap` work, connect C's client; D swaps in C's live hooks rather than rewriting the UI.

## 7.3 Backend implementation order

**A: Core foundation**

- Scaffold strict TypeScript, Express app, `.env.example`, Zod env loader, CORS allowlist, `helmet`, JSON size limit, central errors, `/health` and `/ready`.
- Set up MongoDB Atlas cluster; separate demo database. Verify Node runtime and compatible packages **on install day** (no copied hard-coded versions).
- Build patient/observation Mongoose models, indices, field-revision defaults, and explicit seed script.
- Verify `GET /ready`, seed script, `GET /sync/bootstrap` in Postman. Guard demo-only functionality.

**B: Sync server**

- Implement `receipt` with unique `(clinicId, operationId)` and normalized payload digest for ID reuse checks.
- Implement patient CREATE and UPDATE with revision/field-revision checks and authoritative receipt/log transaction.
- Implement same-field `conflict` with full attempted payload; DELETE tombstone; OBSERVATION_APPEND unique event IDs.
- Implement durable ordered pull log and conflict resolution with expected revision.
- Write tests for retry races and conflicting writes; use concurrency-safe transaction retries/conditional updates.

**Backend API must be testable independently before the frontend is wired.** Use Postman or a short CLI integration test.

---

# 8. Frontend plan: where users click and where Dexie lives

## 8.1 App navigation / rough wireframes

```text
┌───────────────────────────────────────────────────────────────────┐
│ SyncBridge | Clinic: Demo East     Worker: A    ● Offline/Online    │
├──────────────────┬────────────────────────────────────────────────┤
│ Dashboard        │  OVERVIEW                                      │
│ Patients         │  12 Patients | 3 Pending | 1 Conflict          │
│ Observations     │  Last sync 10:42 | Local status available      │
│ Conflicts  [1]   │  [Pending queue timeline] [Recent sync events] │
│ Sync Lab         │                                                │
│ Metrics          │  [Sync now]  [Inspect outbox]  [Test offline]  │
│ Settings         │                                                │
└──────────────────┴────────────────────────────────────────────────┘
```

### Pages and exact interaction flow

| Route | UI content | Interaction | Data source |
|---|---|---|---|
| `/dashboard` | KPI cards, network state, last sync, queue/events | `Sync now`, navigate | Dexie `syncMeta`, `outbox`, `syncEvents` |
| `/patients` | Search, table, badges `synced|pending|conflict`, Add Patient | Create, edit, select | Dexie `patients` live query |
| `/patients/:patientId` | Patient fields, revision, tabs: Profile / Observations / Change History | Edit Phone/Village, Delete, Add Observation | Local repository + Dexie |
| `/observations` | Immutable observation timeline | Add distinct fictional observation | Dexie `observations` |
| `/conflicts` | Side-by-side `server vs proposed`, base/current revision | Reviewer chooses resolution | Dexie `conflicts` + server resolution API |
| `/sync-lab` | Replica A/B overview; outbox table; event stream; suggested test scenarios | Start tests, send manual retry, inspect raw operations | Live **actual** engine logs |
| `/metrics` | Actual transfer sizes, push durations, duplicate counts, conflict tests, losses accounted for | Filter test run, export results | Instrumentation event records |
| `/settings` | Device ID, clinic scope, storage estimate, persisted storage permission | Storage protection request, show last backup | Browser Storage API + Dexie |

**Navigation design:** sidebar on desktop; compact menu on mobile. Use predictable status badges: **Synced / Pending / Conflict / Offline / Error**. Never display a meaningless "100% synced" banner while unresolved conflicts exist.

## 8.2 Why Dexie, concretely

Without Dexie, raw IndexedDB uses `indexedDB.open`, upgrades, transactions, object stores, onsuccess/onerror event handling. Dexie keeps the **same browser IndexedDB** but gives readable `db.patients.put()`, `db.transaction(...)`, queries, and React subscriptions.

**Install in frontend only** (verify current stable packages and advisories before installing):

```bash
cd frontend
npm install dexie dexie-react-hooks
```

Example `frontend/src/offline/db.ts` — **illustrative minimal TypeScript**:

```ts
import Dexie, { type Table } from 'dexie';

export interface PatientLocal {
  patientId: string;
  clinicId: string;
  fullName: string;
  phone: string;
  village: string;
  revision: number;
  syncStatus: 'synced' | 'pending' | 'conflict';
}

export interface OutboxOperation {
  operationId: string;
  entityId: string;
  kind: 'PATIENT_CREATE' | 'PATIENT_UPDATE' | 'PATIENT_DELETE';
  baseRevision: number;
  changes: Record<string, unknown>;
  status: 'pending' | 'sending' | 'conflict' | 'rejected';
  createdAtClient: string;
}

export class LocalDb extends Dexie {
  patients!: Table<PatientLocal, string>;
  outbox!: Table<OutboxOperation, string>;

  constructor() {
    super('syncbridge_local_v1');
    this.version(1).stores({
      patients: 'patientId, clinicId, fullName, syncStatus',
      outbox: 'operationId, entityId, status, createdAtClient'
    });
  }
}

export const db = new LocalDb();
```

**Note:** The full application adds `serverPatients`, `observations`, `conflicts`, `syncMeta`, and `syncEvents` from Section 4. A type property in Dexie does **not** create every field automatically; write and validate the complete object.

Example local-first create — focus on **where UUID is generated**:

```ts
import { db } from './db';

export async function createPatientLocally(input: {
  clinicId: string;
  fullName: string;
  phone: string;
  village: string;
}) {
  // ONE user action -> ONE stable ID for the patient and ONE for its operation.
  const patientId = crypto.randomUUID();
  const operationId = crypto.randomUUID();
  const patient = {
    patientId,
    clinicId: input.clinicId,
    fullName: input.fullName,
    phone: input.phone,
    village: input.village,
    revision: 0,
    syncStatus: 'pending' as const
  };

  await db.transaction('rw', db.patients, db.outbox, async () => {
    await db.patients.add(patient);
    await db.outbox.add({
      operationId,
      entityId: patientId,
      kind: 'PATIENT_CREATE',
      baseRevision: 0,
      changes: { ...input, patientId },
      status: 'pending',
      createdAtClient: new Date().toISOString()
    });
  });

  return patientId;
}
```

**Contract note:** The snippet intentionally omits some server-required envelope fields (`deviceId`, `entityType`) and secondary local stores to stay readable. C must implement the complete shared contract and never regenerate IDs in `syncEngine.ts`. Do **not** perform `fetch()` inside an IndexedDB transaction; commit the local operation first, then attempt network sync.

### React reading from IndexedDB

```tsx
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../offline/db';

export function PatientsPage() {
  const patients = useLiveQuery(() => db.patients.toArray(), []);
  if (!patients) return <p>Loading local records…</p>;
  return <div>{patients.map(p => <p key={p.patientId}>{p.fullName}</p>)}</div>;
}
```

`useLiveQuery` subscribes React to IndexedDB changes. **Dexie handles local database access; it does not sync to MongoDB by itself**. `syncEngine.ts` and Express implement synchronization.

## 8.3 React application loading while offline: service worker/PWA

- Install `vite-plugin-pwa` after checking current version/security.
- Configure `vite.config.ts` to precache the **production build's** HTML, JavaScript, CSS, icons, and needed local fonts; supply a manifest.
- Load the site **online once** so the service worker installs and caches necessary assets. Confirm it controls the page before disconnecting.
- Test `npm run build` then `npm run preview` (or deployed HTTPS origin); dev-server PWA behavior can differ and may need `devOptions.enabled`.
- Switch DevTools Network to **Offline**; **reload** the already visited application. It must still render the dashboard and local patient list.
- Keep sync API requests network-first; do **not** respond to writes with cached fake acknowledgments.
- Service workers require HTTPS in ordinary deployment; `http://localhost` is treated as a secure development origin. A plain `http://192.168.x.x` page on another laptop may not be allowed to register a service worker — use real HTTPS for two-laptop testing.
- After code changes, old service-worker caches can make a demo appear stale. Test update flow and use DevTools Application > Service Workers only when debugging; **do not clear site storage with unsynced data**.

### Requesting better storage protection

```ts
const estimate = await navigator.storage?.estimate();
const persistent = await navigator.storage?.persist();
console.log({ usage: estimate?.usage, quota: estimate?.quota, persistent });
```

`persist()` can return false; do not state that browsers guarantee durable local storage forever.

---

# 9. Team of four: parallel work without constant file collisions

## 9.1 Owners and required collaboration

| Developer | Owns | Delivers first | Must coordinate with |
|---|---|---|---|
| **A — Backend foundation / integration lead** | `backend/config`, `app.ts`, patient/observation models, seed, shared DTOs, `.env.example`, repo integration | Running Express + Atlas + seeded bootstrap, canonical models | **B** for field revision and atomic writes; **C** for DTOs |
| **B — Sync protocol backend** | `backend/modules/sync/**`, `backend/modules/conflicts/**`, backend tests | Idempotent `push` + correct merge/conflict result | **A** for indexes/transactions; **C** for client status contracts |
| **C — Offline client / data** | `frontend/src/offline/**`, `frontend/src/api/syncClient.ts` | Dexie local create/outbox; push/pull runner; conflict persistence | **B** for operation schema; **D** for hooks/UI integration |
| **D — Frontend UI / PWA / metrics presentation** | `frontend/src/pages/**`, `components/**`, `styles/**`, `App.tsx`, `vite.config.ts`, metrics/test docs | Clickable shell, patients table/editor, sync lab, metrics | **C** for hook signatures and metrics events |

**Hard shared-file agreements (hour 0–1):**

- **A+B:** `fieldRevisions` policy, model defaults, transaction design, operation receipt schema.
- **B+C:** exact push/pull request/response types, conflict status and cursor semantics.
- **C+D:** exported repository functions (`listPatients`, `createPatientLocally`, `updatePatientLocally`, `usePatients`, `usePendingCount`) and how UI loads them.
- **A+D:** dev URL, Vite proxy/CORS and PWA deployment origin.
- Any shared change to `shared/src/contracts.ts` requires **A+B+C review**; **D consumes the contract**. Avoid simultaneous edits of `package.json` and `vite.config.ts`.

## 9.2 Branches and commits

```text
main                   # Protected demo branch; always runnable
feat/backend-core      # Developer A
feat/sync-server       # Developer B
feat/offline-client    # Developer C
feat/frontend-ui       # Developer D
```

Developer A scaffolds the project and **merges the baseline first**. Everyone branches from that baseline, never from separate independently generated Vite/Express projects. Use a single package manager, commit lockfiles, and document workspace installation commands.

**Rules:**

1. Each developer owns their paths; avoid modifying another owner's files without coordination.
2. Small commits every 30–60 minutes; descriptive messages (`feat(sync): reject reused operationId with changed payload`).
3. Pull and rebase/merge latest `main` often; no forced pushes to `main`.
4. Submit short pull requests, review actual diff and tests, **merge small vertical slices**, not a giant end-of-day branch.
5. Use a central integration owner (A) to run root build/test/seed/smoke every merge.
6. If a shared API contract changes, update contract + Postman tests + C's client and D's displays **as one coordinated change**.
7. Have a hard code freeze before judging. Keep a known-good demo tag (`demo-v1`) and recording.
8. Never commit `.env`, MongoDB credentials, JWT keys, real data, `node_modules`, build artifacts, or AI-agent private context.

**AI coding agents:** one agent task = one owned folder + contract + pass/fail acceptance tests. Review generated changes and reject unrelated changes. Giving four agents write access to the entire repo without boundaries will create merge conflicts and contradictory data models.

---

# 10. First six hours — exact executable roadmap

> Times are **elapsed hackathon hours**. The four workstreams run simultaneously. A “done” checkpoint is a **working test**, not “we wrote some code.”

## H0:00–H0:20 — Team kickoff (all 4)

- Freeze product: one fictional clinic, two workers, patient + observation + conflict + sync lab.
- Walk through **same-field conflict**, **different-field merge**, **retry after lost ACK** using the same `patientId`, `operationId`, `baseRevision` vocabulary.
- Allocate owner A/B/C/D and preferred stack. Confirm all 4 can run Node, Git and the chosen package manager.
- Choose MongoDB Atlas (or pre-provisioned suitable MongoDB) and determine HTTPS deployment later; no unnecessary signup integrations.
- Agree first **technical success**: a Postman push mutation inserts one patient and retrying the same ID returns duplicate/no extra record.

## H0:20–H1:00 — Freeze contracts + scaffold (parallel)

**A:** create GitHub repo, folders, strict TypeScript projects, `.gitignore`, `.env.example`, shared types, health/ready. Commit and push baseline by H0:45. **A owns schema decisions**.

**B:** write `merge.service.ts` pure function tests from DTOs (initially in branch), design receipt/unique indices, decide MongoDB transaction API. Agree with A on `patient.fieldRevisions`.

**C:** scaffold Dexie schema and local repository functions from DTOs; `createPatientLocally` should commit patient + outbox atomically. Expose a thin hook interface for D.

**D:** build React app shell/sidebar and placeholder routes with fixtures; design statuses and Sync Lab; do not fetch patient data from API in components.

**Exit H1:** `main` boots both apps; contract has `patientId`, `operationId`, status envelope, `baseRevision`, field-revision policy, error format.

## H1:00–H2:00 — Backend core + real local save

**A:** create Mongoose patient/observation models and indexes, connect Atlas, seed 8–15 fictional patients, make `GET /sync/bootstrap` return data (cursor can be documented placeholder **only until pull is implemented**).

**B:** build `POST /sync/push` for PATIENT_CREATE with operation receipt transaction and unique-index guard; Postman test duplicate request.

**C:** implement local CREATE/UPDATE `db.transaction('rw', …)` and stable saved operation ID; test reload retaining data.

**D:** implement Patients list + Add/Edit modal + Patient details using local mocked adapter or C's hooks; show pending badges.

**Exit H2:** duplicate POST cannot create duplicate server patient; locally created record survives refresh; app shows fictional seeded records.

## H2:00–H3:00 — First true vertical sync

**A:** finish health/error/validation scope, ensure Atlas connection safe and bootstrap fields complete.

**B:** implement PATIENT_UPDATE base revision + `fieldRevisions`; pass independent-field and same-field unit tests.

**C:** add `syncClient.ts` and first `syncPendingOperations()`: read stored operation, send **same** ID, receive ACK, mark local status synced. Add `/ready` probe and timeout.

**D:** connect UI to actual Dexie hooks; build outbox badge and network status; screenshot stable state.

**Exit H3:** Profile A edits a record locally, sync pushes to MongoDB; no direct patient-write endpoint from React.

## H3:00–H4:00 — Two-replica conflict test

**A:** help B verify transaction behavior, unique receipt index and race cases; add worker/clinic constraints.

**B:** implement conflict record persistence; collision of same field returns `status:'conflict'` with server/current/proposed values; support failed-operation visible state.

**C:** persist conflict responses in Dexie and expose `useConflicts()`/`usePendingCount()`; initialize separate profile with server bootstrap.

**D:** build Conflicts page showing both values and review action placeholder (explicitly marked until wired); make UI navigable.

**Exit H4:** two Chrome **profiles** can make offline edits to same patient and a push produces a **real server conflict**.

## H4:00–H5:00 — Delta pull and cross-device convergence

**A:** support integration tests for bootstrap, safe/unsafe concurrency; assist server indexes.

**B:** implement ordered durable change-log pull with cursor, resolve atomic ordering details; add DELETE tombstone if feasible.

**C:** implement pull, commit snapshot + cursor atomically, reapply local pending overlays, guard concurrent sync runners; replay tests.

**D:** add Sync Lab event timeline and a realistic two-worker demo guide, with **real logs**, not simulated success messages.

**Exit H5:** A's accepted change appears in B's local IndexedDB after B pulls; a pending B edit is **not overwritten**.

## H5:00–H6:00 — Integration gate / triage

- All 4 jointly run a clean two-profile scenario: edit offline, reconnect, safe merge, same-field conflict.
- B and C fix race/queue/cursor failures first; A keeps main green; D wires conflict resolution or improves test visibility.
- If pull or conflict is broken, **stop UI polish**. Fix the engine. Do not add CRDT, HLC, or AI features.
- Record baseline test results (run ID, test scenario, outcome, actual latency/bytes) in `docs/TEST_MATRIX.md`.

**Exit H6 = GO/NO-GO:** locally stored work persists across reload; one backend sync succeeds; duplicate replay is harmless; at least one real conflict is surfaced. If not, cut scope further and stabilize the foundation.

---

# 11. Remaining phases and checkpoints (H6–H24)

| Window | Priority | Deliverable / acceptance test |
|---|---|---|
| **H6–H9** | Sync correctness | Finish conflict resolution + tombstone + observations; test third-party concurrent writes |
| **H9–H12** | Robustness | Interrupted pull resume; server-applied/ACK-lost retry; local projection preservation; offline reload with PWA |
| **H12–H15** | Product experience | Complete dashboard, field histories, polished conflict reviewer, sync lab; no fake numbers |
| **H15–H18** | Metrics + advanced | Real latency and bytes logging, data-loss accounting, device bootstrap; optional G-counter CRDT if core tests pass |
| **H18–H20** | Hardening | Security checks, input validation, CORS, cleanup, storage warnings; HLC/local encryption only if justified and testable |
| **H20–H22** | Deploy + test | HTTPS deployment; two-profile/two-laptop tests; slow network / mid-sync failures; backup walkthrough |
| **H22–H23** | Freeze | Tag known-good commit; snapshot demo data; make walkthrough recording; run acceptance suite |
| **H23–H24** | Presentation | Deliver reproducible live demo + limitations, failure recovery plan; **no risky new features** |

**Scope-cut trigger:** if integration is not stable by H9, skip CRDT/HLC/encryption demonstration and focus on correctness; explicitly disclose those as unimplemented. If organizers explicitly require each of them, revisit this cutoff with the judging rubric and allocate work accordingly.

---

# 12. Metrics: real measurements, not dashboard decoration

## 12.1 Instrumentation design

Record structured events **at the moment the real engine does work**, from both client and server. D designs the chart; C/B supply real records; do not hardcode “99% saved”.

### Client `syncEvents` example

```json
{
  "eventId": "evt-uuid",
  "testRunId": "demo-run-01",
  "deviceId": "device-A",
  "eventType": "PUSH_ACK",
  "operationId": "op-A-001",
  "time": "2026-10-31T07:10:21.123Z",
  "durationMs": 326,
  "requestJsonUtf8Bytes": 388,
  "responseJsonUtf8Bytes": 296,
  "status": "applied"
}
```

**Privacy:** Never log raw patient fields in metrics. Operation IDs + record IDs may also be sensitive linkable metadata in a real system; keep synthetic-only and scoped.

## 12.2 Metrics formulas and sources

| Official metric | How to compute | Actual data source | Avoid |
|---|---|---|---|
| **Data-loss / unaccounted operation rate** | `unaccounted valid actions / total valid generated actions * 100`; test expects 0 **after reconciliation** | Client action ledger vs server receipts + unresolved conflict records | Treating conflicts as lost or claiming universal zero |
| **Push sync latency** | `ackReceivedAt - requestStartedAt` for completed push; report median/p95 | Browser `performance.now()` around actual request | Fake hardcoded `0.2s` |
| **End-to-end propagation** | `remoteDeviceAppliedAt - localActionCommittedAt` (use synchronized timing or server-assisted method if comparing different clocks) | Client/server instrumentation | Naively subtracting unsynchronized device wall clocks |
| **Bytes per sync** | UTF-8 request+response JSON byte count **as estimated payload**, optionally actual browser transferred bytes | `TextEncoder().encode(JSON.stringify(payload)).length`; DevTools HAR for HTTP actual | Calling estimated JSON byte counts “wire bytes” |
| **Conflict correctness** | `correct scenario outcomes / executed conflict scenarios * 100` | Repeatable test harness expected results | Guessing from number of conflicts |
| **Interrupted-sync recovery** | `recovered cases / executed interruption cases` and resume time | Fault-injection tests, cursor/outbox states | Showing retry spinner without verifying state |
| **Idempotency** | Duplicate attempts, original server application count, duplicate acknowledgments | Unique receipts + final patient count | Counting duplicated network attempts as duplicated effects |

### Metrics UI recommendations

A `Metrics` page with 5 cards **plus evidence**: run ID, scenarios executed, last test outcome, timestamps, raw event list, and an optional CSV export. A sync laboratory should show a **before/after operation ledger**, not just celebratory KPI percentages.

### Suggested first 6 test scenarios

`T01 Offline record create`, `T02 Different-field merge`, `T03 Same-field conflict`, `T04 Replay after lost ACK`, `T05 Interrupt a pull batch`, `T06 New-profile bootstrap`. Add `T07 Delete-vs-edit`, `T08 Two observations`, `T09 Duplicate create with different IDs`, `T10 storage-clear warning and recovery` as time allows.

## 12.3 How do we collect data in a hackathon?

Use **your own test-generated synthetic data and events**. No external clinical dataset or AI model is required. Seed deterministic records, run scripted human/automated actions, capture outcome per run, and aggregate metrics from actual events. For network throttling use Chrome DevTools; for interruption inject timeouts/failed requests. Collect both passed and failed cases, label sample sizes (e.g., `8/8 tested conflicts correctly detected`, not “100% guaranteed forever”).

### Critical acceptance checks

- `POST /sync/push` same operation ID 10 times: **one canonical effect**.
- A and B change different fields based on same revision: final record has both fields.
- A and B change same field to different values: one accepted, one **visible open conflict**, no silent discard.
- Simulate ACK lost: client retries same outbox item; receipt recognized.
- Pull two pages, lose network, reopen: local cursor is last fully committed batch; next pull resumes.
- Disconnect, edit, reload: UI and local data available without backend (**service worker installed first**).
- New profile bootstraps; previously synced data restored; unsynced lost-device data **not promised**.

---

# 13. Offline demo: two Chrome profiles OR two laptops?

## 13.1 One laptop is enough for replication correctness

**Use TWO SEPARATE CHROME PROFILES (not simply two tabs).**

```text
Laptop (same machine)
  Chrome Profile A -> http://localhost:5173 -> IndexedDB A -> Worker A
  Chrome Profile B -> http://localhost:5173 -> IndexedDB B -> Worker B
                      (same origin URL, separate profile storage)
                               |
                           Express :5000
                               |
                           MongoDB Atlas
```

**Why profiles?** Tabs in the same normal Chrome profile, opened to the **same origin** (`scheme + host + port`), share IndexedDB, Cache Storage, and localStorage. They do **not** represent independently offline-edited devices. Separate Chrome profiles use separate browser storage. Different origins (for example different ports) are also separate stores but complicate configuration; profiles are cleaner.

### Exact steps on one laptop

1. Start frontend and backend (ideally use deployed HTTPS app for PWA behavior; local `localhost` works for development).
2. In Chrome's profile menu, create/select **Profile A** and **Profile B**. Open same app origin in each.
3. While both are online, bootstrap/sync the same seeded patient; confirm both read revision 4.
4. In **Profile B** open DevTools (`F12`) -> **Network** -> Throttling -> **Offline**. Keep DevTools open while testing; network emulation applies to the inspected page/target, **not reliably to every tab in an entire profile**.
5. Modify `phone` in B and save. It must appear locally with `Pending: 1` and no server call success.
6. In Profile A (online), modify `village` on the same patient and sync.
7. In Profile B change throttling back to `Online`; trigger/await real sync. `phone` + `village` should converge in both profiles.
8. Repeat with both profiles changing `phone` differently. Expect one real conflict and resolution.
9. For a **fresh offline reload**, ensure PWA cached shell first, set B Offline, press reload, verify the app and local records remain. Merely editing an already open tab does **not** demonstrate offline app loading.
10. Open Chrome DevTools -> **Application** -> **IndexedDB** to inspect B's outbox and `patients` data; **Application** -> **Service Workers/Cache Storage** to inspect shell cache. Don't click **Clear storage** while unsynced.

**DevTools Offline isn't perfect network-partition emulation.** A locally hosted backend, service-worker behavior, open tabs, and target-specific emulation can produce surprises. Verify actual failed API requests in the Network panel. Add an application-level `Disable sync` **testing toggle** as a deterministic backup for demonstrating queued changes; clearly label it as test mode, not real network failure.

## 13.2 Two laptops — stronger but not mandatory

Both laptops should open **the same deployed HTTPS frontend origin** and connect to **the same deployed Express API and MongoDB**. Do **not** point Laptop B at `http://localhost:5000` of Laptop A: `localhost` means *that laptop itself*. To test locally across LAN, you'd need server binding and network/firewall config, and HTTP on a LAN IP may block service-worker registration; HTTPS deployment is less risky for the final demo.

**High-reliability presentation setup:** one laptop showing Profile A online, second laptop showing Profile B offline. If venue Wi-Fi fails, preload the app in both, keep a recorded screen demonstration and a seeded local test mode. Do not make the demo rely on mobile tethering being available.

## 13.3 Failure simulation without lying

| Failure | Real test technique | Expected evidence |
|---|---|---|
| Offline edits | DevTools Network Offline, edit form | Dexie outbox grows; server unchanged |
| Slow internet | DevTools throttling (slow 3G/custom) | Larger observed latency, retries/backoff |
| ACK lost | Test-only server/transport fault injection after server commit | Client retries same `operationId`, server reports duplicate |
| Mid-pull failure | Small pull page size, abort fetch after first committed batch | Saved cursor = last committed batch; next request resumes |
| Reload offline | PWA installed and cached, Offline then refresh | React renders from Cache Storage; data from Dexie |
| Simulate lost device | Fresh clean Chrome profile, online bootstrap | Previously synced records restored |

**Don't simulate a result with a fake green UI.** A fault-injection switch is acceptable if it genuinely causes a failure in real sync code and the engine handles it.

---

# 14. Advanced core challenges: precise staged implementation

## 14.1 CRDT — implement one **real small example**, not a fake label

**Good candidate:** a **G-counter** (`formsSubmitted`) for a demonstration-only non-clinical workflow count. Each replica/device stores a monotonically increasing count of its own submitted forms: `{deviceA: 3, deviceB: 2}`. Merge state using component-wise `max`; total is the sum `3+2=5`. Duplicate state delivery does not double-count. Device IDs are unique and stable per replica. This is a legitimate grow-only counter CRDT; it cannot decrement. Don't use it for clinical facts, diagnoses, patient identity, or mutable phone fields.

```ts
// Educational CRDT state merge; backend must authorize replica IDs and validate counts.
type GCounter = Record<string, number>;
function mergeCounter(a: GCounter, b: GCounter): GCounter {
  const merged: GCounter = { ...a };
  for (const [deviceId, n] of Object.entries(b)) {
    merged[deviceId] = Math.max(merged[deviceId] ?? 0, n);
  }
  return merged;
}
const total = (c: GCounter) => Object.values(c).reduce((sum, n) => sum + n, 0);
```

**Acceptance:** A offline increments 3; B offline increments 2; upload in either order or twice; final total 5 on all replicas. This is stretch work after critical conflict/queue tests pass.

## 14.2 Hybrid Logical Clocks (HLC) — optional metadata, not magic conflicts

Represent `hlc = { wallTimeMs, logicalCounter, replicaId }`; implement **tick on local event** and **merge/tick on receive** using the standard HLC ordering rules, test wall-clock skew and causal `A -> B` ordering. **Do not use latest-HLC-wins for risky medical edits.** HLC orders causally related events consistently but does not independently reveal all concurrency; the revision/field-revision mechanism remains the MVP conflict authority.

**Acceptance:** event B created after receiving event A has HLC ordered after A, even when physical clocks are imperfect. Unsupported interpretation: “HLC automatically detects conflicts.”

## 14.3 Resumable delta sync — minimal vs full

- **MVP:** bounded change log, opaque cursor, 25 entries/batch, atomic local batch+cursor, replay-safe apply. Measure bytes on actual JSON requests.
- **Stretch:** compress payload, compact/aggregate changes without breaking history, server-side per-client acknowledgments and retention. Correct log ordering/retention is more important than an impressive compression percentage.

## 14.4 Device-loss recovery — scope truthfully

- Restore **synced** records from server/bootstrap.
- Show number of unsynced/unbacked-up local actions before test.
- If local storage/device is permanently lost with unsynced actions, mark **irrecoverable unless an independent encrypted backup was made**. Never call it “zero data loss in every imaginable failure.”

## 14.5 Encryption at rest — an actual security problem

**Server:** check Atlas managed encryption at rest in the chosen deployment. **Local:** raw Dexie/IndexedDB is **not encrypted by your application** just because the browser stores it. For optional meaningful encryption, use Web Crypto AES-GCM to encrypt sensitive fields **before storing them**; plan an offline-capable key derived/unlocked through user credentials, proper salt/KDF, IV uniqueness, key rotation, and recovery. Keys hard-coded in frontend code, or stored unprotected beside ciphertext, are not adequate.

**MVP honesty:** use synthetic records, HTTPS, scoped demo identity, correct input validation; clearly mark local field encryption and real healthcare authorization as `NOT IMPLEMENTED` if not done. **Never promise medical-data compliance or production security from a 24-hour prototype.**

---

# 15. Configuration, security, and deployment

## 15.1 Version policy from source blueprint

Do **not** copy dependency version numbers from the source DOCX or memory into `package.json`. Confirm each package's current supported stable release and advisories through official docs/npm registry (`npm view <name> version`, `npm audit`); check Node supported LTS on day of build. Verify direct package compatibility. Commit lockfiles; CI uses `npm ci`.

### Minimal backend `.env.example`

```dotenv
NODE_ENV=development
PORT=5000
MONGODB_URI=mongodb+srv://<USERNAME>:<PASSWORD>@<CLUSTER>/<DATABASE>
CLIENT_ORIGINS=http://localhost:5173
DEMO_MODE=true
# Add auth secrets ONLY when proper authentication is implemented; never commit real values.
```

### Minimal frontend `.env.example`

```dotenv
VITE_API_BASE_URL=http://localhost:5000/api/v1
VITE_DEMO_MODE=true
```

**One source of truth:** Zod-validate backend env on startup and frontend env where appropriate. Validate every sync command/field against an allowlist. Restrict CORS origins, use `helmet`, enforce request limits and rate controls, and catch centralized errors. Keep health endpoint unauthenticated; `/ready` is a dependency probe, not necessarily public detailed diagnostics.

## 15.2 Security check — important tradeoff

Your supplied generic blueprint proposes production email/password + OAuth, JWT access/refresh, ownership checks, and Sentry. Those are valuable for a real product, but **not** worth implementing in full **before** the sync engine for a 24-hour proof of concept. In **demo mode**, fixed test identities are visible and intentionally insecure; there must be only fabricated patient records and no claims of deployment readiness. If any real user data enters the system, proper auth, clinic-level access controls, session security, encryption/key management, audit retention, and privacy/legal review become mandatory design work — not optional polish.

## 15.3 Deployment plan

- Frontend: HTTPS static hosting supporting SPA route fallback and PWA asset caching (e.g. Vercel).
- Backend: HTTPS-capable Node host (e.g. Render/Railway), configure env, CORS, instance uptime/restart policy.
- DB: MongoDB Atlas; network access restrictions and unique indexes. Preflight transactions in the selected tier; confirm that service startup can reach it.
- **Demo warning:** services that sleep/cold-start can skew sync latency and ruin a timed presentation; pre-warm with real `/ready` and describe latency conditions in metrics.
- Check service worker scope, SPA deep links, runtime API base URL, generated icons, and PWA update behavior **before** final demo.

---

# 16. Definition of done, presentation, and scope control

## 16.1 MVP acceptance checklist

- [ ] Project boots from clean clone with `.env.example` instructions.
- [ ] Four owners can work without touching each other's primary files.
- [ ] Atlas reachable; backend `/health` and `/ready` meaningful.
- [ ] Seed script creates 8–15 fictional patients; no accidental reseed on restart.
- [ ] React list/form uses Dexie, not direct API patient writes.
- [ ] Local create/update + outbox are saved in one IndexedDB transaction.
- [ ] UUIDs generated at user action; retry reuses **same** operation payload and ID.
- [ ] Server unique receipt and authoritative record mutation are atomic.
- [ ] Same-field conflict surfaced, never overwritten silently.
- [ ] Different-field concurrent updates merge safely.
- [ ] Observations append without overwriting distinct events.
- [ ] Pull applies changes/cursor atomically; pending local edits survive.
- [ ] Offline refresh loads app shell using service worker cache.
- [ ] Two distinct profiles display independent local stores.
- [ ] Conflict reviewer writes authoritative resolution; all replicas converge.
- [ ] Sync lab displays actual pending, attempts, responses, conflicts.
- [ ] Metrics count real events with test IDs, latency and approximate JSON bytes correctly labeled.
- [ ] Fresh profile restores previously synced data; unsynced risk disclosed.
- [ ] Security limitations written down; only synthetic demo data used.
- [ ] Tested mid-sync interruption and idempotent retry; demo screen recording saved.

## 16.2 Eight-minute illustrative demo script

1. **0:00–0:45 — Problem:** rural clinic, unreliable network, two healthcare workers.
2. **0:45–1:30 — Architecture:** React renders from Dexie/IndexedDB; PWA assets cached by service worker; backend runs authoritative sync protocol.
3. **1:30–2:15 — Actual offline:** Profile B goes Offline, edits patient phone, creates a fictional observation, refreshes app; pending queue visible.
4. **2:15–3:00 — Different field:** Profile A changes village online, syncs; B reconnects; both updates preserved.
5. **3:00–4:00 — Conflict:** reset known demo record, both edit phone differently; explicit conflict appears.
6. **4:00–4:45 — Resolve:** reviewer chooses value; both replicas pull authoritative revision.
7. **4:45–5:30 — Retry:** re-send same operation ID after injected lost ACK; exactly one change in database.
8. **5:30–6:15 — Recovery:** interrupt pull, continue from saved cursor; show no skipped changes.
9. **6:15–7:00 — Metrics:** actual test run, transferred payload bytes, latency, pending/conflict counts, pass/fail cases.
10. **7:00–8:00 — Honest limitations:** local encryption/HLC/CRDT status, data not recoverable if never synchronized, next engineering steps.

**Keep deterministic seed/reset tools separate from production routes**. Running a reset during judging should be announced as resetting synthetic demo data, never presented as a real user workflow.

## 16.3 Things **not** to spend time on first

- An AI chatbot, LLM-powered diagnosis, facial recognition, hospital billing, SMS/WhatsApp APIs.
- A complex analytics dashboard with pre-generated “success” numbers.
- Redux + TanStack Query + Socket.IO + n8n + Supabase all together.
- A custom general-purpose text CRDT and full HLC before push/pull is correct.
- Extensive registration/OAuth before one real offline mutation works.
- Styling 10 pages while operation retry and conflict handling are broken.

---

# 17. Coding-agent prompts and team documentation rules

## 17.1 Prompt for developer A (backend foundation)

```text
You own only backend/src/{app.ts,server.ts,config/**,middleware/**,
modules/patients/**,modules/observations/**,seed/**}, shared contracts,
and root baseline configuration. Do not edit frontend/offline/** or sync/**.
Build TypeScript Express with validated environment, MongoDB Atlas,
Patient revision + fieldRevisions + tombstones, Observation schema,
seed script (fictional data), GET /health, /ready, /api/v1/sync/bootstrap.
Use current verified compatible dependencies without guessing versions.
Match PROJECT_BLUEPRINT.md and docs/API_CONTRACT.md. Tests must show
seed/bootstrap success and MongoDB indexes exist. Never commit secrets.
```

## 17.2 Prompt for developer B (synchronization backend)

```text
You own only backend/src/modules/{sync/**,conflicts/**} and related sync
tests. Consume Patient/Observation schemas from developer A and shared
DTOs. Implement one-operation POST /api/v1/sync/push with stable operationId,
unique receipt, payload mismatch detection, transaction-safe canonical writes
and change-log append, revision/fieldRevisions merge, explicit same-field
conflicts, tombstones and observation append; then pull cursor and conflict
resolution. Never use timestamps as the sole conflict authority. Test repeated
operation delivery, two competing writes, and server-applied/ACK-lost retry.
Coordinate Mongo transaction requirements with developer A before edits.
```

## 17.3 Prompt for developer C (offline Dexie engine)

```text
You own only frontend/src/offline/** and frontend/src/api/syncClient.ts.
Use Dexie on IndexedDB, not localStorage, for local patient/observation
records, server snapshots, outbox, conflicts, cursor and metrics.
Generate operation UUID only on USER action and persist patient + outbox
atomically. On retry, send immutable stored operation ID/payload; after ACK,
reconcile server snapshots with pending optimistic actions. Implement real
push/pull/timeout/backoff, a single-flight sync lock, atomic pull cursor
commit and React hooks for developer D. Do not edit UI page files.
Demonstrate offline create survives reload and ACK-lost retry is harmless.
```

## 17.4 Prompt for developer D (UI/PWA/metrics)

```text
You own frontend/src/{pages/**,components/**,styles/**,App.tsx,main.tsx}
and frontend/vite.config.ts. Consume Dexie hooks supplied by developer C;
do not call POST/PATCH patient endpoints directly. Implement Dashboard,
Patients, Patient Detail/Observations, Conflicts, Sync Lab, Metrics and
Settings. Show only actual engine statuses/events; never invent counts or
latencies. Add PWA service worker app-shell caching so a previously visited
app can be reloaded while offline. Prove two Chrome profiles use independent
IndexedDB. Avoid editing C's offline source; agree hook interfaces first.
```

## 17.5 Git PR checklist (paste into PR descriptions)

```text
[ ] Files changed are inside my owned paths, or shared changes were agreed.
[ ] DTOs and response statuses match API_CONTRACT.md.
[ ] Tests added for user-visible state / retry / conflict behavior.
[ ] No bypass of local-first writes; no random ID regenerated during retry.
[ ] No sensitive patient data, secrets, or debug credentials committed.
[ ] npm run build, backend tests, and frontend typecheck pass.
[ ] I ran/reviewed at least one actual end-to-end acceptance scenario.
[ ] Feature claims in README match what works in current main.
```

## 17.6 Change-management log

Every design change should append a short decision record:

```text
Decision: [e.g., one in-flight operation per patient]
Date/time:
Owners consulted: A/B/C/D
Reason:
Impact on server DTO / client projection / tests:
Follow-up:
```

---

# 18. Technical references (reviewed during planning, 31 Oct 2026)

- **Supplied team blueprint:** *Full-Stack Project Blueprint & Prompt Sheet*, v2.2, supplied as DOCX. Source for general monorepo structure, TypeScript, security, version safety, environment management, error responses, Postman, Git/AI review.
- **MDN — Web Storage API:** https://developer.mozilla.org/en-US/docs/Web/API/Web_Storage_API (localStorage persists across browser restarts; unlike sessionStorage).
- **MDN — Storage quotas and eviction:** https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria (best-effort vs persistent storage, limits, eviction).
- **MDN — StorageManager.persist():** https://developer.mozilla.org/en-US/docs/Web/API/StorageManager/persist (request persistence; permission not guaranteed).
- **MDN — Service Worker API:** https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API (offline asset handling, secure context).
- **Dexie — useLiveQuery:** https://dexie.org/docs/dexie-react-hooks/useLiveQuery%28%29 (React UI observing IndexedDB).
- **Dexie — API reference/transactions:** https://dexie.org/docs/API-Reference (do not await arbitrary network requests inside IndexedDB transactions).
- **Chrome DevTools — Network conditions:** https://developer.chrome.com/docs/devtools/network/reference/ (Offline + throttling testing).
- **Vite PWA:** https://github.com/vite-pwa/vite-plugin-pwa (service worker build/asset caching; verify current docs).
- **MongoDB — Retryable writes:** https://www.mongodb.com/docs/manual/core/retryable-writes/ (driver retries do **not** replace application idempotency receipts for custom multi-write commands).
- **MongoDB transactions:** https://www.mongodb.com/docs/manual/core/transactions/ (verify deployment capabilities and transaction failure/retry semantics).

---

## Single-sentence instruction for the whole team

**Before polishing the dashboard, prove with two isolated browser profiles that an offline action persists locally, synchronizes exactly once despite retries, and either merges safely or produces a resolvable explicit conflict without silently losing work.**
