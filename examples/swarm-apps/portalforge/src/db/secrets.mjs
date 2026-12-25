// US0252: Secrets encryption helper for PortalForge.
// AES-256-GCM via node:crypto. The 32-byte key comes from the
// PORTALFORGE_SECRET_KEY environment variable, or from a local key file
// (./secret.key by default, hex-encoded) which is generated with a random key
// if missing. The key file must stay outside version control (.gitignore).

import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const DEFAULT_KEY_FILE = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../secret.key',
);

const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12; // 96-bit nonce recommended for GCM
const KEY_BYTES = 32; // AES-256

/**
 * Load or create the 32-byte encryption key.
 * Priority: PORTALFORGE_SECRET_KEY env var (hex, base64 or raw 32-char string),
 * then the key file (hex), generating the file if missing.
 *
 * @param {string} [keyFile] path to the key file (default ./secret.key)
 * @returns {Buffer} 32-byte key
 */
export function loadKey(keyFile = process.env.PORTALFORGE_KEY_FILE ?? DEFAULT_KEY_FILE) {
  const env = process.env.PORTALFORGE_SECRET_KEY;
  if (env) {
    const key = parseKeyMaterial(env);
    if (key) return key;
    throw new Error(
      'PORTALFORGE_SECRET_KEY is set but is not a valid 32-byte key (hex, base64 or raw 32 chars)',
    );
  }
  if (existsSync(keyFile)) {
    const key = parseKeyMaterial(readFileSync(keyFile, 'utf8').trim());
    if (key) return key;
    throw new Error(`key file ${keyFile} does not contain a valid 32-byte key`);
  }
  // Generate a fresh random key and persist it (mode 0600).
  const key = randomBytes(KEY_BYTES);
  mkdirSync(dirname(keyFile), { recursive: true });
  writeFileSync(keyFile, key.toString('hex') + '\n', { mode: 0o600 });
  return key;
}

function parseKeyMaterial(text) {
  const trimmed = String(text).trim();
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) return Buffer.from(trimmed, 'hex');
  if (/^[A-Za-z0-9+/]{43}=$/.test(trimmed)) {
    const buf = Buffer.from(trimmed, 'base64');
    if (buf.length === KEY_BYTES) return buf;
  }
  if (Buffer.byteLength(trimmed, 'utf8') === KEY_BYTES) {
    return Buffer.from(trimmed, 'utf8');
  }
  return null;
}

/**
 * Encrypt a UTF-8 plaintext string with AES-256-GCM.
 * Output format (hex): iv:tag:ciphertext — a fresh random nonce per call, so
 * encrypting the same plaintext twice yields different ciphertexts.
 *
 * @param {string} plaintext
 * @param {Buffer} [key] optional key (defaults to loadKey())
 * @returns {string} hex-encoded iv:tag:ciphertext
 */
export function encrypt(plaintext, key = loadKey()) {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const ciphertext = Buffer.concat([
    cipher.update(String(plaintext), 'utf8'),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${ciphertext.toString('hex')}`;
}

/**
 * Decrypt a value produced by encrypt(). Throws on tampering or wrong key.
 *
 * @param {string} encoded hex-encoded iv:tag:ciphertext
 * @param {Buffer} [key] optional key (defaults to loadKey())
 * @returns {string} the original plaintext
 */
export function decrypt(encoded, key = loadKey()) {
  const [ivHex, tagHex, ctHex] = String(encoded).split(':');
  if (!ivHex || !tagHex || !ctHex) {
    throw new Error('invalid ciphertext format (expected iv:tag:ciphertext)');
  }
  const decipher = createDecipheriv(
    ALGORITHM,
    key,
    Buffer.from(ivHex, 'hex'),
  );
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  return Buffer.concat([
    decipher.update(Buffer.from(ctHex, 'hex')),
    decipher.final(),
  ]).toString('utf8');
}
