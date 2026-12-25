// US0262: Tests for API key generation, hashing, and one-time display.
// Run with: node --test src/auth/api-keys.test.mjs

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { openDatabase } from '../db/database.mjs';
import {
  applyApiKeysMigration,
  createKey,
  extractPrefix,
  generateKey,
  hashKey,
  listKeys,
  revokeKey,
  verifyHash,
  verifyKey,
  KEY_PREFIX,
  PREFIX_LENGTH,
} from './api-keys.mjs';

const MIGRATION_PATH = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../migrations/003_api_keys.sql',
);

describe('US0262 API keys', () => {
  let db;
  const testAccountId = 'test-account-123';

  before(() => {
    db = openDatabase(':memory:');
    db.prepare(
      'INSERT INTO accounts (id, email, password_hash, role) VALUES (?, ?, ?, ?)',
    ).run(testAccountId, 'test@example.com', 'hash', 'owner');
    applyApiKeysMigration(db);
  });

  after(() => {
    db.close();
  });

  describe('createKey', () => {
    it('returns a key starting with pfx_', () => {
      const result = createKey(testAccountId, 'Test API', db);
      assert.ok(result.key.startsWith(KEY_PREFIX), 'key starts with pfx_');
      assert.equal(result.name, 'Test API');
      assert.ok(result.id, 'id is generated');
    });

    it('generates 32 random bytes in base64url after the pfx_ marker', () => {
      const key = generateKey();
      const body = key.slice(KEY_PREFIX.length);
      assert.match(body, /^[A-Za-z0-9_-]+$/, 'body is base64url');
      assert.equal(Buffer.from(body, 'base64url').length, 32, '32 random bytes');
    });

    it('generates a different key every time', () => {
      const a = createKey(testAccountId, 'A', db);
      const b = createKey(testAccountId, 'B', db);
      assert.notEqual(a.key, b.key);
      assert.notEqual(a.id, b.id);
    });

    it('stores an 8-character prefix equal to the first 8 chars of the key', () => {
      const result = createKey(testAccountId, 'Another API', db);
      assert.equal(result.prefix.length, PREFIX_LENGTH, 'prefix is 8 chars');
      assert.equal(result.prefix, result.key.slice(0, PREFIX_LENGTH));
      assert.equal(result.prefix, extractPrefix(result.key));
      const row = db.prepare('SELECT prefix FROM api_keys WHERE id = ?').get(result.id);
      assert.equal(row.prefix, result.prefix, 'prefix stored in the DB');
    });

    it('stores only the Argon2id hash, never the plain key', () => {
      const result = createKey(testAccountId, 'Secret API', db);
      const row = db.prepare('SELECT hash, prefix FROM api_keys WHERE id = ?').get(result.id);
      assert.notEqual(row.hash, result.key, 'hash is not the plain key');
      assert.notEqual(row.hash, result.key.slice(KEY_PREFIX.length), 'hash is not the key body');
      assert.ok(row.hash.startsWith('$argon2id$'), 'hash is an Argon2id PHC string');
      assert.ok(!row.hash.includes(result.key), 'hash does not contain the plain key');
      assert.ok(!row.hash.includes(result.key.slice(KEY_PREFIX.length)), 'hash does not contain the key body');
    });

    it('starts usage_count at 0 and last_used_at at null', () => {
      const result = createKey(testAccountId, 'Zero Count API', db);
      const row = db
        .prepare('SELECT usage_count, last_used_at FROM api_keys WHERE id = ?')
        .get(result.id);
      assert.equal(row.usage_count, 0, 'usage_count starts at 0');
      assert.equal(row.last_used_at, null, 'last_used_at starts null');
    });

    it('defaults revoked to false', () => {
      const result = createKey(testAccountId, 'Active API', db);
      const row = db.prepare('SELECT revoked FROM api_keys WHERE id = ?').get(result.id);
      assert.equal(row.revoked, 0, 'revoked defaults to 0 (false)');
      const listed = listKeys(testAccountId, db).find((k) => k.id === result.id);
      assert.equal(listed.revoked, false, 'listed as revoked: false');
    });

    it('stores the key against the owning account', () => {
      const result = createKey(testAccountId, 'Owned API', db);
      const row = db.prepare('SELECT account_id FROM api_keys WHERE id = ?').get(result.id);
      assert.equal(row.account_id, testAccountId);
    });
  });

  describe('hashKey / verifyHash', () => {
    it('produces an Argon2id hash that verifies the right key only', () => {
      const hash = hashKey('pfx_example');
      assert.ok(hash.startsWith('$argon2id$'));
      assert.equal(verifyHash(hash, 'pfx_example'), true);
      assert.equal(verifyHash(hash, 'pfx_other'), false);
    });

    it('salts each hash so the same key hashes differently', () => {
      const a = hashKey('pfx_same');
      const b = hashKey('pfx_same');
      assert.notEqual(a, b, 'hashes differ (random salt)');
      assert.equal(verifyHash(a, 'pfx_same'), true);
      assert.equal(verifyHash(b, 'pfx_same'), true);
    });

    it('rejects a malformed hash', () => {
      assert.equal(verifyHash('not-a-hash', 'pfx_example'), false);
      assert.equal(verifyHash('', 'pfx_example'), false);
    });
  });

  describe('verifyKey', () => {
    it('returns true only for the correct key', () => {
      const { key, prefix } = createKey(testAccountId, 'Verify Test', db);
      assert.equal(verifyKey(prefix, key, db), true, 'correct key verifies');
      assert.equal(verifyKey(prefix, 'pfx_' + 'a'.repeat(43), db), false, 'wrong key fails');
    });

    it('returns false for an unknown prefix', () => {
      assert.equal(verifyKey('nonexist', 'pfx_' + 'a'.repeat(43), db), false);
    });

    it('returns false for a revoked key', () => {
      const { key, prefix } = createKey(testAccountId, 'Revoked API', db);
      db.prepare('UPDATE api_keys SET revoked = 1 WHERE prefix = ?').run(prefix);
      assert.equal(verifyKey(prefix, key, db), false, 'revoked key fails verification');
    });

    it('returns false for a key revoked through revokeKey()', () => {
      const { key, prefix, id } = createKey(testAccountId, 'Revoke API', db);
      assert.equal(revokeKey(id, db), true);
      assert.equal(verifyKey(prefix, key, db), false);
    });

    it('counts usage and stamps last_used_at on a successful verification', () => {
      const { key, prefix, id } = createKey(testAccountId, 'Usage API', db);
      assert.equal(verifyKey(prefix, key, db), true);
      assert.equal(verifyKey(prefix, key, db), true);
      const row = db
        .prepare('SELECT usage_count, last_used_at FROM api_keys WHERE id = ?')
        .get(id);
      assert.equal(row.usage_count, 2, 'usage_count incremented');
      assert.ok(row.last_used_at, 'last_used_at set');
    });
  });

  describe('listKeys', () => {
    it('returns an array of key metadata', () => {
      const accountId = 'list-account';
      db.prepare(
        'INSERT INTO accounts (id, email, password_hash, role) VALUES (?, ?, ?, ?)',
      ).run(accountId, 'list@example.com', 'hash', 'writer');
      createKey(accountId, 'List Test 1', db);
      createKey(accountId, 'List Test 2', db);
      const keys = listKeys(accountId, db);
      assert.ok(Array.isArray(keys), 'returns an array');
      assert.equal(keys.length, 2, 'has 2 keys');
      for (const k of keys) {
        assert.deepEqual(
          Object.keys(k).sort(),
          ['created_at', 'id', 'last_used_at', 'name', 'prefix', 'revoked', 'usage_count'],
          'exactly the metadata fields',
        );
      }
    });

    it('never returns the hash or the full key', () => {
      const { key, prefix, id } = createKey(testAccountId, 'Metadata Test', db);
      const keys = listKeys(testAccountId, db);
      const found = keys.find((k) => k.id === id);
      assert.ok(found, 'key found in list');
      assert.equal(found.prefix, prefix, 'has correct prefix');
      assert.ok(found.created_at, 'has created_at');
      assert.equal(found.usage_count, 0, 'has usage_count');
      assert.equal(found.revoked, false, 'has revoked as false');
      assert.equal(found.hash, undefined, 'no hash field');
      assert.equal(found.key, undefined, 'no key field');
      const serialised = JSON.stringify(keys);
      assert.ok(!serialised.includes(key), 'serialised list does not contain the plain key');
      assert.ok(!serialised.includes('argon2id'), 'serialised list does not contain a hash');
    });

    it('returns an empty array for an account with no keys', () => {
      assert.deepEqual(listKeys('nonexistent-account', db), []);
    });
  });

  describe('plain key never appears in the DB', () => {
    it('cannot be retrieved from any column of any row', () => {
      const { key } = createKey(testAccountId, 'Unretrievable', db);
      const rows = db.prepare('SELECT * FROM api_keys').all();
      assert.ok(rows.length > 0, 'there are rows to inspect');
      for (const row of rows) {
        for (const [col, val] of Object.entries(row)) {
          assert.notEqual(val, key, `column ${col} does not contain the plain key`);
        }
      }
      // The only readable part of the key is the 8-char prefix.
      const stored = db.prepare('SELECT prefix FROM api_keys ORDER BY rowid DESC LIMIT 1').get();
      assert.equal(stored.prefix, key.slice(0, PREFIX_LENGTH));
    });
  });

  describe('migrations/003_api_keys.sql', () => {
    it('creates the api_keys table with the columns the card specifies', () => {
      const sql = readFileSync(MIGRATION_PATH, 'utf8');
      const fresh = openDatabase(':memory:');
      fresh.exec(sql);
      const cols = fresh.prepare('PRAGMA table_info(api_keys)').all().map((c) => c.name);
      for (const c of [
        'id',
        'account_id',
        'name',
        'prefix',
        'hash',
        'created_at',
        'last_used_at',
        'usage_count',
        'revoked',
      ]) {
        assert.ok(cols.includes(c), `api_keys missing column ${c}`);
      }
      fresh.close();
    });
  });
});
