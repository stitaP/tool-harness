// US0252: tests for the PortalForge database layer.
// Run: node --test tests/db/database.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

import { openDatabase, migrate, DEFAULT_DB_PATH } from '../../src/db/database.mjs';
import { migrationStatus } from '../../src/db/migrations.mjs';
import { encrypt, decrypt, loadKey } from '../../src/db/secrets.mjs';

const EXPECTED_TABLES = [
  'accounts',
  'sessions',
  'api_catalog',
  'api_versions',
  'media_library',
  'media_fts',
  'projects',
  'project_templates',
  'settings',
  'agent_configs',
  'agent_runs',
  'run_logs',
  'migrations',
];

function tableNames(db) {
  return db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%' ORDER BY name",
    )
    .all()
    .map((r) => r.name);
}

function columnNames(db, table) {
  return db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
}

test('openDatabase(:memory:) + migrate() creates all core tables including media_fts', () => {
  const db = openDatabase(':memory:');
  const tables = tableNames(db);
  for (const t of EXPECTED_TABLES) {
    assert.ok(tables.includes(t), `missing table ${t} (have: ${tables.join(', ')})`);
  }
  // FTS virtual table is present in sqlite_master as a table.
  const fts = db
    .prepare("SELECT name FROM sqlite_master WHERE name = 'media_fts'")
    .get();
  assert.equal(fts.name, 'media_fts');
  db.close();
});

test('tables have the columns the card specifies (PRAGMA table_info)', () => {
  const db = openDatabase(':memory:');
  const expected = {
    accounts: ['id', 'email', 'password_hash', 'role', 'created_at'],
    sessions: ['id', 'account_id', 'token_hash', 'expires_at', 'csrf_secret'],
    media_library: ['id', 'project_id', 'type', 'path', 'title', 'tags', 'used_in', 'created_at', 'deleted_at'],
    projects: ['id', 'tool', 'name', 'data_json', 'updated_at'],
    settings: ['key', 'value_json'],
  };
  for (const [table, cols] of Object.entries(expected)) {
    const actual = columnNames(db, table);
    for (const c of cols) {
      assert.ok(actual.includes(c), `${table} missing column ${c}`);
    }
  }
  db.close();
});

test('WAL mode is enabled for file-backed databases (PRAGMA journal_mode=wal)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'portalforge-db-'));
  try {
    const path = join(dir, 'portalforge.sqlite');
    const db = openDatabase(path);
    const mode = db.prepare('PRAGMA journal_mode').get().journal_mode;
    assert.equal(String(mode).toLowerCase(), 'wal');
    assert.ok(existsSync(path), 'database file created at configured path');
    db.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('database file is created at the configured path on first open', () => {
  const dir = mkdtempSync(join(tmpdir(), 'portalforge-db-'));
  try {
    const path = join(dir, 'nested', 'portalforge.sqlite');
    const db = openDatabase(path);
    assert.ok(existsSync(path));
    db.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('migrate() is idempotent: running it twice does not error', () => {
  const db = openDatabase(':memory:');
  assert.doesNotThrow(() => migrate(db));
  assert.doesNotThrow(() => migrate(db));
  const status = migrationStatus(db);
  assert.equal(status.length, 1, 'exactly one migration recorded');
  assert.equal(status[0].version, 1);
  db.close();
});

test('media_fts full-text search works over media_library titles/tags', () => {
  const db = openDatabase(':memory:');
  db.prepare(
    "INSERT INTO media_library (id, type, path, title, tags) VALUES ('m1', 'image', '/img/a.png', 'Login screen', 'auth,ui')",
  ).run();
  db.exec(
    "INSERT INTO media_fts (rowid, title, tags) SELECT rowid, title, tags FROM media_library WHERE id = 'm1'",
  );
  const hits = db
    .prepare("SELECT title FROM media_fts WHERE media_fts MATCH 'login'")
    .all();
  assert.equal(hits.length, 1);
  assert.equal(hits[0].title, 'Login screen');
  db.close();
});

test('secrets: encrypt/decrypt round-trip returns the original plaintext', () => {
  const key = randomBytes(32);
  const ciphertext = encrypt('test-key', key);
  assert.notEqual(ciphertext, 'test-key');
  assert.equal(decrypt(ciphertext, key), 'test-key');
});

test('secrets: encrypting the same plaintext twice gives different ciphertexts (random nonce)', () => {
  const key = randomBytes(32);
  const a = encrypt('test-key', key);
  const b = encrypt('test-key', key);
  assert.notEqual(a, b);
  assert.equal(decrypt(a, key), 'test-key');
  assert.equal(decrypt(b, key), 'test-key');
});

test('secrets: decrypt with the wrong key fails (GCM auth tag)', () => {
  const key = randomBytes(32);
  const other = randomBytes(32);
  const ciphertext = encrypt('test-key', key);
  assert.throws(() => decrypt(ciphertext, other));
});

test('secrets: loadKey generates a key file when missing and reuses it after', () => {
  const dir = mkdtempSync(join(tmpdir(), 'portalforge-key-'));
  try {
    const keyFile = join(dir, 'secret.key');
    const savedEnv = process.env.PORTALFORGE_SECRET_KEY;
    delete process.env.PORTALFORGE_SECRET_KEY;
    try {
      const k1 = loadKey(keyFile);
      assert.equal(k1.length, 32);
      assert.ok(existsSync(keyFile), 'key file generated');
      const k2 = loadKey(keyFile);
      assert.ok(k1.equals(k2), 'same key loaded from file on second call');
      // Round-trip through the file-backed key.
      const ct = encrypt('api-key-value', k1);
      assert.equal(decrypt(ct, loadKey(keyFile)), 'api-key-value');
    } finally {
      if (savedEnv !== undefined) process.env.PORTALFORGE_SECRET_KEY = savedEnv;
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('secrets: PORTALFORGE_SECRET_KEY env var takes priority as key source', () => {
  const key = randomBytes(32);
  const saved = process.env.PORTALFORGE_SECRET_KEY;
  process.env.PORTALFORGE_SECRET_KEY = key.toString('hex');
  try {
    const loaded = loadKey(join(tmpdir(), 'should-not-be-created.key'));
    assert.ok(loaded.equals(key));
    const ct = encrypt('env-key-secret', loaded);
    assert.equal(decrypt(ct, loaded), 'env-key-secret');
  } finally {
    if (saved === undefined) delete process.env.PORTALFORGE_SECRET_KEY;
    else process.env.PORTALFORGE_SECRET_KEY = saved;
  }
});

test('DEFAULT_DB_PATH points at ./data/portalforge.sqlite', () => {
  assert.match(DEFAULT_DB_PATH, /data[\\/]portalforge\.sqlite$/);
});
