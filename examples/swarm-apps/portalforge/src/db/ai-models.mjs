// US0312: SQLite storage for downloaded AI models
// Table: ai_models (id, repo, filename, path, size, quantization, sha256, downloadedAt)

import { getDb } from './database.mjs';

const TABLE_NAME = 'ai_models';

/**
 * Create the ai_models table if it doesn't exist.
 * @param {import('node:sqlite').DatabaseSync} [db] - Database instance (defaults to shared)
 */
export function createTable(db = getDb()) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS ${TABLE_NAME} (
      id TEXT PRIMARY KEY,
      repo TEXT NOT NULL,
      filename TEXT NOT NULL,
      path TEXT NOT NULL,
      size INTEGER NOT NULL,
      quantization TEXT,
      sha256 TEXT NOT NULL,
      downloaded_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    )
  `);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_${TABLE_NAME}_repo ON ${TABLE_NAME}(repo)`);
}

/**
 * Insert a new model record.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {Object} model - { id, repo, filename, path, size, quantization, sha256 }
 * @returns {Object} The inserted model
 */
export function insert(db, model) {
  const stmt = db.prepare(`
    INSERT INTO ${TABLE_NAME} 
    (id, repo, filename, path, size, quantization, sha256, downloaded_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  `);
  stmt.run(
    model.id,
    model.repo,
    model.filename,
    model.path,
    model.size,
    model.quantization || null,
    model.sha256
  );
  return get(db, model.id);
}

/**
 * Get a model by ID.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string} id
 * @returns {Object|null}
 */
export function get(db, id) {
  const row = db.prepare(`SELECT * FROM ${TABLE_NAME} WHERE id = ?`).get(id);
  if (!row) return null;
  return {
    id: row.id,
    repo: row.repo,
    filename: row.filename,
    path: row.path,
    size: row.size,
    quantization: row.quantization,
    sha256: row.sha256,
    downloadedAt: row.downloaded_at,
  };
}

/**
 * List all models.
 * @param {import('node:sqlite').DatabaseSync} db
 * @returns {Array}
 */
export function list(db = getDb()) {
  const rows = db.prepare(`SELECT * FROM ${TABLE_NAME} ORDER BY downloaded_at DESC`).all();
  return rows.map(row => ({
    id: row.id,
    repo: row.repo,
    filename: row.filename,
    path: row.path,
    size: row.size,
    quantization: row.quantization,
    sha256: row.sha256,
    downloadedAt: row.downloaded_at,
  }));
}

/**
 * Delete a model by ID.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string} id
 * @returns {boolean} True if deleted
 */
export function deleteModel(db, id) {
  const result = db.prepare(`DELETE FROM ${TABLE_NAME} WHERE id = ?`).run(id);
  return result.changes > 0;
}

export default { createTable, insert, get, list, deleteModel };