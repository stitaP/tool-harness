-- US0285: Documentation pages table and FTS5 full-text index.
-- One row per docs page per version; docs_fts is a contentless-sync FTS5 index
-- (porter tokenizer) kept in sync by src/docs/search-index.mjs syncFts().
CREATE TABLE IF NOT EXISTS docs (
  path TEXT NOT NULL,
  version TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  content TEXT NOT NULL DEFAULT '',
  frontMatter TEXT NOT NULL DEFAULT '',
  updatedAt INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (path, version)
);

CREATE INDEX IF NOT EXISTS idx_docs_version ON docs(version);

CREATE VIRTUAL TABLE IF NOT EXISTS docs_fts USING fts5(
  path,
  version,
  title,
  content,
  tokenize = 'porter'
);
