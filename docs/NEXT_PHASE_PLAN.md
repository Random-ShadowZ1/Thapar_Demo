# RELAYNOVA — 4-DEVELOPER PARALLEL EXECUTION PLAN (PHASE 4)
**BIOS Hackathon | Problem Statement 05: Offline-First Sync for Last-Mile Health and Education**  
**Execution Horizon:** Final Polish & Hackathon Showcase Readiness  
**Target Submission:** Production Release v1.0.0

---

## 1. High-Level Resource Allocation

To complete all remaining items from the BIOS PS05 problem statement efficiently and without merge conflicts, work is partitioned across four parallel, decoupled engineering tracks:

```
┌────────────────────────────────────────────────────────────────────────┐
│                        LEAD ARCHITECT / PROTOCOL LEAD                  │
│     Architecture invariants, API contract locks, integration testing   │
└───────────┬────────────────┬─────────────────┬─────────────────┬───────┘
            │                │                 │                 │
            ▼                ▼                 ▼                 ▼
     ┌─────────────┐  ┌─────────────┐   ┌─────────────┐   ┌─────────────┐
     │ DEVELOPER 1 │  │ DEVELOPER 2 │   │ DEVELOPER 3 │   │ DEVELOPER 4 │
     │   Backend   │  │   Client    │   │  Frontend   │   │ QA & Perf   │
     │ Distributed │  │  Offline &  │   │    PWA &    │   │ Automation  │
     │   Systems   │  │  Security   │   │  Conflict   │   │ & Live Tel  │
     └─────────────┘  └─────────────┘   └─────────────┘   └─────────────┘
```

---

## 2. Developer Task Breakdowns

### 🧑‍💻 DEVELOPER 1: Backend Distributed Systems Engineer
**Primary Mission:** Strengthen the distributed convergence model, implement CRDT counter convergence, and harden sequence generation.

* **Task 1.1: State-Based CRDT Engine (`@syncbridge/shared` & `backend/src/services/crdt.service.ts`)**
  * Implement `GCounter` (Grow-Only Counter) to allow offline community clinics to increment patient visit and vaccination counters independently.
  * Implement state-based merge: $\text{merge}(A, B) = \max(A_i, B_i)$ for all node keys.
  * Implement `ORSet` (Observed-Remove Set) for patient condition tags.
* **Task 1.2: MongoDB Multi-Document ACID Transactions (`sync.service.ts`)**
  * Wrap operation ingestion, receipt ledger writing, and sequence incrementing in `mongoose.startSession()` transaction blocks to guarantee zero-orphan operations under extreme database contention.
* **Task 1.3: Batch Push Ingestion Route (`POST /api/v1/sync/push-batch`)**
  * Support sending up to 50 operations in a single HTTP request for high-latency satellite uplinks.
* **Verification Deliverable:** New backend test suite `backend/src/tests/crdt.test.ts` passing 100%.

---

### 🧑‍💻 DEVELOPER 2: Client Offline & Security Engineer
**Primary Mission:** Implement client-side encryption at rest in IndexedDB and advance PWA offline persistence.

* **Task 2.1: Web Crypto API Encryption at Rest (`frontend/src/offline/crypto.ts`)**
  * Implement `AES-GCM-256` encryption/decryption using native browser `crypto.subtle`.
  * Create key derivation using `PBKDF2` from a clinic passkey.
  * Encrypt sensitive patient properties (`nationalId`, `allergies`, `notes`, `contact`) before storing in Dexie; decrypt transparently in repository getter functions.
* **Task 2.2: Storage Quota & Persistence Manager (`frontend/src/offline/storage.ts`)**
  * Request persistent storage permission via `navigator.storage.persist()` to prevent mobile browsers from clearing IndexedDB during low storage conditions.
  * Add storage quota warning indicators for health workers.
* **Task 2.3: Offline CRDT State Sync in Dexie**
  * Add a `crdtCounters` table to Dexie schema to persist local G-Counters and merge incoming remote counter vectors during delta pull.
* **Verification Deliverable:** New frontend test suite `frontend/src/tests/crypto.test.ts` verifying that raw IndexedDB records contain ciphertext while repository getters return plaintext.

---

### 🧑‍💻 DEVELOPER 3: Frontend PWA, Conflict Workbench & UX Engineer
**Primary Mission:** Polish the user experience for rural health workers and build an intuitive conflict resolution workbench.

* **Task 3.1: Visual 3-Way Conflict Diff Viewer (`frontend/src/components/ConflictDiffViewer.tsx`)**
  * Enhance `ConflictsPage.tsx` with side-by-side visual diffs highlighting conflicting characters in red/green.
  * Add quick action buttons: "Accept Local A", "Accept Remote B", or "Combine Both (Comma Separated)".
* **Task 3.2: PWA Offline Shell & Install Banner**
  * Add an offline install prompt ("Install RelayNova to Homescreen for Full Offline Field Use").
  * Add a background sync animation showing pending outbox items clearing when connection returns.
* **Task 3.3: Patient Search & Filter Enhancements**
  * Add instant multi-field search (by Name, National ID, Phone, Village, and Blood Group) with zero lag over 5,000 local Dexie records.
* **Verification Deliverable:** Full cross-browser manual verification in Chrome, Firefox, and simulated mobile viewport.

---

### 🧑‍💻 DEVELOPER 4: QA Automation, Performance & Live Telemetry Lead
**Primary Mission:** Instrument real-time success metrics, run network throttling benchmarks, and build the jury demo chaos script.

* **Task 4.1: Live Telemetry Hook into Sync Engine (`frontend/src/offline/telemetry.ts`)**
  * Capture `syncStart`, `syncEnd`, `payloadSizeBytes`, and `recordCount` during every push and pull cycle.
  * Store telemetry records in Dexie `syncEvents` and calculate rolling averages for:
    * **Data Loss Rate (0.00%)**
    * **Sync Latency (ms)**
    * **Bytes per Sync (KB)**
    * **Conflict Accuracy (100%)**
* **Task 4.2: Connect Telemetry to `MetricsPage.tsx`**
  * Replace static calculation cards with live, reactive telemetry counters updated via `useLiveQuery`.
* **Task 4.3: Chaos Simulation Script (`scripts/chaos-sync.ts`)**
  * Build a standalone CLI script that spawns 10 virtual health worker instances concurrently writing edits to the same patient over intermittent simulated network links and asserts that zero records are silently lost.
* **Verification Deliverable:** `MetricsPage.tsx` actively displaying real-time metrics during sync, plus successful completion of the 10-node chaos script.

---

## 3. Milestone Timeline to Hackathon Delivery

| Milestone | Target Horizon | Objective | Success Gate |
| :--- | :--- | :--- | :--- |
| **M1: Baseline Verification** | **COMPLETE** | Phase 1-3 audit, HLC SaaS UI styling, full test pass | 34/34 tests pass; 4 audit docs finalized |
| **M2: Security & CRDTs** | Day 1 (Morning) | Dev 1 implements CRDTs; Dev 2 implements Web Crypto | `crdt.test.ts` & `crypto.test.ts` passing |
| **M3: UI Polish & Telemetry**| Day 1 (Afternoon)| Dev 3 polishes conflict diffs; Dev 4 wires live metrics | `MetricsPage` updates live on sync |
| **M4: Chaos & End-to-End**   | Day 2 (Morning) | Multi-device chaos test script & network throttling | Zero data loss under 50-worker test |
| **M5: Jury Showcase Dry Run**| Day 2 (Afternoon)| Final rehearsal of 3-minute offline/online/HLC demo | Video recorded; slides completed |
| **M6: Final Code Freeze**    | Day 2 (Evening) | Monorepo locked, tagged v1.0.0, submission uploaded | GitHub repository ready for jury review |

---
*Roadmap approved by Lead Principal Architect & Distributed Systems Engineer.*

