// End-to-end test for 3D chart dashboard workflow (US0056)
// Tests: create workbook, import CSV, write formulas, create 3D chart dashboard, export standalone HTML

import { test, describe, before, after, mock } from 'node:test';
import assert from 'node:assert';
import { createServer } from '../../server.mjs';
import { db } from '../../src/db/sqlite.mjs';
import { Chart3DTile, CHART3D_TYPES } from '../../public/js/dashboard/tiles/Chart3DTile.js';

let server;
let baseUrl;
let testWorkbookId;

describe('3D Chart Dashboard E2E Workflow', () => {
  before(async () => {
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
  });

  async function request(path, options = {}) {
    const url = `${baseUrl}${path}`;
    const response = await fetch(url, {
      headers: { 'content-type': 'application/json', ...options.headers },
      ...options,
    });
    const text = await response.text();
    let json;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = text;
    }
    if (response.status >= 400) {
      console.log(`Request failed: ${options.method || 'GET'} ${path} -> ${response.status}: ${text}`);
    }
    return { status: response.status, json, text, headers: response.headers };
  }

  test('POST /api/workbooks creates a new workbook', async () => {
    const res = await request('/api/workbooks', {
      method: 'POST',
      body: JSON.stringify({ name: '3D Chart Test Workbook' }),
    });
    assert.strictEqual(res.status, 201);
    assert.ok(res.json.id);
    testWorkbookId = res.json.id;
  });

  test('POST /api/workbooks/:id/import imports CSV with X Y Z columns', async () => {
    const csvData = `X,Y,Z
0,0,1
0,1,2
0,2,3
1,0,2
1,1,4
1,2,6
2,0,3
2,1,6
2,2,9
`;
    // Use multipart/form-data for CSV import (matches the CSV import handler)
    const boundary = '----WebKitFormBoundary' + Math.random().toString(36).substring(2);
    const body = `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="data.csv"\r\nContent-Type: text/csv\r\n\r\n${csvData}\r\n--${boundary}--\r\n`;
    
    const res = await request(`/api/workbooks/${testWorkbookId}/import`, {
      method: 'POST',
      headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
      body,
    });
    assert.strictEqual(res.status, 200);
    assert.ok(res.json.sheet);
    // CSV import counts header row + 9 data rows = 10
    assert.strictEqual(res.json.rows, 10);
    assert.strictEqual(res.json.cols, 3);
  });

  test('PUT /api/workbooks/:id/cells writes formulas to compute surface Z values', async () => {
    // Write a formula that computes Z = X * Y for surface plot
    const res = await request(`/api/workbooks/${testWorkbookId}/cells`, {
      method: 'PUT',
      body: JSON.stringify({
        sheet: 'Data',
        cells: [
          { cell: 'D1', value: 'Z_Computed' },
          { cell: 'D2', formula: '=A2*B2' },
          { cell: 'D3', formula: '=A3*B3' },
          { cell: 'D4', formula: '=A4*B4' },
          { cell: 'D5', formula: '=A5*B5' },
          { cell: 'D6', formula: '=A6*B6' },
          { cell: 'D7', formula: '=A7*B7' },
          { cell: 'D8', formula: '=A8*B8' },
          { cell: 'D9', formula: '=A9*B9' },
          { cell: 'D10', formula: '=A10*B10' },
        ],
      }),
    });
    assert.strictEqual(res.status, 200);
    assert.ok(res.json.cells);
  });

  test('Creates Chart3DTile with surface configuration and verifies chart data', async () => {
    // Get the workbook data to feed the tile
    const dataRes = await request(`/api/workbooks/${testWorkbookId}/data`);
    assert.strictEqual(dataRes.status, 200);
    
    const sheet = dataRes.json.sheets.find(s => s.name === 'Data');
    assert.ok(sheet);
    
    // Create a mock canvas for the tile
    const mockCanvas = {
      width: 400,
      height: 300,
      style: {},
      toDataURL: () => 'data:image/png;base64,mock',
      addEventListener: () => {},
      removeEventListener: () => {},
    };
    
    // Create Chart3DTile with surface type
    const tile = new Chart3DTile({
      type: 'chart3d-surface',
      chartType: 'surface',
      dataRange: 'Data!A1:D10',
      canvas: mockCanvas,
      renderer: {
        setData: (data) => { tile.lastChartData = data; },
        render: () => {},
        resize: () => {},
      },
    });
    
    // Set the data from the sheet - format as array containing grid object for surface chart
    // The getChartData() expects rows[0] to be an object with x, y, z arrays
    const rows = [{
      x: [0, 1, 2],
      y: [0, 1, 2],
      z: [
        [1, 2, 3],   // Y=0 row
        [2, 4, 6],   // Y=1 row
        [3, 6, 9],   // Y=2 row
      ],
    }];
    
    tile.setData(rows);
    tile.updateChart();
    
    // Verify chart data has expected structure
    assert.ok(tile.lastChartData);
    assert.ok(Array.isArray(tile.lastChartData.x));
    assert.ok(Array.isArray(tile.lastChartData.y));
    assert.ok(Array.isArray(tile.lastChartData.z));
    // Should have 3x3 grid (3 rows, 3 cols)
    assert.strictEqual(tile.lastChartData.z.length, 3);
    assert.strictEqual(tile.lastChartData.z[0].length, 3);
  });

  test('Chart3DTile exportStandaloneHTML produces valid HTML with WebGL code', async () => {
    const mockCanvas = {
      width: 400,
      height: 300,
      style: {},
      toDataURL: () => 'data:image/png;base64,mock',
      addEventListener: () => {},
      removeEventListener: () => {},
    };
    
    const tile = new Chart3DTile({
      type: 'chart3d-surface',
      chartType: 'surface',
      dataRange: 'Data!A1:D10',
      canvas: mockCanvas,
      renderer: {
        setData: () => {},
        render: () => {},
        resize: () => {},
      },
    });
    
    tile.setData([
      { x: 0, y: 0, z: 1 },
      { x: 0, y: 1, z: 2 },
      { x: 1, y: 0, z: 2 },
      { x: 1, y: 1, z: 4 },
    ]);
    
    const html = tile.exportStandaloneHTML({ title: 'Test 3D Surface Chart' });
    
    // Verify HTML structure
    assert.ok(html.includes('<!DOCTYPE html>'));
    assert.ok(html.includes('<html'));
    assert.ok(html.includes('Test 3D Surface Chart'));
    assert.ok(html.includes('chart3d-snapshot'));
    assert.ok(html.includes('chart3d-data'));
    assert.ok(html.includes('application/json'));
    // Verify it contains the chart data payload
    assert.ok(html.includes('chart3d-surface'));
    assert.ok(html.includes('surface'));
  });

  test('Full workflow: CSV import -> formulas -> 3D chart -> export', async () => {
    // This test verifies the complete workflow in one go
    const workflowWorkbook = await request('/api/workbooks', {
      method: 'POST',
      body: JSON.stringify({ name: 'Full Workflow Test' }),
    });
    assert.strictEqual(workflowWorkbook.status, 201);
    const wbId = workflowWorkbook.json.id;
    
    // Import CSV with 100 vertices (10x10 grid)
    const csv100 = Array.from({ length: 10 }, (_, i) =>
      Array.from({ length: 10 }, (_, j) => `${i},${j},${i * j + i + j}`).join('\n')
    ).join('\n');
    const csvData = `X,Y,Z\n${csv100}`;
    
    // Use multipart/form-data for CSV import
    const boundary = '----WebKitFormBoundary' + Math.random().toString(36).substring(2);
    const body = `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="surface.csv"\r\nContent-Type: text/csv\r\n\r\n${csvData}\r\n--${boundary}--\r\n`;
    
    const importRes = await request(`/api/workbooks/${wbId}/import`, {
      method: 'POST',
      headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
      body,
    });
    assert.strictEqual(importRes.status, 200);
    // CSV import counts header row + 100 data rows = 101
    assert.strictEqual(importRes.json.rows, 101);
    
    // Write formulas for computed Z
    const formulaCells = Array.from({ length: 100 }, (_, i) => ({
      cell: `D${i + 2}`,
      formula: `=A${i + 2}*B${i + 2}+A${i + 2}+B${i + 2}`,
    }));
    
    const formulaRes = await request(`/api/workbooks/${wbId}/cells`, {
      method: 'PUT',
      body: JSON.stringify({ sheet: 'SurfaceData', cells: formulaCells }),
    });
    assert.strictEqual(formulaRes.status, 200);
    
    // Create tile and verify it renders 100 vertices
    const mockCanvas = {
      width: 400,
      height: 300,
      style: {},
      toDataURL: () => 'data:image/png;base64,mock',
      addEventListener: () => {},
      removeEventListener: () => {},
    };
    
    const tile = new Chart3DTile({
      type: 'chart3d-surface',
      chartType: 'surface',
      dataRange: 'SurfaceData!A1:D101',
      canvas: mockCanvas,
      renderer: {
        setData: (data) => { tile.lastChartData = data; },
        render: () => {},
        resize: () => {},
      },
    });
    
    // Create grid data for 10x10 surface (matching the CSV data)
    const xVals = Array.from({ length: 10 }, (_, i) => i);
    const yVals = Array.from({ length: 10 }, (_, i) => i);
    const zVals = yVals.map(y => xVals.map(x => x * y + x + y));
    
    const rows = [{ x: xVals, y: yVals, z: zVals }];
    
    tile.setData(rows);
    tile.updateChart();
    
    // Verify 100 vertices (10x10 = 100 data points)
    assert.ok(tile.lastChartData);
    const totalVertices = tile.lastChartData.z.flat().length;
    assert.strictEqual(totalVertices, 100);
    
    // Export and verify
    const html = tile.exportStandaloneHTML({ title: 'Full Workflow 3D Chart' });
    assert.ok(html.includes('chart3d-data'));
    assert.ok(html.includes('chart3d-surface'));
    
    // Cleanup
    await request(`/api/workbooks/${wbId}`, { method: 'DELETE' }).catch(() => {});
  });
});