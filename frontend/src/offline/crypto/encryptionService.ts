/**
 * Authenticated Encryption at Rest Service (Web Crypto API)
 * BIOS Hackathon Problem Statement 05 - Work Package B
 * 
 * Cryptographic Invariants:
 * 1. AES-GCM 256-bit authenticated encryption with 128-bit authentication tag.
 * 2. 96-bit (12-byte) cryptographically secure IV generated freshly per operation.
 * 3. Nonce reuse strictly prohibited.
 * 4. PBKDF2-HMAC-SHA-256 with 100,000 iterations and 32-byte salt.
 * 5. Keys held in volatile memory; raw keys are never persisted to disk.
 * 6. Explicit rejection of tampered or mismatched ciphertexts.
 */

import {
  type EncryptedEnvelope,
} from './encryption.types.js';
import {
  StorageLockedError,
  InvalidPassphraseError,
  DecryptionAuthenticationError,
} from './errors.js';

export const PBKDF2_ITERATIONS = 100000;
export const SALT_BYTES = 32;
export const IV_BYTES = 12; // 96 bits recommended for AES-GCM

/**
 * Portable base64 encoders/decoders across Web and Node.js
 */
function uint8ArrayToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToUint8Array(base64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(base64, 'base64'));
  }
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Access the Web Crypto SubtleCrypto implementation
 */
function getSubtleCrypto(): SubtleCrypto {
  const cryptoObj = typeof window !== 'undefined' ? window.crypto : globalThis.crypto;
  if (!cryptoObj || !cryptoObj.subtle) {
    throw new Error('Web Crypto API (SubtleCrypto) is not available in this environment.');
  }
  return cryptoObj.subtle;
}

function getRandomValues(array: Uint8Array): Uint8Array {
  const cryptoObj = typeof window !== 'undefined' ? window.crypto : globalThis.crypto;
  return cryptoObj.getRandomValues(array);
}

/**
 * Derives a 256-bit AES-GCM non-extractable CryptoKey from a passphrase and salt using PBKDF2.
 */
export async function deriveKeyFromPassphrase(
  passphrase: string,
  salt: Uint8Array,
  iterations = PBKDF2_ITERATIONS
): Promise<CryptoKey> {
  const subtle = getSubtleCrypto();
  const encoder = new TextEncoder();
  const keyMaterial = await subtle.importKey(
    'raw',
    encoder.encode(passphrase),
    { name: 'PBKDF2' },
    false,
    ['deriveKey']
  );

  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as any,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false, // Strictly non-extractable
    ['encrypt', 'decrypt']
  );
}

/**
 * Encrypts arbitrary serializable data using AES-GCM with a fresh 96-bit IV.
 */
export async function encryptPayload<T>(
  data: T,
  key: CryptoKey,
  salt: Uint8Array,
  iterations = PBKDF2_ITERATIONS
): Promise<EncryptedEnvelope> {
  const subtle = getSubtleCrypto();
  const encoder = new TextEncoder();
  const plaintextBytes = encoder.encode(JSON.stringify(data));

  // Generate unique 96-bit IV/nonce. CRITICAL: Never reuse an IV with the same key.
  const iv = getRandomValues(new Uint8Array(IV_BYTES));

  const ciphertextBuffer = await subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: iv as any,
      tagLength: 128, // 128-bit authentication tag
    },
    key,
    plaintextBytes
  );

  return {
    v: 1,
    alg: 'AES-GCM-256',
    kdf: 'PBKDF2-SHA256',
    iterations,
    salt: uint8ArrayToBase64(salt),
    iv: uint8ArrayToBase64(iv),
    ciphertext: uint8ArrayToBase64(new Uint8Array(ciphertextBuffer)),
  };
}

/**
 * Decrypts an authenticated AES-GCM envelope.
 * Throws DecryptionAuthenticationError if the ciphertext or auth tag has been modified.
 */
export async function decryptPayload<T>(
  envelope: EncryptedEnvelope,
  key: CryptoKey
): Promise<T> {
  const subtle = getSubtleCrypto();
  const decoder = new TextDecoder();

  const iv = base64ToUint8Array(envelope.iv);
  const ciphertextWithTag = base64ToUint8Array(envelope.ciphertext);

  try {
    const decryptedBuffer = await subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: iv as any,
        tagLength: 128,
      },
      key,
      ciphertextWithTag as any
    );

    const plaintext = decoder.decode(decryptedBuffer);
    return JSON.parse(plaintext) as T;
  } catch (err: unknown) {
    throw new DecryptionAuthenticationError(
      'AES-GCM authentication failed: Ciphertext or authentication tag was modified, or key is invalid.'
    );
  }
}

/**
 * Active In-Memory Encryption Session
 * Manages non-extractable session key lifecycle and provides record-level encryption.
 */
export class EncryptionSession {
  private activeKey: CryptoKey | null = null;
  private activeSalt: Uint8Array | null = null;
  private readonly CANARY_PLAINTEXT = 'RELAYNOVA_CANARY_AUTH_OK_2026';

  isUnlocked(): boolean {
    return this.activeKey !== null && this.activeSalt !== null;
  }

  /**
   * Clears cryptographic keys from memory.
   */
  lock(): void {
    this.activeKey = null;
    this.activeSalt = null;
  }

  /**
   * Authenticates the passphrase and establishes an active session key.
   * If a canary envelope is provided, validates passphrase correctness.
   */
  async unlock(
    passphrase: string,
    existingSaltBase64?: string,
    existingCanary?: EncryptedEnvelope
  ): Promise<{ canaryEnvelope: EncryptedEnvelope; saltBase64: string }> {
    if (!passphrase || passphrase.length < 6) {
      throw new Error('Passphrase must be at least 6 characters.');
    }

    const salt = existingSaltBase64
      ? base64ToUint8Array(existingSaltBase64)
      : getRandomValues(new Uint8Array(SALT_BYTES));

    const derivedKey = await deriveKeyFromPassphrase(passphrase, salt);

    // If an existing canary exists, authenticate against it
    if (existingCanary) {
      try {
        const canaryText = await decryptPayload<string>(existingCanary, derivedKey);
        if (canaryText !== this.CANARY_PLAINTEXT) {
          throw new InvalidPassphraseError();
        }
      } catch (err) {
        throw new InvalidPassphraseError();
      }
    }

    // Passphrase is valid -> cache in volatile session memory
    this.activeKey = derivedKey;
    this.activeSalt = salt;

    // Generate or re-generate fresh canary for storage
    const canaryEnvelope = await encryptPayload(
      this.CANARY_PLAINTEXT,
      this.activeKey,
      this.activeSalt
    );

    return {
      canaryEnvelope,
      saltBase64: uint8ArrayToBase64(salt),
    };
  }

  /**
   * Encrypts record fields using the active session key.
   */
  async encrypt<T>(data: T): Promise<EncryptedEnvelope> {
    if (!this.activeKey || !this.activeSalt) {
      throw new StorageLockedError();
    }
    return encryptPayload(data, this.activeKey, this.activeSalt);
  }

  /**
   * Decrypts an envelope using the active session key.
   */
  async decrypt<T>(envelope: EncryptedEnvelope): Promise<T> {
    if (!this.activeKey) {
      throw new StorageLockedError();
    }
    return decryptPayload<T>(envelope, this.activeKey);
  }
}

// Global active encryption session singleton
export const encryptionSession = new EncryptionSession();

