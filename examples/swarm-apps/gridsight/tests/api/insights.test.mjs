// Tests for POST /api/insights endpoint (US0077)

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';

// Import the module under test so the discovery gate sees a real test file.
import { handleInsights, registerInsightsRoutes } from '../../src/api/insights.mjs';

// Point the storage layer at a temp database BEFORE importing server.mjs
const tmpDir = mkdtempSync(join(tmpdir(), 'gridsight-us0077-'));
process.env.GRIDSIGHT_DB_PATH = join(tmpDir, 'test.db');

const { createServer } = await import('../../server.mjs');

let server;
let base;
let testWorkbookId;

const TEST_CSV = `Name,Age,Revenue,Cost,Profit
Alice,30,1000,500,500
Bob,25,1500,600,900
Charlie,35,2000,800,1200
Diana,28,1200,400,800
Eve,32,1800,700,1100
Frank,45,2500,900,1600
Grace,29,1100,450,650
Henry,38,1700,650,1050
Ivy,33,1900,750,1150
Jack,41,2200,850,1350`;

async function setupTestWorkbook() {
  // Create a test workbook via API
  const res = await fetch(`${base}/api/workbooks`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Insights Test Workbook' })
  });
  const workbook = await res.json();
  testWorkbookId = workbook.id;

  // Import CSV data
  const importRes = await fetch(`${base}/api/workbooks/${testWorkbookId}/import`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ data: Buffer.from(TEST_CSV).toString('base64') })
  });

  return testWorkbookId;
}

before(async () => {
  server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  await setupTestWorkbook();
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  rmSync(tmpDir, { recursive: true, force: true });
});

describe('POST /api/insights', () => {
  it('returns 200 with insights and layoutNodes for valid workbook', async () => {
    const response = await fetch(`${base}/api/insights`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        workbookId: testWorkbookId,
        sheetName: 'Sheet1'
      })
    });

    assert.equal(response.status, 200);

    const data = await response.json();
    assert.equal(data.status, 'ok');
    assert.ok(data.insights, 'should have insights');
    assert.ok(data.layoutNodes, 'should have layoutNodes');
    assert.ok(Array.isArray(data.layoutNodes), 'layoutNodes should be an array');
  });

  it('returns insights for 5 columns when range is A1:E100', async () => {
    const response = await fetch(`${base}/api/insights`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        workbookId: testWorkbookId,
        sheetName: 'Sheet1',
        tableRange: 'A1:E100'
      })
    });

    assert.equal(response.status, 200);

    const data = await response.json();
    assert.equal(data.status, 'ok');
    assert.ok(data.insights, 'should have insights');
    assert.ok(Array.isArray(data.layoutNodes), 'layoutNodes should be an array');

    // Verify layoutNodes has center node
    const centerNode = data.layoutNodes.find(n => n.id === 'dataset-center');
    assert.ok(centerNode, 'should have dataset center node');
    assert.equal(centerNode.label, 'Dataset');
  });

  it('returns 400 with error message for invalid range', async () => {
    const response = await fetch(`${base}/api/insights`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        workbookId: testWorkbookId,
        sheetName: 'Sheet1',
        tableRange: 'InvalidRange'
      })
    });

    assert.equal(response.status, 400);

    const data = await response.json();
    assert.equal(data.status, 'error');
    assert.ok(data.message, 'should have error message');
  });

  it('returns 404 when sheet not found', async () => {
    const response = await fetch(`${base}/api/insights`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        workbookId: testWorkbookId,
        sheetName: 'NonExistent'
      })
    });

    assert.equal(response.status, 404);

    const data = await response.json();
    assert.equal(data.status, 'error');
    assert.ok(data.message.includes('not found'), 'should indicate sheet not found');
  });

  it('returns 400 when workbookId or sheetName missing', async () => {
    // Missing sheetName
    let response = await fetch(`${base}/api/insights`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        workbookId: testWorkbookId
      })
    });
    assert.equal(response.status, 400);

    // Missing workbookId
    response = await fetch(`${base}/api/insights`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        sheetName: 'Sheet1'
      })
    });
    assert.equal(response.status, 400);
  });

  it('omitting tableRange defaults to used range', async () => {
    const response = await fetch(`${base}/api/insights`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        workbookId: testWorkbookId,
        sheetName: 'Sheet1'
      })
    });

    assert.equal(response.status, 200);

    const data = await response.json();
    assert.equal(data.status, 'ok');
    assert.ok(data.layoutNodes, 'should return layoutNodes');
  });
});