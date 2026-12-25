// US0362: Tests for SQLite database module

import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from '../src/db.mjs';
import { existsSync, unlinkSync } from 'node:fs';
import { resolve } from 'node:path';

const TEST_DB_PATH = resolve('./data/test-quilldeck.db');

describe('Database initialization', () => {
  let db;

  after(() => {
    if (db) {
      db.close();
      db = null;
    }
    // Clean up test database
    try {
      if (existsSync(TEST_DB_PATH)) {
        unlinkSync(TEST_DB_PATH);
      }
    } catch {
      // ignore cleanup errors
    }
  });

  it('creates database file at configured path', () => {
    db = openDatabase(TEST_DB_PATH);
    assert.ok(existsSync(TEST_DB_PATH), 'Database file should exist');
  });

  it('creates all five tables with correct columns', () => {
    // Check files table
    const filesTable = db
      .prepare(
        "SELECT sql FROM sqlite_master WHERE type='table' AND name='files'",
      )
      .get();
    assert.ok(filesTable, 'files table should exist');
    assert.ok(filesTable.sql.includes('id'), 'files should have id column');
    assert.ok(filesTable.sql.includes('name'), 'files should have name column');
    assert.ok(filesTable.sql.includes('type'), 'files should have type column');

    // Check versions table
    const versionsTable = db
      .prepare(
        "SELECT sql FROM sqlite_master WHERE type='table' AND name='versions'",
      )
      .get();
    assert.ok(versionsTable, 'versions table should exist');
    assert.ok(
      versionsTable.sql.includes('file_id'),
      'versions should have file_id column',
    );

    // Check shares table
    const sharesTable = db
      .prepare(
        "SELECT sql FROM sqlite_master WHERE type='table' AND name='shares'",
      )
      .get();
    assert.ok(sharesTable, 'shares table should exist');

    // Check comments table
    const commentsTable = db
      .prepare(
        "SELECT sql FROM sqlite_master WHERE type='table' AND name='comments'",
      )
      .get();
    assert.ok(commentsTable, 'comments table should exist');

    // Check templates table
    const templatesTable = db
      .prepare(
        "SELECT sql FROM sqlite_master WHERE type='table' AND name='templates'",
      )
      .get();
    assert.ok(templatesTable, 'templates table should exist');
  });

  it('migration is idempotent (safe to run twice)', () => {
    // Open database twice
    const db1 = openDatabase(TEST_DB_PATH);
    const db2 = openDatabase(TEST_DB_PATH);

    // Check migrations table has only one entry for version 1
    const migrations = db2.prepare('SELECT version FROM migrations').all();
    const version1Count = migrations.filter((m) => m.version === 1).length;
    assert.strictEqual(
      version1Count,
      1,
      'Migration 1 should only be applied once',
    );

    db1.close();
    db2.close();
  });

  it('exports a usable database object', () => {
    const testDb = openDatabase(TEST_DB_PATH);
    assert.ok(testDb, 'getDb should return a database object');

    // Test a simple query
    const result = testDb.prepare('SELECT 1 as test').get();
    assert.strictEqual(result.test, 1, 'Should execute simple query');

    testDb.close();
  });
});

describe('Database schema verification', () => {
  let db;

  after(() => {
    if (db) {
      db.close();
      db = null;
    }
    // Clean up test database
    try {
      if (existsSync(TEST_DB_PATH)) {
        unlinkSync(TEST_DB_PATH);
      }
    } catch {
      // ignore cleanup errors
    }
  });

  it('.schema shows all tables', () => {
    db = openDatabase(TEST_DB_PATH);

    const tableNames = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table'")
      .all()
      .map((t) => t.name);
    assert.ok(tableNames.includes('files'), 'files table should be in schema');
    assert.ok(
      tableNames.includes('versions'),
      'versions table should be in schema',
    );
    assert.ok(
      tableNames.includes('shares'),
      'shares table should be in schema',
    );
    assert.ok(
      tableNames.includes('comments'),
      'comments table should be in schema',
    );
    assert.ok(
      tableNames.includes('templates'),
      'templates table should be in schema',
    );
  });
});
