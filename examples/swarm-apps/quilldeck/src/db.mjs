// US0362: QuillDeck SQLite database module
// Opens/creates the SQLite database, runs migrations, exports db object.
// Uses Node.js built-in node:sqlite (requires Node 22+).

import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_DB_PATH = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../data/quilldeck.db',
);

const MIGRATIONS_DIR = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../migrations',
);

let db = null;

/**
 * Open the database at the given path (or default).
 * Creates the data directory if needed and runs migrations.
 * @param {string} [dbPath] - Database file path
 * @returns {DatabaseSync}
 */
export function openDatabase(
  dbPath = process.env.QUILLEDeck_DB_PATH ?? DEFAULT_DB_PATH,
) {
  mkdirSync(dirname(dbPath), { recursive: true });
  db = new DatabaseSync(dbPath, {
    enableForeignKeyConstraints: true,
  });
  db.exec('PRAGMA foreign_keys = ON');
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA busy_timeout = 10000');
  runMigrations(db);
  return db;
}

/**
 * Get the shared database instance, opening it if needed.
 * @returns {DatabaseSync}
 */
export function getDb() {
  if (!db) {
    db = openDatabase();
  }
  return db;
}

/**
 * Close the database connection.
 */
export function closeDb() {
  if (db) {
    db.close();
    db = null;
  }
}

/**
 * Run migrations from migrations/001_init.sql
 * @param {DatabaseSync} database
 */
function runMigrations(database) {
  // Create migrations tracking table
  database.exec(`
    CREATE TABLE IF NOT EXISTS migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    )
  `);

  // Check if migration 1 is already applied
  const applied = database.prepare('SELECT version FROM migrations').all();
  const appliedVersions = new Set(applied.map((r) => r.version));

  if (!appliedVersions.has(1)) {
    // Read and execute migration
    const migrationPath = resolve(MIGRATIONS_DIR, '001_init.sql');
    const sql = readFileSync(migrationPath, 'utf8');
    database.exec(sql);
    database
      .prepare('INSERT INTO migrations (version, name) VALUES (?, ?)')
      .run(1, 'init');
  }
}

// Export db as default (opens on import)
export default getDb();
