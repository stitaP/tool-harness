// US0252: Versioned migration runner for the PortalForge database.
// The core schema lives in schema.sql and is applied idempotently
// (CREATE TABLE IF NOT EXISTS); this runner tracks applied versions in the
// `migrations` table so future schema changes can be applied in order.
//
// Adapted from the GridSight storage layer (gridsight/src/db/sqlite.mjs, US0012).

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const SCHEMA_SQL_PATH = resolve(
  dirname(fileURLToPath(import.meta.url)),
  'schema.sql',
);

/**
 * Built-in migrations, applied in ascending version order.
 * Version 1 is the core schema from schema.sql.
 * Each entry: { version, name, sql } — sql may be null for bookkeeping-only.
 */
export const MIGRATIONS = [
  {
    version: 1,
    name: 'core-schema',
    sql: () => readFileSync(SCHEMA_SQL_PATH, 'utf8'),
  },
];

/**
 * Apply all pending migrations to an open DatabaseSync instance.
 * Idempotent: versions already recorded in the `migrations` table are skipped,
 * so calling migrate() twice (or on every server start) is safe.
 *
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {Array<{version:number,name:string,sql?:(db)=>string|string|null}>} [migrations]
 * @returns {number} the schema version now in effect
 */
export function migrate(db, migrations = MIGRATIONS) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    )
  `);
  const applied = new Set(
    db.prepare('SELECT version FROM migrations').all().map((r) => r.version),
  );
  const insert = db.prepare(
    'INSERT INTO migrations (version, name) VALUES (?, ?)',
  );
  const sorted = [...migrations].sort((a, b) => a.version - b.version);
  let current = 0;
  for (const m of sorted) {
    if (applied.has(m.version)) {
      current = Math.max(current, m.version);
      continue;
    }
    const sql = typeof m.sql === 'function' ? m.sql(db) : m.sql;
    db.exec('BEGIN');
    try {
      if (sql) db.exec(sql);
      insert.run(m.version, m.name);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw new Error(
        `migration v${m.version} (${m.name}) failed: ${err.message}`,
      );
    }
    current = m.version;
  }
  return current;
}

/**
 * Report which migration versions are applied.
 * @param {import('node:sqlite').DatabaseSync} db
 * @returns {Array<{version:number,name:string,applied_at:string}>}
 */
export function migrationStatus(db) {
  return db
    .prepare('SELECT version, name, applied_at FROM migrations ORDER BY version')
    .all();
}
