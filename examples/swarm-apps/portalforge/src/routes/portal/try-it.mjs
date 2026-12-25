// US0278: Try-It console backend proxy route.
//
//   POST /api/portal/try-it
//   body: { catalogId, version, operationId, request: { method, path, headers, query, body, variables } }
//   result: { status, headers, body, timing, mockUsed }
//
// The route authenticates the reader, loads the operation from the catalog,
// substitutes variables, checks the owner-configured allow-list, tries a live
// call and falls back to the documented mock example when no live server is
// configured or the live call fails.

import { SESSION_COOKIE } from '../../auth/accounts.mjs';
import { parseCookies } from '../../auth/middleware.mjs';
import { getVersion } from '../../portal/api-storage.mjs';
import { getSettingRaw } from '../../settings/store.mjs';
import { substituteRequest } from '../../portal/try-it/variables.mjs';
import { buildMockResponse } from '../../portal/try-it/mock.mjs';
import {
  buildTargetUrl,
  buildSoapRequest,
  buildGraphQLRequest,
  buildMcpRequest,
  forwardRequest,
  isHostAllowed,
  parseAllowList,
} from '../../portal/try-it/proxy.mjs';

export const TRY_IT_PREFIX = '/api/portal/try-it';

const READER_ROLES = ['reader', 'writer', 'owner'];

/** Owner setting holding the comma-separated allow-list of target hosts. */
export const ALLOW_LIST_SETTING = 'try_it_allow_list';

function sendJson(res, status, payload) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(payload));
}

/**
 * Read and parse a JSON request body.
 * @param {any} req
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

/**
 * Find an operation in a model by id (or by method+path).
 * @param {object} model
 * @param {string} operationId
 * @returns {object|null}
 */
export function findOperation(model, operationId) {
  const operations = Array.isArray(model?.operations) ? model.operations : [];
  if (!operationId) return null;
  const wanted = String(operationId);
  return operations.find((op) => String(op?.id) === wanted)
    ?? operations.find((op) => String(op?.path) === wanted)
    ?? null;
}

/**
 * Resolve the base URL of the target server for an operation.
 * @param {object} model
 * @param {object} operation
 * @param {object} request
 * @returns {string|null}
 */
export function resolveBaseUrl(model, operation, request = {}) {
  if (request?.targetUrl) return String(request.targetUrl);
  if (request?.baseUrl) return String(request.baseUrl);
  const opServers = Array.isArray(operation?.servers) ? operation.servers : [];
  if (opServers.length && opServers[0]?.url) return String(opServers[0].url);
  const servers = Array.isArray(model?.servers) ? model.servers : [];
  if (servers.length && servers[0]?.url) return String(servers[0].url);
  return null;
}

/**
 * Read the owner-configured allow-list of target hosts.
 * @param {object} [db]
 * @returns {string[]}
 */
export function readAllowList(db) {
  if (!db) return [];
  let raw;
  try {
    raw = getSettingRaw(ALLOW_LIST_SETTING, db);
  } catch {
    return [];
  }
  if (raw === null || raw === undefined) return [];
  return parseAllowList(raw);
}

/**
 * Build the outgoing HTTP request for an operation, honouring the API style.
 * @param {object} model
 * @param {object} operation
 * @param {object} request - the (already substituted) try-it request
 * @returns {{method:string, headers:object, body:any, path:string, query:object}}
 */
export function buildOutgoingRequest(model, operation, request = {}) {
  const style = String(model?.style ?? '').toLowerCase();
  const method = String(request.method ?? operation?.method ?? 'GET').toUpperCase();
  const headers = { ...(request.headers ?? {}) };
  let body = request.body;
  let path = request.path ?? operation?.path ?? '';
  let query = request.query ?? {};

  if (style === 'soap') {
    const soap = buildSoapRequest(body, {
      operationName: operation?.path?.replace(/^\//, '') ?? operation?.id,
      namespace: model?.namespace ?? model?.targetNamespace,
      soapAction: operation?.soapAction ?? operation?.action,
    });
    Object.assign(headers, soap.headers);
    body = soap.body;
    path = path || '/';
  } else if (style === 'graphql') {
    const gql = buildGraphQLRequest({
      query: request.queryString ?? request.graphqlQuery ?? body?.query ?? request.body?.query,
      variables: request.variables ?? body?.variables ?? {},
      operationName: request.operationName ?? body?.operationName,
    });
    Object.assign(headers, gql.headers);
    body = gql.body;
    path = path || '/graphql';
    query = {};
  } else if (style === 'mcp') {
    const mcp = buildMcpRequest({
      name: request.toolName ?? operation?.['x-mcp-tool'] ?? operation?.id,
      arguments: request.toolArguments ?? body?.arguments ?? {},
      id: request.rpcId ?? 1,
    });
    Object.assign(headers, mcp.headers);
    body = mcp.body;
    path = path || '/tools/call';
    query = {};
  } else if (body !== undefined && body !== null && typeof body === 'object') {
    body = JSON.stringify(body);
    if (!headers['content-type'] && !headers['Content-Type']) {
      headers['content-type'] = 'application/json';
    }
  }

  return { method, headers, body, path, query };
}

/**
 * Execute a try-it request: substitute variables, check the allow-list, try a
 * live call and fall back to the mock example.
 *
 * @param {{model?:object, operationId?:string, request?:object, allowList?:string[],
 *          db?:object, timeoutMs?:number}} options
 * @returns {Promise<{status:number, headers:object, body:any, timing:number, mockUsed:boolean}>}
 */
export async function executeTryIt(options = {}) {
  const model = options.model ?? null;
  const request = options.request ?? {};
  const allowList = options.allowList ?? [];

  const operation = findOperation(model, options.operationId);
  if (!operation) {
    const err = new Error('operation not found');
    err.status = 404;
    throw err;
  }

  const variables = request.variables ?? {};
  const substituted = substituteRequest(request, variables);
  const outgoing = buildOutgoingRequest(model, operation, substituted);

  const baseUrl = resolveBaseUrl(model, operation, substituted);
  if (!baseUrl) {
    // No server configured: use the documented mock example.
    const mock = buildMockResponse(operation, 200);
    return { ...mock, timing: 0 };
  }

  let targetUrl;
  try {
    targetUrl = buildTargetUrl(baseUrl, outgoing.path, outgoing.query);
  } catch {
    const err = new Error('invalid target URL');
    err.status = 400;
    throw err;
  }

  const hostname = new URL(targetUrl).hostname;
  if (!isHostAllowed(hostname, allowList)) {
    const err = new Error(`host not allowed: ${hostname}`);
    err.status = 403;
    throw err;
  }

  try {
    const result = await forwardRequest(targetUrl, outgoing, {
      allowList,
      timeoutMs: options.timeoutMs,
    });
    return result;
  } catch (err) {
    if (err?.status === 403) throw err;
    // Live call failed: fall back to the mock example.
    const mock = buildMockResponse(operation, 200);
    return { ...mock, timing: 0, error: err?.message ?? 'live call failed' };
  }
}

/**
 * Create the try-it route handler.
 * @param {{db?:object, store?:object, model?:object, allowList?:string[], timeoutMs?:number}} [options]
 * @returns {(req:any, res:any)=>Promise<void>}
 */
export function createTryItRoutes(options = {}) {
  const db = options.db ?? null;
  const store = options.store ?? null;

  return async function tryItHandler(req, res) {
    const url = new URL(req.url ?? '/', `http://${req.headers?.host || 'localhost'}`);
    const pathname = url.pathname;
    const method = req.method ?? 'GET';

    if (method !== 'POST' || (pathname !== TRY_IT_PREFIX && pathname !== `${TRY_IT_PREFIX}/`)) {
      sendJson(res, 404, { error: 'Not Found' });
      return;
    }

    // Auth: reader or above.
    const cookies = parseCookies(req?.headers?.cookie);
    const token = cookies[SESSION_COOKIE];
    const account = token && store ? store.getSession(token) : null;
    if (!account) {
      sendJson(res, 401, { error: 'not authenticated' });
      return;
    }
    if (!READER_ROLES.includes(account.role)) {
      sendJson(res, 403, { error: 'forbidden' });
      return;
    }

    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      sendJson(res, Number(err?.status) || 400, { error: err?.message || 'invalid JSON body' });
      return;
    }

    const model = options.model ?? getVersion(body.catalogId, body.version, db);
    if (!model) {
      sendJson(res, 404, { error: 'catalog version not found' });
      return;
    }

    const allowList = options.allowList ?? readAllowList(db);

    try {
      const result = await executeTryIt({
        model,
        operationId: body.operationId,
        request: body.request ?? {},
        allowList,
        timeoutMs: options.timeoutMs,
      });
      sendJson(res, 200, result);
    } catch (err) {
      sendJson(res, Number(err?.status) || 500, { error: err?.message || 'Internal Server Error' });
    }
  };
}

/**
 * Mount the try-it routes on a router.
 * @param {{mount:(path:string, handler:Function)=>void}} router
 * @param {object} [options]
 */
export function mountTryItRoutes(router, options = {}) {
  router.mount(TRY_IT_PREFIX, createTryItRoutes(options));
  return router;
}

export default createTryItRoutes;
