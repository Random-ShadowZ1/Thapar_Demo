# SyncBridge — Offline-First Health Records & Synchronization

> **BIOS Hackathon — Problem Statement 05:** Offline-First Sync for Last-Mile Health and Education  
> **Status:** Phase 1 Foundation Complete  
> **Master Blueprint:** [`BIOS_PS05_MASTER_BLUEPRINT.md`](./BIOS_PS05_MASTER_BLUEPRINT.md)  
> **Progress Report:** [`docs/PROGRESS.md`](./docs/PROGRESS.md)  
> **API Contract:** [`docs/API_CONTRACT.md`](./docs/API_CONTRACT.md)

---

## 1. Project Overview

**SyncBridge** is an offline-first healthcare record management and synchronization platform engineered for last-mile rural health clinics and community health workers operating under intermittent or absent internet connectivity.

Health workers can register patients, record vital observations, and modify existing files on local devices without network access. When connectivity is restored, SyncBridge merges concurrent updates, safely converges independent field edits, and surfaces explicit conflict records for manual review whenever sensitive fields collide.

---

## 2. Architecture Summary

SyncBridge enforces a **local-first consistency rule**:

```text
User Action (Create / Edit)
         │
         ▼
  Generate Client UUIDs
         │
         ▼
Atomic Local Transaction (IndexedDB via Dexie.js):
  - Save local working copy (patients / observations)
  - Append immutable mutation to Outbox (pendingOperations)
         │
         ▼
Sync Client Push (Phase 2):
  - Sends immutable operationId + payload to POST /api/v1/sync/push
  - MongoDB Atlas processes idempotency receipt + field-revision merge
         │
         ▼
Sync Client Pull (Phase 2):
  - Resumable delta pull using ordered sequence cursor
  - Convergence across replicas
```

* **Client Storage (Browser):** Dexie.js wrapping the browser's built-in IndexedDB. This is the UI's primary source of truth.
* **Server Storage (Cloud):** MongoDB Atlas using Mongoose with canonical revisioning and field-level last-changed revisions.
* **Write Mechanism:** Direct client-to-database writes are prohibited; all writes flow through client-generated immutable operations.

---

## 3. Technology Stack

### Backend
* **Runtime:** Node.js (v20+ LTS supported, tested on Node v24)
* **Framework:** Express.js + TypeScript (Strict mode)
* **Database:** MongoDB Atlas via Mongoose
* **Validation & Security:** Zod, Helmet, CORS, dotenv

### Frontend
* **Build Tool:** Vite + React (TypeScript)
* **Styling:** Tailwind CSS
* **Icons:** Lucide React
* **Routing:** React Router v6
* **Offline Client Storage:** Dexie.js (`dexie` + `dexie-react-hooks`) on IndexedDB

---

## 4. Repository Structure

```text
ProtoType/
├── BIOS_PS05_MASTER_BLUEPRINT.md   # Primary engineering specification
├── README.md                       # Project overview and run guide
├── package.json                    # Monorepo workspaces & convenience scripts
├── .gitignore                      # Hygiene rules (no secrets/node_modules)
├── docs/
│   ├── API_CONTRACT.md             # Implemented and planned API specs
│   └── PROGRESS.md                 # Detailed implementation status matrix
├── shared/                         # Canonical TypeScript contracts
│   ├── package.json
│   ├── tsconfig.json
│   └── src/
│       ├── contracts.ts            # DTOs: Patient, Observation, SyncOperation, etc.
│       └── index.ts
├── backend/                        # Express API & MongoDB backend
│   ├── package.json
│   ├── tsconfig.json
│   ├── .env.example
│   └── src/
│       ├── app.ts                  # Express application setup
│       ├── server.ts               # Server bootstrap & graceful shutdown
│       ├── config/
│       │   ├── env.ts              # Zod environment variable validation
│       │   └── db.ts               # Mongoose connection & readiness probes
│       ├── middleware/
│       │   ├── errorHandler.ts     # Centralized error response formatter
│       │   ├── notFoundHandler.ts  # 404 handler
│       │   └── validate.ts         # Zod schema validation middleware
│       ├── modules/
│       │   ├── health/             # GET /health and GET /ready
│       │   ├── patients/           # Mongoose Patient schema
│       │   ├── observations/       # Mongoose Observation schema
│       │   ├── sync/               # Sync endpoints (Phase 1 bootstrap + Phase 2 stubs)
│       │   └── demo/               # Seed status diagnostics
│       └── seed/
│           └── seedDemo.ts         # Idempotent fictional seed script
└── frontend/                       # Vite React TypeScript SPA
    ├── package.json
    ├── tsconfig.json
    ├── vite.config.ts
    ├── index.html
    └── src/
        ├── App.tsx                 # Client router with 7 operational views
        ├── main.tsx                # Client entrypoint & Dexie boot
        ├── components/layout/      # AppLayout & Responsive Navigation
        ├── offline/
        │   ├── db.ts               # Dexie.js IndexedDB schema & initialization
        │   ├── types.ts            # Local store types
        │   ├── fixtures.ts         # Strictly fictional development fixtures
        │   └── repository.ts       # Atomic local-first read/write repository
        └── pages/
            ├── DashboardPage.tsx   # Operational KPI cards & recent feed
            ├── PatientsPage.tsx    # Searchable patient registry & local forms
            ├── ObservationsPage.tsx# Append-only clinical observation timeline
            ├── ConflictsPage.tsx   # Side-by-side collision comparison preview
            ├── SyncLabPage.tsx     # Device status & Outbox queue inspection
            ├── MetricsPage.tsx     # Empirical verification cards (unmeasured in Phase 1)
            └── SettingsPage.tsx    # Device telemetry, storage quota, backend readiness
```

---

## 5. Installation Instructions

### Prerequisites
* Node.js v20.x or v22.x+ (Tested on Node v24.18.1)
* npm v10+ (Tested on npm 11.16.0)
* (Optional) MongoDB Atlas connection string or local MongoDB instance

### 1. Clone & Install Dependencies
Run from the repository root:

```bash
# Install all dependencies across shared, backend, and frontend
npm install
```

### 2. Configure Environment Variables

**Backend (`backend/.env`):**
Copy `backend/.env.example` to `backend/.env`:

```bash
cp backend/.env.example backend/.env
```

Edit `backend/.env`:
```dotenv
PORT=5000
NODE_ENV=development
# Set your MongoDB Atlas URI (or leave blank to run server in offline/unconnected mode):
MONGODB_URI=
CLIENT_ORIGINS=http://localhost:5173
DEMO_MODE=true
DEMO_CLINIC_ID=demo-clinic
```

*(Note: If `MONGODB_URI` is omitted, the Express server will boot normally and accurately report database readiness as unconfigured without crashing or inventing in-memory data.)*

**Frontend (`frontend/.env`):**
Copy `frontend/.env.example` to `frontend/.env`:

```bash
cp frontend/.env.example frontend/.env
```

---

## 6. How to Run the Application

You can run the backend and frontend independently or concurrently:

### Option A: Run Both Together
```bash
# Terminal 1: Backend
npm run dev:backend

# Terminal 2: Frontend
npm run dev:frontend
```

### Option B: Build and Run
```bash
# Build shared types, backend, and frontend
npm run build

# Start production backend server
npm run start --workspace=backend

# Preview frontend production build
npm run preview --workspace=frontend
```

### Seed Development Data (When MongoDB is Configured)
```bash
# Executes idempotent seed of 12 fictional patients and 7 observations
npm run seed:demo
```

Access the applications in your browser:
* **Frontend Dashboard:** [http://localhost:5173](http://localhost:5173)
* **Backend Health Check:** [http://localhost:5000/health](http://localhost:5000/health)
* **Backend Readiness Check:** [http://localhost:5000/ready](http://localhost:5000/ready)

---

## 7. Implemented Features (Phase 1)

* [x] **Modular Monorepo:** Clean separation of concerns with `@syncbridge/shared`, `@syncbridge/backend`, and `@syncbridge/frontend`.
* [x] **Express Backend Core:** Validated environment (`zod`), security middleware (`helmet`, `cors`), and centralized JSON error responses.
* [x] **Liveness Probe (`GET /health`):** Immediate process check without database dependency.
* [x] **Readiness Probe (`GET /ready`):** Real-time probe of MongoDB connectivity.
* [x] **Domain Models:** Canonical Mongoose models for `Patient` and `Observation` with revisions, field revisions, and tombstones.
* [x] **Idempotent Seed Script:** 12 fictional patients and 7 observations seeded without duplication.
* [x] **Dexie.js IndexedDB Integration:** Client-side persistence in the browser for `patients`, `observations`, `pendingOperations`, `conflicts`, and `syncMetadata`.
* [x] **Local-First Mutations:** Adding or editing patients updates Dexie and records an immutable operation in the Outbox.
* [x] **Navigable UI:** Clean SaaS interface with 7 operational pages (Dashboard, Patients, Observations, Conflicts, Sync Lab, Metrics, Settings).
* [x] **Storage & Connectivity Telemetry:** Live browser storage quota estimation (`navigator.storage.estimate`) and network detection (`navigator.onLine`).

---

## 8. Pending Features (Phase 2 & Phase 3)

* [ ] **Mutation Push Protocol (`POST /api/v1/sync/push`):** Server receipt verification and safe field-revision merging.
* [ ] **Delta Sync Pull Protocol (`GET /api/v1/sync/pull`):** Sequence-based cursor pagination.
* [ ] **Automatic Conflict Resolution API:** Committing human reviewer choices to canonical state.
* [ ] **Service Worker PWA Offline Shell:** Asset caching for offline reload (`vite-plugin-pwa`).
* [ ] **Automated Test Matrix Benchmarking:** Data loss rate, push latency, and payload byte measurements.
* [ ] **G-Counter CRDT:** Grow-only counter for submitted forms (Phase 3 stretch).

