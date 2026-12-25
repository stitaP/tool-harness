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
import { VERSIONS_SCHEMA_SQL, VERSIONS_SCHEMA_VERSION } from './schema.mjs';

export const DEFAULT_DB_PATH = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../data/gridsight.db',
);

// Schema version recorded in the `schema_version` table.
// The table holds a single row for the current schema; the extra tables added
// by later cards (workbook_versions, cell_comments, workbook_shares,
// workbook_ownership) are created by SCHEMA_SQL and do not bump this number.
export const SCHEMA_VERSION = 1;

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS workbooks (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- Workbook ownership (US0098). Kept in its own table so the workbooks table
-- keeps its original shape (tests/db/sqlite.test.mjs asserts its columns).
-- No foreign key to auth_users: the auth store may use a separate database
-- connection (e.g. ':memory:'), so auth_users is not always present here.
CREATE TABLE IF NOT EXISTS workbook_ownership (
  workbook_id TEXT PRIMARY KEY REFERENCES workbooks(id) ON DELETE CASCADE ON UPDATE CASCADE,
  user_id INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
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

CREATE TABLE IF NOT EXISTS connections (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  driver TEXT NOT NULL,
  config TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_sheets_workbook ON sheets(workbook_id);
CREATE INDEX IF NOT EXISTS idx_cells_sheet ON cells(sheet_id);
CREATE INDEX IF NOT EXISTS idx_connections_driver ON connections(driver);

CREATE TABLE IF NOT EXISTS cell_comments (
  id TEXT PRIMARY KEY,
  workbook_id TEXT NOT NULL REFERENCES workbooks(id) ON DELETE CASCADE ON UPDATE CASCADE,
  sheet_name TEXT NOT NULL,
  cell_ref TEXT NOT NULL,
  user_id INTEGER NOT NULL,
  content TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  deleted_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_cell_comments_workbook_sheet_cell ON cell_comments(workbook_id, sheet_name, cell_ref);
CREATE INDEX IF NOT EXISTS idx_cell_comments_user ON cell_comments(user_id);
CREATE INDEX IF NOT EXISTS idx_cell_comments_deleted ON cell_comments(deleted_at);

CREATE TABLE IF NOT EXISTS workbook_shares (
  id TEXT PRIMARY KEY,
  workbook_id TEXT NOT NULL REFERENCES workbooks(id) ON DELETE CASCADE ON UPDATE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  expires_at TEXT,
  revoked_at TEXT
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_workbook_shares_token_hash ON workbook_shares(token_hash);
` + VERSIONS_SCHEMA_SQL;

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
  // Parallel test workers briefly contend for the shared development database.
  // Wait for their short writes instead of failing requests with SQLITE_BUSY.
  db.exec('PRAGMA busy_timeout = 10000');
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
  // Always report the schema version currently in effect.
  return SCHEMA_VERSION;
}

export { VERSIONS_SCHEMA_SQL, VERSIONS_SCHEMA_VERSION } from './schema.mjs';

/**
 * Connection management functions for the connections table.
 */

/**
 * Save a connection configuration.
 * @param {DatabaseSync} db
 * @param {Object} connection - { id, name, driver, config }
 * @returns {Object} The saved connection
 */
export function saveConnection(db, connection) {
  const stmt = db.prepare(`
    INSERT INTO connections (id, name, driver, config, created_at, updated_at)
    VALUES (?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  `);
  stmt.run(connection.id, connection.name, connection.driver, JSON.stringify(connection.config));
  return getConnection(db, connection.id);
}

/**
 * Get a connection by ID.
 * @param {DatabaseSync} db
 * @param {string} id
 * @returns {Object|null} The connection or null if not found
 */
export function getConnection(db, id) {
  const row = db.prepare('SELECT * FROM connections WHERE id = ?').get(id);
  if (!row) return null;
  return {
    ...row,
    config: JSON.parse(row.config),
  };
}

/**
 * List all connections.
 * @param {DatabaseSync} db
 * @returns {Array} Array of connections
 */
export function listConnections(db) {
  const rows = db.prepare('SELECT * FROM connections ORDER BY created_at DESC').all();
  return rows.map(row => ({
    ...row,
    config: JSON.parse(row.config),
  }));
}

/**
 * Delete a connection by ID.
 * @param {DatabaseSync} db
 * @param {string} id
 * @returns {boolean} True if deleted
 */
export function deleteConnection(db, id) {
  const result = db.prepare('DELETE FROM connections WHERE id = ?').run(id);
  return result.changes > 0;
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
