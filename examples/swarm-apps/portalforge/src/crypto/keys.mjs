// US0314: Crypto module for API key encryption/decryption
// AES-256-GCM with per-install master key from environment or key file.
// Reuses the encryption logic from src/db/secrets.mjs.

import { encrypt, decrypt } from '../db/secrets.mjs';

/**
 * Encrypt a plaintext API key.
 * @param {string} plaintext - The API key to encrypt
 * @returns {string} Hex-encoded iv:tag:ciphertext
 */
export function encryptKey(plaintext) {
  return encrypt(plaintext);
}

/**
 * Decrypt an encrypted API key.
 * @param {string} ciphertext - Hex-encoded iv:tag:ciphertext
 * @returns {string} The original plaintext API key
 */
export function decryptKey(ciphertext) {
  return decrypt(ciphertext);
}

export default { encryptKey, decryptKey };