// US0321: SQLite storage for client applications and agent permissions.
// Tables: client_app, agent_permission

import { getDb } from '../../db/database.mjs';

const CLIENT_APP_TABLE = 'client_app';
const AGENT_PERMISSION_TABLE = 'agent_permission';

/**
 * Create the client_app and agent_permission tables if they don't exist.
 * @param {import('node:sqlite').DatabaseSync} db - Database instance
 */
export function createTables(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS ${CLIENT_APP_TABLE} (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      base_url TEXT NOT NULL,
      openapi_path TEXT,
      demo_username TEXT,
      demo_password_hash TEXT,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS ${AGENT_PERMISSION_TABLE} (
      id TEXT PRIMARY KEY,
      client_app_id TEXT NOT NULL REFERENCES client_app(id) ON DELETE CASCADE,
      agent_id TEXT NOT NULL,
      allowed_hosts_json TEXT NOT NULL,
      allowed_actions_json TEXT NOT NULL DEFAULT '{}',
      may_sign_in INTEGER NOT NULL DEFAULT 0,
      may_write INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    )
  `);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_${CLIENT_APP_TABLE}_name ON ${CLIENT_APP_TABLE}(name)`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_${AGENT_PERMISSION_TABLE}_client_app_id ON ${AGENT_PERMISSION_TABLE}(client_app_id)`);
}

/**
 * Insert a new client app record.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {Object} app - { id, name, baseUrl, openapiPath, demoUsername, demoPasswordHash }
 * @returns {Object} The inserted client app
 */
export function insertClientApp(db, app) {
  const stmt = db.prepare(`
    INSERT INTO ${CLIENT_APP_TABLE} 
    (id, name, base_url, openapi_path, demo_username, demo_password_hash, created_at)
    VALUES (?, ?, ?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  `);
  stmt.run(
    app.id,
    app.name,
    app.baseUrl,
    app.openapiPath || null,
    app.demoUsername || null,
    app.demoPasswordHash || null
  );
  return getClientApp(db, app.id);
}

/**
 * Get a client app by ID.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string} id
 * @returns {Object|null}
 */
export function getClientApp(db, id) {
  const row = db.prepare(`SELECT * FROM ${CLIENT_APP_TABLE} WHERE id = ?`).get(id);
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    baseUrl: row.base_url,
    openapiPath: row.openapi_path,
    demoUsername: row.demo_username,
    demoPasswordHash: row.demo_password_hash,
    createdAt: row.created_at,
  };
}

/**
 * List all client apps.
 * @param {import('node:sqlite').DatabaseSync} db
 * @returns {Array}
 */
export function listClientApps(db) {
  const rows = db.prepare(`SELECT * FROM ${CLIENT_APP_TABLE} ORDER BY created_at DESC`).all();
  return rows.map(row => ({
    id: row.id,
    name: row.name,
    baseUrl: row.base_url,
    openapiPath: row.openapi_path,
    demoUsername: row.demo_username,
    demoPasswordHash: row.demo_password_hash,
    createdAt: row.created_at,
  }));
}

/**
 * Update a client app by ID.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string} id
 * @param {Object} updates - fields to update
 * @returns {Object|null}
 */
export function updateClientApp(db, id, updates) {
  const fields = [];
  const values = [];
  if (updates.name !== undefined) { fields.push('name = ?'); values.push(updates.name); }
  if (updates.baseUrl !== undefined) { fields.push('base_url = ?'); values.push(updates.baseUrl); }
  if (updates.openapiPath !== undefined) { fields.push('openapi_path = ?'); values.push(updates.openapiPath); }
  if (updates.demoUsername !== undefined) { fields.push('demo_username = ?'); values.push(updates.demoUsername); }
  if (updates.demoPasswordHash !== undefined) { fields.push('demo_password_hash = ?'); values.push(updates.demoPasswordHash); }
  
  if (fields.length === 0) return getClientApp(db, id);
  
  values.push(id);
  const stmt = db.prepare(`UPDATE ${CLIENT_APP_TABLE} SET ${fields.join(', ')} WHERE id = ?`);
  const result = stmt.run(...values);
  if (result.changes === 0) return null;
  return getClientApp(db, id);
}

/**
 * Delete a client app by ID.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string} id
 * @returns {boolean} True if deleted
 */
export function deleteClientApp(db, id) {
  const result = db.prepare(`DELETE FROM ${CLIENT_APP_TABLE} WHERE id = ?`).run(id);
  return result.changes > 0;
}

// Agent Permission functions

/**
 * Insert a new agent permission record.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {Object} permission - { id, clientAppId, agentId, allowedHosts, allowedActions, maySignIn, mayWrite }
 * @returns {Object} The inserted permission
 */
export function insertAgentPermission(db, permission) {
  const stmt = db.prepare(`
    INSERT INTO ${AGENT_PERMISSION_TABLE} 
    (id, client_app_id, agent_id, allowed_hosts_json, allowed_actions_json, may_sign_in, may_write, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  `);
  stmt.run(
    permission.id,
    permission.clientAppId,
    permission.agentId,
    JSON.stringify(permission.allowedHosts || []),
    JSON.stringify(permission.allowedActions || []),
    permission.maySignIn ? 1 : 0,
    permission.mayWrite ? 1 : 0
  );
  return getAgentPermission(db, permission.id);
}

/**
 * Get an agent permission by ID.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string} id
 * @returns {Object|null}
 */
export function getAgentPermission(db, id) {
  const row = db.prepare(`SELECT * FROM ${AGENT_PERMISSION_TABLE} WHERE id = ?`).get(id);
  if (!row) return null;
  return {
    id: row.id,
    clientAppId: row.client_app_id,
    agentId: row.agent_id,
    allowedHosts: JSON.parse(row.allowed_hosts_json || '[]'),
    allowedActions: JSON.parse(row.allowed_actions_json || '[]'),
    maySignIn: Boolean(row.may_sign_in),
    mayWrite: Boolean(row.may_write),
    createdAt: row.created_at,
  };
}

/**
 * List agent permissions for a client app.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string} clientAppId
 * @returns {Array}
 */
export function listAgentPermissions(db, clientAppId) {
  const rows = db.prepare(`
    SELECT * FROM ${AGENT_PERMISSION_TABLE} 
    WHERE client_app_id = ? 
    ORDER BY created_at DESC
  `).all(clientAppId);
  return rows.map(row => ({
    id: row.id,
    clientAppId: row.client_app_id,
    agentId: row.agent_id,
    allowedHosts: JSON.parse(row.allowed_hosts_json || '[]'),
    allowedActions: JSON.parse(row.allowed_actions_json || '[]'),
    maySignIn: Boolean(row.may_sign_in),
    mayWrite: Boolean(row.may_write),
    createdAt: row.created_at,
  }));
}

/**
 * Get an agent permission by client app and agent.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string} clientAppId
 * @param {string} agentId
 * @returns {Object|null}
 */
export function getAgentPermissionByAppAndAgent(db, clientAppId, agentId) {
  const row = db.prepare(`
    SELECT * FROM ${AGENT_PERMISSION_TABLE} 
    WHERE client_app_id = ? AND agent_id = ?
  `).get(clientAppId, agentId);
  if (!row) return null;
  return {
    id: row.id,
    clientAppId: row.client_app_id,
    agentId: row.agent_id,
    allowedHosts: JSON.parse(row.allowed_hosts_json || '[]'),
    allowedActions: JSON.parse(row.allowed_actions_json || '[]'),
    maySignIn: Boolean(row.may_sign_in),
    mayWrite: Boolean(row.may_write),
    createdAt: row.created_at,
  };
}

/**
 * Update an agent permission by ID.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string} id
 * @param {Object} updates - fields to update
 * @returns {Object|null}
 */
export function updateAgentPermission(db, id, updates) {
  const fields = [];
  const values = [];
  if (updates.agentId !== undefined) { fields.push('agent_id = ?'); values.push(updates.agentId); }
  if (updates.allowedHosts !== undefined) { fields.push('allowed_hosts_json = ?'); values.push(JSON.stringify(updates.allowedHosts)); }
  if (updates.maySignIn !== undefined) { fields.push('may_sign_in = ?'); values.push(updates.maySignIn ? 1 : 0); }
  if (updates.mayWrite !== undefined) { fields.push('may_write = ?'); values.push(updates.mayWrite ? 1 : 0); }
  
  if (fields.length === 0) return getAgentPermission(db, id);
  
  values.push(id);
  const stmt = db.prepare(`UPDATE ${AGENT_PERMISSION_TABLE} SET ${fields.join(', ')} WHERE id = ?`);
  const result = stmt.run(...values);
  if (result.changes === 0) return null;
  return getAgentPermission(db, id);
}

/**
 * Delete an agent permission by ID.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string} id
 * @returns {boolean} True if deleted
 */
export function deleteAgentPermission(db, id) {
  const result = db.prepare(`DELETE FROM ${AGENT_PERMISSION_TABLE} WHERE id = ?`).run(id);
  return result.changes > 0;
}

export default {
  createTables,
  insertClientApp,
  getClientApp,
  listClientApps,
  updateClientApp,
  deleteClientApp,
  insertAgentPermission,
  getAgentPermission,
  listAgentPermissions,
  getAgentPermissionByAppAndAgent,
  updateAgentPermission,
  deleteAgentPermission,
};