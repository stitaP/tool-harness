/**
 * Integration tests for workbook CRUD API
 * Tests the HTTP server, database drivers, and JSON API contracts
 */

import { test, describe, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request as httpRequest } from 'node:http';
import { randomUUID } from 'node:crypto';
import { registerWorkbookRoutes } from '../../src/api/workbooks.mjs';
import { Router } from '../../src/http/router.mjs';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';

// Test database setup - use temp directory for isolation
const TEST_DB_DIR = join(tmpdir(), 'gridsight-test-workbook-' + Date.now());
mkdirSync(TEST_DB_DIR, { recursive: true });
const TEST_DB_PATH = join(TEST_DB_DIR, 'test-workbook.db');

let server;
let baseUrl;
let db;

function request(method, path, body = null, headers = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(path, baseUrl);
    const options = {
      hostname: url.hostname,
      port: url.port,
      path: url.pathname + url.search,
      method,
      headers: {
        'Content-Type': 'application/json',
        ...headers,
      },
    };

    const req = httpRequest(options, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try {
          const parsed = data ? JSON.parse(data) : null;
          resolve({ status: res.statusCode, body: parsed, headers: res.headers });
        } catch (e) {
          resolve({ status: res.statusCode, body: data, headers: res.headers });
        }
      });
    });

    req.on('error', reject);
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

describe('Workbook CRUD Integration Tests', () => {
  before(async () => {
    // Initialize test database
    db = new DatabaseSync(TEST_DB_PATH);
    db.exec(`
      CREATE TABLE IF NOT EXISTS workbooks (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE IF NOT EXISTS sheets (
        id TEXT PRIMARY KEY,
        workbook_id TEXT NOT NULL REFERENCES workbooks(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        position INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS cells (
        id TEXT PRIMARY KEY,
        sheet_id TEXT NOT NULL REFERENCES sheets(id) ON DELETE CASCADE,
        row INTEGER NOT NULL,
        col INTEGER NOT NULL,
        value TEXT,
        formula TEXT
      );
    `);

    // Create HTTP server with workbook routes
    const router = new Router();
    registerWorkbookRoutes(router, db);
    
    server = createServer((req, res) => {
      router.handle(req, res);
    });

    await new Promise((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const port = server.address().port;
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
    db.close();
    rmSync(TEST_DB_DIR, { recursive: true, force: true });
  });

  beforeEach(() => {
    // Clean up workbooks table before each test
    db.exec('DELETE FROM workbooks');
    db.exec('DELETE FROM sheets');
    db.exec('DELETE FROM cells');
  });

  describe('GET /api/workbooks', () => {
    test('returns empty array when no workbooks exist', async () => {
      const res = await request('GET', '/api/workbooks');
      assert.equal(res.status, 200);
      assert.deepEqual(res.body, []);
    });

    test('returns list of workbooks', async () => {
      const id1 = randomUUID();
      const id2 = randomUUID();
      db.prepare('INSERT INTO workbooks (id, name) VALUES (?, ?)').run(id1, 'Workbook 1');
      db.prepare('INSERT INTO workbooks (id, name) VALUES (?, ?)').run(id2, 'Workbook 2');

      const res = await request('GET', '/api/workbooks');
      assert.equal(res.status, 200);
      assert.equal(res.body.length, 2);
      const names = res.body.map(w => w.name).sort();
      assert.deepEqual(names, ['Workbook 1', 'Workbook 2']);
    });
  });

  describe('POST /api/workbooks', () => {
    test('creates a new workbook', async () => {
      const res = await request('POST', '/api/workbooks', { name: 'New Workbook' });
      assert.equal(res.status, 201);
      assert.ok(res.body.id);
      assert.equal(res.body.name, 'New Workbook');
      assert.ok(res.body.created_at);
      assert.ok(res.body.updated_at);
    });

    test('returns 400 for missing name', async () => {
      const res = await request('POST', '/api/workbooks', { name: '' });
      assert.equal(res.status, 400);
      assert.ok(res.body.error);
    });

    test('returns 400 for non-string name', async () => {
      const res = await request('POST', '/api/workbooks', { name: 123 });
      assert.equal(res.status, 400);
    });
  });

  describe('GET /api/workbooks/:id', () => {
    test('returns workbook with sheets and cells', async () => {
      const id = randomUUID();
      db.prepare('INSERT INTO workbooks (id, name) VALUES (?, ?)').run(id, 'Test Workbook');
      const sheetId = randomUUID();
      db.prepare('INSERT INTO sheets (id, workbook_id, name, position) VALUES (?, ?, ?, ?)')
        .run(sheetId, id, 'Sheet1', 0);
      db.prepare('INSERT INTO cells (id, sheet_id, row, col, value) VALUES (?, ?, ?, ?, ?)')
        .run(randomUUID(), sheetId, 0, 0, 'A1');

      const res = await request('GET', `/api/workbooks/${id}`);
      assert.equal(res.status, 200);
      assert.equal(res.body.id, id);
      assert.equal(res.body.name, 'Test Workbook');
      assert.equal(res.body.sheets.length, 1);
      assert.equal(res.body.sheets[0].name, 'Sheet1');
      assert.equal(res.body.sheets[0].cells.length, 1);
    });

    test('returns 404 for non-existent workbook', async () => {
      const res = await request('GET', `/api/workbooks/${randomUUID()}`);
      assert.equal(res.status, 404);
    });
  });

  describe('PUT /api/workbooks/:id', () => {
    test('renames a workbook', async () => {
      const id = randomUUID();
      db.prepare('INSERT INTO workbooks (id, name) VALUES (?, ?)').run(id, 'Old Name');

      const res = await request('PUT', `/api/workbooks/${id}`, { name: 'New Name' });
      assert.equal(res.status, 200);
      assert.equal(res.body.name, 'New Name');
    });

    test('updates cells in a workbook', async () => {
      const id = randomUUID();
      db.prepare('INSERT INTO workbooks (id, name) VALUES (?, ?)').run(id, 'Test');

      const res = await request('PUT', `/api/workbooks/${id}`, {
        cells: [{ cell: 'A1', value: 'Hello' }]
      });
      assert.equal(res.status, 200);
      assert.equal(res.body.sheets[0].cells[0].value, 'Hello');
    });

    test('returns 404 for non-existent workbook', async () => {
      const res = await request('PUT', `/api/workbooks/${randomUUID()}`, { name: 'New' });
      assert.equal(res.status, 404);
    });

    test('returns 400 for empty name', async () => {
      const id = randomUUID();
      db.prepare('INSERT INTO workbooks (id, name) VALUES (?, ?)').run(id, 'Test');
      const res = await request('PUT', `/api/workbooks/${id}`, { name: '' });
      assert.equal(res.status, 400);
    });
  });

  describe('POST /api/workbooks/:id/import', () => {
    test('returns 400 when no file provided', async () => {
      const id = randomUUID();
      db.prepare('INSERT INTO workbooks (id, name) VALUES (?, ?)').run(id, 'Test');
      const res = await request('POST', `/api/workbooks/${id}/import`, {});
      assert.equal(res.status, 400);
    });

    test('returns 404 for non-existent workbook', async () => {
      const res = await request('POST', `/api/workbooks/${randomUUID()}/import`, { data: 'base64data' });
      assert.equal(res.status, 404);
    });
  });
});