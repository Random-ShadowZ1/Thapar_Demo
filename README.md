# SyncBridge — Offline-First Health Records & Synchronization

> **BIOS Hackathon — Problem Statement 05:** Offline-First Sync for Last-Mile Health and Education  
> **Status:** Phase 3 Bidirectional Synchronization & Conflict Resolution Active  
> **Master Blueprint:** [`BIOS_PS05_MASTER_BLUEPRINT.md`](./BIOS_PS05_MASTER_BLUEPRINT.md)  
> **Progress Report:** [`docs/PROGRESS.md`](./docs/PROGRESS.md)  
> **API Contract:** [`docs/API_CONTRACT.md`](./docs/API_CONTRACT.md)

---

## 1. Project Overview

**SyncBridge** is an offline-first healthcare record management and synchronization platform engineered for last-mile rural health clinics and community health workers operating under intermittent or absent internet connectivity.

Health workers can register patients, record vital observations, and modify existing files on local devices without network access. When connectivity is restored, SyncBridge merges concurrent updates, safely converges independent field edits, and surfaces explicit conflict records for clinical review whenever sensitive fields collide.

---

## 2. Architecture & Data Flow

SyncBridge enforces a **local-first consistency rule**:

```text
User Action (Create / Edit)
         │
         ▼
  Generate Client UUIDs (Stable Entity & Operation IDs)
         │
         ▼
Atomic Local Transaction (IndexedDB via Dexie.js):
  - Save local working copy (patients / observations)
  - Append immutable mutation to Outbox (pendingOperations)
         │
         ▼
Sync Client Push (POST /api/v1/sync/push):
  - Sends immutable operationId + payload to Express
  - MongoDB Atlas enforces receipt idempotency (clinicId, operationId)
  - Evaluates field-level revisions:
      * Case A: Non-overlapping edits merged safely
      * Case B: Overlapping edits surface explicit Conflict
      * Case C: Delete-vs-Edit surfaces conflict without silent loss
  - Atomically logs change to durable ChangeLog with monotonic sequence
         │
         ▼
Sync Client Pull (GET /api/v1/sync/pull?cursor=...):
  - Ordered delta stream retrieval using gap-free sequence cursor
  - Convergence across distributed replicas
  - Preserves local unsynchronized edits
```

* **Client Storage (Browser):** Dexie.js wrapping the browser's built-in IndexedDB. This is the UI's primary source of truth.
* **Server Storage (Cloud):** MongoDB Atlas using Mongoose with canonical revisioning and field-level last-changed revisions.
* **Progressive Web App (PWA):** `vite-plugin-pwa` precaches app shell and static assets for true offline reloads. API routes are strictly excluded from service worker caching so clinical data lives only in IndexedDB.
* **Write Mechanism:** Direct client-to-database writes are prohibited; all writes flow through client-generated immutable operations.

---

## 3. Technology Stack

### Backend
* **Runtime:** Node.js (v20+ LTS supported, tested on Node v24)
* **Framework:** Express.js + TypeScript (Strict mode)
* **Database:** MongoDB Atlas via Mongoose
* **Validation & Security:** Zod, Helmet, CORS, dotenv

### Frontend
* **Build Tool:** Vite + React (TypeScript) + `vite-plugin-pwa`
* **Offline Database:** Dexie.js (v4) wrapping IndexedDB
* **Styling:** Tailwind CSS + Lucide React icons
* **Routing:** React Router v6

### Shared Contract Layer
* Typed TypeScript DTOs and interfaces shared between backend and frontend workspaces.

---

## 4. Quick Start & Running the Application

### Prerequisites
* Node.js v20+ and npm v10+
* MongoDB Atlas Cluster (Connected: `syncbridge` database)

### Running Backend and Frontend
The backend runs on port `5000` and the frontend runs on port `5173`.

```bash
# Start Express backend server (port 5000)
npm run dev:backend

# Start Vite frontend dev server (port 5173)
npm run dev:frontend
```

Open your browser at **`http://localhost:5173`**.

---

## 5. Verification & Testing

### Run All Monorepo Automated Tests (34 passing)
```bash
npm test
```

### Test Suite Breakdown
1. **Backend Tests (`npm run test:backend` — 20 passing):**
   * Liveness probe (`GET /health`)
   * Readiness probe (`GET /ready`) connected to MongoDB Atlas
   * Idempotent seed status (`GET /api/v1/demo/seed-status`)
   * Initial bootstrap (`GET /api/v1/sync/bootstrap`)
   * Push mutation execution (`POST /api/v1/sync/push`)
   * Idempotency receipt verification (duplicate detection)
   * Idempotency key reuse detection (`409 IDEMPOTENCY_KEY_REUSED`)
   * Case A: Non-overlapping field merge
   * Case B: Overlapping field collision detection
   * Case C: Delete-vs-Edit collision handling
   * Conflict resolution commit (`POST /api/v1/conflicts/:id/resolve`)
   * Delta change-log pull (`GET /api/v1/sync/pull`)
2. **Frontend Tests (`npm run test:frontend` — 14 passing):**
   * Atomic local transactions and outbox creation
   * Rollback safety
   * Stable operation identifiers and persistent device identity
   * Multi-worker bidirectional replication between isolated IndexedDB databases
   * Safe replay of acknowledged operations
   * Cross-device delta pull propagation
   * Non-overlapping field convergence
   * Protection of unsynchronized local edits during remote pull

---

## 6. Multi-Profile Testing Instructions

To demonstrate offline sync and conflict reconciliation on a single computer:

1. **Worker A:**
   * Open `http://localhost:5173` in a standard browser window.
   * Add a new patient or edit a phone number while offline.
   * Click **Sync Now** to push changes to MongoDB Atlas.
2. **Worker B:**
   * Open `http://localhost:5173` in an **Incognito Window** (or a separate Chrome profile).
   * A distinct persistent Device ID is automatically assigned.
   * Click **Sync Now** — Worker B pulls Worker A's changes immediately!
3. **Simulating a Conflict:**
   * Set network to Offline in DevTools for both windows.
   * In Worker A: Change a patient's village to `"Kalka North"`.
   * In Worker B: Change the same patient's village to `"Pinjore South"`.
   * Turn network back online.
   * Worker A clicks **Sync Now** (accepted).
   * Worker B clicks **Sync Now** (conflict surfaced!).
   * Open the **Conflicts** tab in Worker B to review side-by-side values and commit an authoritative resolution.

## Demo preparation (Hinglish)

Start with [the pitch and viva guide](docs/PROJECT_EXPLAINED_HINGLISH.md). See [verified demo changes and limits](docs/DEMO_CHANGELOG.md) for the latest work.

Latest guided presentation: [simple Hinglish rehearsal](docs/DEMO_REHEARSAL_HINGLISH.md), with the full-form independent-field edit fix and clear live-demo versus saved-test evidence.
