// SourceMind SQLite database layer using node:sqlite DatabaseSync.
// Adapted from portalforge/src/db/database.mjs and migrations.mjs.

import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const SCHEMA_SQL_PATH = resolve(HERE, 'schema.sql');
export const DEFAULT_DB_PATH = resolve(HERE, '../../data/sourcemind.sqlite');

export const MIGRATIONS = [
  {
    version: 1,
    name: 'core-schema',
    sql: () => readFileSync(SCHEMA_SQL_PATH, 'utf8'),
  },
  {
    version: 2,
    name: 'training-feedback',
    sql: () => `
      CREATE TABLE IF NOT EXISTS training_feedback (
        id TEXT PRIMARY KEY,
        notebook_id TEXT NOT NULL REFERENCES notebooks(id) ON DELETE CASCADE,
        message_id TEXT NOT NULL DEFAULT '',
        source_id TEXT NOT NULL DEFAULT '',
        rating INTEGER NOT NULL CHECK (rating IN (-1, 0, 1)),
        expert_skill TEXT NOT NULL DEFAULT 'general',
        page_ref TEXT NOT NULL DEFAULT '',
        question TEXT NOT NULL DEFAULT '',
        model_answer TEXT NOT NULL DEFAULT '',
        ideal_answer TEXT NOT NULL DEFAULT '',
        review_note TEXT NOT NULL DEFAULT '',
        citations_json TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      );
      CREATE INDEX IF NOT EXISTS idx_feedback_notebook ON training_feedback(notebook_id, created_at);
    `,
  },
  {
    version: 3,
    name: 'eval-results',
    sql: () => `
      CREATE TABLE IF NOT EXISTS eval_results (
        id TEXT PRIMARY KEY,
        notebook_id TEXT NOT NULL DEFAULT '',
        batch_name TEXT NOT NULL DEFAULT '',
        guide_name TEXT NOT NULL DEFAULT '',
        page_ref TEXT NOT NULL DEFAULT '',
        question_type TEXT NOT NULL DEFAULT 'overview',
        expert_skill TEXT NOT NULL DEFAULT 'general',
        question TEXT NOT NULL,
        model_answer TEXT NOT NULL DEFAULT '',
        llm_verdict TEXT NOT NULL CHECK (llm_verdict IN ('pass', 'partial', 'fail')),
        llm_score INTEGER NOT NULL DEFAULT 0,
        llm_rationale TEXT NOT NULL DEFAULT '',
        ground_truth_answer TEXT NOT NULL DEFAULT '',
        human_rating INTEGER CHECK (human_rating IN (-1, 0, 1)),
        human_feedback TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      );
      CREATE INDEX IF NOT EXISTS idx_eval_results_created ON eval_results(created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_eval_results_verdict ON eval_results(llm_verdict, question_type);
    `,
  },
];

/**
 * Apply pending schema migrations idempotently.
 * @param {DatabaseSync} db
 * @param {Array<{version:number,name:string,sql:string|((db:DatabaseSync)=>string)}>} [migrations]
 * @returns {number}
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
    db.prepare('SELECT version FROM migrations').all().map((row) => row.version),
  );
  const insert = db.prepare('INSERT INTO migrations (version, name) VALUES (?, ?)');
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
      throw new Error(`migration v${m.version} (${m.name}) failed: ${err.message}`);
    }
    current = m.version;
  }
  return current;
}

/**
 * Open (creating if needed) a SQLite database at dbPath and apply migrations.
 * @param {string} [dbPath]
 * @returns {DatabaseSync}
 */
export function openDatabase(dbPath = process.env.SOURCEMIND_DB_PATH ?? DEFAULT_DB_PATH) {
  if (dbPath !== ':memory:') {
    mkdirSync(dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath, {
    enableForeignKeyConstraints: true,
  });
  const journalMode = db.prepare('PRAGMA journal_mode = WAL').get();
  if (dbPath !== ':memory:' && String(journalMode.journal_mode).toLowerCase() !== 'wal') {
    throw new Error(`failed to enable WAL mode (journal_mode=${journalMode.journal_mode})`);
  }
  db.exec('PRAGMA foreign_keys = ON');
  db.exec('PRAGMA busy_timeout = 10000');
  migrate(db);
  return db;
}

let sharedDb = null;

/** Get or open the process-wide shared database instance. */
export function getDb() {
  if (!sharedDb) {
    sharedDb = openDatabase();
  }
  return sharedDb;
}

/** Close the process-wide shared database instance. */
export function closeDb() {
  if (sharedDb) {
    sharedDb.close();
    sharedDb = null;
  }
}

export default { openDatabase, migrate, getDb, closeDb, SCHEMA_SQL_PATH, DEFAULT_DB_PATH };
