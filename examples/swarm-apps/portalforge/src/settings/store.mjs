// US0257: Settings store for API keys and owner-only config
// Encrypted at rest, masked in responses, never returned to browser.

import { getDb } from '../db/database.mjs';
import { encrypt, decrypt } from '../db/secrets.mjs';

// Known encrypted keys that should be masked in responses
export const ENCRYPTED_KEYS = [
  'hf_token',
  'nvidia_key',
  'openrouter_key',
  'custom_llm_key',
  // US0278: owner-configured Try-It proxy allow-list (comma-separated hosts).
  'try_it_allow_list',
];

const MASKED_VALUE = '••••••••';

/**
 * Set a setting value in the database.
 * If encrypted=true, the value is encrypted before storage.
 * @param {string} key - Setting key
 * @param {string} value - Setting value
 * @param {object} [options] - Options object
 * @param {boolean} [options.encrypted=false] - Whether to encrypt the value
 * @param {import('node:sqlite').DatabaseSync} [db] - Database instance (defaults to shared)
 */
export function setSetting(key, value, { encrypted = false } = {}, db = getDb()) {
  const finalValue = encrypted ? encrypt(String(value)) : JSON.stringify(value);
  db.prepare('INSERT OR REPLACE INTO settings (key, value_json) VALUES (?, ?)').run(key, finalValue);
}

/**
 * Get a setting value from the database.
 * Returns masked value for encrypted keys.
 * @param {string} key - Setting key
 * @param {import('node:sqlite').DatabaseSync} [db] - Database instance (defaults to shared)
 * @returns {{key: string, value: string, encrypted: boolean}}
 */
export function getSetting(key, db = getDb()) {
  const row = db.prepare('SELECT key, value_json FROM settings WHERE key = ?').get(key);
  if (!row) {
    return null;
  }
  const isEncrypted = ENCRYPTED_KEYS.includes(key);
  return {
    key: row.key,
    value: isEncrypted ? MASKED_VALUE : JSON.parse(row.value_json),
    encrypted: isEncrypted,
  };
}

/**
 * Get the real (unmasked) value of a setting.
 * Encrypted keys are decrypted; plain keys are JSON-decoded.
 * Used server-side only (e.g. the Try-It proxy reading `try_it_allow_list`).
 * @param {string} key - Setting key
 * @param {import('node:sqlite').DatabaseSync} [db] - Database instance (defaults to shared)
 * @returns {any} the plaintext value, or null when the key is missing
 */
export function getSettingRaw(key, db = getDb()) {
  const row = db.prepare('SELECT key, value_json FROM settings WHERE key = ?').get(key);
  if (!row) return null;
  const raw = row.value_json;
  if (ENCRYPTED_KEYS.includes(key)) {
    try {
      return decrypt(raw);
    } catch {
      // Stored without encryption (owner set it as a plain value): fall back.
      try {
        return JSON.parse(raw);
      } catch {
        return raw;
      }
    }
  }
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

/**
 * List all settings.
 * Encrypted keys are returned with masked values.
 * @param {import('node:sqlite').DatabaseSync} [db] - Database instance (defaults to shared)
 * @returns {Array<{key: string, value: string, encrypted: boolean}>}
 */
export function listSettings(db = getDb()) {
  const rows = db.prepare('SELECT key, value_json FROM settings').all();
  return rows.map(row => {
    const isEncrypted = ENCRYPTED_KEYS.includes(row.key);
    return {
      key: row.key,
      value: isEncrypted ? MASKED_VALUE : JSON.parse(row.value_json),
      encrypted: isEncrypted,
    };
  });
}

/**
 * Check if a key is encrypted.
 * @param {string} key - Setting key
 * @returns {boolean}
 */
export function isEncryptedKey(key) {
  return ENCRYPTED_KEYS.includes(key);
}

export default { setSetting, getSetting, getSettingRaw, listSettings, isEncryptedKey, ENCRYPTED_KEYS };