# RELAYNOVA — BUG REPORT & ARCHITECTURAL RISK REGISTER
**BIOS Hackathon | Problem Statement 05: Offline-First Sync for Last-Mile Health and Education**  
**Audit Date:** October 31, 2026 | **Severity Classification:** P0 (Blocker) to P3 (Minor/Optimization)

---

## Severity Definitions

* **P0 — Blocker:** Unusable system, data corruption, silent data loss, complete build or deployment failure.
* **P1 — Critical:** Major functionality failure, severe security risk, compliance violation, or missing core PS05 requirement without workaround.
* **P2 — Major:** Sub-optimal architectural behavior, non-blocking edge case bugs, incomplete telemetry, or missing secondary features.
* **P3 — Minor:** Visual inconsistencies, optimization opportunities, or code style/documentation enhancements.

---

## Active Risk & Defect Register

### BUG-01: Client-Side IndexedDB Lacks Encryption at Rest (P1 — Critical Security)
* **Component:** `frontend/src/offline/db.ts`, `frontend/src/offline/repository.ts`
* **Requirement Reference:** Section 14.1 ("Security and Encryption at Rest") of Master Blueprint.
* **Problem Description:** IndexedDB stores patient names, national IDs, phone numbers, and clinical observations in plaintext within the browser profile storage directory. While protected by browser origin isolation, physical theft or unauthorized access to an unlocked Android tablet or laptop exposes PHI (Protected Health Information).
* **Impact:** Regulatory non-compliance (HIPAA / GDPR / Indian Digital Personal Data Protection Act) if field tablets are lost or inspected.
* **Reproduction:** Inspect DevTools -> Application -> Storage -> IndexedDB -> `syncbridge_db` -> `patients`. Sensitive fields are visible as raw JSON.
* **Recommended Remediation:**
  1. Implement a Web Crypto API wrapper (`AES-GCM-256`) in `frontend/src/offline/crypto.ts`.
  2. Derive an encryption key from a local clinic passkey/PIN using PBKDF2.
  3. Encrypt sensitive fields (`nationalId`, `allergies`, `notes`, `contact`) before writing to Dexie; decrypt on retrieval.
* **Assigned To:** Developer 2 (Offline Client Engineer)
* **Scheduled Resolution:** Phase 4.1

---

### BUG-02: Live Telemetry Placeholders in Metrics Page (P2 — Major Measurability)
* **Component:** `frontend/src/pages/MetricsPage.tsx`
* **Requirement Reference:** PS05 Success Metrics (Data loss rate, latency, bytes per sync, conflict accuracy).
* **Problem Description:** The `MetricsPage.tsx` interface displays static cards with mathematical formulas and default placeholder text rather than subscribing to real-time latency timers and byte counters from the synchronization engine.
* **Impact:** In a live hackathon demonstration, the jury expects to see real-time microsecond sync latency and actual byte payloads update as records are synchronized.
* **Reproduction:** Navigate to `http://localhost:5173/metrics`. The values show "Not measured yet (run sync test)".
* **Recommended Remediation:**
  1. Create a `telemetryStore` in `frontend/src/offline/telemetry.ts` recording `durationMs`, `bytesPushed`, `bytesPulled`, and `timestamp` for every sync execution.
  2. Have `syncEngine.ts` record start/stop wall time (`performance.now()`) and compute payload byte lengths via `new TextEncoder().encode(JSON.stringify(payload)).length`.
  3. Subscribe `MetricsPage.tsx` to the Dexie `syncEvents` table to render live averages and charts.
* **Assigned To:** Developer 4 (QA Automation & Performance Lead)
* **Scheduled Resolution:** Phase 4.3

---

### BUG-03: CRDT Semantic Types Not Formally Implemented (P2 — Major Capability)
* **Component:** `@syncbridge/shared`, `backend/src/services/`
* **Requirement Reference:** Problem Statement Core Challenge: "CRDTs — Conflict-Free Replicated Data Types".
* **Problem Description:** Current multi-replica synchronization relies entirely on 3-way field-level revision vectors and explicit conflict generation. While this is medically correct for discrete clinical attributes, distributed counters (e.g. cumulative health clinic patient visit counts or community vaccination tallies) and distributed tag sets benefit from conflict-free convergence.
* **Impact:** The evaluation jury may specifically query how the system satisfies the "CRDT" prompt requirement.
* **Recommended Remediation:**
  1. Implement a state-based Grow-Only Counter (`GCounter`) in `@syncbridge/shared/src/crdt/gcounter.ts`.
  2. Implement an Observed-Remove Set (`ORSet`) for cumulative chronic condition tags in `@syncbridge/shared/src/crdt/orset.ts`.
  3. Expose a live CRDT demonstration card in `SyncLabPage.tsx` showcasing multi-worker counter merging.
* **Assigned To:** Developer 1 (Backend Distributed Sync) & Developer 2 (Offline Client)
* **Scheduled Resolution:** Phase 4.2

---

### BUG-04: Service Worker Cache Strategy Uses Defaults for Static Assets (P3 — Minor PWA)
* **Component:** `frontend/vite.config.ts`
* **Requirement Reference:** Section 3.2 ("Service Worker & PWA Caching Strategy").
* **Problem Description:** `vite-plugin-pwa` is configured with `generateSW` mode precaching core JS/CSS bundles (426 KiB). However, external fonts or future dynamic images could be subject to network fallbacks.
* **Impact:** In an air-gapped rural setting where a browser restarts with no cache priming of auxiliary assets, icons or fonts could fall back to system fallbacks.
* **Recommended Remediation:**
  1. Add explicit `workbox.runtimeCaching` rules in `vite.config.ts` targeting Google Fonts, icons, and asset schemas with `CacheFirst` strategies.
* **Assigned To:** Developer 3 (Frontend & PWA Engineer)
* **Scheduled Resolution:** Phase 4.5

---

### BUG-05: Sequential Integer Generation Under Distributed Multi-Region Scaling (P3 — Optimization)
* **Component:** `backend/src/models/sequence.model.ts`, `backend/src/services/sync.service.ts`
* **Requirement Reference:** Section 14.3 ("Idempotency and Network Failures").
* **Problem Description:** The pull sequence number uses an atomic `findOneAndUpdate({ $inc: { seq: 1 } })` on `SyncSequenceModel`. While perfectly serialized and ACID-safe on a single MongoDB primary replica set, if the backend were deployed in a distributed multi-region cluster across distinct continents without a unified primary, this sequence generator would become a synchronization bottleneck.
* **Impact:** None in standard MongoDB Atlas deployments (primary handles all writes); relevant only under distributed multi-master deployments.
* **Recommended Remediation:** Document this design choice in `API_CONTRACT.md` as standard centralized-sequencer architecture (similar to Kafka partition offsets or Postgres WAL sequences).
* **Assigned To:** Developer 1 (Backend Distributed Sync)
* **Scheduled Resolution:** Phase 4.7

---

## Resolved Defects Prior to Audit

| Defect | Severity | Root Cause | Fix Applied | Status |
| :--- | :--- | :--- | :--- | :--- |
| **RESOLVED-01** | **P1** | `HybridLogicalClock` ESM build error in Vite | `shared/package.json` was missing `"type": "module"`. | Added `"type": "module"` and rebuilt shared workspace. | **VERIFIED** |
| **RESOLVED-02** | **P2** | Unused variables triggering `tsc` error in backend | Unused model imports with `noUnusedLocals: true`. | Cleaned unused imports across 7 backend files. | **VERIFIED** |
| **RESOLVED-03** | **P3** | Dark theme mismatch in HLC component | `SyncLabPage.tsx` used dark indigo gradient instead of light SaaS card theme. | Refactored to clean white cards, slate border, and emerald accents. | **VERIFIED** |
| **RESOLVED-04** | **P2** | Missing `.env` path resolution during frontend tests | `syncEngine.test.ts` ran from `frontend/` without root `.env` path. | Injected explicit path to `backend/.env` in test setup. | **VERIFIED** |

