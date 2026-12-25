// US0254: HTTP routes for the shared media library.
//   GET    /api/media            -> list/search (q, tag, type, project_id, limit, offset)
//   GET    /api/media/library    -> picker contract: ?type=img|vid -> [{id,title,thumbUrl,updatedAt,url}]
//   GET    /api/media/used-in    -> ?id=uuid&type=img|vid -> [{docPath,version}]
//   POST   /api/media            -> 201 media row (writer/owner)
//   GET    /api/media/:id        -> one media row (deleted included)
//   PATCH  /api/media/:id        -> update title/tags/project_id (writer/owner)
//   DELETE /api/media/:id        -> soft delete (writer/owner)
//   POST   /api/media/:id/usage  -> record/remove usage {page_url, action?} (writer/owner)
//
// All routes require a session (requireAuth); readers may only list/read,
// writers and owners may create/update/delete (card US0254 step 6).
//
// Route-handler shape follows src/server/routes/auth.mjs (US0253):
// createMediaRoutes(options) returns an async (req, res) handler that
// dispatches on method + pathname; mountMediaRoutes mounts it on a router.

import { createLibrary } from '../../media/library.mjs';
import { createAccounts } from '../../auth/accounts.mjs';
import { requireAuth, requireRole } from '../../auth/middleware.mjs';

const MEDIA_PREFIX = '/api/media';
const WRITER_ROLES = ['owner', 'writer'];

/** Media library row type -> picker media kind. */
const KIND_BY_TYPE = { image: 'img', video: 'vid' };

/** Default version reported by the "Used in" endpoint. */
export const DEFAULT_USED_IN_VERSION = 'v1.0';

/**
 * Map a media library row to the picker contract
 * `{id, title, thumbUrl, updatedAt, url}`.
 * @param {object} row
 * @returns {{id:string,title:string,thumbUrl:string,updatedAt:string,url:string}}
 */
export function toLibraryItem(row) {
  const kind = KIND_BY_TYPE[row?.type] ?? 'img';
  const id = String(row?.id ?? '');
  return {
    id,
    title: row?.title ?? '',
    thumbUrl: row?.thumbUrl ?? `/media/${kind}/${id}/thumb`,
    updatedAt: row?.updatedAt ?? row?.updated_at ?? row?.created_at ?? '',
    url: row?.url ?? `/media/${kind}/${id}`,
  };
}

/**
 * Read and parse a JSON request body (same contract as readJsonBody in
 * routes/auth.mjs, duplicated here so media routes do not import auth routes).
 * @param {import('node:http').IncomingMessage} req
 * @returns {Promise<object>}
 */
export async function readJsonBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw.trim()) return {};
  try {
    return JSON.parse(raw);
  } catch {
    const err = new Error('invalid JSON body');
    err.status = 400;
    throw err;
  }
}

function sendJson(res, status, payload) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(payload));
}

/**
 * Create the media route handler.
 *
 * @param {{db?:object, store?:object, library?:object}} [options]
 *   db: open SQLite database (defaults to the shared PortalForge database)
 *   store: account store for requireAuth (defaults to createAccounts(db))
 *   library: media library service (defaults to createLibrary(db))
 * @returns {(req:any, res:any)=>Promise<void>} the mounted handler
 */
export function createMediaRoutes(options = {}) {
  const db = options.db ?? options.store?.db ?? null;
  if (!db && !options.library) {
    throw new Error('createMediaRoutes needs a db or a library');
  }
  const library = options.library ?? createLibrary(db);
  const store = options.store ?? (db ? createAccounts(db) : null);

  const authenticate = requireAuth(store ?? { getSession: () => null });
  const requireWriter = requireRole(WRITER_ROLES);

  /** Run the middleware chain, then the handler. */
  function guard(req, res, middlewares, handler) {
    let i = 0;
    function next() {
      if (i >= middlewares.length) {
        Promise.resolve(handler(req, res)).catch((err) => {
          sendJson(res, Number(err?.status) || 500, {
            error: err?.message || 'Internal Server Error',
          });
        });
        return;
      }
      middlewares[i++](req, res, next);
    }
    next();
  }

  async function list(req, res) {
    const url = new URL(req.url ?? '/', `http://${req.headers?.host || 'localhost'}`);
    const rows = library.listMedia({
      q: url.searchParams.get('q') ?? undefined,
      tag: url.searchParams.get('tag') ?? undefined,
      type: url.searchParams.get('type') ?? undefined,
      project_id: url.searchParams.get('project_id') ?? undefined,
      limit: url.searchParams.get('limit') ?? undefined,
      offset: url.searchParams.get('offset') ?? undefined,
    });
    sendJson(res, 200, { media: rows, total: rows.length });
  }

  async function libraryList(req, res) {
    const url = new URL(req.url ?? '/', `http://${req.headers?.host || 'localhost'}`);
    const kind = url.searchParams.get('type');
    const type = kind === 'img' ? 'image' : kind === 'vid' ? 'video' : undefined;
    const rows = library.listMedia({
      q: url.searchParams.get('q') ?? undefined,
      type,
      limit: url.searchParams.get('limit') ?? undefined,
      offset: url.searchParams.get('offset') ?? undefined,
    });
    sendJson(res, 200, rows.map(toLibraryItem));
  }

  async function usedIn(req, res) {
    const url = new URL(req.url ?? '/', `http://${req.headers?.host || 'localhost'}`);
    const id = url.searchParams.get('id');
    const kind = url.searchParams.get('type');
    if (!id) {
      sendJson(res, 400, { error: 'id is required' });
      return;
    }
    const row = library.getMedia(id);
    if (!row) {
      sendJson(res, 404, { error: 'media not found' });
      return;
    }
    const expectedKind = KIND_BY_TYPE[row.type];
    if (kind && kind !== expectedKind) {
      sendJson(res, 200, []);
      return;
    }
    const refs = (row.used_in ?? []).map((docPath) => ({
      docPath: String(docPath),
      version: DEFAULT_USED_IN_VERSION,
    }));
    sendJson(res, 200, refs);
  }

  async function create(req, res) {
    const body = await readJsonBody(req);
    const row = library.createMedia({
      project_id: body?.project_id ?? null,
      type: body?.type,
      path: body?.path,
      title: body?.title,
      tags: body?.tags,
    });
    sendJson(res, 201, { media: row });
  }

  async function getOne(req, res, id) {
    const row = library.getMedia(id);
    if (!row) {
      sendJson(res, 404, { error: 'media not found' });
      return;
    }
    sendJson(res, 200, { media: row });
  }

  async function update(req, res, id) {
    const body = await readJsonBody(req);
    const changes = {};
    if (body?.title !== undefined) changes.title = body.title;
    if (body?.tags !== undefined) changes.tags = body.tags;
    if (body?.project_id !== undefined) changes.project_id = body.project_id;
    const row = library.updateMedia(id, changes);
    sendJson(res, 200, { media: row });
  }

  async function remove(req, res, id) {
    const row = library.deleteMedia(id);
    sendJson(res, 200, { media: row });
  }

  async function usage(req, res, id) {
    const body = await readJsonBody(req);
    const pageUrl = body?.page_url;
    const action = body?.action === 'remove' ? 'remove' : 'add';
    const row =
      action === 'remove'
        ? library.unrecordUsage(id, pageUrl)
        : library.recordUsage(id, pageUrl);
    sendJson(res, 200, { media: row });
  }

  /**
   * The mounted handler: requireAuth on everything, writer/owner on writes.
   * @param {any} req
   * @param {any} res
   */
  return async function mediaRouteHandler(req, res) {
    const url = new URL(req.url ?? '/', `http://${req.headers?.host || 'localhost'}`);
    const pathname = url.pathname;
    const method = req.method ?? 'GET';

    // Only handle paths under the media prefix (router prefix-matches, but be
    // safe when the handler is called directly).
    if (!(pathname === MEDIA_PREFIX || pathname.startsWith(`${MEDIA_PREFIX}/`))) {
      sendJson(res, 404, { error: 'Not Found' });
      return;
    }

    const rest = pathname === MEDIA_PREFIX ? '' : pathname.slice(MEDIA_PREFIX.length);
    const idMatch = rest.match(/^\/([^/]+)$/);
    const usageMatch = rest.match(/^\/([^/]+)\/usage$/);

    try {
      if (method === 'GET' && (pathname === `${MEDIA_PREFIX}/library` || pathname === `${MEDIA_PREFIX}/library/`)) {
        return guard(req, res, [authenticate], libraryList);
      }
      if (method === 'GET' && (pathname === `${MEDIA_PREFIX}/used-in` || pathname === `${MEDIA_PREFIX}/used-in/`)) {
        return guard(req, res, [authenticate], usedIn);
      }
      if (method === 'GET' && (pathname === MEDIA_PREFIX || pathname === `${MEDIA_PREFIX}/`)) {
        return guard(req, res, [authenticate], list);
      }
      if (method === 'POST' && (pathname === MEDIA_PREFIX || pathname === `${MEDIA_PREFIX}/`)) {
        return guard(req, res, [authenticate, requireWriter], create);
      }
      if (method === 'GET' && idMatch) {
        return guard(req, res, [authenticate], (rq, rs) => getOne(rq, rs, decodeURIComponent(idMatch[1])));
      }
      if (method === 'PATCH' && idMatch) {
        return guard(req, res, [authenticate, requireWriter], (rq, rs) => update(rq, rs, decodeURIComponent(idMatch[1])));
      }
      if (method === 'DELETE' && idMatch) {
        return guard(req, res, [authenticate, requireWriter], (rq, rs) => remove(rq, rs, decodeURIComponent(idMatch[1])));
      }
      if (method === 'POST' && usageMatch) {
        return guard(req, res, [authenticate, requireWriter], (rq, rs) => usage(rq, rs, decodeURIComponent(usageMatch[1])));
      }
      sendJson(res, 404, { error: 'Not Found' });
    } catch (err) {
      const status = Number(err?.status) || 500;
      sendJson(res, status, { error: err?.message || 'Internal Server Error' });
    }
  };
}

/**
 * Mount the media routes on a router instance.
 * @param {{mount:(path:string, handler:Function)=>void}} router
 * @param {{db?:object, store?:object, library?:object}} [options]
 * @returns {{mount:(path:string, handler:Function)=>void}} the router
 */
export function mountMediaRoutes(router, options = {}) {
  router.mount(MEDIA_PREFIX, createMediaRoutes(options));
  return router;
}

export default createMediaRoutes;
