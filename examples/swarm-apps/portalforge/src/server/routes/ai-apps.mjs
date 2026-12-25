// US0321: HTTP routes for client app registration and agent permissions.
//   GET  /api/ai/apps           -> list apps (owner only)
//   POST /api/ai/apps           -> create app (owner only)
//   GET  /api/ai/apps/:id       -> get app (owner only)
//   PATCH /api/ai/apps/:id      -> update app (owner only)
//   DELETE /api/ai/apps/:id     -> delete app (owner only)
//   GET  /api/ai/apps/:id/permissions -> list permissions (owner only)
//   POST /api/ai/apps/:id/permissions -> grant permission (owner only)
//   DELETE /api/ai/apps/:id/permissions/:pid -> revoke permission (owner only)

import { requireAuth, requireRole } from '../../auth/middleware.mjs';
import { randomBytes } from 'node:crypto';
import { hashPassword } from '../../auth/accounts.mjs';
import {
  createTables,
  insertClientApp,
  getClientApp,
  listClientApps,
  updateClientApp,
  deleteClientApp,
  insertAgentPermission,
  getAgentPermission,
  listAgentPermissions,
  getAgentPermissionByAppAndAgent,
  deleteAgentPermission,
} from '../db/client-app.mjs';
import { getDb } from '../../db/database.mjs';

const AI_APPS_PREFIX = '/api/ai/apps';
const OWNER_ROLE = ['owner'];

/**
 * Read and parse a JSON request body.
 * @param {import('node:http').IncomingMessage} req
 * @returns {Promise<object>}
 */
async function readJsonBody(req) {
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
 * Generate a unique ID for records.
 * @returns {string}
 */
function generateId() {
  return randomBytes(12).toString('hex');
}

/**
 * Create the AI apps route handler with owner-only enforcement.
 *
 * @param {{db?:object, store?:object}} [options]
 *   db: open SQLite database (defaults to shared)
 *   store: account store for requireAuth
 * @returns {(req:any, res:any)=>Promise<void>} the mounted handler
 */
export function createAIAppsRoutes(options = {}) {
  const db = options.db;
  const store = options.store ?? null;

  const authenticate = requireAuth(store ?? { getSession: () => null });
  const requireOwner = requireRole(OWNER_ROLE);

  // Initialize tables on first use
  let tablesCreated = false;
  function ensureTables() {
    if (!tablesCreated) {
      createTables(db);
      tablesCreated = true;
    }
  }

  async function listApps(req, res) {
    ensureTables();
    const apps = listClientApps(db);
    sendJson(res, 200, { apps });
  }

  async function createApp(req, res) {
    ensureTables();
    const body = await readJsonBody(req);
    
    if (!body?.baseUrl) {
      sendJson(res, 400, { error: 'baseUrl is required' });
      return;
    }

    const id = generateId();
    const demoPasswordHash = body?.demoPassword ? hashPassword(body.demoPassword) : null;
    
    const app = insertClientApp(db, {
      id,
      name: body?.name || body?.baseUrl,
      baseUrl: body.baseUrl,
      openapiPath: body?.openapiPath || null,
      demoUsername: body?.demoUsername || null,
      demoPasswordHash,
    });

    sendJson(res, 201, { app });
  }

  async function getApp(req, res, id) {
    ensureTables();
    const app = getClientApp(db, id);
    if (!app) {
      sendJson(res, 404, { error: 'app not found' });
      return;
    }
    sendJson(res, 200, { app });
  }

  async function updateApp(req, res, id) {
    ensureTables();
    const body = await readJsonBody(req);
    
    const updates = {};
    if (body?.name !== undefined) updates.name = body.name;
    if (body?.baseUrl !== undefined) updates.baseUrl = body.baseUrl;
    if (body?.openapiPath !== undefined) updates.openapiPath = body.openapiPath;
    if (body?.demoUsername !== undefined) updates.demoUsername = body.demoUsername;
    if (body?.demoPassword !== undefined) {
      updates.demoPasswordHash = hashPassword(body.demoPassword);
    }

    const app = updateClientApp(db, id, updates);
    if (!app) {
      sendJson(res, 404, { error: 'app not found' });
      return;
    }
    sendJson(res, 200, { app });
  }

  async function deleteApp(req, res, id) {
    ensureTables();
    const deleted = deleteClientApp(db, id);
    if (!deleted) {
      sendJson(res, 404, { error: 'app not found' });
      return;
    }
    sendJson(res, 200, { success: true });
  }

  async function listPermissions(req, res, id) {
    ensureTables();
    const app = getClientApp(db, id);
    if (!app) {
      sendJson(res, 404, { error: 'app not found' });
      return;
    }
    const permissions = listAgentPermissions(db, id);
    sendJson(res, 200, { permissions });
  }

  async function grantPermission(req, res, id) {
    ensureTables();
    const app = getClientApp(db, id);
    if (!app) {
      sendJson(res, 404, { error: 'app not found' });
      return;
    }
    
    const body = await readJsonBody(req);
    
    if (!body?.agentId) {
      sendJson(res, 400, { error: 'agentId is required' });
      return;
    }

    // Check if permission already exists
    const existing = getAgentPermissionByAppAndAgent(db, id, body.agentId);
    if (existing) {
      sendJson(res, 409, { error: 'permission already exists' });
      return;
    }

    const permissionId = generateId();
    const permission = insertAgentPermission(db, {
      id: permissionId,
      clientAppId: id,
      agentId: body.agentId,
      allowedHosts: body.allowedHosts || [],
      maySignIn: body.maySignIn || false,
      mayWrite: body.mayWrite || false,
    });

    sendJson(res, 201, { permission });
  }

  async function revokePermission(req, res, appId, permissionId) {
    ensureTables();
    const deleted = deleteAgentPermission(db, permissionId);
    if (!deleted) {
      sendJson(res, 404, { error: 'permission not found' });
      return;
    }
    sendJson(res, 200, { success: true });
  }

  /**
   * The mounted handler: requireAuth + requireOwner on everything.
   * @param {any} req
   * @param {any} res
   */
  return async function aiAppsRouteHandler(req, res) {
    const url = new URL(req.url ?? '/', `http://${req.headers?.host || 'localhost'}`);
    const pathname = url.pathname;
    const method = req.method ?? 'GET';

    // Only handle paths under the AI apps prefix
    if (!(pathname === AI_APPS_PREFIX || pathname.startsWith(`${AI_APPS_PREFIX}/`))) {
      sendJson(res, 404, { error: 'Not Found' });
      return;
    }

    const rest = pathname === AI_APPS_PREFIX ? '' : pathname.slice(AI_APPS_PREFIX.length);
    const idMatch = rest.match(/^\/([^/]+)$/);
    const permMatch = rest.match(/^\/([^/]+)\/permissions(?:\/(.+))?$/);

    try {
      // Run middleware chain
      await new Promise((resolve, reject) => {
        const middlewares = [authenticate, requireOwner];
        let i = 0;
        
        function next() {
          if (i >= middlewares.length) {
            resolve();
            return;
          }
          const mw = middlewares[i++];
          Promise.resolve(mw(req, res, next)).catch(reject);
        }
        next();
      });

      // Routes
      if (method === 'GET' && pathname === AI_APPS_PREFIX) {
        return await listApps(req, res);
      }
      if (method === 'POST' && pathname === AI_APPS_PREFIX) {
        return await createApp(req, res);
      }
      if (method === 'GET' && idMatch) {
        return await getApp(req, res, decodeURIComponent(idMatch[1]));
      }
      if (method === 'PATCH' && idMatch) {
        return await updateApp(req, res, decodeURIComponent(idMatch[1]));
      }
      if (method === 'DELETE' && idMatch) {
        return await deleteApp(req, res, decodeURIComponent(idMatch[1]));
      }
      if (method === 'GET' && permMatch) {
        return await listPermissions(req, res, decodeURIComponent(permMatch[1]));
      }
      if (method === 'POST' && permMatch) {
        return await grantPermission(req, res, decodeURIComponent(permMatch[1]));
      }
      if (method === 'DELETE' && permMatch && permMatch[2]) {
        return await revokePermission(req, res, decodeURIComponent(permMatch[1]), decodeURIComponent(permMatch[2]));
      }

      sendJson(res, 404, { error: 'Not Found' });
    } catch (err) {
      const status = Number(err?.status) || 500;
      sendJson(res, status, { error: err?.message || 'Internal Server Error' });
    }
  };
}

/**
 * Mount the AI apps routes on a router instance.
 * @param {{mount:(path:string, handler:Function)=>void}} router
 * @param {{db?:object, store?:object}} [options]
 * @returns the router
 */
export function mountAIAppsRoutes(router, options = {}) {
  router.mount(AI_APPS_PREFIX, createAIAppsRoutes(options));
  return router;
}

export { requireAuth, requireRole };
export default createAIAppsRoutes;