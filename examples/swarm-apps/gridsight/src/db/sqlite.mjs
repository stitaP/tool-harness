// GridSight durable storage layer (US0012).
// Opens a SQLite database with node:sqlite DatabaseSync in WAL mode with
// foreign keys enforced, creates the core schema (workbooks, sheets, cells,
// schema_version) and exposes a WAL-safe backup() utility.
//
// Reference: https://nodejs.org/docs/latest-v22.x/api/sqlite.html
//
// NOTE: DatabaseSync has no `{ wal: true }` constructor option; WAL mode is
// enabled with `PRAGMA journal_mode = WAL` (done below). Foreign keys are
// enabled both via the constructor option and an explicit PRAGMA.

import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const DEFAULT_DB_PATH = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../data/gridsight.db',
);

export const SCHEMA_VERSION = 1;

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS workbooks (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS sheets (
  id TEXT PRIMARY KEY,
  workbook_id TEXT NOT NULL REFERENCES workbooks(id) ON DELETE CASCADE ON UPDATE CASCADE,
  name TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (workbook_id, name)
);

CREATE TABLE IF NOT EXISTS cells (
  id TEXT PRIMARY KEY,
  sheet_id TEXT NOT NULL REFERENCES sheets(id) ON DELETE CASCADE ON UPDATE CASCADE,
  row INTEGER NOT NULL,
  col INTEGER NOT NULL,
  value TEXT,
  formula TEXT,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (sheet_id, row, col)
);

CREATE TABLE IF NOT EXISTS schema_version (
  version INTEGER PRIMARY KEY,
  applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_sheets_workbook ON sheets(workbook_id);
CREATE INDEX IF NOT EXISTS idx_cells_sheet ON cells(sheet_id);
`;

/**
 * Open (creating if needed) a GridSight SQLite database at `dbPath`.
 * Enables WAL mode and foreign key enforcement, then creates the core schema.
 * @param {string} dbPath path to the database file (use ':memory:' for tests)
 * @returns {DatabaseSync}
 */
export function openDatabase(dbPath = process.env.GRIDSIGHT_DB_PATH ?? DEFAULT_DB_PATH) {
  if (dbPath !== ':memory:') {
    mkdirSync(dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath, {
    enableForeignKeyConstraints: true,
  });
  // WAL mode: readers never block the writer and vice versa.
  const journalMode = db.prepare('PRAGMA journal_mode = WAL').get();
  if (String(journalMode.journal_mode).toLowerCase() !== 'wal' && dbPath !== ':memory:') {
    // ':memory:' databases cannot use WAL; anything else must be WAL.
    throw new Error(`failed to enable WAL mode (journal_mode=${journalMode.journal_mode})`);
  }
  db.exec('PRAGMA foreign_keys = ON');
  db.exec(SCHEMA_SQL);
  migrate(db);
  return db;
}

/**
 * Migration placeholder (US0012): records the initial schema version.
 * Future migrations go here, keyed by schema_version.version.
 * @param {DatabaseSync} db
 */
export function migrate(db) {
  const row = db.prepare('SELECT MAX(version) AS v FROM schema_version').get();
  const current = row?.v ?? 0;
  if (current < SCHEMA_VERSION) {
    const insert = db.prepare('INSERT INTO schema_version (version) VALUES (?)');
    for (let v = current + 1; v <= SCHEMA_VERSION; v += 1) {
      insert.run(v);
    }
  }
  return current;
}

/**
 * WAL-safe backup: uses SQLite's online backup API (DatabaseSync#backup),
 * which produces a consistent snapshot even while WAL is active and the
 * database is in use. Falls back to VACUUM INTO if the backup API is absent.
 * @param {DatabaseSync} db
 * @param {string} destinationPath file path for the backup copy
 */
export function backup(db, destinationPath) {
  if (typeof db.backup === 'function') {
    db.backup(destinationPath);
    return destinationPath;
  }
  // TODO_VERIFY: fallback for Node builds without DatabaseSync#backup.
  db.exec(`VACUUM INTO '${destinationPath.replace(/'/g, "''")}'`);
  return destinationPath;
}

// Default shared instance at the configured path (data/gridsight.db).
export const db = openDatabase();

export default db;
