// US0278: Tests for the Try-It console backend proxy.
// Run with: node --test tests/portal/try-it.test.mjs

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';

import { createAccounts, SESSION_COOKIE } from '../../src/auth/accounts.mjs';
import { createApiModel, addOperation } from '../../src/portal/api-model.mjs';
import { substituteVariables, substituteRequest } from '../../src/portal/try-it/variables.mjs';
import { findExampleResponse, buildMockResponse } from '../../src/portal/try-it/mock.mjs';
import {
  parseAllowList,
  isHostAllowed,
  isPrivateHost,
  buildTargetUrl,
  buildSoapRequest,
  buildGraphQLRequest,
  buildMcpRequest,
  forwardRequest,
} from '../../src/portal/try-it/proxy.mjs';
import {
  createTryItRoutes,
  executeTryIt,
  buildOutgoingRequest,
  readAllowList,
  ALLOW_LIST_SETTING,
} from '../../src/routes/portal/try-it.mjs';
import { setSetting } from '../../src/settings/store.mjs';

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

function createTestDb() {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'reader' CHECK (role IN ('owner', 'writer', 'reader')),
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      expires_at TEXT NOT NULL,
      csrf_secret TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );
  `);
  return db;
}

function createMockRequest(body, { cookie, method = 'POST', url = '/api/portal/try-it' } = {}) {
  const headers = { host: 'localhost' };
  if (cookie) headers.cookie = `${SESSION_COOKIE}=${cookie}`;
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  return {
    method,
    url,
    headers,
    async *[Symbol.asyncIterator]() {
      yield Buffer.from(text);
    },
  };
}

function createMockResponse() {
  return {
    _status: null,
    _headers: {},
    _body: null,
    writeHead(status, headers) {
      this._status = status;
      Object.assign(this._headers, headers ?? {});
    },
    end(body) {
      this._body = body;
    },
  };
}

function restModel(baseUrl) {
  const model = createApiModel('rest', { title: 'Petstore', version: '1.0.0' });
  model.servers = [{ url: baseUrl }];
  return addOperation(model, {
    id: 'getPet',
    method: 'GET',
    path: '/pets/{{petId}}',
    responses: [
      {
        statusCode: 200,
        description: 'ok',
        examples: { default: { value: { id: 42, name: 'Rex' } } },
      },
    ],
  });
}

/** addOperation returns a new model; keep the result. */
function withOperation(model, operation) {
  return addOperation(model, operation);
}

// ---------------------------------------------------------------------------
// variables
// ---------------------------------------------------------------------------

describe('variable substitution', () => {
  it('substitutes {{var}} in a path', () => {
    assert.equal(substituteVariables('/pets/{{petId}}', { petId: 42 }), '/pets/42');
  });

  it('substitutes in query, headers and body', () => {
    const result = substituteRequest(
      {
        path: '/pets/{{petId}}',
        query: { name: '{{name}}' },
        headers: { 'x-token': '{{token}}' },
        body: { tag: '{{tag}}', nested: { deep: '{{deep}}' } },
      },
      { petId: 42, name: 'Rex', token: 'abc', tag: 'dog', deep: 'yes' },
    );
    assert.equal(result.path, '/pets/42');
    assert.equal(result.query.name, 'Rex');
    assert.equal(result.headers['x-token'], 'abc');
    assert.equal(result.body.tag, 'dog');
    assert.equal(result.body.nested.deep, 'yes');
  });

  it('leaves unknown placeholders untouched', () => {
    assert.equal(substituteVariables('/pets/{{missing}}', {}), '/pets/{{missing}}');
  });
});

// ---------------------------------------------------------------------------
// mock
// ---------------------------------------------------------------------------

describe('mock responses', () => {
  const operation = {
    id: 'getPet',
    method: 'GET',
    path: '/pets/{petId}',
    responses: [
      {
        statusCode: 200,
        description: 'ok',
        examples: { default: { value: { id: 1, name: 'Rex' } } },
      },
    ],
  };

  it('returns the operation example for the requested status', () => {
    assert.deepEqual(findExampleResponse(operation, 200), { id: 1, name: 'Rex' });
  });

  it('builds a mock response flagged with mockUsed', () => {
    const mock = buildMockResponse(operation, 200);
    assert.equal(mock.status, 200);
    assert.equal(mock.mockUsed, true);
    assert.deepEqual(mock.body, { id: 1, name: 'Rex' });
  });

  it('generates a body from the schema when no example is documented', () => {
    const generated = buildMockResponse(
      {
        id: 'x',
        responses: [{ statusCode: 200, schema: { type: 'object', properties: { ok: { type: 'boolean' } } } }],
      },
      200,
    );
    assert.deepEqual(generated.body, { ok: false });
  });
});

// ---------------------------------------------------------------------------
// allow-list
// ---------------------------------------------------------------------------

describe('allow-list', () => {
  it('parses a comma-separated list', () => {
    assert.deepEqual(parseAllowList('api.example.com, api.other.com'), ['api.example.com', 'api.other.com']);
  });

  it('allows an exact host and blocks a different host', () => {
    assert.equal(isHostAllowed('api.example.com', ['api.example.com']), true);
    assert.equal(isHostAllowed('api.other.com', ['api.example.com']), false);
  });

  it('does not allow subdomain wildcards', () => {
    assert.equal(isHostAllowed('evil.api.example.com', ['api.example.com']), false);
  });

  it('recognises private hosts', () => {
    assert.equal(isPrivateHost('localhost'), true);
    assert.equal(isPrivateHost('127.0.0.1'), true);
    assert.equal(isPrivateHost('192.168.1.10'), true);
    assert.equal(isPrivateHost('10.0.0.5'), true);
    assert.equal(isPrivateHost('api.example.com'), false);
  });
});

// ---------------------------------------------------------------------------
// proxy
// ---------------------------------------------------------------------------

describe('proxy', () => {
  let server;
  let baseUrl;
  let received;

  before(async () => {
    server = http.createServer((req, res) => {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        received = {
          method: req.method,
          url: req.url,
          headers: req.headers,
          body: Buffer.concat(chunks).toString('utf8'),
        };
        if (req.url.startsWith('/fail')) {
          res.writeHead(500, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ error: 'boom' }));
          return;
        }
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ ok: true, path: req.url }));
      });
    });
    await new Promise((resolvePromise) => server.listen(0, '127.0.0.1', resolvePromise));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    await new Promise((resolvePromise) => server.close(resolvePromise));
  });

  it('forwards and normalises the response', async () => {
    const result = await forwardRequest(`${baseUrl}/pets/42`, { method: 'GET' }, {
      allowList: ['127.0.0.1'],
    });
    assert.equal(result.status, 200);
    assert.equal(result.mockUsed, false);
    assert.deepEqual(result.body, { ok: true, path: '/pets/42' });
    assert.equal(typeof result.timing, 'number');
    assert.ok(result.timing >= 0);
  });

  it('rejects a host that is not in the allow-list with 403', async () => {
    await assert.rejects(
      () => forwardRequest('https://api.other.com/pets', { method: 'GET' }, { allowList: ['api.example.com'] }),
      (err) => err.status === 403,
    );
  });

  it('builds the target URL from base, path and query', () => {
    assert.equal(
      buildTargetUrl('https://api.example.com/v1', '/pets', { limit: 10 }),
      'https://api.example.com/v1/pets?limit=10',
    );
  });
});

// ---------------------------------------------------------------------------
// SOAP / GraphQL / MCP request building
// ---------------------------------------------------------------------------

describe('protocol request builders', () => {
  it('wraps a SOAP body in an envelope with the right headers', () => {
    const soap = buildSoapRequest({ GetPrice: { symbol: 'AAPL' } });
    assert.match(soap.body, /<soap:Envelope/);
    assert.match(soap.body, /<GetPrice>/);
    assert.match(soap.body, /<symbol>AAPL<\/symbol>/);
    assert.equal(soap.headers['content-type'], 'text/xml; charset=utf-8');
    assert.equal(soap.headers.SOAPAction, '"GetPrice"');
  });

  it('sends GraphQL query and variables as JSON', () => {
    const gql = buildGraphQLRequest({
      query: 'query($id: ID!){ user(id:$id){ name } }',
      variables: { id: '1' },
    });
    assert.deepEqual(gql.payload, {
      query: 'query($id: ID!){ user(id:$id){ name } }',
      variables: { id: '1' },
    });
    assert.deepEqual(JSON.parse(gql.body), gql.payload);
    assert.equal(gql.headers['content-type'], 'application/json');
  });

  it('builds an MCP JSON-RPC 2.0 tools/call request', () => {
    const mcp = buildMcpRequest({ name: 'calculate', arguments: { a: 1, b: 2 } });
    assert.equal(mcp.payload.jsonrpc, '2.0');
    assert.equal(mcp.payload.method, 'tools/call');
    assert.deepEqual(mcp.payload.params, { name: 'calculate', arguments: { a: 1, b: 2 } });
    assert.ok(mcp.payload.id !== undefined);
    assert.deepEqual(JSON.parse(mcp.body), mcp.payload);
  });
});

// ---------------------------------------------------------------------------
// route
// ---------------------------------------------------------------------------

describe('POST /api/portal/try-it', () => {
  let db;
  let store;
  let token;
  let server;
  let baseUrl;

  before(async () => {
    db = createTestDb();
    store = createAccounts(db);
    const account = store.signup('reader@example.com', 'password123');
    const session = store.createSession(account.id);
    token = session.token;

    server = http.createServer((req, res) => {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ ok: true, path: req.url }));
      });
    });
    await new Promise((resolvePromise) => server.listen(0, '127.0.0.1', resolvePromise));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    await new Promise((resolvePromise) => server.close(resolvePromise));
    db.close();
  });

  it('requires an authenticated reader', async () => {
    const handler = createTryItRoutes({ db, store, model: restModel(baseUrl) });
    const res = createMockResponse();
    await handler(createMockRequest({ operationId: 'getPet', request: {} }), res);
    assert.equal(res._status, 401);
  });

  it('returns a live result for an allowed host', async () => {
    const handler = createTryItRoutes({
      db,
      store,
      model: restModel(baseUrl),
      allowList: ['127.0.0.1'],
    });
    const res = createMockResponse();
    await handler(
      createMockRequest(
        { operationId: 'getPet', request: { method: 'GET', path: '/pets/{{petId}}', variables: { petId: 42 } } },
        { cookie: token },
      ),
      res,
    );
    assert.equal(res._status, 200);
    const body = JSON.parse(res._body);
    assert.equal(body.status, 200);
    assert.equal(body.mockUsed, false);
    assert.deepEqual(body.body, { ok: true, path: '/pets/42' });
    assert.equal(typeof body.timing, 'number');
  });

  it('returns 403 when the target host is not in the allow-list', async () => {
    const handler = createTryItRoutes({
      db,
      store,
      model: restModel('https://api.other.com'),
      allowList: ['api.example.com'],
    });
    const res = createMockResponse();
    await handler(
      createMockRequest({ operationId: 'getPet', request: { method: 'GET', path: '/pets/1' } }, { cookie: token }),
      res,
    );
    assert.equal(res._status, 403);
    assert.match(JSON.parse(res._body).error, /not allowed/);
  });

  it('reads the allow-list from the owner setting', () => {
    setSetting(ALLOW_LIST_SETTING, 'api.example.com,api.other.com', { encrypted: true }, db);
    assert.deepEqual(readAllowList(db), ['api.example.com', 'api.other.com']);
  });

  it('falls back to the mock when no server is configured', async () => {
    const model = withOperation(createApiModel('rest', { title: 'Petstore', version: '1.0.0' }), {
      id: 'getPet',
      method: 'GET',
      path: '/pets/{petId}',
      responses: [{ statusCode: 200, examples: { default: { value: { id: 7 } } } }],
    });
    const handler = createTryItRoutes({ db, store, model, allowList: ['api.example.com'] });
    const res = createMockResponse();
    await handler(
      createMockRequest({ operationId: 'getPet', request: { method: 'GET', path: '/pets/7' } }, { cookie: token }),
      res,
    );
    assert.equal(res._status, 200);
    const body = JSON.parse(res._body);
    assert.equal(body.mockUsed, true);
    assert.deepEqual(body.body, { id: 7 });
  });

  it('falls back to the mock when the live call fails', async () => {
    const base = createApiModel('rest', { title: 'Petstore', version: '1.0.0' });
    base.servers = [{ url: 'http://127.0.0.1:1' }];
    const model = withOperation(base, {
      id: 'getPet',
      method: 'GET',
      path: '/pets/{petId}',
      responses: [{ statusCode: 200, examples: { default: { value: { id: 9 } } } }],
    });
    const handler = createTryItRoutes({ db, store, model, allowList: ['127.0.0.1'] });
    const res = createMockResponse();
    await handler(
      createMockRequest({ operationId: 'getPet', request: { method: 'GET', path: '/pets/9' } }, { cookie: token }),
      res,
    );
    assert.equal(res._status, 200);
    const body = JSON.parse(res._body);
    assert.equal(body.mockUsed, true);
    assert.deepEqual(body.body, { id: 9 });
  });
});

// ---------------------------------------------------------------------------
// executeTryIt / outgoing request building
// ---------------------------------------------------------------------------

describe('executeTryIt', () => {
  it('substitutes request values and returns a live result', async () => {
    const server = http.createServer((req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ path: req.url }));
    });
    await new Promise((resolvePromise) => server.listen(0, '127.0.0.1', resolvePromise));
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    try {
      const result = await executeTryIt({
        model: restModel(baseUrl),
        operationId: 'getPet',
        request: { method: 'GET', path: '/pets/{{petId}}', variables: { petId: 5 } },
        allowList: ['127.0.0.1'],
      });
      assert.equal(result.status, 200);
      assert.deepEqual(result.body, { path: '/pets/5' });
      assert.equal(result.mockUsed, false);
    } finally {
      await new Promise((resolvePromise) => server.close(resolvePromise));
    }
  });

  it('builds a SOAP outgoing request with envelope and headers', () => {
    const model = withOperation(createApiModel('soap', { title: 'Pricing', version: '1.0.0' }), {
      id: 'GetPrice',
      method: 'POST',
      path: 'GetPrice',
    });
    const outgoing = buildOutgoingRequest(model, model.operations[0], {
      method: 'POST',
      body: { GetPrice: { symbol: 'AAPL' } },
    });
    assert.match(outgoing.body, /<GetPrice>/);
    assert.match(outgoing.body, /<symbol>AAPL<\/symbol>/);
    assert.equal(outgoing.headers['content-type'], 'text/xml; charset=utf-8');
    assert.equal(outgoing.headers.SOAPAction, '"GetPrice"');
  });

  it('builds a GraphQL outgoing request with variables', () => {
    const model = withOperation(createApiModel('graphql', { title: 'Users', version: '1.0.0' }), {
      id: 'user',
      method: 'POST',
      path: '/graphql',
    });
    const outgoing = buildOutgoingRequest(model, model.operations[0], {
      method: 'POST',
      body: { query: 'query($id: ID!){ user(id:$id){ name } }', variables: { id: '1' } },
    });
    const payload = JSON.parse(outgoing.body);
    assert.equal(payload.query, 'query($id: ID!){ user(id:$id){ name } }');
    assert.deepEqual(payload.variables, { id: '1' });
  });

  it('builds an MCP outgoing request with JSON-RPC 2.0', () => {
    const model = withOperation(createApiModel('mcp', { title: 'Calc', version: '1.0.0' }), {
      id: 'calculate',
      method: 'POST',
      path: '/tools/call',
      'x-mcp-tool': 'calculate',
    });
    const outgoing = buildOutgoingRequest(model, model.operations[0], {
      method: 'POST',
      body: { arguments: { a: 1, b: 2 } },
    });
    const payload = JSON.parse(outgoing.body);
    assert.equal(payload.jsonrpc, '2.0');
    assert.equal(payload.method, 'tools/call');
    assert.deepEqual(payload.params, { name: 'calculate', arguments: { a: 1, b: 2 } });
  });
});
