// US0271: SQLite storage layer for the normalized API model.
// Provides CRUD operations, versioning, and changelog computation.
// Uses the shared PortalForge database connection.

import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { openDatabase } from '../db/database.mjs';
import { computeDiff } from './api-model.mjs';

// Two table layouts exist for the same data. The app's database (src/db/schema.sql via openDatabase) has
// api_catalog(kind, current_version_id, updated_at) and api_versions(api_id, version INTEGER, model_json, changelog_json,
// created_at): the model, its operations and types live in model_json. initApiTables() (unit tests, migrations/001) has
// api_catalog(style), api_versions(catalog_id, spec_hash, imported_at, changelog) plus api_operations/api_types/api_changelog.
// Every function below works on both, so the Portal pages work on the real database (US0357).
const layoutCache = new WeakMap();
function isReal(db) {
  let v = layoutCache.get(db);
  if (v === undefined) {
    const cols = db.prepare('PRAGMA table_info(api_catalog)').all().map((c) => c.name);
    v = cols.includes('kind') && !cols.includes('style');
    layoutCache.set(db, v);
  }
  return v;
}
function parseJson(text, fallback = null) { try { return text ? JSON.parse(text) : fallback; } catch { return fallback; } }
/** A version row of the real layout, in the shape the old layout returns. */
function realVersion(row) {
  const model = parseJson(row.model_json, {});
  return {
    id: row.id,
    catalog_id: row.api_id,
    version: String(model.semver ?? model.info?.version ?? model.version ?? row.version),
    number: row.version,
    spec_hash: model.specHash ?? null,
    imported_at: row.created_at,
    changelog: parseJson(row.changelog_json),
    model,
  };
}
function realVersions(catalogId, db) {
  return db.prepare('SELECT id, api_id, version, model_json, changelog_json, created_at FROM api_versions WHERE api_id = ? ORDER BY version ASC')
    .all(catalogId).map(realVersion);
}
const logicalId = (method, path) => `${String(method).toLowerCase()}_${String(path).replace(/[{}]/g, '').replace(/\//g, '_').replace(/^_/, '')}`;

/**
 * Create a new API catalog entry.
 * @param {string} name - Catalog name
 * @param {string} style - API style (rest, soap, graphql, mcp)
 * @param {DatabaseSync} [db] - Database connection (defaults to shared)
 * @returns {Object} The created catalog entry
 */
export function createCatalog(name, style, db = openDatabase()) {
  if (isReal(db)) {
    const id = randomUUID(); const now = new Date().toISOString();
    db.prepare('INSERT INTO api_catalog (id, name, kind, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(id, name, style, now, now);
    return { id, name, style, created_at: now };
  }
  const id = randomUUID();
  const now = new Date().toISOString();
  
  const stmt = db.prepare(`
    INSERT INTO api_catalog (id, name, style, created_at)
    VALUES (?, ?, ?, ?)
  `);
  stmt.run(id, name, style, now);
  
  return {
    id,
    name,
    style,
    created_at: now,
  };
}

/**
 * Import an API version into a catalog.
 * Creates a new version entry and computes changelog if there's a previous version.
 * @param {string} catalogId - The catalog ID
 * @param {Object} model - The API model
 * @param {string} specHash - Hash of the original spec
 * @param {DatabaseSync} [db] - Database connection (defaults to shared)
 * @returns {Object} The created version entry
 */
export function importVersion(catalogId, model, specHash, db = openDatabase()) {
  if (isReal(db)) {
    const semver = model.info?.version || '1.0.0';
    const id = randomUUID(); const now = new Date().toISOString();
    const prev = realVersions(catalogId, db).at(-1);
    const changelog = prev ? JSON.stringify(computeDiff(prev.model, model)) : null;
    const number = (prev?.number ?? 0) + 1;
    db.prepare('INSERT INTO api_versions (id, api_id, version, model_json, changelog_json, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(id, catalogId, number, JSON.stringify({ ...model, semver, specHash }), changelog, now);
    db.prepare('UPDATE api_catalog SET current_version_id = ?, updated_at = ? WHERE id = ?').run(id, now, catalogId);
    return { id, catalog_id: catalogId, version: semver, spec_hash: specHash, imported_at: now, changelog };
  }
  const version = model.info?.version || '1.0.0';
  const id = randomUUID();
  const now = new Date().toISOString();
  
  // Get the latest version for this catalog to compute diff
  const latest = db.prepare(`
    SELECT id FROM api_versions 
    WHERE catalog_id = ? 
    ORDER BY imported_at DESC 
    LIMIT 1
  `).get(catalogId);
  
  let changelog = null;
  
  if (latest) {
    // Get the old model from the database
    const oldModel = getVersion(catalogId, version, db);
    if (oldModel) {
      const diff = computeDiff(oldModel, model);
      changelog = JSON.stringify(diff);
    }
  }
  
  const stmt = db.prepare(`
    INSERT INTO api_versions (id, catalog_id, version, spec_hash, imported_at, changelog)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  stmt.run(id, catalogId, version, specHash, now, changelog);
  
  // Insert operations
  const opStmt = db.prepare(`
    INSERT INTO api_operations (id, version_id, method, path, summary, details_json)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  
  for (const op of model.operations || []) {
    // keep the model's own operation id; a second version of the same API needs ids of its own (id is the primary key)
    const taken = op.id && db.prepare('SELECT 1 FROM api_operations WHERE id = ?').get(op.id);
    opStmt.run(
      op.id && !taken ? op.id : randomUUID(),
      id,
      op.method,
      op.path,
      op.summary || null,
      JSON.stringify(op.details_json || {})
    );
  }
  
  // Insert types
  const typeStmt = db.prepare(`
    INSERT INTO api_types (id, version_id, name, kind, schema_json)
    VALUES (?, ?, ?, ?, ?)
  `);
  
  for (const type of model.types || []) {
    typeStmt.run(
      type.id,
      id,
      type.name,
      type.kind,
      JSON.stringify(type.schema || {})
    );
  }
  
  return {
    id,
    catalog_id: catalogId,
    version,
    spec_hash: specHash,
    imported_at: now,
    changelog,
  };
}

/**
 * List all API catalogs.
 * @param {DatabaseSync} [db] - Database connection (defaults to shared)
 * @returns {Object[]} Array of catalog entries
 */
export function listCatalogs(db = openDatabase()) {
  if (isReal(db)) {
    return db.prepare('SELECT id, name, kind AS style, created_at FROM api_catalog ORDER BY created_at DESC').all()
      .map((r) => ({ id: r.id, name: r.name, style: r.style, created_at: r.created_at }));
  }
  const rows = db.prepare(`
    SELECT id, name, style, created_at FROM api_catalog ORDER BY created_at DESC
  `).all();
  
  return rows.map(row => ({
    id: row.id,
    name: row.name,
    style: row.style,
    created_at: row.created_at,
  }));
}

/**
 * Get a specific version of an API catalog.
 * @param {string} catalogId - The catalog ID
 * @param {string} version - The version string
 * @param {DatabaseSync} [db] - Database connection (defaults to shared)
 * @returns {Object|null} The version entry or null if not found
 */
export function getVersion(catalogId, version, db = openDatabase()) {
  if (isReal(db)) {
    const v = realVersions(catalogId, db).find((x) => x.version === String(version) || String(x.number) === String(version));
    if (!v) return null;
    const m = v.model;
    const ops = m.operations ?? m.endpoints ?? [];
    return {
      id: v.id, catalog_id: catalogId, version: v.version, spec_hash: v.spec_hash, imported_at: v.imported_at, changelog: v.changelog,
      // the reference renderer needs the style and the info block of the model
      style: m.style ?? db.prepare('SELECT kind FROM api_catalog WHERE id = ?').get(catalogId)?.kind,
      info: m.info ?? { title: m.title, version: v.version, description: m.description },
      operations: ops.map((op) => ({ id: op.id ?? logicalId(op.method, op.path), method: op.method, path: op.path, summary: op.summary ?? null, details_json: op.details_json ?? op.details ?? {} })),
      types: (m.types ?? []).map((t) => ({ id: t.id ?? t.name, name: t.name, kind: t.kind, schema: t.schema ?? {} })),
    };
  }
  const row = db.prepare(`
    SELECT id, catalog_id, version, spec_hash, imported_at, changelog 
    FROM api_versions 
    WHERE catalog_id = ? AND version = ?
  `).get(catalogId, version);
  
  if (!row) return null;
  
  // Get operations for this version
  const ops = db.prepare(`
    SELECT id, method, path, summary, details_json 
    FROM api_operations 
    WHERE version_id = ?
  `).all(row.id);
  
  // Get types for this version
  const types = db.prepare(`
    SELECT id, name, kind, schema_json 
    FROM api_types 
    WHERE version_id = ?
  `).all(row.id);
  
  // Compute logical ID from method + path for consistent API responses
  const computeLogicalId = (method, path) => {
    const cleanPath = path.replace(/[{}]/g, '').replace(/\//g, '_').replace(/^_/, '');
    return `${method.toLowerCase()}_${cleanPath}`;
  };

  return {
    id: row.id,
    catalog_id: row.catalog_id,
    style: db.prepare('SELECT style FROM api_catalog WHERE id = ?').get(catalogId)?.style,
    version: row.version,
    spec_hash: row.spec_hash,
    imported_at: row.imported_at,
    changelog: row.changelog ? JSON.parse(row.changelog) : null,
    operations: ops.map(op => ({
      id: computeLogicalId(op.method, op.path),
      method: op.method,
      path: op.path,
      summary: op.summary,
      details_json: op.details_json ? JSON.parse(op.details_json) : {},
    })),
    types: types.map(t => ({
      id: t.name,
      name: t.name,
      kind: t.kind,
      schema: t.schema_json ? JSON.parse(t.schema_json) : {},
    })),
  };
}

/**
 * Get the changelog between two versions.
 * @param {string} catalogId - The catalog ID
 * @param {string} fromVer - The from version
 * @param {string} toVer - The to version
 * @param {DatabaseSync} [db] - Database connection (defaults to shared)
 * @returns {Object|null} The changelog entry or null if not found
 */
export function getChangelog(catalogId, fromVer, toVer, db = openDatabase()) {
  if (isReal(db)) {
    const vs = realVersions(catalogId, db);
    const to = vs.find((x) => x.version === String(toVer) || String(x.number) === String(toVer));
    if (!to || !to.changelog) return null;
    return { id: to.id, from_version: String(fromVer), to_version: to.version, diff_json: to.changelog, created_at: to.imported_at };
  }
  const row = db.prepare(`
    SELECT id, from_version, to_version, diff_json, created_at 
    FROM api_changelog 
    WHERE from_version = ? AND to_version = ?
  `).get(fromVer, toVer);
  
  if (!row) return null;
  
  return {
    id: row.id,
    from_version: row.from_version,
    to_version: row.to_version,
    diff_json: row.diff_json ? JSON.parse(row.diff_json) : {},
    created_at: row.created_at,
  };
}

/**
 * Get all versions for a catalog.
 * @param {string} catalogId - The catalog ID
 * @param {DatabaseSync} [db] - Database connection (defaults to shared)
 * @returns {Object[]} Array of version entries
 */
export function listVersions(catalogId, db = openDatabase()) {
  if (isReal(db)) {
    return realVersions(catalogId, db).map(({ id, version, spec_hash, imported_at, changelog }) => ({ id, version, spec_hash, imported_at, changelog }));
  }
  const rows = db.prepare(`
    SELECT id, version, spec_hash, imported_at, changelog 
    FROM api_versions 
    WHERE catalog_id = ? 
    ORDER BY imported_at ASC
  `).all(catalogId);
  
  return rows.map(row => ({
    id: row.id,
    version: row.version,
    spec_hash: row.spec_hash,
    imported_at: row.imported_at,
    changelog: row.changelog ? JSON.parse(row.changelog) : null,
  }));
}

/**
 * Delete a catalog and all its versions.
 * @param {string} catalogId - The catalog ID
 * @param {DatabaseSync} [db] - Database connection (defaults to shared)
 * @returns {boolean} True if deleted
 */
export function deleteCatalog(catalogId, db = openDatabase()) {
  if (isReal(db)) db.prepare('DELETE FROM api_versions WHERE api_id = ?').run(catalogId);
  const result = db.prepare('DELETE FROM api_catalog WHERE id = ?').run(catalogId);
  return result.changes > 0;
}

/**
 * Get catalog by ID.
 * @param {string} catalogId - The catalog ID
 * @param {DatabaseSync} [db] - Database connection (defaults to shared)
 * @returns {Object|null} The catalog or null if not found
 */
export function getCatalog(catalogId, db = openDatabase()) {
  if (isReal(db)) {
    const r = db.prepare('SELECT id, name, kind AS style, created_at FROM api_catalog WHERE id = ?').get(catalogId);
    return r ? { id: r.id, name: r.name, style: r.style, created_at: r.created_at } : null;
  }
  const row = db.prepare('SELECT id, name, style, created_at FROM api_catalog WHERE id = ?').get(catalogId);
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    style: row.style,
    created_at: row.created_at,
  };
}

/**
 * Get the next version number for a catalog.
 * Increments the patch version (e.g., 1.0.0 -> 1.0.1).
 * @param {string} catalogId - The catalog ID
 * @param {DatabaseSync} [db] - Database connection (defaults to shared)
 * @returns {string} The next version string
 */
export function getNextVersion(catalogId, db = openDatabase()) {
  const versions = listVersions(catalogId, db);
  if (versions.length === 0) {
    return '1.0.0';
  }
  
  // Parse the latest version and increment patch
  const latestVersion = versions[versions.length - 1].version;
  const parts = latestVersion.split('.').map(Number);
  if (parts.length !== 3) {
    return '1.0.0';
  }
  
  // Increment patch version
  parts[2] += 1;
  return `${parts[0]}.${parts[1]}.${parts[2]}`;
}

/**
 * Initialize the API tables (for testing with in-memory DB).
 * @param {DatabaseSync} db - Database connection
 */
export function initApiTables(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS api_catalog (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      style TEXT NOT NULL CHECK (style IN ('rest', 'soap', 'graphql', 'mcp')),
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );

    CREATE TABLE IF NOT EXISTS api_versions (
      id TEXT PRIMARY KEY,
      catalog_id TEXT NOT NULL REFERENCES api_catalog(id) ON DELETE CASCADE ON UPDATE CASCADE,
      version TEXT NOT NULL,
      spec_hash TEXT NOT NULL,
      imported_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      changelog TEXT,
      UNIQUE (catalog_id, version)
    );

    CREATE TABLE IF NOT EXISTS api_operations (
      id TEXT PRIMARY KEY,
      version_id TEXT NOT NULL REFERENCES api_versions(id) ON DELETE CASCADE ON UPDATE CASCADE,
      method TEXT NOT NULL,
      path TEXT NOT NULL,
      summary TEXT,
      details_json TEXT,
      UNIQUE (version_id, method, path)
    );

    CREATE TABLE IF NOT EXISTS api_types (
      id TEXT PRIMARY KEY,
      version_id TEXT NOT NULL REFERENCES api_versions(id) ON DELETE CASCADE ON UPDATE CASCADE,
      name TEXT NOT NULL,
      kind TEXT NOT NULL,
      schema_json TEXT,
      UNIQUE (version_id, name)
    );

    CREATE TABLE IF NOT EXISTS api_changelog (
      id TEXT PRIMARY KEY,
      from_version TEXT NOT NULL,
      to_version TEXT NOT NULL,
      diff_json TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );

    CREATE INDEX IF NOT EXISTS idx_api_versions_catalog ON api_versions(catalog_id);
    CREATE INDEX IF NOT EXISTS idx_api_operations_version ON api_operations(version_id);
    CREATE INDEX IF NOT EXISTS idx_api_types_version ON api_types(version_id);
    CREATE INDEX IF NOT EXISTS idx_api_changelog_from_to ON api_changelog(from_version, to_version);
  `);
}