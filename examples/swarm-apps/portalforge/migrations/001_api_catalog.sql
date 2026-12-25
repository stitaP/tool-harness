-- US0271: API catalog tables for normalized API model with versioning.
-- All four API styles (REST, SOAP, GraphQL, MCP) share this unified catalog.

-- Main catalog table: one row per API
CREATE TABLE IF NOT EXISTS api_catalog (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  style TEXT NOT NULL CHECK (style IN ('rest', 'soap', 'graphql', 'mcp')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- API versions: each import creates a new version
CREATE TABLE IF NOT EXISTS api_versions (
  id TEXT PRIMARY KEY,
  catalog_id TEXT NOT NULL REFERENCES api_catalog(id) ON DELETE CASCADE ON UPDATE CASCADE,
  version TEXT NOT NULL,
  spec_hash TEXT NOT NULL,
  imported_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  changelog TEXT,
  UNIQUE (catalog_id, version)
);

-- API operations: endpoints, methods, paths
CREATE TABLE IF NOT EXISTS api_operations (
  id TEXT PRIMARY KEY,
  version_id TEXT NOT NULL REFERENCES api_versions(id) ON DELETE CASCADE ON UPDATE CASCADE,
  method TEXT NOT NULL,
  path TEXT NOT NULL,
  summary TEXT,
  details_json TEXT,
  UNIQUE (version_id, method, path)
);

-- API types: schemas, models, definitions
CREATE TABLE IF NOT EXISTS api_types (
  id TEXT PRIMARY KEY,
  version_id TEXT NOT NULL REFERENCES api_versions(id) ON DELETE CASCADE ON UPDATE CASCADE,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  schema_json TEXT,
  UNIQUE (version_id, name)
);

-- Changelog: diff between versions
CREATE TABLE IF NOT EXISTS api_changelog (
  id TEXT PRIMARY KEY,
  from_version TEXT NOT NULL,
  to_version TEXT NOT NULL,
  diff_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- Indexes for efficient queries
CREATE INDEX IF NOT EXISTS idx_api_versions_catalog ON api_versions(catalog_id);
CREATE INDEX IF NOT EXISTS idx_api_operations_version ON api_operations(version_id);
CREATE INDEX IF NOT EXISTS idx_api_types_version ON api_types(version_id);
CREATE INDEX IF NOT EXISTS idx_api_changelog_from_to ON api_changelog(from_version, to_version);