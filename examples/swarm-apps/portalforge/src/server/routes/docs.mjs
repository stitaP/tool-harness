// US0285: HTTP routes for documentation navigation and search.
//   GET /api/docs/tree?version=   -> { tree: [{name, path, children[]}] }
//   GET /api/docs/search?q=&version= -> { results: [{path, version, title, snippet, rank}] }
// Both are read-only and public (docs are published content); the docs table
// and docs_fts index are managed by src/docs/search-index.mjs.

import {
  ensureDocsSchema,
  buildDocsTree,
  searchDocs,
} from '../../docs/search-index.mjs';

export const DOCS_PREFIX = '/api/docs';

function sendJson(res, status, payload) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(payload));
}

/**
 * Create the docs route handler.
 * @param {{db?:object}} [options] db: open SQLite database
 * @returns {(req:any, res:any)=>void} the mounted handler
 */
export function createDocsRoutes(options = {}) {
  const db = options.db;
  if (!db) throw new Error('createDocsRoutes needs a db');
  ensureDocsSchema(db);

  return function docsRouteHandler(req, res) {
    const url = new URL(req.url ?? '/', `http://${req.headers?.host || 'localhost'}`);
    const pathname = url.pathname;
    const method = req.method ?? 'GET';

    if (!(pathname === DOCS_PREFIX || pathname.startsWith(`${DOCS_PREFIX}/`))) {
      sendJson(res, 404, { error: 'Not Found' });
      return;
    }
    const rest = pathname === DOCS_PREFIX ? '' : pathname.slice(DOCS_PREFIX.length);

    try {
      if (method === 'GET' && (rest === '/tree' || rest === '/tree/')) {
        const version = url.searchParams.get('version') ?? undefined;
        sendJson(res, 200, { tree: buildDocsTree(db, version) });
        return;
      }
      if (method === 'GET' && (rest === '/search' || rest === '/search/')) {
        const q = url.searchParams.get('q') ?? '';
        const version = url.searchParams.get('version') ?? undefined;
        const limitParam = url.searchParams.get('limit');
        const limit = limitParam != null ? Number(limitParam) : undefined;
        sendJson(res, 200, { results: searchDocs(db, q, { version, limit }) });
        return;
      }
      sendJson(res, 404, { error: 'Not Found' });
    } catch (err) {
      const status = Number(err?.status) || 500;
      sendJson(res, status, { error: err?.message || 'Internal Server Error' });
    }
  };
}

/**
 * Mount the docs routes on a router instance.
 * @param {{mount:(path:string, handler:Function)=>void}} router
 * @param {{db?:object}} [options]
 */
export function mountDocsRoutes(router, options = {}) {
  router.mount(DOCS_PREFIX, createDocsRoutes(options));
  return router;
}

export default createDocsRoutes;
