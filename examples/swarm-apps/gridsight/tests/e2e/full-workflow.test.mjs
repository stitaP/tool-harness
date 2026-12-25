// End-to-end test for full workflow (US0105)
// Tests: workbook creation, CSV import (first two steps of the full scenario)
// Remaining steps: formulas, pivot, k-means, forecast, 3D chart dashboard, fractal insight map

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from '../../server.mjs';
import { openDatabase } from '../../src/db/sqlite.mjs';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

let server;
let baseUrl;
let testDb;
let testWorkbookId;

// Helper function for API requests using fetch
async function apiRequest(method, path, body = null, headers = {}) {
  const url = new URL(path, baseUrl);
  const options = {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...headers,
    },
  };

  if (body && !(body instanceof Buffer)) {
    options.body = typeof body === 'string' ? body : JSON.stringify(body);
  } else if (body) {
    options.body = body;
  }

  const response = await fetch(url, options);
  const text = await response.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { status: response.status, body: json, headers: response.headers };
}

// Helper function for multipart file upload
async function uploadFile(workbookId, filePath, fieldName = 'file') {
  const fileContent = readFileSync(filePath, 'utf8');
  const fileName = filePath.split('/').pop();
  
  const boundary = '----WebKitFormBoundary' + Math.random().toString(36).substring(2);
  const body = `--${boundary}\r\n` +
    `Content-Disposition: form-data; name="${fieldName}"; filename="${fileName}"\r\n` +
    `Content-Type: text/csv\r\n\r\n` +
    `${fileContent}\r\n` +
    `--${boundary}--\r\n`;

  const url = new URL(`/api/workbooks/${workbookId}/import`, baseUrl);
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': `multipart/form-data; boundary=${boundary}`,
    },
    body,
  });
  
  const text = await response.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { status: response.status, body: json, headers: response.headers };
}

describe('Full Workflow E2E Test', () => {
  before(async () => {
    // Create in-memory test database
    testDb = openDatabase(':memory:');
    
    // Start server on random port
    server = await createServer();
    await new Promise((resolve) => server.listen(0, resolve));
    const addr = server.address();
    baseUrl = `http://localhost:${addr.port}`;
    console.log(`Test server started at ${baseUrl}`);
  });

  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    if (testDb) testDb.close();
  });

  describe('Step 1: Create Workbook', () => {
    test('POST /api/workbooks creates a new workbook with 201 response', async () => {
      const res = await apiRequest('POST', '/api/workbooks', { name: 'E2E Test Workbook' });
      
      assert.strictEqual(res.status, 201, 'Expected 201 Created status');
      assert.ok(res.body.id, 'Response should contain workbook id');
      assert.strictEqual(res.body.name, 'E2E Test Workbook', 'Workbook name should match');
      assert.ok(res.body.created_at, 'Response should contain created_at timestamp');
      assert.ok(res.body.updated_at, 'Response should contain updated_at timestamp');
      
      testWorkbookId = res.body.id;
    });
  });

  describe('Step 2: Import CSV', () => {
    test('POST /api/workbooks/:id/import with sample.csv returns 200 and row count', async () => {
      const csvPath = join(import.meta.dirname, 'fixtures', 'sample.csv');
      const res = await uploadFile(testWorkbookId, csvPath);
      
      assert.strictEqual(res.status, 200, 'Expected 200 OK status');
      assert.ok(res.body.sheet, 'Response should contain sheet');
      assert.strictEqual(res.body.rows, 11, 'Should have 11 rows (header + 10 data rows)');
    });
  });
});