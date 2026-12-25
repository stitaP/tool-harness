// US0265: Role enforcement on the Vid routes.
//
//   GET    /vid/projects        -> list Vid projects            (reader, writer, owner)
//   POST   /vid/projects        -> create a Vid project         (writer, owner)
//   GET    /vid/projects/:id    -> one Vid project              (reader, writer, owner)
//   PUT    /vid/projects/:id    -> update a Vid project         (writer, owner)
//   DELETE /vid/projects/:id    -> delete a Vid project         (writer, owner)
//   GET    /vid/render          -> list render jobs             (reader, writer, owner)
//   POST   /vid/render          -> queue a render               (writer, owner)
//   GET    /vid/library         -> list shared media            (reader, writer, owner)
//   POST   /vid/library         -> add a media item             (writer, owner)
//   PUT    /vid/library/:id     -> update a media item          (writer, owner)
//   DELETE /vid/library/:id     -> delete a media item          (writer, owner)
//   GET    /vid/exports         -> list published exports       (reader, writer, owner)
//
// Reused from earlier cards (do not rewrite):
//   - src/auth/middleware.mjs (US0253): requireAuth(store) resolves the
//     session cookie and attaches req.account.
//   - src/auth/roles.mjs (US0261): requireRole(allowed) throws HttpError
//     401/403 when the account role is not allowed.
//   - src/vid/project-service.mjs (US0301): VidProjectService CRUD.
//   - src/media/library.mjs (US0254): shared media library service.
//   - src/server/routes/media.mjs (US0254): readJsonBody.
//
// Route-handler shape follows src/server/routes/media.mjs (US0254):
// createVidRoutes(options) returns an async (req, res) handler that dispatches
// on method + pathname; mountVidRoutes mounts it on a router.

import { createAccounts } from '../auth/accounts.mjs';
import { requireAuth } from '../auth/middleware.mjs';
import { requireRole } from '../auth/roles.mjs';
import { createLibrary } from '../media/library.mjs';
import { readJsonBody } from '../server/routes/media.mjs';
import { createVidProjectService } from './project-service.mjs';

export const VID_PREFIX = '/vid';

/** Roles allowed to author Vid content (create/edit/render/delete). */
export const VID_WRITER_ROLES = ['writer', 'owner'];

/** Roles allowed to read Vid content (projects, library, exports). */
export const VID_READER_ROLES = ['reader', 'writer', 'owner'];

function sendJson(res, status, payload) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(payload));
}

/**
 * Create the Vid route handler.
 *
 * @param {{db?:object, store?:object, service?:object, library?:object}} [options]
 *   db: open SQLite database (defaults to the shared PortalForge database)
 *   store: account store used by requireAuth (defaults to createAccounts(db))
 *   service: Vid project service (defaults to createVidProjectService({db}))
 *   library: media library service (defaults to createLibrary(db))
 * @returns {(req:any, res:any)=>Promise<void>} the mounted handler
 */
export function createVidRoutes(options = {}) {
  const db = options.db ?? options.store?.db ?? null;
  if (!db && !options.service) {
    throw new Error('createVidRoutes needs a db or a service');
  }
  const service = options.service ?? createVidProjectService({ db });
  const library = options.library ?? (db ? createLibrary(db) : null);
  const store = options.store ?? (db ? createAccounts(db) : null);

  const authenticate = requireAuth(store ?? { getSession: () => null });
  const requireWriter = requireRole(VID_WRITER_ROLES);
  const requireReader = requireRole(VID_READER_ROLES);

  /**
   * Run the middleware chain, then the handler. requireRole throws an
   * HttpError; it is turned into a JSON error response here.
   */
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
    const projects = service.listProjects();
    sendJson(res, 200, { projects, total: projects.length });
  }

  async function createProject(req, res) {
    const body = await readJsonBody(req);
    const name = String(body?.name ?? '').trim();
    if (!name) {
      sendJson(res, 400, { error: 'name is required' });
      return;
    }
    const project = service.createProject({
      name,
      template: body?.template ?? undefined,
      timeline: body?.timeline ?? {},
      renderSettings: body?.renderSettings ?? {},
    });
    sendJson(res, 201, { project });
  }

  async function getProject(req, res, id) {
    const project = service.getProject(id);
    if (!project) {
      sendJson(res, 404, { error: 'project not found' });
      return;
    }
    sendJson(res, 200, { project });
  }

  async function updateProject(req, res, id) {
    const body = await readJsonBody(req);
    const project = service.updateProject(id, {
      name: body?.name,
      template: body?.template,
      timeline: body?.timeline,
      renderSettings: body?.renderSettings,
    });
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

  async function listRenders(req, res) {
    const renders = service
      .listProjects()
      .filter((project) => project.renderSettings?.status)
      .map((project) => ({
        projectId: project.id,
        name: project.name,
        ...project.renderSettings,
      }));
    sendJson(res, 200, { renders, total: renders.length });
  }

  async function createRender(req, res) {
    const body = await readJsonBody(req);
    const projectId = String(body?.projectId ?? body?.project_id ?? '');
    const project = service.getProject(projectId);
    if (!project) {
      sendJson(res, 404, { error: 'project not found' });
      return;
    }
    const renderSettings = {
      ...(project.renderSettings ?? {}),
      status: 'rendered',
      renderedAt: new Date().toISOString(),
      published: body?.published === true,
      exportId: project.renderSettings?.exportId ?? `export-${project.id}`,
    };
    const updated = service.updateProject(project.id, { renderSettings });
    sendJson(res, 201, { render: { projectId: project.id, ...renderSettings }, project: updated });
  }

  async function listLibrary(req, res) {
    if (!library) {
      sendJson(res, 404, { error: 'library not available' });
      return;
    }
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

  async function createLibraryItem(req, res) {
    if (!library) {
      sendJson(res, 404, { error: 'library not available' });
      return;
    }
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

  async function updateLibraryItem(req, res, id) {
    if (!library) {
      sendJson(res, 404, { error: 'library not available' });
      return;
    }
    const body = await readJsonBody(req);
    const changes = {};
    if (body?.title !== undefined) changes.title = body.title;
    if (body?.tags !== undefined) changes.tags = body.tags;
    if (body?.project_id !== undefined) changes.project_id = body.project_id;
    const row = library.updateMedia(id, changes);
    sendJson(res, 200, { media: row });
  }

  async function deleteLibraryItem(req, res, id) {
    if (!library) {
      sendJson(res, 404, { error: 'library not available' });
      return;
    }
    const row = library.deleteMedia(id);
    sendJson(res, 200, { media: row });
  }

  async function listExports(req, res) {
    const exports = service
      .listProjects()
      .filter((project) => project.renderSettings?.published === true)
      .map((project) => ({
        id: project.renderSettings?.exportId ?? `export-${project.id}`,
        projectId: project.id,
        name: project.name,
        publishedAt: project.renderSettings?.renderedAt ?? project.updated_at,
      }));
    sendJson(res, 200, { exports, total: exports.length });
  }

  /**
   * The mounted handler: requireAuth on everything, writer/owner on writes,
   * reader/writer/owner on reads.
   * @param {any} req
   * @param {any} res
   */
  return async function vidRouteHandler(req, res) {
    const url = new URL(req.url ?? '/', `http://${req.headers?.host || 'localhost'}`);
    const pathname = url.pathname;
    const method = req.method ?? 'GET';

    if (!(pathname === VID_PREFIX || pathname.startsWith(`${VID_PREFIX}/`))) {
      sendJson(res, 404, { error: 'Not Found' });
      return;
    }

    const rest = pathname === VID_PREFIX ? '' : pathname.slice(VID_PREFIX.length);
    const projectMatch = rest.match(/^\/projects\/([^/]+)$/);
    const libraryMatch = rest.match(/^\/library\/([^/]+)$/);

    try {
      if (method === 'GET' && (rest === '' || rest === '/projects')) {
        return guard(req, res, [authenticate, requireReader], listProjects);
      }
      if (method === 'POST' && rest === '/projects') {
        return guard(req, res, [authenticate, requireWriter], createProject);
      }
      if (method === 'GET' && projectMatch) {
        return guard(req, res, [authenticate, requireReader], (rq, rs) =>
          getProject(rq, rs, decodeURIComponent(projectMatch[1])),
        );
      }
      if ((method === 'PUT' || method === 'PATCH') && projectMatch) {
        return guard(req, res, [authenticate, requireWriter], (rq, rs) =>
          updateProject(rq, rs, decodeURIComponent(projectMatch[1])),
        );
      }
      if (method === 'DELETE' && projectMatch) {
        return guard(req, res, [authenticate, requireWriter], (rq, rs) =>
          deleteProject(rq, rs, decodeURIComponent(projectMatch[1])),
        );
      }
      if (method === 'GET' && rest === '/render') {
        return guard(req, res, [authenticate, requireReader], listRenders);
      }
      if (method === 'POST' && rest === '/render') {
        return guard(req, res, [authenticate, requireWriter], createRender);
      }
      if (method === 'GET' && (rest === '' || rest === '/library')) {
        return guard(req, res, [authenticate, requireReader], listLibrary);
      }
      if (method === 'POST' && rest === '/library') {
        return guard(req, res, [authenticate, requireWriter], createLibraryItem);
      }
      if ((method === 'PUT' || method === 'PATCH') && libraryMatch) {
        return guard(req, res, [authenticate, requireWriter], (rq, rs) =>
          updateLibraryItem(rq, rs, decodeURIComponent(libraryMatch[1])),
        );
      }
      if (method === 'DELETE' && libraryMatch) {
        return guard(req, res, [authenticate, requireWriter], (rq, rs) =>
          deleteLibraryItem(rq, rs, decodeURIComponent(libraryMatch[1])),
        );
      }
      if (method === 'GET' && rest === '/exports') {
        return guard(req, res, [authenticate, requireReader], listExports);
      }
      sendJson(res, 404, { error: 'Not Found' });
    } catch (err) {
      const status = Number(err?.status) || 500;
      sendJson(res, status, { error: err?.message || 'Internal Server Error' });
    }
  };
}

/**
 * Mount the Vid routes on a router instance.
 * @param {{mount:(path:string, handler:Function)=>void}} router
 * @param {{db?:object, store?:object, service?:object, library?:object}} [options]
 * @returns {{mount:(path:string, handler:Function)=>void}} the router
 */
export function mountVidRoutes(router, options = {}) {
  router.mount(VID_PREFIX, createVidRoutes(options));
  return router;
}

export default createVidRoutes;
