/**
 * Cryptographic Storage Error Types
 * BIOS Hackathon Problem Statement 05 - Work Package B
 */

export class CryptoStorageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CryptoStorageError';
  }
}

export class StorageLockedError extends CryptoStorageError {
  constructor(message = 'Encrypted storage is locked. Passphrase authentication required.') {
    super(message);
    this.name = 'StorageLockedError';
  }
}

export class InvalidPassphraseError extends CryptoStorageError {
  constructor(message = 'Invalid passphrase: Key verification canary failed to authenticate.') {
    super(message);
    this.name = 'InvalidPassphraseError';
  }
}

export class DecryptionAuthenticationError extends CryptoStorageError {
  constructor(message = 'Decryption failed: Ciphertext or authentication tag was tampered with, corrupted, or key is mismatched.') {
    super(message);
    this.name = 'DecryptionAuthenticationError';
  }
}

export class TamperedCiphertextError extends DecryptionAuthenticationError {
  constructor(message = 'Cryptographic integrity failure: Tampered ciphertext detected and rejected.') {
    super(message);
    this.name = 'TamperedCiphertextError';
  }
}

