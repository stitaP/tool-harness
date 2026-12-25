// US0262: API key generation, hashing, and one-time display.
// Named API keys are generated as `pfx_` + 32 random bytes (base64url), hashed
// with Argon2id and stored with the owning account. The plain key is returned
// exactly once, on creation; only the hash and an 8-character prefix are stored.
//
// Hashing uses Node's built-in Argon2id (node:crypto `argon2Sync('argon2id', ...)`)
// so the module has no runtime dependency. The stored hash is a PHC-style string
// that carries the salt and the parameters, so a hash can be verified later
// without storing anything else.
//
// Reference: https://nodejs.org/api/crypto.html#cryptargon2syncalgorithm-parameters

import { randomBytes, argon2Sync, timingSafeEqual } from 'node:crypto';

import { getDb } from '../db/database.mjs';

// Argon2id parameters.
// TODO_OWNER: the card lists memory/time/parallelism as an owner input and gives no
// values; these are the defaults used until the owner confirms them.
export const ARGON2_PARAMS = {
  memoryCost: 65536, // KiB (64 MiB)
  timeCost: 3, // passes
  parallelism: 1,
  outputLen: 32, // bytes
};

export const KEY_PREFIX = 'pfx_';
export const KEY_BYTES = 32;
export const PREFIX_LENGTH = 8;

const SALT_BYTES = 16;

/**
 * Generate a random API key: `pfx_` + 32 random bytes in base64url.
 * @returns {string}
 */
export function generateKey() {
  return KEY_PREFIX + randomBytes(KEY_BYTES).toString('base64url');
}

/**
 * The lookup prefix of a key: the first 8 characters of the key.
 * @param {string} key
 * @returns {string} 8-character prefix
 */
export function extractPrefix(key) {
  return String(key ?? '').slice(0, PREFIX_LENGTH);
}

/**
 * Hash a plain API key with Argon2id.
 * The result is a PHC-style string:
 *   $argon2id$m=<memoryCost>,t=<timeCost>,p=<parallelism>$<salt-b64>$<hash-b64>
 * @param {string} plain
 * @param {{memoryCost?:number,timeCost?:number,parallelism?:number,outputLen?:number}} [params]
 * @returns {string}
 */
export function hashKey(plain, params = ARGON2_PARAMS) {
  const { memoryCost, timeCost, parallelism, outputLen } = { ...ARGON2_PARAMS, ...params };
  const salt = randomBytes(SALT_BYTES);
  const digest = argon2Sync('argon2id', {
    message: Buffer.from(String(plain), 'utf8'),
    nonce: salt,
    tagLength: outputLen,
    memory: memoryCost,
    passes: timeCost,
    parallelism,
  });
  return [
    '$argon2id',
    `m=${memoryCost},t=${timeCost},p=${parallelism}`,
    salt.toString('base64'),
    digest.toString('base64'),
  ].join('$');
}

/**
 * Verify a plain key against a stored PHC-style Argon2id hash.
 * @param {string} hash stored hash string
 * @param {string} plain candidate key
 * @returns {boolean}
 */
export function verifyHash(hash, plain) {
  const parts = String(hash ?? '').split('$');
  if (parts.length !== 5 || parts[0] !== '') return false;
  const [, algorithm, paramString, saltB64, digestB64] = parts;
  if (algorithm !== 'argon2id') return false;
  const params = Object.fromEntries(
    paramString.split(',').map((pair) => pair.split('=')),
  );
  const salt = Buffer.from(saltB64, 'base64');
  const expected = Buffer.from(digestB64, 'base64');
  if (!salt.length || !expected.length) return false;
  let actual;
  try {
    actual = argon2Sync('argon2id', {
      message: Buffer.from(String(plain), 'utf8'),
      nonce: salt,
      tagLength: expected.length,
      memory: Number(params.m),
      passes: Number(params.t),
      parallelism: Number(params.p),
    });
  } catch {
    return false;
  }
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/**
 * Create the api_keys table (idempotent).
 * @param {import('node:sqlite').DatabaseSync} db
 */
export function applyApiKeysMigration(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS api_keys (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      prefix TEXT NOT NULL,
      hash TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      last_used_at TEXT,
      usage_count INTEGER NOT NULL DEFAULT 0,
      revoked INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_api_keys_account ON api_keys(account_id);
    CREATE INDEX IF NOT EXISTS idx_api_keys_prefix ON api_keys(prefix);
  `);
}

/**
 * Create a named API key for an account.
 * The plain key is returned once and never stored.
 *
 * @param {string} accountId owning account
 * @param {string} name human-readable name
 * @param {import('node:sqlite').DatabaseSync} [db] database (defaults to the shared one)
 * @returns {{key: string, prefix: string, name: string, id: string}}
 */
export function createKey(accountId, name, db = getDb()) {
  const key = generateKey();
  const prefix = extractPrefix(key);
  const id = randomBytes(12).toString('hex');
  const hash = hashKey(key);
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO api_keys
       (id, account_id, name, prefix, hash, created_at, last_used_at, usage_count, revoked)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, String(accountId), String(name), prefix, hash, now, null, 0, 0);

  return { key, prefix, name: String(name), id };
}

/**
 * List the API keys of an account. Metadata only: never the hash or the plain key.
 *
 * @param {string} accountId
 * @param {import('node:sqlite').DatabaseSync} [db]
 * @returns {Array<{id:string,name:string,prefix:string,created_at:string,last_used_at:string|null,usage_count:number,revoked:boolean}>}
 */
export function listKeys(accountId, db = getDb()) {
  const rows = db
    .prepare(
      `SELECT id, name, prefix, created_at, last_used_at, usage_count, revoked
         FROM api_keys WHERE account_id = ? ORDER BY created_at, id`,
    )
    .all(String(accountId));

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    prefix: row.prefix,
    created_at: row.created_at,
    last_used_at: row.last_used_at ?? null,
    usage_count: Number(row.usage_count ?? 0),
    revoked: Boolean(row.revoked),
  }));
}

/**
 * Verify a plain API key against the stored hash, looked up by prefix.
 * Revoked keys never verify. A successful verification bumps usage_count and
 * last_used_at.
 *
 * @param {string} prefix 8-character prefix of the key
 * @param {string} plain the full plain key
 * @param {import('node:sqlite').DatabaseSync} [db]
 * @returns {boolean}
 */
export function verifyKey(prefix, plain, db = getDb()) {
  if (!prefix || !plain) return false;
  const row = db
    .prepare('SELECT id, hash, revoked FROM api_keys WHERE prefix = ?')
    .get(String(prefix));
  if (!row) return false;
  if (row.revoked) return false;
  if (!verifyHash(row.hash, plain)) return false;

  db.prepare(
    `UPDATE api_keys
        SET usage_count = usage_count + 1,
            last_used_at = ?
      WHERE id = ?`,
  ).run(new Date().toISOString(), row.id);
  return true;
}

/**
 * Revoke an API key by id.
 * @param {string} id
 * @param {import('node:sqlite').DatabaseSync} [db]
 * @returns {boolean} true when a row was updated
 */
export function revokeKey(id, db = getDb()) {
  const info = db.prepare('UPDATE api_keys SET revoked = 1 WHERE id = ?').run(String(id));
  return Number(info.changes) > 0;
}

export default {
  createKey,
  listKeys,
  verifyKey,
  revokeKey,
  hashKey,
  verifyHash,
  generateKey,
  extractPrefix,
};
