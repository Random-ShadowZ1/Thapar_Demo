/**
 * Authenticated Encryption at Rest Verification Suite
 * BIOS Hackathon Problem Statement 05 - Work Package B
 * 
 * Verifies:
 * 1. Round-trip authenticated encryption/decryption (AES-GCM-256 + PBKDF2).
 * 2. Ciphertext randomization (unique nonce per encryption; no nonce reuse).
 * 3. Wrong-key / wrong-passphrase failure rejection.
 * 4. Tampered-ciphertext rejection (altering a single byte throws DecryptionAuthenticationError).
 * 5. Offline unlock mechanism via key verification canary.
 * 6. Browser restart / lock behavior (session wipe, re-authentication).
 * 7. Storage in a separate temporary IndexedDB database (zero interference with main DB).
 * 8. Zero plaintext leakage of sensitive fields in envelope metadata.
 */

import test from 'node:test';
import assert from 'node:assert';
import 'fake-indexeddb/auto';
import Dexie, { type Table } from 'dexie';
import {
  deriveKeyFromPassphrase,
  encryptPayload,
  decryptPayload,
  EncryptionSession,
  SALT_BYTES,
  IV_BYTES,
} from '../../frontend/src/offline/crypto/encryptionService.js';
import {
  StorageLockedError,
  InvalidPassphraseError,
  DecryptionAuthenticationError,
} from '../../frontend/src/offline/crypto/errors.js';
import type {
  EncryptedEnvelope,
  EncryptedPatientFields,
  EncryptedPatientRecord,
} from '../../frontend/src/offline/crypto/encryption.types.js';

// Dedicated isolated test database for Encryption at Rest
class TestEncryptedDatabase extends Dexie {
  patients!: Table<EncryptedPatientRecord, string>;
  securityConfig!: Table<{ id: string; canary: EncryptedEnvelope; saltBase64: string }, string>;

  constructor(name: string) {
    super(name);
    this.version(1).stores({
      patients: 'patientId, clinicId, referenceCode, syncStatus, revision, updatedAt',
      securityConfig: 'id',
    });
  }
}

test('Encryption at Rest Work Package B — AES-GCM & Web Crypto Verification', async (t) => {
  const TEST_PASSPHRASE = 'ClinicalPassphrase2026!#';
  const WRONG_PASSPHRASE = 'WrongPassword999';

  await t.test('1. Round-Trip Authenticated Encryption and Decryption', async () => {
    const salt = globalThis.crypto.getRandomValues(new Uint8Array(SALT_BYTES));
    const key = await deriveKeyFromPassphrase(TEST_PASSPHRASE, salt);

    const sensitiveClinicalData: EncryptedPatientFields = {
      fullName: 'Aarav Sharma',
      dateOfBirth: '1985-04-12',
      phone: '+91-9876543210',
      address: 'House 42, Village Mehmoodpur',
      village: 'Mehmoodpur',
      bloodGroup: 'B+',
      allergies: ['Penicillin', 'Ciprofloxacin'],
      medicalNotes: 'Type 2 Diabetes under active Metformin therapy. Routine blood glucose monitoring required.',
    };

    // Encrypt
    const envelope = await encryptPayload(sensitiveClinicalData, key, salt);

    assert.strictEqual(envelope.v, 1);
    assert.strictEqual(envelope.alg, 'AES-GCM-256');
    assert.strictEqual(envelope.kdf, 'PBKDF2-SHA256');
    assert.ok(envelope.iv.length > 0, 'IV must be present');
    assert.ok(envelope.ciphertext.length > 0, 'Ciphertext must be present');

    // Decrypt
    const decrypted = await decryptPayload<EncryptedPatientFields>(envelope, key);

    assert.strictEqual(decrypted.fullName, sensitiveClinicalData.fullName);
    assert.strictEqual(decrypted.bloodGroup, sensitiveClinicalData.bloodGroup);
    assert.deepStrictEqual(decrypted.allergies, sensitiveClinicalData.allergies);
    assert.strictEqual(decrypted.medicalNotes, sensitiveClinicalData.medicalNotes);
  });

  await t.test('2. Ciphertext Randomization & Zero Nonce Reuse', async () => {
    const salt = globalThis.crypto.getRandomValues(new Uint8Array(SALT_BYTES));
    const key = await deriveKeyFromPassphrase(TEST_PASSPHRASE, salt);
    const plaintext = { data: 'Constant Medical Observation Value' };

    // Encrypt same plaintext twice
    const envelope1 = await encryptPayload(plaintext, key, salt);
    const envelope2 = await encryptPayload(plaintext, key, salt);

    // Nonces MUST be unique
    assert.notStrictEqual(
      envelope1.iv,
      envelope2.iv,
      'Crucial AES-GCM requirement: Two encryptions must never reuse the same IV'
    );

    // Ciphertexts MUST be different due to distinct nonces
    assert.notStrictEqual(
      envelope1.ciphertext,
      envelope2.ciphertext,
      'Identical plaintext must produce completely randomized ciphertexts'
    );

    // Both must decrypt cleanly to the original plaintext
    const dec1 = await decryptPayload(envelope1, key);
    const dec2 = await decryptPayload(envelope2, key);
    assert.deepStrictEqual(dec1, plaintext);
    assert.deepStrictEqual(dec2, plaintext);
  });

  await t.test('3. Wrong Key / Wrong Passphrase Rejection', async () => {
    const salt = globalThis.crypto.getRandomValues(new Uint8Array(SALT_BYTES));
    const correctKey = await deriveKeyFromPassphrase(TEST_PASSPHRASE, salt);
    const wrongKey = await deriveKeyFromPassphrase(WRONG_PASSPHRASE, salt);

    const secretData = { diagnosis: 'Confidential Diagnosis' };
    const envelope = await encryptPayload(secretData, correctKey, salt);

    // Decrypting with wrong key MUST throw DecryptionAuthenticationError
    await assert.rejects(
      async () => {
        await decryptPayload(envelope, wrongKey);
      },
      (err: any) => {
        assert.ok(err instanceof DecryptionAuthenticationError);
        return true;
      },
      'Attempting decryption with a mismatched key must be rejected by AES-GCM'
    );
  });

  await t.test('4. Tampered Ciphertext Rejection (Cryptographic Authentication)', async () => {
    const salt = globalThis.crypto.getRandomValues(new Uint8Array(SALT_BYTES));
    const key = await deriveKeyFromPassphrase(TEST_PASSPHRASE, salt);

    const secretData = { amount: 1000, sensitiveNote: 'Safe data' };
    const envelope = await encryptPayload(secretData, key, salt);

    // Tamper with one character in the base64 ciphertext
    const rawCiphertext = Buffer.from(envelope.ciphertext, 'base64');
    rawCiphertext[rawCiphertext.length - 2] ^= 0x01; // Flip 1 bit in ciphertext/tag
    const tamperedEnvelope: EncryptedEnvelope = {
      ...envelope,
      ciphertext: rawCiphertext.toString('base64'),
    };

    // AES-GCM authentication tag verification MUST fail
    await assert.rejects(
      async () => {
        await decryptPayload(tamperedEnvelope, key);
      },
      (err: any) => {
        assert.ok(err instanceof DecryptionAuthenticationError);
        return true;
      },
      'Altering a single bit in ciphertext must cause AES-GCM tag verification to fail'
    );
  });

  await t.test('5. Offline Key Verification Canary & Passphrase Authentication', async () => {
    const session = new EncryptionSession();
    assert.strictEqual(session.isUnlocked(), false);

    // First unlock (setup phase)
    const { canaryEnvelope, saltBase64 } = await session.unlock(TEST_PASSPHRASE);
    assert.strictEqual(session.isUnlocked(), true);

    // Lock session (simulates user lock or idle timeout)
    session.lock();
    assert.strictEqual(session.isUnlocked(), false);

    // Attempting to encrypt while locked must throw StorageLockedError
    await assert.rejects(async () => {
      await session.encrypt({ test: 1 });
    }, StorageLockedError);

    // Unlock with WRONG passphrase must fail canary validation and throw InvalidPassphraseError
    await assert.rejects(async () => {
      await session.unlock(WRONG_PASSPHRASE, saltBase64, canaryEnvelope);
    }, InvalidPassphraseError);
    assert.strictEqual(session.isUnlocked(), false, 'Session must remain locked after bad passphrase');

    // Unlock with CORRECT passphrase succeeds
    await session.unlock(TEST_PASSPHRASE, saltBase64, canaryEnvelope);
    assert.strictEqual(session.isUnlocked(), true);

    const testSecret = { note: 'Field health visit' };
    const encrypted = await session.encrypt(testSecret);
    const decrypted = await session.decrypt<typeof testSecret>(encrypted);
    assert.deepStrictEqual(decrypted, testSecret);
  });

  await t.test('6. Isolated IndexedDB Database Storage Verification', async () => {
    const dbName = `test_encrypted_db_${Date.now()}`;
    const testDb = new TestEncryptedDatabase(dbName);
    const session = new EncryptionSession();

    // 1. Setup session and write security canary
    const { canaryEnvelope, saltBase64 } = await session.unlock(TEST_PASSPHRASE);
    await testDb.securityConfig.put({
      id: 'canary',
      canary: canaryEnvelope,
      saltBase64,
    });

    // 2. Store encrypted patient record
    const patientId = 'pat-enc-001';
    const clinicalFields: EncryptedPatientFields = {
      fullName: 'Sunita Devi',
      dateOfBirth: '1979-11-23',
      phone: '9876501234',
      address: 'Near Water Tank, Ward 3',
      village: 'Ludhiana Rural',
      medicalNotes: 'Hypertension stage 1. Prescribed Amlodipine 5mg daily.',
    };

    const encryptedData = await session.encrypt(clinicalFields);

    // Wrap into IndexedDB record: Indexing fields are stored in plaintext, clinical fields are ciphertext
    const recordToStore: EncryptedPatientRecord = {
      patientId,
      clinicId: 'demo-clinic',
      referenceCode: 'CL-0912',
      revision: 1,
      fieldRevisions: { fullName: 1, medicalNotes: 1 },
      syncStatus: 'synced',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      deletedAt: null,
      encryptedData,
    };

    await testDb.patients.put(recordToStore);

    // 3. Inspect raw IndexedDB record to verify zero plaintext leakage
    const rawStoredRecord = await testDb.patients.get(patientId);
    assert.ok(rawStoredRecord);

    // Verify sensitive clinical strings DO NOT appear anywhere in the raw record object
    const rawSerialized = JSON.stringify(rawStoredRecord);
    assert.ok(!rawSerialized.includes('Sunita Devi'), 'Plaintext name must not leak into IndexedDB');
    assert.ok(!rawSerialized.includes('Hypertension'), 'Plaintext diagnosis must not leak into IndexedDB');
    assert.ok(!rawSerialized.includes('Amlodipine'), 'Plaintext medications must not leak into IndexedDB');
    assert.ok(!rawSerialized.includes('9876501234'), 'Plaintext phone must not leak into IndexedDB');

    // 4. Simulate Browser Restart / Tab Reload: Wipe session key from memory
    session.lock();
    assert.strictEqual(session.isUnlocked(), false);

    // While locked, record decryption is impossible
    await assert.rejects(async () => {
      await session.decrypt(rawStoredRecord.encryptedData);
    }, StorageLockedError);

    // 5. Re-authenticate after restart using persisted canary and salt
    const storedConfig = await testDb.securityConfig.get('canary');
    assert.ok(storedConfig);

    await session.unlock(TEST_PASSPHRASE, storedConfig.saltBase64, storedConfig.canary);
    assert.strictEqual(session.isUnlocked(), true);

    // 6. Decrypt restored patient record cleanly
    const restoredClinical = await session.decrypt<EncryptedPatientFields>(rawStoredRecord.encryptedData);
    assert.strictEqual(restoredClinical.fullName, 'Sunita Devi');
    assert.strictEqual(restoredClinical.village, 'Ludhiana Rural');
    assert.strictEqual(restoredClinical.medicalNotes, 'Hypertension stage 1. Prescribed Amlodipine 5mg daily.');

    // Cleanup test database
    await testDb.delete();
  });
});

