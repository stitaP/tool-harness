// US0267: AI routes with owner-only enforcement.
// All /ai/* routes require the 'owner' role.
// US0314: Added API agent routes for NVIDIA, OpenRouter, and custom endpoints.

import { requireAuth, requireRole } from '../auth/middleware.mjs';
import { HttpError } from '../auth/http-error.mjs';
import { createAgent, listAgents, deleteAgentById, testAgent, getAgentWithUsage, listAgentsWithUsage } from './agents.mjs';
import { searchModels, getQuantizationLevels } from './hf-search.mjs';
import { decryptKey } from '../crypto/keys.mjs';
import { getDb } from '../db/database.mjs';
import { LocalServerManager, getServerInstance, findFreePort, validateRam } from './local-server.mjs';
import { listDownloadedModels } from './model-download.mjs';
import { hashPassword } from '../auth/accounts.mjs';
import crypto from 'node:crypto';

const AI_PREFIX = '/api/ai';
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
 * Create the AI route handler with owner-only enforcement.
 *
 * @param {{db?:object, store?:object}} [options]
 *   db: open SQLite database
 *   store: account store for requireAuth
 * @returns {(req:any, res:any)=>Promise<void>} the mounted handler
 */
export function createAIRoutes(options = {}) {
  const store = options.store ?? (options.db ? null : null);

  const authenticate = requireAuth(store ?? { getSession: () => null });
  const requireOwner = requireRole(OWNER_ROLE);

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

  // US0314: Database-backed agent handlers
  async function listAgentsHandler(req, res) {
    const db = getDb();
    const agentList = listAgents(db);
    sendJson(res, 200, { agents: agentList });
  }

  async function createAgentHandler(req, res) {
    const body = await readJsonBody(req);
    const db = getDb();
    
    // Encrypt the API key if provided
    let keyEncrypted = null;
    if (body?.apiKey) {
      // Import encryptKey dynamically to avoid circular dependency
      const { encryptKey } = await import('../crypto/keys.mjs');
      keyEncrypted = encryptKey(body.apiKey);
    }
    
    // Handle legacy format: just name, with defaults for other fields
    const type = body?.type || 'custom';
    const model = body?.model || 'default-model';
    const baseUrl = body?.baseUrl || null;
    
    const agent = createAgent({
      name: body?.name,
      type,
      model,
      baseUrl,
      keyEncrypted,
      contextLimit: body?.contextLimit,
      tokenBudget: body?.tokenBudget,
    }, db);
    
    sendJson(res, 201, { agent });
  }

  async function deleteAgentHandler(req, res, id) {
    const db = getDb();
    const deleted = deleteAgentById(id, db);
    if (!deleted) {
      sendJson(res, 404, { error: 'agent not found' });
      return;
    }
    sendJson(res, 200, { success: true });
  }

  async function testAgentHandler(req, res, id) {
    const db = getDb();
    try {
      const result = await testAgent(id, db);
      sendJson(res, 200, result);
    } catch (err) {
      sendJson(res, 400, { error: err.message });
    }
  }

  async function listAvailableAgents(req, res) {
    const db = getDb();
    const agents = listAgentsWithUsage(db);
    sendJson(res, 200, { agents });
  }

  // Legacy in-memory stores (kept for compatibility with tests)
  const agents = new Map();
  const models = new Map();
  const runs = new Map();

  // Legacy in-memory handlers (kept for compatibility)
  async function listAgentsLegacy(req, res) {
    sendJson(res, 200, { agents: Array.from(agents.values()) });
  }

  async function createAgentLegacy(req, res) {
    const body = await readJsonBody(req);
    const id = `agent-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const agent = {
      id,
      name: body?.name ?? 'Unnamed Agent',
      model: body?.model ?? null,
      config: body?.config ?? {},
      createdAt: new Date().toISOString(),
    };
    agents.set(id, agent);
    sendJson(res, 201, { agent });
  }

  async function getAgent(req, res, id) {
    const agent = agents.get(id);
    if (!agent) {
      sendJson(res, 404, { error: 'agent not found' });
      return;
    }
    sendJson(res, 200, { agent });
  }

  async function updateAgent(req, res, id) {
    const agent = agents.get(id);
    if (!agent) {
      sendJson(res, 404, { error: 'agent not found' });
      return;
    }
    const body = await readJsonBody(req);
    if (body?.name !== undefined) agent.name = body.name;
    if (body?.model !== undefined) agent.model = body.model;
    if (body?.config !== undefined) agent.config = body.config;
    agent.updatedAt = new Date().toISOString();
    agents.set(id, agent);
    sendJson(res, 200, { agent });
  }

  async function deleteAgentLegacy(req, res, id) {
    const agent = agents.get(id);
    if (!agent) {
      sendJson(res, 404, { error: 'agent not found' });
      return;
    }
    agents.delete(id);
    sendJson(res, 200, { agent });
  }

  async function listModels(req, res) {
    sendJson(res, 200, { models: Array.from(models.values()) });
  }

  async function createModel(req, res) {
    const body = await readJsonBody(req);
    const id = `model-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const model = {
      id,
      name: body?.name ?? 'Unnamed Model',
      source: body?.source ?? 'huggingface',
      path: body?.path ?? null,
      size: body?.size ?? null,
      createdAt: new Date().toISOString(),
    };
    models.set(id, model);
    sendJson(res, 201, { model });
  }

  async function getModel(req, res, id) {
    const model = models.get(id);
    if (!model) {
      sendJson(res, 404, { error: 'model not found' });
      return;
    }
    sendJson(res, 200, { model });
  }

  async function deleteModel(req, res, id) {
    const model = models.get(id);
    if (!model) {
      sendJson(res, 404, { error: 'model not found' });
      return;
    }
    models.delete(id);
    sendJson(res, 200, { model });
  }

  async function listRuns(req, res) {
    sendJson(res, 200, { runs: Array.from(runs.values()) });
  }

  async function createRun(req, res) {
    const body = await readJsonBody(req);
    const id = `run-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const run = {
      id,
      agentId: body?.agentId ?? null,
      modelId: body?.modelId ?? null,
      status: 'pending',
      input: body?.input ?? null,
      output: null,
      startedAt: null,
      completedAt: null,
      createdAt: new Date().toISOString(),
    };
    runs.set(id, run);
    sendJson(res, 201, { run });
  }

  async function getRun(req, res, id) {
    const run = runs.get(id);
    if (!run) {
      sendJson(res, 404, { error: 'run not found' });
      return;
    }
    sendJson(res, 200, { run });
  }

  async function stopRun(req, res, id) {
    const run = runs.get(id);
    if (!run) {
      sendJson(res, 404, { error: 'run not found' });
      return;
    }
    run.status = 'stopped';
    run.completedAt = new Date().toISOString();
    runs.set(id, run);
    sendJson(res, 200, { run });
  }

  async function listPermissions(req, res) {
    sendJson(res, 200, { permissions: [] });
  }

  async function updatePermissions(req, res) {
    const body = await readJsonBody(req);
    sendJson(res, 200, { permissions: body?.permissions ?? [] });
  }

  /**
   * The mounted handler: requireAuth + requireOwner on everything.
   * @param {any} req
   * @param {any} res
   */
  return async function aiRouteHandler(req, res) {
    const url = new URL(req.url ?? '/', `http://${req.headers?.host || 'localhost'}`);
    const pathname = url.pathname;
    const method = req.method ?? 'GET';

    // Only handle paths under the AI prefix
    if (!(pathname === AI_PREFIX || pathname.startsWith(`${AI_PREFIX}/`))) {
      sendJson(res, 404, { error: 'Not Found' });
      return;
    }

    const rest = pathname === AI_PREFIX ? '' : pathname.slice(AI_PREFIX.length);
    const idMatch = rest.match(/^\/([^/]+)$/);
    const subMatch = rest.match(/^\/([^/]+)\/(.+)$/);

    try {
      // US0314: Agents routes with database storage
      if (method === 'GET' && (pathname === AI_PREFIX + '/agents' || pathname === AI_PREFIX + '/agents/')) {
        return guard(req, res, [authenticate, requireOwner], listAgentsHandler);
      }
      if (method === 'POST' && (pathname === AI_PREFIX + '/agents' || pathname === AI_PREFIX + '/agents/')) {
        return guard(req, res, [authenticate, requireOwner], createAgentHandler);
      }
      if (method === 'GET' && pathname === AI_PREFIX + '/agents/available') {
        return guard(req, res, [authenticate, requireOwner], listAvailableAgents);
      }
      if (method === 'POST' && idMatch && rest.startsWith('/agents/') && rest.includes('/test')) {
        const agentId = decodeURIComponent(idMatch[1]);
        return guard(req, res, [authenticate, requireOwner], (rq, rs) => testAgentHandler(rq, rs, agentId));
      }
      if (method === 'DELETE' && idMatch && rest.startsWith('/agents/')) {
        return guard(req, res, [authenticate, requireOwner], (rq, rs) => deleteAgentHandler(rq, rs, decodeURIComponent(idMatch[1])));
      }

      // Legacy in-memory agents routes (kept for compatibility)
      if (method === 'GET' && pathname === AI_PREFIX + '/agents' || pathname === AI_PREFIX + '/agents/') {
        return guard(req, res, [authenticate, requireOwner], listAgentsLegacy);
      }
      if (method === 'POST' && pathname === AI_PREFIX + '/agents' || pathname === AI_PREFIX + '/agents/') {
        return guard(req, res, [authenticate, requireOwner], createAgentLegacy);
      }
      if (method === 'GET' && idMatch && rest.startsWith('/agents/')) {
        return guard(req, res, [authenticate, requireOwner], (rq, rs) => getAgent(rq, rs, decodeURIComponent(idMatch[1])));
      }
      if (method === 'PATCH' && idMatch && rest.startsWith('/agents/')) {
        return guard(req, res, [authenticate, requireOwner], (rq, rs) => updateAgent(rq, rs, decodeURIComponent(idMatch[1])));
      }
      if (method === 'DELETE' && idMatch && rest.startsWith('/agents/')) {
        return guard(req, res, [authenticate, requireOwner], (rq, rs) => deleteAgentLegacy(rq, rs, decodeURIComponent(idMatch[1])));
      }

      // Models routes
      if (method === 'GET' && (pathname === AI_PREFIX + '/models' || pathname === AI_PREFIX + '/models/')) {
        return guard(req, res, [authenticate, requireOwner], listModels);
      }
      if (method === 'POST' && (pathname === AI_PREFIX + '/models' || pathname === AI_PREFIX + '/models/')) {
        return guard(req, res, [authenticate, requireOwner], createModel);
      }
      if (method === 'GET' && idMatch && rest.startsWith('/models/')) {
        return guard(req, res, [authenticate, requireOwner], (rq, rs) => getModel(rq, rs, decodeURIComponent(idMatch[1])));
      }
      if (method === 'DELETE' && idMatch && rest.startsWith('/models/')) {
        return guard(req, res, [authenticate, requireOwner], (rq, rs) => deleteModel(rq, rs, decodeURIComponent(idMatch[1])));
      }

      // US0311: Hugging Face model search route
      if (method === 'GET' && pathname === AI_PREFIX + '/models/search') {
        return guard(req, res, [authenticate, requireOwner], async (rq, rs) => {
          try {
            const url = new URL(rq.url ?? '/', `http://${rq.headers?.host || 'localhost'}`);
            const query = url.searchParams.get('q') || '';
            const page = parseInt(url.searchParams.get('page') || '1', 10);
            const limit = parseInt(url.searchParams.get('limit') || '20', 10);
            const sort = url.searchParams.get('sort') || 'size';
            const direction = url.searchParams.get('direction') || 'asc';
            const quantizationFilter = url.searchParams.get('quantization') || 'Q4_K_M';
            const hfToken = url.searchParams.get('hfToken') || null;

            const result = await searchModels(query, {
              page,
              limit,
              sort,
              direction,
              quantizationFilter,
              hfToken,
            });

            sendJson(rs, 200, result);
          } catch (err) {
            sendJson(rs, 500, { error: err.message });
          }
        });
      }

      // Runs routes
      if (method === 'GET' && (pathname === AI_PREFIX + '/runs' || pathname === AI_PREFIX + '/runs/')) {
        return guard(req, res, [authenticate, requireOwner], listRuns);
      }
      if (method === 'POST' && (pathname === AI_PREFIX + '/runs' || pathname === AI_PREFIX + '/runs/')) {
        return guard(req, res, [authenticate, requireOwner], createRun);
      }
      if (method === 'GET' && idMatch && rest.startsWith('/runs/')) {
        return guard(req, res, [authenticate, requireOwner], (rq, rs) => getRun(rq, rs, decodeURIComponent(idMatch[1])));
      }
      if (method === 'POST' && subMatch && subMatch[2] === 'stop' && rest.startsWith('/runs/')) {
        return guard(req, res, [authenticate, requireOwner], (rq, rs) => stopRun(rq, rs, decodeURIComponent(subMatch[1])));
      }

      // Permissions routes
      if (method === 'GET' && (pathname === AI_PREFIX + '/permissions' || pathname === AI_PREFIX + '/permissions/')) {
        return guard(req, res, [authenticate, requireOwner], listPermissions);
      }
      if (method === 'POST' && (pathname === AI_PREFIX + '/permissions' || pathname === AI_PREFIX + '/permissions/')) {
        return guard(req, res, [authenticate, requireOwner], updatePermissions);
      }

      // Settings routes
      if (method === 'GET' && (pathname === AI_PREFIX + '/settings' || pathname === AI_PREFIX + '/settings/')) {
        return guard(req, res, [authenticate, requireOwner], (rq, rs) => sendJson(rs, 200, { settings: {} }));
      }
      if (method === 'POST' && (pathname === AI_PREFIX + '/settings' || pathname === AI_PREFIX + '/settings/')) {
        return guard(req, res, [authenticate, requireOwner], async (rq, rs) => {
          const body = await readJsonBody(rq);
          sendJson(rs, 200, { settings: body });
        });
      }

      // US0313: Local server routes
      if (method === 'POST' && pathname === AI_PREFIX + '/local/start') {
        return guard(req, res, [authenticate, requireOwner], async (rq, rs) => {
          const body = await readJsonBody(rq);
          const server = getServerInstance();
          const status = await server.start(body.modelId, body.contextSize, body.threads);
          sendJson(rs, 200, status);
        });
      }

      if (method === 'POST' && pathname === AI_PREFIX + '/local/stop') {
        return guard(req, res, [authenticate, requireOwner], (rq, rs) => {
          const server = getServerInstance();
          server.stop();
          sendJson(rs, 200, { success: true });
        });
      }

      if (method === 'GET' && pathname === AI_PREFIX + '/local/status') {
        return guard(req, res, [authenticate, requireOwner], (rq, rs) => {
          const server = getServerInstance();
          sendJson(rs, 200, server.getStatus());
        });
      }

      // US0313: List downloaded models for local server selection
      if (method === 'GET' && pathname === AI_PREFIX + '/models/list') {
        return guard(req, res, [authenticate, requireOwner], async (rq, rs) => {
          try {
            const models = await listDownloadedModels();
            sendJson(rs, 200, { models });
          } catch (err) {
            sendJson(rs, 500, { error: err.message });
          }
        });
      }

      // US0321: Client app registration and agent permissions routes
      // Use injected db from options, not global getDb()
      const db = options.db ?? getDb();

      // Permissions sub-routes under apps (check BEFORE appsMatch to avoid /apps/:id/permissions matching apps/:id)
      const permMatch = rest.match(/^\/apps\/([^/]+)\/permissions(?:\/(.+))?$/);
      if (method === 'GET' && permMatch) {
        const appId = decodeURIComponent(permMatch[1]);
        return guard(req, res, [authenticate, requireOwner], async (rq, rs) => {
          const { listAgentPermissions, getClientApp } = await import('../server/db/client-app.mjs');
          const app = getClientApp(db, appId);
          if (!app) {
            sendJson(rs, 404, { error: 'app not found' });
            return;
          }
          const permissions = listAgentPermissions(db, appId);
          sendJson(rs, 200, { permissions });
        });
      }
      if (method === 'POST' && permMatch) {
        const appId = decodeURIComponent(permMatch[1]);
        return guard(req, res, [authenticate, requireOwner], async (rq, rs) => {
          const { insertAgentPermission, getAgentPermissionByAppAndAgent, getClientApp } = await import('../server/db/client-app.mjs');
          const body = await readJsonBody(rq);
          if (!body?.agentId) {
            sendJson(rs, 400, { error: 'agentId is required' });
            return;
          }
          const app = getClientApp(db, appId);
          if (!app) {
            sendJson(rs, 404, { error: 'app not found' });
            return;
          }
          const existing = getAgentPermissionByAppAndAgent(db, appId, body.agentId);
          if (existing) {
            sendJson(rs, 409, { error: 'permission already exists' });
            return;
          }
          const permissionId = crypto.randomUUID();
          const permission = insertAgentPermission(db, {
            id: permissionId,
            clientAppId: appId,
            agentId: body.agentId,
            allowedHosts: body.allowedHosts || [],
            allowedActions: body.allowedActions || [],
            maySignIn: body.maySignIn || false,
            mayWrite: body.mayWrite || false,
          });
          sendJson(rs, 201, { permission });
        });
      }
      if (method === 'DELETE' && permMatch && permMatch[2]) {
        const appId = decodeURIComponent(permMatch[1]);
        const permissionId = decodeURIComponent(permMatch[2]);
        return guard(req, res, [authenticate, requireOwner], async (rq, rs) => {
          const { deleteAgentPermission } = await import('../server/db/client-app.mjs');
          const deleted = deleteAgentPermission(db, permissionId);
          if (!deleted) {
            sendJson(rs, 404, { error: 'permission not found' });
            return;
          }
          sendJson(rs, 200, { success: true });
        });
      }

      // Apps routes (check after permissions to avoid /apps/:id/permissions matching apps/:id)
      const appsMatch = rest.match(/^\/apps(?:\/(.+))?$/);
      if (method === 'GET' && pathname === AI_PREFIX + '/apps') {
        return guard(req, res, [authenticate, requireOwner], async (rq, rs) => {
          const { listClientApps } = await import('../server/db/client-app.mjs');
          const apps = listClientApps(db);
          sendJson(rs, 200, { apps });
        });
      }
      if (method === 'POST' && pathname === AI_PREFIX + '/apps') {
        return guard(req, res, [authenticate, requireOwner], async (rq, rs) => {
          const { insertClientApp } = await import('../server/db/client-app.mjs');
          const body = await readJsonBody(rq);
          if (!body?.baseUrl) {
            sendJson(rs, 400, { error: 'baseUrl is required' });
            return;
          }
          const id = crypto.randomUUID();
          const app = insertClientApp(db, {
            id,
            name: body?.name || body?.baseUrl,
            baseUrl: body.baseUrl,
            openapiPath: body?.openapiPath || null,
            demoUsername: body?.demoUsername || null,
            demoPasswordHash: body?.demoPassword ? hashPassword(body.demoPassword) : null,
          });
          sendJson(rs, 201, { app });
        });
      }
      if (method === 'GET' && appsMatch) {
        const appId = decodeURIComponent(appsMatch[1]);
        return guard(req, res, [authenticate, requireOwner], async (rq, rs) => {
          const { getClientApp } = await import('../server/db/client-app.mjs');
          const app = getClientApp(db, appId);
          if (!app) {
            sendJson(rs, 404, { error: 'app not found' });
            return;
          }
          sendJson(rs, 200, { app });
        });
      }
      if (method === 'PATCH' && appsMatch) {
        const appId = decodeURIComponent(appsMatch[1]);
        return guard(req, res, [authenticate, requireOwner], async (rq, rs) => {
          const { updateClientApp } = await import('../server/db/client-app.mjs');
          const body = await readJsonBody(rq);
          const updates = {};
          if (body?.name !== undefined) updates.name = body.name;
          if (body?.baseUrl !== undefined) updates.baseUrl = body.baseUrl;
          if (body?.openapiPath !== undefined) updates.openapiPath = body.openapiPath;
          if (body?.demoUsername !== undefined) updates.demoUsername = body.demoUsername;
          if (body?.demoPassword !== undefined) updates.demoPasswordHash = hashPassword(body.demoPassword);
          const app = updateClientApp(db, appId, updates);
          if (!app) {
            sendJson(rs, 404, { error: 'app not found' });
            return;
          }
          sendJson(rs, 200, { app });
        });
      }
      if (method === 'DELETE' && appsMatch) {
        const appId = decodeURIComponent(appsMatch[1]);
        return guard(req, res, [authenticate, requireOwner], async (rq, rs) => {
          const { deleteClientApp } = await import('../server/db/client-app.mjs');
          const deleted = deleteClientApp(db, appId);
          if (!deleted) {
            sendJson(rs, 404, { error: 'app not found' });
            return;
          }
          sendJson(rs, 200, { success: true });
        });
      }

      sendJson(res, 404, { error: 'Not Found' });
    } catch (err) {
      const status = Number(err?.status) || 500;
      sendJson(res, status, { error: err?.message || 'Internal Server Error' });
    }
  };
}

/**
 * Mount the AI routes on a router instance.
 * @param {{mount:(path:string, handler:Function)=>void}} router
 * @param {{db?:object, store?:object}} [options]
 * @returns {{mount:(path:string, handler:Function)=>void}} the router
 */
export function mountAIRoutes(router, options = {}) {
  router.mount(AI_PREFIX, createAIRoutes(options));
  return router;
}

export default createAIRoutes;