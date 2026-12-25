// US0252: PortalForge database module.
// Opens the shared SQLite database (node:sqlite DatabaseSync) at a configurable
// path, enables WAL mode + foreign keys, applies schema.sql and runs versioned
// migrations on first run. Adapted from the GridSight storage layer
// (gridsight/src/db/sqlite.mjs, US0012).
//
// Reference: https://nodejs.org/api/sqlite.html

import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrate, migrationStatus, SCHEMA_SQL_PATH } from './migrations.mjs';
// Reuse (vendored from GridSight, US0012/US00110): the WAL-mode open helper and
// the SQLite driver class both live in this project now.
import { openDatabase as openSqliteDatabase } from './sqlite.mjs';
import { SQLiteDriver } from './drivers/sqlite-driver.mjs';

export const DEFAULT_DB_PATH = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../data/portalforge.sqlite',
);

/**
 * Open (creating if needed) the PortalForge database at `dbPath`.
 * Enables WAL mode (except for ':memory:', which cannot use WAL), foreign key
 * enforcement and a busy timeout, then applies the core schema and migrations.
 *
 * @param {string} [dbPath] database file path; ':memory:' for tests.
 *   Defaults to env PORTALFORGE_DB_PATH or ./data/portalforge.sqlite.
 * @returns {DatabaseSync}
 */
export function openDatabase(dbPath = process.env.PORTALFORGE_DB_PATH ?? DEFAULT_DB_PATH) {
  if (dbPath !== ':memory:') {
    mkdirSync(dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath, {
    enableForeignKeyConstraints: true,
  });
  // WAL mode: readers never block the writer and vice versa.
  const journalMode = db.prepare('PRAGMA journal_mode = WAL').get();
  if (
    String(journalMode.journal_mode).toLowerCase() !== 'wal' &&
    dbPath !== ':memory:'
  ) {
    throw new Error(
      `failed to enable WAL mode (journal_mode=${journalMode.journal_mode})`,
    );
  }
  db.exec('PRAGMA foreign_keys = ON');
  db.exec('PRAGMA busy_timeout = 10000');
  migrate(db);
  return db;
}

// Lazily created shared instance at the configured path.
let sharedDb = null;

/**
 * Get (opening on first call) the shared database instance.
 * @returns {DatabaseSync}
 */
export function getDb() {
  if (!sharedDb) {
    sharedDb = openDatabase();
  }
  return sharedDb;
}

/** Close the shared instance (mainly for tests/shutdown). */
export function closeDb() {
  if (sharedDb) {
    sharedDb.close();
    sharedDb = null;
  }
}

export { migrate, migrationStatus, SCHEMA_SQL_PATH };
export default getDb;
