// GridSight database schema extensions (US0019).
// Additional tables for workbook version history.

export const VERSIONS_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS workbook_versions (
  id TEXT PRIMARY KEY,
  workbook_id TEXT NOT NULL REFERENCES workbooks(id) ON DELETE CASCADE ON UPDATE CASCADE,
  version_num INTEGER NOT NULL,
  data_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  message TEXT,
  UNIQUE (workbook_id, version_num)
);

CREATE INDEX IF NOT EXISTS idx_workbook_versions_workbook ON workbook_versions(workbook_id);
CREATE INDEX IF NOT EXISTS idx_workbook_versions_created ON workbook_versions(created_at);
`;

export const VERSIONS_SCHEMA_VERSION = 2;