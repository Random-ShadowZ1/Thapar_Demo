# RelayNova — Encryption at Rest Security Architecture Specification
**Document ID:** PS05-SEC-001  
**Standard Baseline:** BIOS PS05 Master Blueprint (Section 14.4 & Work Package B)  
**Target Mechanism:** Authenticated AES-GCM-256 with PBKDF2 Key Derivation via Web Crypto API  
**Status:** Approved Architecture Specification  

---

## 1. Threat Model & Security Boundaries

### 1.1 In-Scope Threats (What This Protects Against)
1. **Device Theft / Physical Device Loss:** A community health worker's tablet or laptop is lost or stolen in the field. An attacker inspects the device storage (IndexedDB files, SQLite leveldb directories, or raw flash storage) while the browser process is terminated.
2. **Untrusted Shared Device / Multi-User Inspection:** Another user of the shared hardware browses local files, inspects disk caches, or attempts to read raw IndexedDB binaries.
3. **Forensic Disk Dumps & Decommissioned Storage:** Direct extraction of physical or unallocated sectors from storage media without authorization.

### 1.2 Out-of-Scope Limitations & Explicit Warnings
> [!WARNING]
> **No Client-Side Encryption Protects Against Full OS or In-Memory Compromise:**
> - **Active Memory Inspection:** If an attacker has root/admin shell access to a running browser process with an unlocked session, they can inspect memory to read plaintext or non-extractable keys.
> - **Malicious Browser Extensions / DOM Injections:** A compromised extension with `<all_urls>` permission can hook DOM events or prototype methods.
> - **Storing Raw Exportable Keys Alongside Ciphertext is Prohibited:** Persisting an exportable raw symmetric key into `localStorage` or `IndexedDB` alongside the ciphertext provides **zero cryptographic defense** against local inspection. RelayNova strictly rejects raw key persistence.

---

## 2. Cryptographic Architecture

```
+--------------------------------------------------------------------------------+
| User Passphrase / Clinic Key                                                    |
+--------------------------------------------------------------------------------+
                               |
                               v
+--------------------------------------------------------------------------------+
| PBKDF2-HMAC-SHA-256 (100,000 iterations, 32-byte cryptographically random salt) |
+--------------------------------------------------------------------------------+
                               |
                               v
+--------------------------------------------------------------------------------+
| Non-Extractable CryptoKey: AES-GCM 256-bit                                     |
+--------------------------------------------------------------------------------+
                               |
       +-----------------------+-----------------------+
       |                                               |
       v                                               v
[96-bit Unique Random IV/Nonce]            [Sensitive Clinical Payload]
       |                                               |
       +-----------------------+-----------------------+
                               |
                               v
+--------------------------------------------------------------------------------+
| AES-GCM Encrypt with 128-bit Authentication Tag                                |
+--------------------------------------------------------------------------------+
                               |
                               v
+--------------------------------------------------------------------------------+
| Versioned Ciphertext Envelope: { v: 1, iv, ciphertext, salt, canary }          |
+--------------------------------------------------------------------------------+
```

### 2.1 Key Derivation Function (KDF)
* **Algorithm:** PBKDF2 (`HMAC-SHA-256`).
* **Iterations:** `100,000` rounds (OWASP recommended baseline for browser runtimes, balancing brute-force resistance with mobile execution latency < 250ms).
* **Salt:** 32 bytes (256 bits) of cryptographically secure random bytes generated via `crypto.getRandomValues()`.
* **Derived Key:** AES-GCM 256-bit (`{ name: 'AES-GCM', length: 256 }`), created with `extractable: false`.

### 2.2 Authenticated Encryption (AES-GCM)
* **Algorithm:** AES-GCM (Galois/Counter Mode).
* **Key Length:** 256 bits.
* **Initialization Vector (IV/Nonce):** 96 bits (12 bytes) generated freshly via `crypto.getRandomValues()` for **every single encryption call**.
* **CRITICAL INVARIANT:** An IV is **never reused** with the same key. Reusing an IV in AES-GCM causes catastrophic loss of authenticity and plaintext confidentiality.
* **Authentication Tag:** 128 bits (16 bytes) appended to ciphertext, verified automatically by the Web Crypto implementation.

---

## 3. Data Classification: Encrypted vs. Plaintext Fields

To maintain high-performance offline indexing, delta synchronization, and causal conflict detection, RelayNova applies **Field-Level Envelope Encryption**:

| Field Name | Storage Treatment | Architectural Rationale |
|---|---|---|
| `patientId` | **Plaintext** | Primary key for IndexedDB indexing, sync routing, and change-log tracking. UUIDs leak no medical data. |
| `clinicId` | **Plaintext** | Multi-tenant scoping and sync partitioning. |
| `referenceCode` | **Plaintext** | Non-sensitive sequential token (e.g. `CL-0482`). |
| `revision` | **Plaintext** | Monotonic version integer required for optimistic concurrency and delta pulls. |
| `fieldRevisions` | **Plaintext** | Map of field-level version counters required for three-way conflict merging without decrypting payloads. |
| `syncStatus` | **Plaintext** | Queue state (`pending`, `synced`, `conflict`) required by the sync engine background worker. |
| `createdAt` / `updatedAt` | **Plaintext** | Timestamps required for TTL pruning and audit ordering. |
| `deletedAt` | **Plaintext** | Tombstone flag required to prevent deletion re-creation races. |
| **`fullName`** | 🔒 **ENCRYPTED** | Sensitive Personally Identifiable Information (PII). |
| **`dateOfBirth`** | 🔒 **ENCRYPTED** | Sensitive PII. |
| **`phone`** | 🔒 **ENCRYPTED** | Sensitive PII. |
| **`address`** / **`village`** | 🔒 **ENCRYPTED** | Sensitive PII (physical location of patient). |
| **`medicalNotes`** | 🔒 **ENCRYPTED** | Highly sensitive Protected Health Information (PHI). |
| **`allergies`** | 🔒 **ENCRYPTED** | Sensitive clinical data. |
| **`vitalValue` / `notes`** | 🔒 **ENCRYPTED** | Sensitive clinical observation values. |

---

## 4. Offline Key Management & Session Lifecycle

### 4.1 Unlock & Session Key Caching
1. **Locked State:** On initial app launch or page reload, the storage layer is **LOCKED**.
2. **Unlock Ceremony:**
   - The user inputs the clinic/worker passphrase.
   - The KDF derives the 256-bit `CryptoKey`.
   - The engine validates a **Canary Token** (a deterministic known token encrypted with the key). If decryption succeeds, the passphrase is authenticated.
   - The non-extractable `CryptoKey` is held exclusively in volatile JavaScript closure memory (`EncryptionSession`).
3. **Session Auto-Lock:**
   - The key is cleared from memory on worker logout, browser tab close, or after a configurable inactivity timeout (e.g. 15 minutes).
   - Once locked, any read of encrypted fields throws `StorageLockedError`.

### 4.2 Key Recovery Limitations
* **Zero-Backdoor Principle:** Because the key is derived strictly from the passphrase and salt, **lost passphrases cannot be recovered by the server or an administrator**.
* **Disaster Recovery:** Clinics must maintain an offline physical paper backup of their clinic master recovery phrase stored in a physical lockbox.

---

## 5. Impact on IndexedDB, Local Search, and Sync Protocol

### 5.1 Impact on Local Search & B-Tree Indexes
* Encrypted fields **cannot be indexed** via standard IndexedDB B-tree indexes (`db.patients.where('fullName').equals('Rohan')`).
* **RelayNova Search Strategy:**
  1. Primary navigation queries use unencrypted keys (`patientId`, `clinicId`, `syncStatus`, `updatedAt`).
  2. Free-text search on sensitive fields (patient name, notes) is performed **in-memory after authorized decryption of the active clinic working set**, preserving instantaneous reactive filtering via React.

### 5.2 Impact on Synchronization Protocol
* The synchronization protocol between client and server transmits operations securely over TLS (`HTTPS`).
* To preserve server-side field-level conflict detection (where the Express server inspects `changes.phone` vs `changes.address`), synchronization payloads are transmitted using authenticated TLS. The server commits canonical records to MongoDB Atlas (which uses MongoDB Atlas encryption at rest via WiredTiger AES-256).
* The local encryption layer protects the **local edge device storage** at rest.

---

## 6. Failure Handling & Tamper Resistance

* **Wrong Passphrase:** Fails canary validation immediately with `InvalidPassphraseError`. Zero data corrupted.
* **Tampered Ciphertext:** AES-GCM verifies the 128-bit authentication tag. If any byte of ciphertext or tag is modified, Web Crypto throws an OperationError, which the service surfaces as `DecryptionAuthenticationError`.
* **Corrupted Record:** Surfaced as an isolated record error without crashing the database or aborting synchronization of uncorrupted records.

