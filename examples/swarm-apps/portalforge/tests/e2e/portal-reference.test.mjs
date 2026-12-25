// US0277: End-to-end test for the portal reference page.
// Imports one API of each style, serves the reference page over HTTP and
// verifies that the front-end module loads the model and renders the expected
// elements into #reference-root.
//
// Run: node --test tests/e2e/portal-reference.test.mjs

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createApiModel, addOperation, addType } from '../../src/portal/api-model.mjs';
import { parseOpenAPI } from '../../src/portal/parsers/openapi.mjs';
import { parseWSDL } from '../../src/portal/parsers/wsdl.mjs';
import { parseGraphQLSDL } from '../../src/portal/parsers/graphql.mjs';
import { parseMCPManifest } from '../../src/portal/parsers/mcp.mjs';
import { renderReferencePage, readReferenceTarget } from '../../public/portal/reference.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');

/** Minimal DOM double: only what the reference page module touches. */
class FakeRoot {
  constructor() {
    this.innerHTML = '';
    this.dataset = {};
  }
}

function fakeDocument(root) {
  return {
    getElementById(id) {
      return id === 'reference-root' ? root : null;
    },
  };
}

function restModel() {
  let model = createApiModel('rest', { title: 'Petstore', version: '1.0.0' });
  model.servers = [{ url: 'https://api.petstore.test' }];
  model = addOperation(model, {
    id: 'list_pets',
    method: 'GET',
    path: '/pets',
    summary: 'List pets',
    tags: ['pets'],
    responses: [{ statusCode: 200, description: 'OK' }],
  });
  return model;
}

function soapModel() {
  let model = createApiModel('soap', { title: 'CalculatorService', version: '1.0.0' });
  model.servers = [{ url: 'http://example.com/calculator/service', description: 'CalculatorPort' }];
  model = addOperation(model, {
    id: 'add',
    method: 'POST',
    path: '/Add',
    summary: 'Add',
    'x-soap-action': 'http://example.com/calculator/Add',
    requestBody: {
      content: {
        'application/soap+xml': {
          schema: { type: 'object', properties: { a: { type: 'integer' } }, required: ['a'] },
        },
      },
    },
    responses: [{ statusCode: 200, description: 'Success' }],
  });
  return model;
}

function graphqlModel() {
  let model = createApiModel('graphql', { title: 'User API', version: '1.0.0' });
  model = addOperation(model, {
    id: 'query_user',
    method: 'POST',
    path: '/graphql',
    summary: 'Fetch a user',
    tags: ['Query'],
    metadata: { kind: 'query', field: 'user', rootType: 'Query', returnType: 'User' },
  });
  model = addType(model, {
    name: 'User',
    kind: 'Object',
    fields: [{ name: 'email', type: 'String', required: false }],
  });
  return model;
}

function mcpModel() {
  let model = createApiModel('mcp', { title: 'example-mcp-server', version: '1.0.0' });
  model = addOperation(model, {
    id: 'calculate',
    method: 'POST',
    path: '/tools/call',
    summary: 'Perform a calculation',
    description: 'Perform a calculation',
    'x-mcp-tool': 'calculate',
    requestBody: {
      content: {
        'application/json': {
          schema: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] },
        },
      },
    },
    responses: [{ statusCode: 200, description: 'Successful tool call' }],
  });
  return model;
}

const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
};

/**
 * Minimal static + catalog API server used by this e2e test.
 * It mirrors what the PortalForge server exposes for the reference page:
 *   GET /portal/reference.html, /portal/reference.css, /portal/reference.mjs
 *   GET /src/portal/reference/*.mjs
 *   GET /api/portal/catalogs/:id/versions/:ver
 */
function createReferenceServer(models) {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const match = url.pathname.match(/^\/api\/portal\/catalogs\/([^/]+)\/versions\/([^/]+)$/);
    if (match) {
      const model = models.get(`${match[1]}@${match[2]}`);
      if (!model) {
        res.writeHead(404, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'version not found' }));
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(model));
      return;
    }

    let filePath = null;
    if (url.pathname.startsWith('/src/')) {
      filePath = path.resolve(ROOT, 'src', `.${url.pathname.slice('/src'.length)}`);
    } else if (url.pathname.startsWith('/portal/')) {
      filePath = path.resolve(ROOT, 'public', `.${url.pathname}`);
    }
    if (!filePath) {
      res.writeHead(404, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'Not Found' }));
      return;
    }
    try {
      const body = await readFile(filePath);
      res.writeHead(200, {
        'content-type': CONTENT_TYPES[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream',
        'content-length': body.length,
      });
      res.end(body);
    } catch {
      res.writeHead(404, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'Not Found' }));
    }
  });
}

describe('portal reference page (e2e)', () => {
  let server;
  let baseUrl;
  const models = new Map();

  before(async () => {
    server = createReferenceServer(models);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
  });

  it('serves the reference page and its assets', async () => {
    const page = await fetch(`${baseUrl}/portal/reference.html`);
    assert.equal(page.status, 200);
    const html = await page.text();
    assert.match(html, /id="reference-root"/);
    assert.match(html, /src="\/portal\/reference\.mjs"/);
    assert.match(html, /href="\/portal\/reference\.css"/);

    const css = await fetch(`${baseUrl}/portal/reference.css`);
    assert.equal(css.status, 200);
    assert.match(css.headers.get('content-type'), /text\/css/);

    const module = await fetch(`${baseUrl}/src/portal/reference/index.mjs`);
    assert.equal(module.status, 200);
    assert.match(module.headers.get('content-type'), /javascript/);
  });

  it('reads the catalog id and version from the page URL', () => {
    const root = new FakeRoot();
    const target = readReferenceTarget(
      fakeDocument(root),
      { search: '?catalog=abc&version=2.0.0' },
    );
    assert.deepEqual(target, { catalogId: 'abc', version: '2.0.0' });
  });

  it('renders the REST reference with an operation list', async () => {
    models.set('rest@1.0.0', restModel());
    const root = new FakeRoot();
    const html = await renderReferencePage(
      fakeDocument(root),
      { search: '?catalog=rest&version=1.0.0' },
      { fetchImpl: (url) => fetch(`${baseUrl}${url}`) },
    );
    assert.match(html, /data-style="rest"/);
    assert.match(html, /class="operation-card"/);
    assert.match(html, /class="operation-path">\/pets</);
    assert.equal(root.innerHTML, html, 'the rendered HTML is injected into #reference-root');
  });

  it('renders the SOAP reference with an envelope example', async () => {
    models.set('soap@1.0.0', soapModel());
    const root = new FakeRoot();
    const html = await renderReferencePage(
      fakeDocument(root),
      { search: '?catalog=soap&version=1.0.0' },
      { fetchImpl: (url) => fetch(`${baseUrl}${url}`) },
    );
    assert.match(html, /data-style="soap"/);
    assert.match(html, /<soap:Envelope/);
    assert.match(html, /class="soap-service-name">CalculatorService</);
    assert.equal(root.innerHTML, html);
  });

  it('renders the GraphQL reference with schema documentation', async () => {
    models.set('graphql@1.0.0', graphqlModel());
    const root = new FakeRoot();
    const html = await renderReferencePage(
      fakeDocument(root),
      { search: '?catalog=graphql&version=1.0.0' },
      { fetchImpl: (url) => fetch(`${baseUrl}${url}`) },
    );
    assert.match(html, /data-style="graphql"/);
    assert.match(html, /id="graphql-type-search"/);
    assert.match(html, /data-type-name="User"/);
    assert.equal(root.innerHTML, html);
  });

  it('renders the MCP reference with a tool list', async () => {
    models.set('mcp@1.0.0', mcpModel());
    const root = new FakeRoot();
    const html = await renderReferencePage(
      fakeDocument(root),
      { search: '?catalog=mcp&version=1.0.0' },
      { fetchImpl: (url) => fetch(`${baseUrl}${url}`) },
    );
    assert.match(html, /data-style="mcp"/);
    assert.match(html, /class="mcp-tool-card" data-tool-name="calculate"/);
    assert.match(html, /class="json-schema-form"/);
    assert.equal(root.innerHTML, html);
  });

  it('renders a message when no API is selected', async () => {
    const root = new FakeRoot();
    const html = await renderReferencePage(fakeDocument(root), { search: '' });
    assert.equal(html, '');
    assert.match(root.innerHTML, /No API selected/);
  });

  it('imports real specs of every style and renders them', async () => {
    const openapi = parseOpenAPI(await readFile(path.join(ROOT, 'tests/fixtures/petstore.openapi.json'), 'utf8'));
    const wsdl = parseWSDL(await readFile(path.join(ROOT, 'tests/fixtures/sample.wsdl'), 'utf8'));
    const graphql = parseGraphQLSDL(await readFile(path.join(ROOT, 'tests/fixtures/schema.graphql'), 'utf8'));
    const mcp = parseMCPManifest(JSON.parse(await readFile(path.join(ROOT, 'tests/fixtures/mcp-manifest.json'), 'utf8')));

    const cases = [
      ['openapi', openapi, /data-style="rest"/, /class="operation-card"/],
      ['wsdl', wsdl, /data-style="soap"/, /<soap:Envelope/],
      ['graphql', graphql, /data-style="graphql"/, /id="graphql-type-search"/],
      ['mcp', mcp, /data-style="mcp"/, /class="mcp-tool-card"/],
    ];

    for (const [id, model, stylePattern, contentPattern] of cases) {
      models.set(`${id}@1.0.0`, model);
      const root = new FakeRoot();
      const html = await renderReferencePage(
        fakeDocument(root),
        { search: `?catalog=${id}&version=1.0.0` },
        { fetchImpl: (url) => fetch(`${baseUrl}${url}`) },
      );
      assert.match(html, stylePattern, `${id} renders the right style`);
      assert.match(html, contentPattern, `${id} renders the expected content`);
    }
  });
});
