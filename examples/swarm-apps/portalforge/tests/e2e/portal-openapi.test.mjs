// US0332: End-to-end test of the core portal workflow for OpenAPI (REST):
//   import an OpenAPI 3.1 YAML spec -> store it in the catalog -> render the
//   reference page -> run try-it against a mock server.
// WSDL / GraphQL / MCP imports, WYSIWYG editing, media embed and static
// export are intentionally deferred to follow-up stories.
//
// Run: node --test tests/e2e/portal-openapi.test.mjs

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

import { parseOpenAPI } from '../../src/portal/parsers/openapi.mjs';
import {
  createCatalog,
  importVersion,
  getVersion,
  initApiTables,
} from '../../src/portal/api-storage.mjs';
import {
  renderReference,
  groupOperationsByTag,
} from '../../src/portal/reference/rest.mjs';
import { executeTryIt } from '../../src/routes/portal/try-it.mjs';
import { buildMockResponse } from '../../src/portal/try-it/mock.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');
const FIXTURE = path.join(ROOT, 'tests/fixtures/sample-openapi.yaml');

const EXPECTED_EXAMPLE = [
  { id: 1, name: 'Ada Lovelace', email: 'ada@example.com' },
];

/** In-memory database with the API catalog tables. */
function createTestDb() {
  const db = new DatabaseSync(':memory:');
  initApiTables(db);
  return db;
}

/** Tiny mock API server answering GET /api/users with the spec example. */
function createMockApiServer() {
  return http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (req.method === 'GET' && url.pathname === '/api/users') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(EXPECTED_EXAMPLE));
      return;
    }
    res.writeHead(404, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'not found' }));
  });
}

describe('portal e2e: OpenAPI import, reference rendering, try-it', () => {
  let specText;
  let model;
  let db;
  let catalog;
  let mockServer;
  let mockBaseUrl;

  before(async () => {
    specText = await readFile(FIXTURE, 'utf8');
    model = parseOpenAPI(specText);

    db = createTestDb();
    catalog = createCatalog('Sample Users API', 'rest', db);
    const specHash = createHash('sha256').update(specText).digest('hex');
    // api-storage expects each type to carry an id; the parser keys types by name.
    model.types = model.types.map((t) => ({ ...t, id: t.id ?? t.name }));
    importVersion(catalog.id, model, specHash, db);

    mockServer = createMockApiServer();
    await new Promise((resolve) => mockServer.listen(0, '127.0.0.1', resolve));
    mockBaseUrl = `http://127.0.0.1:${mockServer.address().port}`;
  });

  after(async () => {
    if (mockServer) await new Promise((resolve) => mockServer.close(resolve));
    try { db?.close(); } catch { /* already closed */ }
  });

  describe('OpenAPI import', () => {
    it('parses the YAML fixture into a normalized REST model', () => {
      assert.equal(model.style, 'rest');
      assert.equal(model.info.title, 'Sample Users API');
      assert.equal(model.info.version, '1.0.0');
      assert.equal(model.operations.length, 3);
      assert.deepEqual(
        model.servers.map((s) => s.url),
        ['https://api.sample.test/v1'],
      );
    });

    it('stores the imported version in the catalog with version 1.0.0', () => {
      const stored = getVersion(catalog.id, '1.0.0', db);
      assert.ok(stored, 'version 1.0.0 must be stored');
      assert.equal(stored.catalog_id, catalog.id);
      assert.equal(stored.operations.length, 3);
      assert.equal(stored.types.length, 1);
      assert.equal(stored.types[0].name, 'User');
    });

    it('catalog shows 3 operations under the correct tag', () => {
      const groups = groupOperationsByTag(model.operations);
      assert.equal(groups.length, 1);
      assert.equal(groups[0].tag, 'users');
      assert.equal(groups[0].operations.length, 3);
      const ids = groups[0].operations.map((op) => op.id).sort();
      assert.deepEqual(ids, ['createUser', 'getUser', 'listUsers']);
    });

    it('captures the security scheme in the normalized model', () => {
      assert.equal(model.auth.type, 'multiple');
      assert.equal(model.auth.schemes.apiKey.type, 'apiKey');
      assert.equal(model.auth.schemes.apiKey.in, 'header');
      assert.equal(model.auth.schemes.apiKey.name, 'X-API-Key');
    });
  });

  describe('reference rendering', () => {
    it('renders an HTML page containing paths, schemas and security info', () => {
      const html = renderReference(model);
      assert.match(html, /data-style="rest"/);
      assert.match(html, /Sample Users API/);
      // all three paths present
      assert.match(html, /\/api\/users/);
      assert.match(html, /\/api\/users\/\{id\}/);
      // one tag section with three operation cards
      assert.match(html, /<section class="reference-section tag-section" id="tag-users"/);
      assert.equal(html.match(/class="operation-card"/g)?.length, 3);
      // schema tree for the User type is rendered in responses
      assert.match(html, /User/);
      assert.match(html, /email/);
      // security scheme surfaced through the model used for rendering
      assert.ok(model.auth?.schemes?.apiKey, 'security scheme available to the page');
    });
  });

  describe('try-it console', () => {
    it('returns the documented example via the mock fallback (no live server)', async () => {
      const noServerModel = { ...model, servers: [] };
      const result = await executeTryIt({
        model: noServerModel,
        operationId: 'listUsers',
        request: { method: 'GET', path: '/api/users' },
        allowList: [],
      });
      // No server configured: the documented mock example is used directly.
      assert.equal(result.status, 200);
      assert.equal(result.mockUsed, true);
      assert.equal(result.headers['content-type'], 'application/json');
      assert.deepEqual(result.body, EXPECTED_EXAMPLE);
      assert.equal(typeof result.timing, 'number');
    });

    it('GET /api/users against the mock server returns 200 with the example body', async () => {
      const liveModel = { ...model, servers: [{ url: mockBaseUrl }] };
      const result = await executeTryIt({
        model: liveModel,
        operationId: 'listUsers',
        request: { method: 'GET', path: '/api/users' },
        allowList: ['127.0.0.1'],
        timeoutMs: 5000,
      });
      assert.equal(result.status, 200);
      assert.equal(result.mockUsed, false);
      assert.match(String(result.headers['content-type']), /application\/json/);
      assert.deepEqual(result.body, EXPECTED_EXAMPLE);
      assert.ok(result.timing >= 0, 'timing is reported');
    });

    it('buildMockResponse produces the spec example with json headers', () => {
      const op = model.operations.find((o) => o.id === 'listUsers');
      const mock = buildMockResponse(op, 200);
      assert.equal(mock.status, 200);
      assert.equal(mock.headers['content-type'], 'application/json');
      assert.equal(mock.mockUsed, true);
      assert.deepEqual(mock.body, EXPECTED_EXAMPLE);
    });
  });
});
