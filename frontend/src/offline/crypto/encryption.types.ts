/**
 * Strong Types for Authenticated Encryption at Rest
 * BIOS Hackathon Problem Statement 05 - Work Package B
 */

export interface EncryptedEnvelope {
  /** Envelope format schema version */
  v: 1;
  /** Encryption algorithm */
  alg: 'AES-GCM-256';
  /** Key derivation function */
  kdf: 'PBKDF2-SHA256';
  /** PBKDF2 iteration count */
  iterations: number;
  /** Base64-encoded KDF salt (32 bytes) */
  salt: string;
  /** Base64-encoded Initialization Vector / Nonce (12 bytes / 96-bit) */
  iv: string;
  /** Base64-encoded Ciphertext (with 128-bit authentication tag appended) */
  ciphertext: string;
}

export interface CanaryRecord {
  id: 'canary';
  envelope: EncryptedEnvelope;
  createdAt: string;
}

export interface EncryptedPatientFields {
  fullName: string;
  dateOfBirth?: string;
  gender?: string;
  phone?: string;
  address?: string;
  village?: string;
  bloodGroup?: string;
  allergies?: string[];
  medicalNotes?: string;
  riskTag?: string;
  assignedWorkerId?: string;
}

export interface EncryptedPatientRecord {
  patientId: string;
  clinicId: string;
  referenceCode: string;
  revision: number;
  fieldRevisions: Record<string, number>;
  syncStatus: string;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  /** Encrypted envelope containing sensitive PII and PHI */
  encryptedData: EncryptedEnvelope;
}

