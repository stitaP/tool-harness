// NO REUSE: gridsight/public/js/grid-comments.mjs is a spreadsheet cell-comments
// popup UI, not a docs FTS5 search index, so it does not fit this module.
// US0285: Full-text search index and folder-tree builder for documentation pages.
// Pages live in the `docs` table (migrations/005_docs.sql); docs_fts is a plain
// FTS5 virtual table (porter tokenizer) kept in sync by syncFts() on every
// page save (auto-save from E1-S5 calls syncFts). Search uses FTS5 MATCH with
// bm25 ranking and the snippet() function for highlighted excerpts.
//
// Reference: https://www.sqlite.org/fts5.html (MATCH, bm25(), snippet())
//            https://www.sqlite.org/lang_with.html (recursive CTEs, used by
//            buildDocsTree's folder walk in SQL)

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildFtsQuery } from '../media/library.mjs';

export { buildFtsQuery };

export const DOCS_MIGRATION_PATH = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../migrations/005_docs.sql',
);

export const DOCS_SCHEMA_SQL = readFileSync(DOCS_MIGRATION_PATH, 'utf8');

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;

/**
 * Apply migrations/005_docs.sql (docs table + docs_fts FTS5 table).
 * Idempotent: safe to call on every open.
 * @param {import('node:sqlite').DatabaseSync} db
 */
export function ensureDocsSchema(db) {
  db.exec(DOCS_SCHEMA_SQL);
  return db;
}

/**
 * Upsert one docs page into the FTS index. Call on every page save.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {{path:string, version:string, title?:string, content?:string}} doc
 */
export function syncFts(db, doc) {
  const path = String(doc?.path ?? '');
  const version = String(doc?.version ?? '');
  if (!path || !version) {
    throw new Error('syncFts needs doc.path and doc.version');
  }
  const title = String(doc?.title ?? '');
  const content = String(doc?.content ?? '');
  // Plain (non-external-content) FTS5 table: delete by rowid via the hidden
  // rowid column is not possible for content tables, so delete by MATCH on
  // the unique path+version pair using the special 'delete' is not available
  // either — instead we delete rows whose path+version columns match.
  db.prepare('DELETE FROM docs_fts WHERE path = ? AND version = ?').run(path, version);
  db.prepare('INSERT INTO docs_fts (path, version, title, content) VALUES (?, ?, ?, ?)').run(
    path,
    version,
    title,
    content,
  );
}

/**
 * Remove a page from the FTS index (page deleted).
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string} path
 * @param {string} version
 */
export function removeFromFts(db, path, version) {
  db.prepare('DELETE FROM docs_fts WHERE path = ? AND version = ?').run(String(path), String(version));
}

/**
 * Full-text search over docs pages.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string} query raw user query (quoted per token, ANDed; trailing *
 *   kept for prefix search)
 * @param {{version?:string, limit?:number}} [options]
 * @returns {Array<{path:string, version:string, title:string, snippet:string, rank:number}>}
 *   ranked best-first (bm25 ascending = most relevant first)
 */
export function searchDocs(db, query, options = {}) {
  const match = buildFtsQuery(query);
  if (!match) return [];
  const limit = Math.min(
    Math.max(Number.parseInt(options.limit ?? DEFAULT_LIMIT, 10) || DEFAULT_LIMIT, 1),
    MAX_LIMIT,
  );
  const params = [match];
  let versionFilter = '';
  if (options.version) {
    versionFilter = ' AND version = ?';
    params.push(String(options.version));
  }
  const rows = db
    .prepare(
      `SELECT path, version, title,
              snippet(docs_fts, 3, '<mark>', '</mark>', '…', 12) AS snippet,
              bm25(docs_fts) AS rank
         FROM docs_fts
        WHERE docs_fts MATCH ?${versionFilter}
        ORDER BY rank
        LIMIT ?`,
    )
    .all(...params, limit);
  return rows.map((row) => ({
    path: row.path,
    version: row.version,
    title: row.title,
    snippet: row.snippet,
    rank: row.rank,
  }));
}

/**
 * Build the sidebar tree for one docs version: nested
 * {name, path, children[]} where folders have children and pages have a path.
 * Built from the flat docs rows (folder = path prefix before the first '/').
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string} [version] when given, only that version's pages are included
 * @returns {Array<{name:string, path:string|null, children:Array}>}
 */
export function buildDocsTree(db, version) {
  let rows;
  if (version) {
    rows = db
      .prepare('SELECT path, title FROM docs WHERE version = ? ORDER BY path')
      .all(String(version));
  } else {
    rows = db.prepare('SELECT path, title FROM docs ORDER BY path').all();
  }
  const root = [];
  const folders = new Map(); // dirPath -> children array
  for (const row of rows) {
    const path = String(row.path);
    const slash = path.indexOf('/');
    if (slash === -1) {
      root.push({ name: path, path, title: row.title ?? '', children: [] });
      continue;
    }
    const dir = path.slice(0, slash);
    if (!folders.has(dir)) {
      const node = { name: dir, path: null, title: '', children: [] };
      folders.set(dir, node.children);
      root.push(node);
    }
    folders.get(dir).push({ name: path.slice(slash + 1), path, title: row.title ?? '', children: [] });
  }
  return root;
}
