// US0264: Role enforcement on Portal routes (catalog, docs, try-it).
//   GET    /api/catalog|/api/docs|/api/pages   -> requireRole(['reader','writer','owner'])
//   POST   /api/catalog|/api/docs|/api/pages   -> requireRole(['writer','owner']) -> 201
//   PUT    /api/catalog|/api/docs|/api/pages/:id -> requireRole(['writer','owner'])
//   DELETE /api/catalog|/api/docs|/api/pages/:id -> requireRole(['writer','owner'])
//   POST   /api/try-it -> apiKeyAuth (US0262 verifyKey) then checkRateLimit (US0263)
//
// Guards come from src/auth/roles.mjs (US0261): requireRole throws HttpError
// 401/403, which the guard() chain below turns into the HTTP response. The
// session is resolved first with requireAuth(store) from src/auth/middleware.mjs
// (US0253), which attaches req.account that requireRole reads.

import { randomBytes } from 'node:crypto';

import { requireRole } from '../auth/roles.mjs';
import { requireAuth as requireAuthFactory } from '../auth/middleware.mjs';
import { HttpError } from '../auth/http-error.mjs';
import { verifyKey, extractPrefix } from '../auth/api-keys.mjs';
import { checkRateLimit } from '../auth/rate-limits.mjs';

export const CATALOG_PREFIX = '/api/catalog';
export const DOCS_PREFIX = '/api/docs';
export const PAGES_PREFIX = '/api/pages';
export const TRYIT_PREFIX = '/api/try-it';

const WRITER_ROLES = ['writer', 'owner'];
const READER_ROLES = ['reader', 'writer', 'owner'];

function sendJson(res, status, payload) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(payload));
}

/** Read and parse a JSON request body (same contract as readJsonBody in routes/media.mjs). */
export async function readJsonBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw.trim()) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw new HttpError(400, 'invalid JSON body');
  }
}

/**
 * API key authentication middleware (E2-S2 wiring): reads the key from the
 * `x-api-key` header (or `Authorization: Bearer <key>`), verifies it against
 * the stored Argon2id hash via verifyKey (US0262) and attaches req.apiKey.
 * Throws HttpError 401 when the key is missing or invalid.
 */
export function apiKeyAuth({ db } = {}) {
  return function apiKeyAuthMiddleware(req, res, next) {
    const header = req?.headers?.['x-api-key']
      ?? (String(req?.headers?.authorization ?? '').startsWith('Bearer ')
        ? String(req.headers.authorization).slice('Bearer '.length).trim()
        : null);
    if (!header) {
      throw new HttpError(401, 'missing API key');
    }
    const prefix = extractPrefix(header);
    if (!verifyKey(prefix, header, db)) {
      throw new HttpError(401, 'invalid API key');
    }
    req.apiKey = { prefix };
    if (typeof next === 'function') next();
  };
}

/**
 * Rate-limit middleware (E2-S3 wiring): runs checkRateLimit (US0263) for the
 * authenticated key prefix. Responds 429 when the per-minute/per-day limit is
 * exceeded.
 */
export function rateLimit({ db, timeProvider } = {}) {
  return function rateLimitMiddleware(req, res, next) {
    const result = checkRateLimit(req?.apiKey?.prefix, { db, timeProvider });
    if (!result.allowed) {
      if (result.error === 'rate_limited') {
        throw new HttpError(429, 'rate limit exceeded', {
          'retry-after-ms': String(result.retryAfterMs ?? 0),
        });
      }
      throw new HttpError(401, `API key not usable: ${result.error}`);
    }
    req.rateLimit = result;
    if (typeof next === 'function') next();
  };
}

/**
 * Create the Portal route handler with role enforcement.
 *
 * @param {{db?:object, store?:object, timeProvider?:()=>number}} [options]
 *   db: open SQLite database (needed for apiKeyAuth/checkRateLimit)
 *   store: account store for the session resolver (createAccounts(db))
 * @returns {(req:any, res:any)=>Promise<void>} the mounted handler
 */
export function createPortalRoutes(options = {}) {
  const db = options.db ?? null;
  const store = options.store ?? null;
  const timeProvider = options.timeProvider;

  const authenticate = store ? requireAuthFactory(store) : null;
  const requireWriter = requireRole(WRITER_ROLES);
  const requireReader = requireRole(READER_ROLES);
  const keyAuth = apiKeyAuth({ db });
  const limited = rateLimit({ db, timeProvider });

  // In-memory content stores for catalog entries, doc pages and pages.
  const stores = {
    [CATALOG_PREFIX]: new Map(),
    [DOCS_PREFIX]: new Map(),
    [PAGES_PREFIX]: new Map(),
  };

  /** Run the middleware chain, then the handler; HttpError -> status response. */
  function guard(req, res, middlewares, handler, { session = true } = {}) {
    const chain = session && authenticate ? [authenticate, ...middlewares] : middlewares;
    let i = 0;
    function next() {
      if (i >= chain.length) {
        Promise.resolve(handler(req, res)).catch((err) => {
          sendJson(res, Number(err?.status) || 500, {
            error: err?.message || 'Internal Server Error',
          });
        });
        return;
      }
      try {
        chain[i++](req, res, next);
      } catch (err) {
        sendJson(res, Number(err?.status) || 500, {
          error: err?.message || 'Internal Server Error',
        });
      }
    }
    next();
  }

  function list(store) {
    return async (req, res) => {
      sendJson(res, 200, { entries: [...store.values()] });
    };
  }

  function create(store) {
    return async (req, res) => {
      const body = await readJsonBody(req);
      const id = randomBytes(12).toString('hex');
      const entry = { id, ...body, created_at: new Date().toISOString() };
      store.set(id, entry);
      sendJson(res, 201, { entry });
    };
  }

  function update(store) {
    return async (req, res, id) => {
      const existing = store.get(id);
      if (!existing) {
        sendJson(res, 404, { error: 'not found' });
        return;
      }
      const body = await readJsonBody(req);
      const entry = { ...existing, ...body, id, updated_at: new Date().toISOString() };
      store.set(id, entry);
      sendJson(res, 200, { entry });
    };
  }

  function remove(store) {
    return async (req, res, id) => {
      const existing = store.get(id);
      if (!existing) {
        sendJson(res, 404, { error: 'not found' });
        return;
      }
      store.delete(id);
      sendJson(res, 200, { deleted: id });
    };
  }

  async function tryIt(req, res) {
    const body = await readJsonBody(req);
    sendJson(res, 200, {
      ok: true,
      result: { echoed: body ?? null },
      plan: req.rateLimit?.planId ?? null,
      usageCount: req.rateLimit?.usageCount ?? null,
    });
  }

  const contentPrefixes = [CATALOG_PREFIX, DOCS_PREFIX, PAGES_PREFIX];

  return async function portalRouteHandler(req, res) {
    const url = new URL(req.url ?? '/', `http://${req.headers?.host || 'localhost'}`);
    const pathname = url.pathname;
    const method = req.method ?? 'GET';

    if (method === 'POST' && (pathname === TRYIT_PREFIX || pathname === `${TRYIT_PREFIX}/`)) {
      // API-key auth first, then the rate limiter (card step 4). No session:
      // the try-it console authenticates with the API key alone.
      return guard(req, res, [keyAuth, limited], tryIt, { session: false });
    }

    const prefix = contentPrefixes.find(
      (p) => pathname === p || pathname === `${p}/` || pathname.startsWith(`${p}/`),
    );
    if (!prefix) {
      sendJson(res, 404, { error: 'Not Found' });
      return;
    }

    const store = stores[prefix];
    const rest = pathname === prefix ? '' : pathname.slice(prefix.length);
    const idMatch = rest.match(/^\/([^/]+)$/);
    const id = idMatch ? decodeURIComponent(idMatch[1]) : null;

    if (method === 'GET' && !id) {
      return guard(req, res, [requireReader], list(store));
    }
    if (method === 'POST' && !id) {
      return guard(req, res, [requireWriter], create(store));
    }
    if (method === 'PUT' && id) {
      return guard(req, res, [requireWriter], (rq, rs) => update(store)(rq, rs, id));
    }
    if (method === 'DELETE' && id) {
      return guard(req, res, [requireWriter], (rq, rs) => remove(store)(rq, rs, id));
    }
    sendJson(res, 404, { error: 'Not Found' });
  };
}

/**
 * Mount the portal routes on a router instance.
 * @param {{mount:(path:string, handler:Function)=>void}} router
 * @param {{db?:object, store?:object, timeProvider?:()=>number}} [options]
 */
export function mountPortalRoutes(router, options = {}) {
  const handler = createPortalRoutes(options);
  for (const prefix of [CATALOG_PREFIX, DOCS_PREFIX, PAGES_PREFIX, TRYIT_PREFIX]) {
    router.mount(prefix, handler);
  }
  return router;
}

export default createPortalRoutes;
