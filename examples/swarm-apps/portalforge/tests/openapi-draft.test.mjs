// US0324: Tests for OpenAPI 3.1 draft builder
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildOpenApiDraft } from '../src/ai/openapi-draft.mjs';
import { DatabaseSync } from 'node:sqlite';
import { initApiTables, createCatalog, listVersions } from '../src/portal/api-storage.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TEST_DB_PATH = path.join(tmpdir(), `portalforge-openapi-draft-test-${Date.now()}.sqlite`);

describe('buildOpenApiDraft', () => {
  let testDb;
  
  before(() => {
    // Create test database with proper schema
    testDb = new DatabaseSync(TEST_DB_PATH, {
      enableForeignKeyConstraints: true,
    });
    initApiTables(testDb);
  });
  
  after(async () => {
    if (testDb) {
      testDb.close();
    }
    await rm(TEST_DB_PATH, { force: true });
  });
  
  it('should output valid OpenAPI 3.1 JSON', async () => {
    const networkCalls = [
      {
        method: 'GET',
        url: 'https://api.example.com/users',
        requestHeaders: {},
        requestBody: '',
        status: 200,
        responseHeaders: { 'content-type': 'application/json' },
        responseBody: '[{"id": 1, "name": "Alice"}, {"id": 2, "name": "Bob"}]',
      },
    ];
    
    const result = await buildOpenApiDraft({
      networkCalls,
      agent: { name: 'Test Agent' },
      db: testDb,
    });
    
    // Validate OpenAPI 3.1 structure
    assert.equal(result.openapi, '3.1.0');
    assert.ok(result.info);
    assert.equal(result.info.title, 'Test Agent API');
    assert.ok(result.paths);
  });
  
  it('should normalize paths with dynamic segments', async () => {
    const networkCalls = [
      {
        method: 'GET',
        url: 'https://api.example.com/users',
        requestHeaders: {},
        requestBody: '',
        status: 200,
        responseHeaders: { 'content-type': 'application/json' },
        responseBody: '[]',
      },
      {
        method: 'GET',
        url: 'https://api.example.com/users/123',
        requestHeaders: {},
        requestBody: '',
        status: 200,
        responseHeaders: { 'content-type': 'application/json' },
        responseBody: '{"id": 123, "name": "Test"}',
      },
      {
        method: 'POST',
        url: 'https://api.example.com/users',
        requestHeaders: { 'content-type': 'application/json' },
        requestBody: '{"name": "New User"}',
        status: 201,
        responseHeaders: { 'content-type': 'application/json' },
        responseBody: '{"id": 4, "name": "New User"}',
      },
    ];
    
    const result = await buildOpenApiDraft({
      networkCalls,
      agent: { name: 'Test Agent' },
      db: testDb,
    });
    
    // Check paths are normalized
    assert.ok(result.paths['/users']);
    assert.ok(result.paths['/users/{id}']);
  });
  
  it('should merge provided OpenAPI spec', async () => {
    const providedSpec = JSON.stringify({
      openapi: '3.1.0',
      info: { title: 'Existing API', version: '1.0.0' },
      paths: {
        '/existing': {
          get: {
            summary: 'Existing endpoint',
            responses: { 200: { description: 'OK' } },
          },
        },
      },
    });
    
    const networkCalls = [
      {
        method: 'GET',
        url: 'https://api.example.com/new',
        requestHeaders: {},
        requestBody: '',
        status: 200,
        responseHeaders: { 'content-type': 'application/json' },
        responseBody: '{"message": "hello"}',
      },
    ];
    
    const result = await buildOpenApiDraft({
      networkCalls,
      providedSpec,
      agent: { name: 'Test Agent' },
      db: testDb,
    });
    
    // Provided paths preserved
    assert.ok(result.paths['/existing']);
    assert.equal(result.paths['/existing'].get.summary, 'Existing endpoint');
    
    // Inferred paths added
    assert.ok(result.paths['/new']);
  });
  
  it('should create new version when importing', async () => {
    const catalog = createCatalog('Test API Version', 'rest', testDb);
    const catalogId = catalog.id;
    
    const networkCalls = [
      {
        method: 'GET',
        url: 'https://api.example.com/test',
        requestHeaders: {},
        requestBody: '',
        status: 200,
        responseHeaders: { 'content-type': 'application/json' },
        responseBody: '{"data": "test"}',
      },
    ];
    
    await buildOpenApiDraft({
      networkCalls,
      agent: { name: 'Test Agent' },
      catalogId,
      db: testDb,
    });
    
    const versions = listVersions(catalogId, testDb);
    assert.equal(versions.length, 1);
    assert.equal(versions[0].version, '1.0.0');
  });
  
  it('should create version 2 when version 1 exists', async () => {
    const catalog = createCatalog('Test API Version 2', 'rest', testDb);
    const catalogId = catalog.id;
    
    // First import - creates version 1.0.0
    const networkCalls1 = [
      {
        method: 'GET',
        url: 'https://api.example.com/users',
        requestHeaders: {},
        requestBody: '',
        status: 200,
        responseHeaders: { 'content-type': 'application/json' },
        responseBody: '[]',
      },
    ];
    
    await buildOpenApiDraft({
      networkCalls: networkCalls1,
      agent: { name: 'Test Agent' },
      catalogId,
      db: testDb,
    });
    
    // Second import - should create version 1.0.1 or 2.0.0
    const networkCalls2 = [
      {
        method: 'GET',
        url: 'https://api.example.com/users',
        requestHeaders: {},
        requestBody: '',
        status: 200,
        responseHeaders: { 'content-type': 'application/json' },
        responseBody: '[{"id": 1, "name": "Alice"}]',
      },
      {
        method: 'POST',
        url: 'https://api.example.com/users',
        requestHeaders: { 'content-type': 'application/json' },
        requestBody: '{"name": "New User"}',
        status: 201,
        responseHeaders: { 'content-type': 'application/json' },
        responseBody: '{"id": 2, "name": "New User"}',
      },
    ];
    
    await buildOpenApiDraft({
      networkCalls: networkCalls2,
      agent: { name: 'Test Agent' },
      catalogId,
      db: testDb,
    });
    
    const versions = listVersions(catalogId, testDb);
    assert.equal(versions.length, 2);
    // Should have version 1.0.0 and a new version
    assert.equal(versions[0].version, '1.0.0');
    assert.ok(versions[1].version !== '1.0.0');
  });
  
  it('should handle invalid JSON in response body gracefully', async () => {
    const networkCalls = [
      {
        method: 'GET',
        url: 'https://api.example.com/invalid',
        requestHeaders: {},
        requestBody: '',
        status: 500,
        responseHeaders: { 'content-type': 'text/plain' },
        responseBody: 'Internal Server Error',
      },
    ];
    
    const result = await buildOpenApiDraft({
      networkCalls,
      agent: { name: 'Test Agent' },
      db: testDb,
    });
    
    // Should still produce valid OpenAPI
    assert.equal(result.openapi, '3.1.0');
    assert.ok(result.paths['/invalid']);
  });
  
  it('should detect Bearer auth from Authorization header', async () => {
    const networkCalls = [
      {
        method: 'GET',
        url: 'https://api.example.com/protected',
        requestHeaders: { authorization: 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9' },
        requestBody: '',
        status: 200,
        responseHeaders: { 'content-type': 'application/json' },
        responseBody: '{"data": "protected"}',
      },
    ];
    
    const result = await buildOpenApiDraft({
      networkCalls,
      agent: { name: 'Test Agent' },
      db: testDb,
    });
    
    assert.ok(result.components?.securitySchemes?.bearerAuth);
    assert.equal(result.components.securitySchemes.bearerAuth.type, 'http');
    assert.equal(result.components.securitySchemes.bearerAuth.scheme, 'bearer');
  });
  
  it('should infer request/response schemas from samples', async () => {
    const networkCalls = [
      {
        method: 'POST',
        url: 'https://api.example.com/users',
        requestHeaders: { 'content-type': 'application/json' },
        requestBody: '{"name": "Alice", "email": "alice@example.com"}',
        status: 201,
        responseHeaders: { 'content-type': 'application/json' },
        responseBody: '{"id": 1, "name": "Alice", "email": "alice@example.com"}',
      },
      {
        method: 'POST',
        url: 'https://api.example.com/users',
        requestHeaders: { 'content-type': 'application/json' },
        requestBody: '{"name": "Bob", "email": "bob@example.com"}',
        status: 201,
        responseHeaders: { 'content-type': 'application/json' },
        responseBody: '{"id": 2, "name": "Bob", "email": "bob@example.com"}',
      },
    ];
    
    const result = await buildOpenApiDraft({
      networkCalls,
      agent: { name: 'Test Agent' },
      db: testDb,
    });
    
    const operation = result.paths['/users'].post;
    assert.ok(operation.requestBody);
    assert.ok(operation.requestBody.content['application/json'].schema);
    assert.ok(operation.responses[201]);
  });
});