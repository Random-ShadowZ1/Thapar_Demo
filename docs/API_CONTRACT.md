# SyncBridge API Contract Specification

> **Base URL:** `/api/v1`  
> **Standard Format:** JSON  
> **Standard Success:** `{ "success": true, "data": { ... }, "meta": { ... } }`  
> **Standard Error:** `{ "success": false, "error": { "code": "...", "message": "...", "fields": { ... } } }`

---

## 1. System & Health Endpoints

### 1.1 Server Health (Liveness)
* **Status:** **IMPLEMENTED (Phase 1)**
* **Endpoint:** `GET /health`
* **Purpose:** Process liveness probe. Indicates the Express process is active and accepting connections. Does not touch the database.
* **Success Response (`200 OK`):**
```json
{
  "success": true,
  "data": {
    "status": "healthy",
    "uptime": 128.45,
    "timestamp": "2026-10-31T08:50:00.000Z",
    "environment": "development"
  }
}
```

### 1.2 System Readiness (Readiness)
* **Status:** **IMPLEMENTED (Phase 1)**
* **Endpoint:** `GET /ready`
* **Purpose:** Dependency readiness probe. Tests MongoDB connection state.
* **Success Response (`200 OK`):**
```json
{
  "success": true,
  "data": {
    "status": "ready",
    "database": {
      "state": "connected",
      "host": "cluster0.mongodb.net"
    },
    "timestamp": "2026-10-31T08:50:00.000Z"
  }
}
```
* **Degraded Response (`503 Service Unavailable`):**
```json
{
  "success": false,
  "error": {
    "code": "DATABASE_NOT_READY",
    "message": "Database is not connected. Current state: disconnected"
  }
}
```

---

## 2. Synchronization Protocol Endpoints

### 2.1 Sync Bootstrap
* **Status:** **IMPLEMENTED (Phase 3)**
* **Endpoint:** `GET /api/v1/sync/bootstrap`
* **Query Parameters:**
  * `clinicId` (string, required): Clinic tenant identifier.
* **Purpose:** Returns canonical records, observations, and initial watermark cursor for a new or restored device replica.
* **Response (`200 OK`):**
```json
{
  "success": true,
  "data": {
    "clinicId": "demo-clinic",
    "serverTime": "2026-10-31T08:50:00.000Z",
    "watermarkCursor": "15",
    "patients": [ ... ],
    "observations": [ ... ]
  }
}
```

### 2.2 Sync Push Operation
* **Status:** **IMPLEMENTED (Phase 3)**
* **Endpoint:** `POST /api/v1/sync/push`
* **Headers:** `Content-Type: application/json`
* **Payload:**
```json
{
  "operation": {
    "operationId": "018f3a22-38d4-724d-8622-c32ab5141b71",
    "deviceId": "device-worker-a",
    "clinicId": "demo-clinic",
    "entityId": "p-101-demo-stable",
    "entityType": "patient",
    "kind": "PATIENT_UPDATE",
    "baseRevision": 4,
    "changes": {
      "phone": "0000000999"
    },
    "createdAtClient": "2026-10-31T08:45:00.000Z"
  }
}
```
* **Success Applied Response (`200 OK`):**
```json
{
  "success": true,
  "data": {
    "operationId": "018f3a22-38d4-724d-8622-c32ab5141b71",
    "status": "applied",
    "entityId": "p-101-demo-stable",
    "serverRevision": 5,
    "record": { ... }
  }
}
```
* **Duplicate / Idempotent Response (`200 OK`):**
```json
{
  "success": true,
  "data": {
    "operationId": "018f3a22-38d4-724d-8622-c32ab5141b71",
    "status": "duplicate",
    "entityId": "p-101-demo-stable",
    "message": "Operation already applied"
  }
}
```
* **Field Collision Conflict Response (`200 OK`):**
```json
{
  "success": true,
  "data": {
    "operationId": "018f3a22-38d4-724d-8622-c32ab5141b71",
    "status": "conflict",
    "entityId": "p-101-demo-stable",
    "conflict": {
      "conflictId": "cnf-90214",
      "conflictingField": "phone",
      "baseRevision": 4,
      "serverRevision": 5,
      "serverValue": "0000000111",
      "proposedValue": "0000000999"
    }
  }
}
```

### 2.3 Sync Pull (Delta Changes)
* **Status:** **IMPLEMENTED (Phase 3)**
* **Endpoint:** `GET /api/v1/sync/pull`
* **Query Parameters:**
  * `cursor` (string, optional): Current replica sequence cursor.
  * `limit` (integer, optional, default: 25, max: 100): Page batch size.
  * `clinicId` (string, required): Clinic tenant identifier.
* **Success Response (`200 OK`):**
```json
{
  "success": true,
  "data": {
    "changes": [
      {
        "changeId": "chg-1002",
        "entityType": "patient",
        "entityId": "p-101-demo-stable",
        "action": "update",
        "record": { ... },
        "revision": 5,
        "committedAt": "2026-10-31T08:48:00.000Z"
      }
    ],
    "nextCursor": "2",
    "hasMore": false
  }
}
```

---

## 3. Conflict Resolution Endpoints

### 3.1 List Open Conflicts
* **Status:** **IMPLEMENTED (Phase 3)**
* **Endpoint:** `GET /api/v1/conflicts`
* **Query Parameters:** `clinicId` (string, required), `status` (string, optional: `open` | `resolved`)

### 3.2 Resolve Conflict
* **Status:** **IMPLEMENTED (Phase 3)**
* **Endpoint:** `POST /api/v1/conflicts/:conflictId/resolve`
* **Payload:**
```json
{
  "resolutionOperationId": "018f3a44-...",
  "choice": "useProposed",
  "expectedRevision": 5,
  "customValue": null
}
```
* **Success Response (`200 OK`):**
```json
{
  "success": true,
  "data": {
    "conflictId": "cnf-90214",
    "status": "resolved",
    "entityId": "p-101-demo-stable",
    "resolvedRevision": 6,
    "record": { ... }
  }
}
```

---

## 4. Diagnostics & Seed (Development Only)

### 4.1 Demo Seed Status
* **Status:** **IMPLEMENTED (Phase 1)**
* **Endpoint:** `GET /api/v1/demo/seed-status`
* **Purpose:** Informs developer if the database contains seeded fixture records.
* **Access:** Restricted in non-development environments.

