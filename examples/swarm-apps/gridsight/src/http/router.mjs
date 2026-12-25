const DEFAULT_BODY_LIMIT = 1024 * 1024;
const DEFAULT_CORS = Object.freeze({
  origin: 'http://localhost:4700',
  credentials: true,
  methods: 'GET, POST, PUT, DELETE, OPTIONS',
});

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
  }
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function compilePath(path) {
  const keys = [];
  let pattern = '';
  let cursor = 0;
  const parameter = /:([A-Za-z_]\w*)(?:\(((?:\\.|[^)])*)\))?/g;
  let match;

  while ((match = parameter.exec(path)) !== null) {
    pattern += escapeRegex(path.slice(cursor, match.index));
    keys.push({ name: match[1], numeric: /^\d+$/.test(match[2] ?? '') || match[2] === '\\d+' });
    pattern += `(${match[2] ?? '[^/]+'})`;
    cursor = parameter.lastIndex;
  }

  pattern += escapeRegex(path.slice(cursor));
  return { regex: new RegExp(`^${pattern}/?$`), keys };
}

function sendJson(res, status, value) {
  if (res.writableEnded) return;
  const body = JSON.stringify(value);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
  });
  res.end(body);
}

async function parseJsonBody(req, limit) {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    req.body = undefined;
    return;
  }

  const chunks = [];
  let size = 0;
  let tooLarge = false;

  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) {
      tooLarge = true;
    } else if (!tooLarge) {
      chunks.push(chunk);
    }
  }

  if (tooLarge) throw new HttpError(413, 'request body too large');
  if (size === 0) {
    req.body = undefined;
    return;
  }

  const raw = Buffer.concat(chunks);
  const contentType = String(req.headers['content-type'] ?? '');
  if (contentType.toLowerCase().startsWith('multipart/form-data')
    || contentType.toLowerCase().startsWith('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    || contentType.toLowerCase().startsWith('application/octet-stream')) {
    // File uploads are not JSON: keep the raw bytes for import handlers.
    req.rawBody = raw;
    req.body = undefined;
    return;
  }

  try {
    req.body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(400, 'invalid JSON');
  }
}

export class Router {
  constructor(options = {}) {
    this.routes = [];
    this.middleware = [];
    this.bodyLimit = options.bodyLimit ?? options.jsonLimit ?? DEFAULT_BODY_LIMIT;
    this.cors = { ...DEFAULT_CORS, ...options.cors };
  }

  add(method, path, handler) {
    if (typeof handler !== 'function') throw new TypeError('route handler must be a function');
    const { regex, keys } = compilePath(path);
    this.routes.push({ method: method.toUpperCase(), path, regex, keys, handler });
    return this;
  }

  get(path, handler) { return this.add('GET', path, handler); }
  post(path, handler) { return this.add('POST', path, handler); }
  put(path, handler) { return this.add('PUT', path, handler); }
  delete(path, handler) { return this.add('DELETE', path, handler); }

  use(middleware) {
    if (typeof middleware !== 'function') throw new TypeError('middleware must be a function');
    this.middleware.push(middleware);
    return this;
  }

  applyCors(req, res) {
    const configuredOrigin = this.cors.origin;
    const requestOrigin = req.headers.origin;
    let origin = configuredOrigin;

    if (Array.isArray(configuredOrigin)) {
      origin = configuredOrigin.includes(requestOrigin) ? requestOrigin : undefined;
    } else if (configuredOrigin === true) {
      origin = requestOrigin ?? '*';
    }

    if (origin) res.setHeader('access-control-allow-origin', origin);
    if (Array.isArray(configuredOrigin) || configuredOrigin === true) res.setHeader('vary', 'Origin');
    if (this.cors.credentials) res.setHeader('access-control-allow-credentials', 'true');
    res.setHeader('access-control-allow-methods', this.cors.methods);
    res.setHeader('access-control-allow-headers', this.cors.headers ?? req.headers['access-control-request-headers'] ?? 'Content-Type');
  }

  async handle(req, res) {
    this.applyCors(req, res);
    res.status = (status) => { res.statusCode = status; return res; };
    res.json = (value) => sendJson(res, res.statusCode ?? 200, value);

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    const url = new URL(req.url ?? '/', 'http://localhost');
    req.path = url.pathname;
    req.query = Object.fromEntries(url.searchParams);
    req.params = {};

    try {
      await parseJsonBody(req, this.bodyLimit);
      const route = this.routes.find((candidate) => {
        if (candidate.method !== req.method) return false;
        const match = candidate.regex.exec(url.pathname);
        if (!match) return false;
        req.params = Object.fromEntries(candidate.keys.map((key, index) => {
          const value = decodeURIComponent(match[index + 1]);
          return [key.name, key.numeric && value !== '' ? Number(value) : value];
        }));
        return true;
      });

      let index = 0;
      const dispatch = async (error) => {
        if (res.writableEnded) return;
        if (error) {
          const errorMiddleware = this.middleware.slice(index).find((fn) => fn.length === 4);
          if (!errorMiddleware) throw error;
          index = this.middleware.indexOf(errorMiddleware, index) + 1;
          let called = false;
          await errorMiddleware(error, req, res, (nextError) => {
            called = true;
            return dispatch(nextError);
          });
          if (!called && !res.writableEnded) throw error;
          return;
        }

        while (index < this.middleware.length) {
          const fn = this.middleware[index++];
          if (fn.length === 4) continue;
          let called = false;
          await fn(req, res, (nextError) => {
            called = true;
            return dispatch(nextError);
          });
          return;
        }

        if (!route) return sendJson(res, 404, { error: 'Not Found' });
        try {
          await route.handler(req, res);
        } catch (error) {
          const hasErrorMw = this.middleware.some((fn) => fn.length === 4);
          if (!hasErrorMw) throw error;
          index = 0;
          await dispatch(error);
        }
        if (!res.writableEnded) sendJson(res, res.statusCode ?? 200, { ok: true });
      };

      await dispatch();
    } catch (error) {
      if (res.writableEnded) return;
      const status = error instanceof HttpError ? error.status : (Number.isInteger(error?.status) ? error.status : 500);
      sendJson(res, status, { error: status === 500 ? 'Internal Server Error' : error.message });
    }
  }

  listener() {
    return this.handle.bind(this);
  }
}

export const router = new Router();
export default router;
