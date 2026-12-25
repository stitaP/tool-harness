// US0255: HTTP routes for PortalForge project service.
//   GET    /api/projects?tool=vid     -> 200 {projects: [...]}
//   POST   /api/projects              -> 201 {project}
//   GET    /api/projects/:id          -> 200 {project} | 404
//   PATCH  /api/projects/:id          -> 200 {project} | 404
//   DELETE /api/projects/:id          -> 200 {ok:true} | 404
//   GET    /api/projects/templates    -> 200 {templates: [...]}
//
// Protected with requireAuth; owner/writer can CRUD own projects.

import { createProjectService, VALID_TOOLS } from '../../projects/service.mjs';
import { readJsonBody } from '../routes/auth.mjs';
import { requireAuth, requireRole } from '../../auth/middleware.mjs';

const PROJECTS_PREFIX = '/api/projects';

function sendJson(res, status, payload, headers = {}) {
  res.writeHead(status, { 'content-type': 'application/json', ...headers });
  res.end(JSON.stringify(payload));
}

function parseProjectId(pathname) {
  const prefix = PROJECTS_PREFIX + '/';
  if (!pathname.startsWith(prefix)) return null;
  const rest = pathname.slice(prefix.length);
  // Handle /templates separately
  if (rest === 'templates') return 'templates';
  // Handle /:id
  const id = rest.split('/')[0];
  return id || null;
}

/**
 * Create the projects route handler.
 *
 * @param {object} [options]
 * @param {object} [options.db] - SQLite database
 * @param {object} [options.store] - account store (for requireAuth)
 * @param {number} [options.autoSaveIntervalMs] - auto-save interval
 * @returns {(req:any, res:any)=>Promise<void>} the mounted handler
 */
export function createProjectsRoutes(options = {}) {
  const service = createProjectService({
    db: options.db,
    autoSaveIntervalMs: options.autoSaveIntervalMs,
  });

  const authMiddleware = requireAuth(options.store);
  const writerMiddleware = requireRole(['owner', 'writer']);

  async function listProjects(req, res) {
    const url = new URL(req.url ?? '/', `http://${req.headers?.host || 'localhost'}`);
    const tool = url.searchParams.get('tool') || undefined;

    if (tool && !VALID_TOOLS.includes(tool)) {
      sendJson(res, 400, { error: `Invalid tool: ${tool}. Must be one of: ${VALID_TOOLS.join(', ')}` });
      return;
    }

    const projects = service.listProjects({ tool });
    sendJson(res, 200, { projects });
  }

  async function createProject(req, res) {
    const body = await readJsonBody(req);
    const { tool, name, data, template_id } = body;

    if (!tool || !name) {
      sendJson(res, 400, { error: 'tool and name are required' });
      return;
    }

    try {
      const project = service.createProject({ tool, name, data, template_id });
      sendJson(res, 201, { project });
    } catch (err) {
      const status = Number(err?.status) || 500;
      sendJson(res, status, { error: err?.message || 'Internal Server Error' });
    }
  }

  async function getProject(req, res) {
    const url = new URL(req.url ?? '/', `http://${req.headers?.host || 'localhost'}`);
    const id = parseProjectId(url.pathname);
    if (!id || id === 'templates') {
      sendJson(res, 404, { error: 'Not Found' });
      return;
    }

    const project = service.getProject(id);
    if (!project) {
      sendJson(res, 404, { error: 'Project not found' });
      return;
    }

    sendJson(res, 200, { project });
  }

  async function updateProject(req, res) {
    const url = new URL(req.url ?? '/', `http://${req.headers?.host || 'localhost'}`);
    const id = parseProjectId(url.pathname);
    if (!id || id === 'templates') {
      sendJson(res, 404, { error: 'Not Found' });
      return;
    }

    const body = await readJsonBody(req);
    const { data } = body;

    if (!data || typeof data !== 'object') {
      sendJson(res, 400, { error: 'data object is required' });
      return;
    }

    try {
      const project = service.updateProject(id, data);
      sendJson(res, 200, { project });
    } catch (err) {
      const status = Number(err?.status) || 500;
      sendJson(res, status, { error: err?.message || 'Internal Server Error' });
    }
  }

  async function deleteProject(req, res) {
    const url = new URL(req.url ?? '/', `http://${req.headers?.host || 'localhost'}`);
    const id = parseProjectId(url.pathname);
    if (!id || id === 'templates') {
      sendJson(res, 404, { error: 'Not Found' });
      return;
    }

    const deleted = service.deleteProject(id);
    if (!deleted) {
      sendJson(res, 404, { error: 'Project not found' });
      return;
    }

    sendJson(res, 200, { ok: true });
  }

  async function getTemplates(req, res) {
    const templates = service.getTemplates();
    sendJson(res, 200, { templates });
  }

  /**
   * The mounted handler: dispatches on method + path.
   * @param {any} req
   * @param {any} res
   */
  return async function projectsRouteHandler(req, res) {
    const url = new URL(req.url ?? '/', `http://${req.headers?.host || 'localhost'}`);
    const pathname = url.pathname;
    const method = req.method ?? 'GET';

    try {
      // Public routes (no auth required)
      if (method === 'GET' && pathname === `${PROJECTS_PREFIX}/templates`) {
        return await getTemplates(req, res);
      }

      // Protected routes - require authentication
      authMiddleware(req, res, async () => {
        try {
          if (method === 'GET' && pathname === PROJECTS_PREFIX) {
            return await listProjects(req, res);
          }
          if (method === 'POST' && pathname === PROJECTS_PREFIX) {
            return await createProject(req, res);
          }
          if (method === 'GET' && pathname.startsWith(`${PROJECTS_PREFIX}/`)) {
            return await getProject(req, res);
          }
          if (method === 'PATCH' && pathname.startsWith(`${PROJECTS_PREFIX}/`)) {
            // Require writer role for updates
            writerMiddleware(req, res, async () => {
              return await updateProject(req, res);
            });
            return;
          }
          if (method === 'DELETE' && pathname.startsWith(`${PROJECTS_PREFIX}/`)) {
            // Require writer role for deletion
            writerMiddleware(req, res, async () => {
              return await deleteProject(req, res);
            });
            return;
          }

          sendJson(res, 404, { error: 'Not Found' });
        } catch (err) {
          const status = Number(err?.status) || 500;
          sendJson(res, status, { error: err?.message || 'Internal Server Error' });
        }
      });
    } catch (err) {
      const status = Number(err?.status) || 500;
      sendJson(res, status, { error: err?.message || 'Internal Server Error' });
    }
  };
}

/**
 * Mount the projects routes on a router instance.
 * @param {{mount:(path:string, handler:Function)=>void}} router
 * @param {object} [options]
 * @returns {{mount:(path:string, handler:Function)=>void}} the router
 */
export function mountProjectsRoutes(router, options = {}) {
  router.mount(PROJECTS_PREFIX, createProjectsRoutes(options));
  return router;
}

export default createProjectsRoutes;