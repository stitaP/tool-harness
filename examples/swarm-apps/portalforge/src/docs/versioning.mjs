// US0286: Versioned documentation service and HTTP routes.
// Builds on the docs schema and version-aware FTS/tree helpers from US0285.

import {
  ensureDocsSchema,
  syncFts,
  searchDocs,
  buildDocsTree,
} from './search-index.mjs';

export const DEFAULT_DOCS_VERSION = 'latest';
export const DOCS_API_PREFIX = '/api/docs';

/** Apply the docs schema and backfill rows created before versioning. */
export function ensureVersionedDocsSchema(db) {
  ensureDocsSchema(db);
  db.prepare("UPDATE docs SET version = ? WHERE version = ''").run(DEFAULT_DOCS_VERSION);
  db.prepare("UPDATE docs_fts SET version = ? WHERE version = ''").run(DEFAULT_DOCS_VERSION);
  return db;
}

/** Insert or replace one version of a page and keep its FTS row in sync. */
export function savePage(db, doc) {
  const path = String(doc?.path ?? '').trim();
  const version = String(doc?.version ?? '').trim();
  if (!path || !version) throw new Error('savePage needs doc.path and doc.version');
  const title = String(doc?.title ?? '');
  const content = String(doc?.content ?? '');
  const frontMatter = String(doc?.frontMatter ?? '');
  const updatedAt = Number(doc?.updatedAt ?? Date.now());
  db.prepare(
    `INSERT INTO docs (path, version, title, content, frontMatter, updatedAt)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(path, version) DO UPDATE SET
       title = excluded.title,
       content = excluded.content,
       frontMatter = excluded.frontMatter,
       updatedAt = excluded.updatedAt`,
  ).run(path, version, title, content, frontMatter, updatedAt);
  syncFts(db, { path, version, title, content });
  return getPage(db, path, version);
}

/**
 * List versions in creation order. The most recently updated version is marked
 * latest, which also works for non-semantic labels such as "draft".
 */
export function getVersions(db) {
  const rows = db.prepare(
    `SELECT version, MAX(updatedAt) AS lastUpdated, MIN(rowid) AS firstRow
       FROM docs
      GROUP BY version
      ORDER BY firstRow`,
  ).all();
  if (rows.length === 0) return [];
  const latest = rows[rows.length - 1];
  return rows.map((row) => ({
    version: row.version,
    label: row.version,
    isLatest: row.version === latest.version,
  }));
}

export function getTree(db, version) {
  return buildDocsTree(db, version);
}

export function search(db, query, version, options = {}) {
  return searchDocs(db, query, { ...options, version });
}

export function getPage(db, path, version) {
  const row = db.prepare(
    `SELECT path, version, title, content, frontMatter, updatedAt
       FROM docs WHERE path = ? AND version = ?`,
  ).get(String(path), String(version));
  return row ?? null;
}

/** A small injectable service for applications and tests. */
export function createVersioning(db) {
  ensureVersionedDocsSchema(db);
  return {
    savePage: (doc) => savePage(db, doc),
    getVersions: () => getVersions(db),
    getTree: (version) => getTree(db, version),
    search: (query, version, options) => search(db, query, version, options),
    getPage: (path, version) => getPage(db, path, version),
  };
}

function sendJson(res, status, payload) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(payload));
}

/** Create a Node HTTP handler for the public, read-only docs endpoints. */
export function createVersioningRoutes({ db } = {}) {
  if (!db) throw new Error('createVersioningRoutes needs db');
  ensureVersionedDocsSchema(db);
  return async function docsVersioningHandler(req, res) {
    const url = new URL(req.url ?? '/', `http://${req.headers?.host || 'localhost'}`);
    if ((req.method ?? 'GET') !== 'GET' || !url.pathname.startsWith(`${DOCS_API_PREFIX}/`)) {
      sendJson(res, 404, { error: 'Not Found' });
      return;
    }
    const version = url.searchParams.get('version') || undefined;
    if (url.pathname === `${DOCS_API_PREFIX}/versions`) {
      sendJson(res, 200, getVersions(db));
    } else if (url.pathname === `${DOCS_API_PREFIX}/tree`) {
      sendJson(res, 200, { tree: getTree(db, version) });
    } else if (url.pathname === `${DOCS_API_PREFIX}/search`) {
      sendJson(res, 200, { results: search(db, url.searchParams.get('q') ?? '', version) });
    } else if (url.pathname === `${DOCS_API_PREFIX}/page`) {
      const path = url.searchParams.get('path');
      const page = path && version ? getPage(db, path, version) : null;
      sendJson(res, page ? 200 : 404, page ?? { error: 'page not found' });
    } else {
      sendJson(res, 404, { error: 'Not Found' });
    }
  };
}

export const createDocsRoutes = createVersioningRoutes;

export function mountVersioningRoutes(router, options) {
  const handler = createVersioningRoutes(options);
  router.mount(DOCS_API_PREFIX, handler);
  return handler;
}

export default createVersioning;
