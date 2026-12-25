// US0314: SQLite storage for AI agents with encrypted key support.
// Table: ai_agents (id, name, type, baseUrl, model, contextLimit, tokenBudget, keyEncrypted, createdAt, usage)

import { getDb } from './database.mjs';

const TABLE_NAME = 'ai_agents';

/**
 * Create the ai_agents table if it doesn't exist.
 * @param {import('node:sqlite').DatabaseSync} [db] - Database instance (defaults to shared)
 */
export function createTable(db = getDb()) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS ${TABLE_NAME} (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      type TEXT NOT NULL CHECK (type IN ('nvidia', 'openrouter', 'custom')),
      base_url TEXT,
      model TEXT NOT NULL,
      context_limit INTEGER DEFAULT 4096,
      token_budget INTEGER DEFAULT 100000,
      key_encrypted TEXT,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      usage INTEGER DEFAULT 0
    )
  `);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_${TABLE_NAME}_type ON ${TABLE_NAME}(type)`);
}

/**
 * Insert a new agent.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {Object} agent - { id, name, type, baseUrl, model, contextLimit, tokenBudget, keyEncrypted }
 * @returns {Object} The inserted agent (without plaintext key)
 */
export function insert(db, agent) {
  const stmt = db.prepare(`
    INSERT INTO ${TABLE_NAME} 
    (id, name, type, base_url, model, context_limit, token_budget, key_encrypted, created_at, usage)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 0)
  `);
  stmt.run(
    agent.id,
    agent.name,
    agent.type,
    agent.baseUrl || null,
    agent.model,
    agent.contextLimit || 4096,
    agent.tokenBudget || 100000,
    agent.keyEncrypted || null
  );
  return get(db, agent.id);
}

/**
 * Get an agent by ID (key is NOT returned).
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string} id
 * @returns {Object|null}
 */
export function get(db, id) {
  const row = db.prepare(`SELECT * FROM ${TABLE_NAME} WHERE id = ?`).get(id);
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    baseUrl: row.base_url,
    model: row.model,
    contextLimit: row.context_limit,
    tokenBudget: row.token_budget,
    usage: row.usage,
    createdAt: row.created_at,
    // keyEncrypted is intentionally NOT returned
  };
}

/**
 * List all agents (keys are NOT returned).
 * @param {import('node:sqlite').DatabaseSync} db
 * @returns {Array}
 */
export function list(db = getDb()) {
  const rows = db.prepare(`SELECT * FROM ${TABLE_NAME} ORDER BY created_at DESC`).all();
  return rows.map(row => ({
    id: row.id,
    name: row.name,
    type: row.type,
    baseUrl: row.base_url,
    model: row.model,
    contextLimit: row.context_limit,
    tokenBudget: row.token_budget,
    usage: row.usage,
    createdAt: row.created_at,
  }));
}

/**
 * Delete an agent by ID.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string} id
 * @returns {boolean} True if deleted
 */
export function deleteAgent(db, id) {
  const result = db.prepare(`DELETE FROM ${TABLE_NAME} WHERE id = ?`).run(id);
  return result.changes > 0;
}

/**
 * Update usage (token count) for an agent.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string} id
 * @param {number} tokens - Number of tokens to add
 * @returns {number} New usage total
 */
export function updateUsage(db, id, tokens) {
  const stmt = db.prepare(`
    UPDATE ${TABLE_NAME} SET usage = usage + ? WHERE id = ?
  `);
  stmt.run(tokens, id);
  const row = db.prepare(`SELECT usage FROM ${TABLE_NAME} WHERE id = ?`).get(id);
  return row ? row.usage : 0;
}

/**
 * Get the encrypted key for an agent (for internal use only).
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string} id
 * @returns {string|null}
 */
export function getEncryptedKey(db, id) {
  const row = db.prepare(`SELECT key_encrypted FROM ${TABLE_NAME} WHERE id = ?`).get(id);
  return row ? row.key_encrypted : null;
}

/**
 * Update an agent's encrypted key.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string} id
 * @param {string} keyEncrypted - Encrypted key
 * @returns {boolean} True if updated
 */
export function updateKey(db, id, keyEncrypted) {
  const result = db.prepare(`UPDATE ${TABLE_NAME} SET key_encrypted = ? WHERE id = ?`).run(keyEncrypted, id);
  return result.changes > 0;
}

export default { createTable, insert, get, list, deleteAgent, updateUsage, getEncryptedKey, updateKey };