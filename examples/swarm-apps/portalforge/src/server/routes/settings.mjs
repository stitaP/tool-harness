// US0257: HTTP routes for settings API (owner only)
// GET /api/settings - list all settings
// GET /api/settings/:key - get a setting
// PUT /api/settings/:key - set a setting

import { setSetting, getSetting, listSettings } from '../../settings/store.mjs';

const SETTINGS_PREFIX = '/api/settings';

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

function sendJson(res, status, payload, headers = {}) {
  res.writeHead(status, { 'content-type': 'application/json', ...headers });
  res.end(JSON.stringify(payload));
}

/**
 * Create the settings route handler with owner-only access control.
 * @param {{db?: object}} [options]
 * @returns {(req: any, res: any) => Promise<void>}
 */
export function createSettingsRoutes(options = {}) {
  const db = options.db;

  async function list(req, res) {
    const settings = listSettings(db);
    sendJson(res, 200, { settings });
  }

  async function getOne(req, res) {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const key = url.pathname.slice(SETTINGS_PREFIX.length + 1);
    const setting = getSetting(key, db);
    if (!setting) {
      sendJson(res, 404, { error: 'setting not found' });
      return;
    }
    sendJson(res, 200, setting);
  }

  async function setOne(req, res) {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const key = url.pathname.slice(SETTINGS_PREFIX.length + 1);
    const body = await readJsonBody(req);
    const { value, encrypted } = body;

    if (value === undefined) {
      sendJson(res, 400, { error: 'value is required' });
      return;
    }

    setSetting(key, value, { encrypted: encrypted ?? false }, db);
    // Return masked value for encrypted keys
    const setting = getSetting(key, db);
    sendJson(res, 200, setting);
  }

  /**
   * The mounted handler: dispatches on method + path.
   * Includes owner-only access control.
   * @param {any} req
   * @param {any} res
   */
  return async function settingsRouteHandler(req, res) {
    // Access control: only owner can access
    const account = req.account;
    if (!account || account.role !== 'owner') {
      res.writeHead(403, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'forbidden' }));
      return;
    }

    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = url.pathname;
    const method = req.method ?? 'GET';

    try {
      if (method === 'GET' && pathname === SETTINGS_PREFIX) return await list(req, res);
      if (method === 'GET' && pathname.startsWith(SETTINGS_PREFIX + '/')) return await getOne(req, res);
      if (method === 'PUT' && pathname.startsWith(SETTINGS_PREFIX + '/')) return await setOne(req, res);
      sendJson(res, 404, { error: 'Not Found' });
    } catch (err) {
      const status = Number(err?.status) || 500;
      sendJson(res, status, { error: err?.message || 'Internal Server Error' });
    }
  };
}

/**
 * Mount the settings routes on a router instance.
 * @param {{mount: (path: string, handler: Function) => void}} router
 * @param {{db?: object}} [options]
 * @returns {{mount: (path: string, handler: Function) => void}} the router
 */
export function mountSettingsRoutes(router, options = {}) {
  const handler = createSettingsRoutes(options);
  router.mount(SETTINGS_PREFIX, handler);
  return router;
}

export default createSettingsRoutes;