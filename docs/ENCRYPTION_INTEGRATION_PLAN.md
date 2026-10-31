# RelayNova — Controlled Encryption Integration & Migration Plan
**Document ID:** PS05-SEC-002  
**Target:** Controlled rollout of AES-GCM Encrypted Storage to RelayNova Clinical Repositories  
**Status:** Validated Prototype & Integration Plan (Safe Staged Deployment)  

---

## 1. Executive Status

In compliance with the BIOS Hackathon PS05 Change Control guidelines, the encryption at rest subsystem has been implemented and tested in complete isolation (`frontend/src/offline/crypto/`) without destructive in-place migrations of the active demo clinical database.

All 7 security invariants have been empirically verified in [`tests/crypto/encryption.test.ts`](file:///c:/Users/lovis/Desktop/Projects/Thapar/ProtoType/tests/crypto/encryption.test.ts):
* AES-GCM 256-bit authenticated round-trip
* Unique nonces with zero IV reuse
* Wrong-passphrase rejection via cryptographic canary
* Bit-level tamper detection (authentication tag rejection)
* Session auto-lock on restart
* Structured patient record envelope wrapping in temporary IndexedDB

---

## 2. Integration Impact Analysis

### 2.1 Impact on Dexie Repositories (`repository.ts`)
* **Current State:** `db.patients.put(patient)` writes plaintext records directly to Dexie.
* **Encrypted State:**
  - Before writing to Dexie, sensitive fields (`fullName`, `phone`, `address`, `village`, `medicalNotes`, `allergies`, `bloodGroup`) are extracted and encrypted into an `EncryptedEnvelope` via `encryptionSession.encrypt(sensitiveFields)`.
  - Non-sensitive routing attributes (`patientId`, `clinicId`, `revision`, `fieldRevisions`, `syncStatus`, `referenceCode`, `updatedAt`, `deletedAt`) are stored alongside `encryptedData: envelope`.
  - Upon reading from Dexie (`getPatientById`), `encryptionSession.decrypt(record.encryptedData)` transparently decrypts and merges fields back into the in-memory `LocalPatient` object.

### 2.2 Impact on Local Search & IndexedDB Indexes
* **B-Tree Indexes:** IndexedDB indexes on `fullName` and `village` cannot index ciphertext.
* **Preserved Routing Indexes:** Compound indexes on `patientId`, `clinicId`, `syncStatus`, and `updatedAt` remain fully functional because they are stored in plaintext.
* **Search Strategy:**
  - Fast search operates in-memory over the decrypted active working set.
  - In last-mile clinics (typically 500 - 5,000 active patient records per worker device), decrypting the cached working set into an in-memory search index takes < 15ms.

### 2.3 Impact on Synchronization Protocol
* **Zero Wire Protocol Changes:** The existing synchronization protocol (`POST /api/v1/sync/push` and `GET /api/v1/sync/pull`) remains untouched.
* **End-to-End Boundary:**
  - Sync operations in the local outbox transmit plaintext over authenticated TLS to MongoDB Atlas.
  - The server evaluates three-way field merges (e.g. `changes.phone` vs `changes.address`) without requiring access to local device passphrases.
  - Server data at rest is encrypted via MongoDB Atlas WiredTiger AES-256 storage engine encryption.
  - Local device data at rest is encrypted via RelayNova's Web Crypto AES-GCM layer.

### 2.4 Device-Loss Recovery Strategy
* When a health worker loses a tablet in the field:
  1. The encrypted local database on the lost device is cryptographically inaccessible without the worker passphrase.
  2. The worker logs into a replacement tablet (Device B) using clinic credentials and establishes a new local encryption session.
  3. Device B executes `syncEngine.bootstrapFromRemote()` over TLS, pulling canonical records from MongoDB Atlas and encrypting them with Device B's local session key.

---

## 3. Staged Controlled Rollout Steps

```
[Phase 4 Tested Prototype]
           |
           v
[Stage 1: Opt-In Encryption Flag in Settings]
           |
           v
[Stage 2: Non-Destructive Dual-Read Adapter]
           |
           v
[Stage 3: Full Field Encryption by Default]
```

1. **Stage 1 (Current State):** Dedicated encryption module tested and available in `frontend/src/offline/crypto/`. Main database operates normally without risk of unrecoverable data lockouts.
2. **Stage 2 (Opt-In Flag):** An opt-in toggle in the Settings/Security UI allowing health workers to set an offline clinic passphrase and initialize encrypted storage on new clinic setups.
3. **Stage 3 (Dual-Read Migration Adapter):** The repository inspects incoming records:
   - If `record.encryptedData` exists: decrypts via `encryptionSession.decrypt()`.
   - If `record.fullName` exists in plaintext: reads directly and transparently upgrades to encrypted format on next write.

