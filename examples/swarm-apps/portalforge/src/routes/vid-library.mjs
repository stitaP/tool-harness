// US0308: HTTP routes for the Vid project library.
//
//   GET    /vid/library        -> the library page (HTML) or the project list (JSON)
//   GET    /vid/library/:id    -> one Vid project with its renders (JSON)
//   DELETE /vid/library/:id    -> delete a Vid project
//
// The page markup lives in public/vid/library.mjs (client module) and
// public/vid/library.css; the HTML shell is served from here so that the
// static file middleware does not shadow the JSON API on the same path.
//
// Reused from earlier cards (do not rewrite):
//   - src/auth/middleware.mjs (US0253): requireAuth(store), requireRole(allowed)
//   - src/vid/routes.mjs (US0265): VID_PREFIX, VID_READER_ROLES, VID_WRITER_ROLES
//   - src/vid/library-service.mjs (US0308): listProjects / getProject / deleteProject
//
// Route-handler shape follows src/server/routes/media.mjs (US0254):
// createVidLibraryRoutes(options) returns an async (req, res) handler that
// dispatches on method + pathname.

import { requireAuth, requireRole } from '../auth/middleware.mjs';
import { createLibraryService } from '../vid/library-service.mjs';
import { VID_PREFIX, VID_READER_ROLES, VID_WRITER_ROLES } from '../vid/routes.mjs';

/** Path prefix of the Vid project library routes. */
export const VID_LIBRARY_PREFIX = `${VID_PREFIX}/library`;

/** HTML shell of the library page. */
export const VID_LIBRARY_PAGE = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#2563eb">
  <link rel="manifest" href="/manifest.json">
  <link rel="icon" href="/icons/icon-192.png">
  <link rel="stylesheet" href="/shared/styles.css">
  <link rel="stylesheet" href="/vid/library.css">
  <title>Vid library — PortalForge</title>
  <script type="module" src="/shared/suite-menu.mjs"></script>
  <script type="module" src="/vid/library.mjs"></script>
</head>
<body>
  <suite-menu data-tool="vid"></suite-menu>
  <main class="tool-shell" id="main-content">
    <section class="tool-heading">
      <p class="eyebrow">PortalForge Vid</p>
      <h1>Video projects</h1>
      <p>Find a recording and open it in the timeline editor.</p>
    </section>
    <section class="vid-library" data-vid-library aria-label="Vid projects"></section>
  </main>
</body>
</html>
`;

function sendJson(res, status, payload) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(payload));
}

function sendHtml(res, status, html) {
  res.writeHead(status, {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-cache',
  });
  res.end(html);
}

/**
 * True when the client asked for HTML (browser navigation) rather than JSON.
 * @param {any} req
 * @returns {boolean}
 */
export function wantsHtml(req) {
  const accept = String(req?.headers?.accept ?? '');
  if (!accept) return false;
  if (accept.includes('application/json')) return false;
  return accept.includes('text/html');
}

/**
 * Create the Vid library route handler.
 *
 * @param {{service?:object, store?:object}} [options]
 *   service: Vid library service (defaults to createLibraryService(options))
 *   store: account store used by requireAuth
 * @returns {(req:any, res:any)=>Promise<void>} the mounted handler
 */
export function createVidLibraryRoutes(options = {}) {
  const service = options.service ?? createLibraryService(options);
  const store = options.store ?? { getSession: () => null };

  const authenticate = requireAuth(store);
  const requireReader = requireRole(VID_READER_ROLES);
  const requireWriter = requireRole(VID_WRITER_ROLES);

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
      try {
        middlewares[i++](req, res, next);
      } catch (err) {
        sendJson(res, Number(err?.status) || 500, {
          error: err?.message || 'Internal Server Error',
        });
      }
    }
    next();
  }

  async function listProjects(req, res) {
    const url = new URL(req.url ?? '/', `http://${req.headers?.host || 'localhost'}`);
    const projects = service.listProjects({
      q: url.searchParams.get('q') ?? undefined,
      tag: url.searchParams.get('tag') ?? undefined,
    });
    sendJson(res, 200, { projects, total: projects.length });
  }

  async function getProject(req, res, id) {
    const project = service.getProject(id);
    if (!project) {
      sendJson(res, 404, { error: 'project not found' });
      return;
    }
    sendJson(res, 200, { project });
  }

  async function deleteProject(req, res, id) {
    const deleted = service.deleteProject(id);
    if (!deleted) {
      sendJson(res, 404, { error: 'project not found' });
      return;
    }
    sendJson(res, 200, { deleted: true, id });
  }

  /**
   * The mounted handler.
   * @param {any} req
   * @param {any} res
   */
  return async function vidLibraryRouteHandler(req, res) {
    const url = new URL(req.url ?? '/', `http://${req.headers?.host || 'localhost'}`);
    const pathname = url.pathname;
    const method = req.method ?? 'GET';

    if (pathname !== VID_LIBRARY_PREFIX && !pathname.startsWith(`${VID_LIBRARY_PREFIX}/`)) {
      sendJson(res, 404, { error: 'Not Found' });
      return;
    }

    const rest = pathname.slice(VID_LIBRARY_PREFIX.length);
    const idMatch = rest.match(/^\/([^/]+)$/);

    if (method === 'GET' && rest === '') {
      if (wantsHtml(req)) {
        sendHtml(res, 200, VID_LIBRARY_PAGE);
        return;
      }
      return guard(req, res, [authenticate, requireReader], listProjects);
    }
    if (method === 'GET' && idMatch) {
      return guard(req, res, [authenticate, requireReader], (rq, rs) =>
        getProject(rq, rs, decodeURIComponent(idMatch[1])));
    }
    if (method === 'DELETE' && idMatch) {
      return guard(req, res, [authenticate, requireWriter], (rq, rs) =>
        deleteProject(rq, rs, decodeURIComponent(idMatch[1])));
    }

    sendJson(res, 404, { error: 'Not Found' });
  };
}

/**
 * Mount the Vid library routes on a router.
 * @param {{mount:(path:string, handler:Function)=>void}} router
 * @param {{service?:object, store?:object}} [options]
 */
export function mountVidLibraryRoutes(router, options = {}) {
  const handler = createVidLibraryRoutes(options);
  router.mount(VID_LIBRARY_PREFIX, handler);
  return handler;
}

export default createVidLibraryRoutes;
