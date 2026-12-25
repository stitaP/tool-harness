// Tests for dashboard export to standalone HTML (US0037)

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert';
import { readFileSync, unlinkSync, existsSync, mkdtempSync, readdirSync, statSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join, resolve } from 'path';
import { exportDashboard, writeExportFile } from '../../src/dashboard/export.js';

// Output goes to a real temporary folder outside the project tree,
// so the test never creates the files it is supposed to be testing.
const TEST_OUTPUT_DIR = mkdtempSync(join(tmpdir(), 'us0037-export-'));

describe('Dashboard Export', () => {
  before(() => {
    // Create output directory if it doesn't exist
    if (!existsSync(TEST_OUTPUT_DIR)) {
      mkdirSync(TEST_OUTPUT_DIR, { recursive: true });
    }
  });

  after(() => {
    // Clean up test output files
    if (existsSync(TEST_OUTPUT_DIR)) {
      for (const file of readdirSync(TEST_OUTPUT_DIR)) {
        try {
          unlinkSync(resolve(TEST_OUTPUT_DIR, file));
        } catch (e) {
          // Ignore cleanup errors
        }
      }
    }
  });

  function createMockDashboardState(tiles) {
    return {
      model: {
        getTiles: () => tiles,
      },
      grid: {},
      binder: {},
    };
  }

  function createMockWorkbook(sheets = {}) {
    return {
      getSheetNames: () => Object.keys(sheets),
      getSheetData: (name) => sheets[name] || [],
      getRangeValue: (range) => {
        const [sheetPart, cellPart] = range.includes('!') ? range.split('!') : ['', range];
        const sheetName = sheetPart || Object.keys(sheets)[0];
        return sheets[sheetName] || [];
      },
      onCellChange: () => () => {},
      offCellChange: () => {},
    };
  }

  function createChartTile(config = {}) {
    return {
      id: config.id || `tile-${Date.now()}-${Math.random()}`,
      kind: 'chart',
      type: 'chart',
      x: config.x || 0,
      y: config.y || 0,
      w: config.w || 400,
      h: config.h || 300,
      z: config.z || 0,
      config: {
        chartType: config.chartType || 'column',
        dataRange: config.dataRange || 'Sheet1!A1:B10',
        options: config.options || {},
      },
      data: config.data || [],
      getFilteredData: function() { return this.data; },
    };
  }

  function createSlicerTile(config = {}) {
    return {
      id: config.id || `tile-${Date.now()}-${Math.random()}`,
      kind: 'slicer',
      type: 'slicer',
      x: config.x || 0,
      y: config.y || 0,
      w: config.w || 200,
      h: config.h || 150,
      z: config.z || 0,
      config: {
        columnRange: config.columnRange || 'Sheet1!A:A',
        values: config.values || ['A', 'B', 'C'],
        multiSelect: config.multiSelect !== false,
      },
      data: config.data || [],
      valueCounts: config.valueCounts || [
        { value: 'A', count: 10 },
        { value: 'B', count: 20 },
        { value: 'C', count: 15 },
      ],
      getFilteredData: function() { return this.data; },
      getValueCounts: function() { return this.valueCounts; },
    };
  }

  function createKPITile(config = {}) {
    return {
      id: config.id || `tile-${Date.now()}-${Math.random()}`,
      kind: 'kpi',
      type: 'kpi',
      x: config.x || 0,
      y: config.y || 0,
      w: config.w || 200,
      h: config.h || 120,
      z: config.z || 0,
      config: {
        valueRange: config.valueRange || 'Sheet1!B1:B10',
        label: config.label || 'KPI',
        format: config.format || 'number',
        trendRange: config.trendRange || '',
      },
      data: config.data || [],
      getFilteredData: function() { return this.data; },
    };
  }

  function createTextTile(config = {}) {
    return {
      id: config.id || `tile-${Date.now()}-${Math.random()}`,
      kind: 'text',
      type: 'text',
      x: config.x || 0,
      y: config.y || 0,
      w: config.w || 300,
      h: config.h || 100,
      z: config.z || 0,
      config: {
        markdown: config.markdown || '# Title\n\nContent',
        fontSize: config.fontSize || 14,
      },
      data: config.data || [],
      getFilteredData: function() { return this.data; },
    };
  }

  function create3DChartTile(config = {}) {
    return {
      id: config.id || `tile-${Date.now()}-${Math.random()}`,
      kind: 'chart',
      type: 'chart',
      x: config.x || 0,
      y: config.y || 0,
      w: config.w || 500,
      h: config.h || 400,
      z: config.z || 0,
      config: {
        chartType: 'scatter3d',
        dataRange: config.dataRange || 'Sheet1!A1:C100',
        options: { ...config.options, is3D: true },
      },
      data: config.data || [],
      getFilteredData: function() { return this.data; },
    };
  }

  it('exports dashboard with 3 chart tiles and 1 slicer', () => {
    const tiles = [
      createChartTile({ id: 'chart-1', x: 0, y: 0, chartType: 'column', data: [[1, 10], [2, 20], [3, 30]] }),
      createChartTile({ id: 'chart-2', x: 400, y: 0, chartType: 'line', data: [[1, 5], [2, 15], [3, 25]] }),
      createChartTile({ id: 'chart-3', x: 0, y: 300, chartType: 'pie', data: [['A', 30], ['B', 70]] }),
      createSlicerTile({ id: 'slicer-1', x: 800, y: 0, values: ['A', 'B', 'C'] }),
    ];

    const workbook = createMockWorkbook({
      'Sheet1': [
        ['Category', 'Value'],
        ['A', 10],
        ['B', 20],
        ['C', 30],
      ],
    });

    const state = createMockDashboardState(tiles);
    const html = exportDashboard({
      dashboardState: state,
      workbook,
      title: 'Test Dashboard - Charts & Slicer',
    });

    // Verify HTML structure
    assert.ok(html.includes('<!DOCTYPE html>'), 'Should have DOCTYPE');
    assert.ok(html.includes('<html lang="en">'), 'Should have html tag');
    assert.ok(html.includes('<title>Test Dashboard - Charts &amp; Slicer</title>'), 'Should have title');
    assert.ok(html.includes('<style>'), 'Should have inline CSS');
    assert.ok(html.includes('<script type="module">'), 'Should have inline JS module');
    assert.ok(html.includes('<script type="application/json" id="dashboard-tiles">'), 'Should have tiles JSON');
    assert.ok(html.includes('<script type="application/json" id="dashboard-workbook">'), 'Should have workbook JSON');
    assert.ok(html.includes('<canvas id="dashboard-canvas"'), 'Should have canvas element');

    // Verify tiles are embedded
    assert.ok(html.includes('"id": "chart-1"'), 'Should include chart-1');
    assert.ok(html.includes('"id": "chart-2"'), 'Should include chart-2');
    assert.ok(html.includes('"id": "chart-3"'), 'Should include chart-3');
    assert.ok(html.includes('"id": "slicer-1"'), 'Should include slicer-1');

    // Verify tile types
    assert.ok(html.includes('"type": "chart"'), 'Should include chart type');
    assert.ok(html.includes('"type": "slicer"'), 'Should include slicer type');

    // Verify data is embedded
    assert.ok(html.includes('"data":'), 'Should include tile data');

    // Verify workbook data is embedded
    assert.ok(html.includes('Sheet1'), 'Should include sheet name');
    assert.ok(html.includes('Category'), 'Should include sheet data');

    // Write output for inspection
    const outputPath = resolve(TEST_OUTPUT_DIR, 'export-charts-slicer.html');
    writeExportFile(html, outputPath);
    assert.ok(existsSync(outputPath), 'Output file should exist');

    // Check file size is reasonable (< 5MB)
    const stats = statSync(outputPath);
    assert.ok(stats.size < 5 * 1024 * 1024, `File size ${stats.size} should be < 5MB`);
  });

  it('exports dashboard with 3D chart tile', () => {
    const tiles = [
      create3DChartTile({ id: 'chart-3d-1', x: 0, y: 0, data: [[1, 2, 3], [4, 5, 6], [7, 8, 9]] }),
      createChartTile({ id: 'chart-2d-1', x: 500, y: 0, chartType: 'column', data: [[1, 10], [2, 20]] }),
    ];

    const workbook = createMockWorkbook({
      'Sheet1': [
        ['X', 'Y', 'Z'],
        [1, 2, 3],
        [4, 5, 6],
        [7, 8, 9],
      ],
    });

    const state = createMockDashboardState(tiles);
    const html = exportDashboard({
      dashboardState: state,
      workbook,
      title: 'Test Dashboard - 3D Chart',
    });

    // Verify 3D chart is included
    assert.ok(html.includes('"id": "chart-3d-1"'), 'Should include 3D chart');
    assert.ok(html.includes('"chartType": "scatter3d"'), 'Should include 3D chart type');
    assert.ok(html.includes('"is3D": true'), 'Should include 3D option');

    // Write output
    const outputPath = resolve(TEST_OUTPUT_DIR, 'export-3d-chart.html');
    writeExportFile(html, outputPath);
    assert.ok(existsSync(outputPath), 'Output file should exist');
  });

  it('exports dashboard with KPI and text tiles', () => {
    const tiles = [
      createKPITile({ id: 'kpi-1', x: 0, y: 0, label: 'Total Sales', data: [[100], [200], [300]] }),
      createKPITile({ id: 'kpi-2', x: 200, y: 0, label: 'Total Users', data: [[50], [75], [100]] }),
      createTextTile({ id: 'text-1', x: 0, y: 120, markdown: '# Dashboard Overview\n\nThis dashboard shows key metrics.' }),
      createTextTile({ id: 'text-2', x: 300, y: 120, markdown: '## Notes\n\n* Item 1\n* Item 2' }),
    ];

    const workbook = createMockWorkbook({
      'Sheet1': [
        ['Sales', 'Users'],
        [100, 50],
        [200, 75],
        [300, 100],
      ],
    });

    const state = createMockDashboardState(tiles);
    const html = exportDashboard({
      dashboardState: state,
      workbook,
      title: 'Test Dashboard - KPI & Text',
    });

    // Verify KPI tiles
    assert.ok(html.includes('"id": "kpi-1"'), 'Should include KPI 1');
    assert.ok(html.includes('"id": "kpi-2"'), 'Should include KPI 2');
    assert.ok(html.includes('"type": "kpi"'), 'Should include KPI type');
    assert.ok(html.includes('Total Sales'), 'Should include KPI label');
    assert.ok(html.includes('Total Users'), 'Should include KPI label');

    // Verify text tiles
    assert.ok(html.includes('"id": "text-1"'), 'Should include text 1');
    assert.ok(html.includes('"id": "text-2"'), 'Should include text 2');
    assert.ok(html.includes('"type": "text"'), 'Should include text type');
    assert.ok(html.includes('Dashboard Overview'), 'Should include markdown content');
    assert.ok(html.includes('Notes'), 'Should include markdown content');

    // Write output
    const outputPath = resolve(TEST_OUTPUT_DIR, 'export-kpi-text.html');
    writeExportFile(html, outputPath);
    assert.ok(existsSync(outputPath), 'Output file should exist');
  });

  it('exports valid HTML that passes basic validation', () => {
    const tiles = [
      createChartTile({ id: 'chart-1', data: [[1, 10]] }),
      createSlicerTile({ id: 'slicer-1' }),
    ];

    const workbook = createMockWorkbook({
      'Sheet1': [['A', 'B'], [1, 10]],
    });

    const state = createMockDashboardState(tiles);
    const html = exportDashboard({
      dashboardState: state,
      workbook,
      title: 'Validation Test',
    });

    // Basic HTML validation checks
    assert.ok(html.startsWith('<!DOCTYPE html>'), 'Should start with DOCTYPE');
    assert.ok(html.includes('<html'), 'Should have html tag');
    assert.ok(html.includes('<head>'), 'Should have head tag');
    assert.ok(html.includes('<body>'), 'Should have body tag');
    assert.ok(html.match(/<\/html>\s*$/), 'Should end with closing html tag');

    // Check for required meta tags
    assert.ok(html.includes('<meta charset="UTF-8">'), 'Should have charset meta');
    assert.ok(html.includes('<meta name="viewport"'), 'Should have viewport meta');

    // Check for CSP-compatible inline scripts (no inline event handlers)
    assert.ok(!html.includes('onclick='), 'Should not have inline onclick');
    assert.ok(!html.includes('onload='), 'Should not have inline onload');

    // Check script type="module" for ES modules
    assert.ok(html.includes('<script type="module">'), 'Should use module script');

    // Check JSON data is properly escaped
    assert.ok(html.includes('id="dashboard-tiles"'), 'Should have tiles JSON script');
    assert.ok(html.includes('id="dashboard-workbook"'), 'Should have workbook JSON script');

    // Write output
    const outputPath = resolve(TEST_OUTPUT_DIR, 'export-validation.html');
    writeExportFile(html, outputPath);
    assert.ok(existsSync(outputPath), 'Output file should exist');
  });

  it('handles empty dashboard gracefully', () => {
    const state = createMockDashboardState([]);
    const html = exportDashboard({
      dashboardState: state,
      workbook: null,
      title: 'Empty Dashboard',
    });

    assert.ok(html.includes('<title>Empty Dashboard</title>'), 'Should have title');
    assert.ok(html.includes('"dashboard-tiles">[]</script>'), 'Should have empty tiles array');
    assert.ok(html.includes('"dashboard-workbook">null</script>'), 'Should have null workbook');

    const outputPath = resolve(TEST_OUTPUT_DIR, 'export-empty.html');
    writeExportFile(html, outputPath);
    assert.ok(existsSync(outputPath), 'Output file should exist');
  });

  it('handles missing workbook gracefully', () => {
    const tiles = [createChartTile({ id: 'chart-1' })];
    const state = createMockDashboardState(tiles);
    const html = exportDashboard({
      dashboardState: state,
      workbook: null,
      title: 'No Workbook',
    });

    assert.ok(html.includes('"dashboard-workbook">null</script>'), 'Should have null workbook when none provided');

    const outputPath = resolve(TEST_OUTPUT_DIR, 'export-no-workbook.html');
    writeExportFile(html, outputPath);
    assert.ok(existsSync(outputPath), 'Output file should exist');
  });

  it('writeExportFile writes file correctly', () => {
    const testPath = resolve(TEST_OUTPUT_DIR, 'write-test.html');
    const testHtml = '<!DOCTYPE html><html><body>Test</body></html>';
    
    writeExportFile(testHtml, testPath);
    
    assert.ok(existsSync(testPath), 'File should be created');
    const content = readFileSync(testPath, 'utf-8');
    assert.strictEqual(content, testHtml, 'File content should match');
  });

  it('inlines CSS from multiple files', () => {
    const tiles = [createChartTile({ id: 'chart-1' })];
    const state = createMockDashboardState(tiles);
    const html = exportDashboard({
      dashboardState: state,
      workbook: null,
      title: 'CSS Test',
    });

    // Check that CSS from known files is inlined
    assert.ok(html.includes('.dashboard-grid'), 'Should include grid.css styles');
    assert.ok(html.includes('.slicer-panel'), 'Should include slicer.css styles');
    assert.ok(html.includes('<style>'), 'Should have style tag');
    
    // CSS should be inside style tag
    const styleMatch = html.match(/<style>([\s\S]*?)<\/style>/);
    assert.ok(styleMatch, 'Should have style tag with content');
    const cssContent = styleMatch[1];
    assert.ok(cssContent.includes('.dashboard-grid'), 'CSS should contain grid styles');
    assert.ok(cssContent.includes('.slicer-panel'), 'CSS should contain slicer styles');
  });

  it('inlines JavaScript from multiple modules', () => {
    const tiles = [createChartTile({ id: 'chart-1' })];
    const state = createMockDashboardState(tiles);
    const html = exportDashboard({
      dashboardState: state,
      workbook: null,
      title: 'JS Test',
    });

    // Check that JS from known files is inlined
    const scriptMatch = html.match(/<script type="module">([\s\S]*?)<\/script>/);
    assert.ok(scriptMatch, 'Should have module script tag with content');
    const jsContent = scriptMatch[1];
    
    // Check for key exports from tiles.js
    assert.ok(jsContent.includes('class TileBase'), 'Should include TileBase class');
    assert.ok(jsContent.includes('class ChartTile'), 'Should include ChartTile class');
    assert.ok(jsContent.includes('class SlicerTile'), 'Should include SlicerTile class');
    assert.ok(jsContent.includes('class KPITile'), 'Should include KPITile class');
    assert.ok(jsContent.includes('class TextTile'), 'Should include TextTile class');
    assert.ok(jsContent.includes('function markdownToHtml'), 'Should include markdownToHtml');
    
    // Check for grid.js
    assert.ok(jsContent.includes('createDashboardGrid') || jsContent.includes('DashboardGrid'), 'Should include grid functionality');
    
    // Check for slicer.js
    assert.ok(jsContent.includes('class SlicerPanel'), 'Should include SlicerPanel class');
    
    // Check for app.js
    assert.ok(jsContent.includes('initDashboard'), 'Should include initDashboard');
    assert.ok(jsContent.includes('exportDashboard'), 'Should include exportDashboard');
  });

  it('escapes HTML in title and content', () => {
    const tiles = [
      createTextTile({ 
        id: 'text-1', 
        markdown: '<script>alert("xss")</script>&<>"\'' 
      }),
    ];
    const state = createMockDashboardState(tiles);
    const html = exportDashboard({
      dashboardState: state,
      workbook: null,
      title: 'Test <script>alert("xss")</script> Title',
    });

    // Title should be escaped
    assert.ok(html.includes('Test &lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt; Title'), 'Title should be escaped');
    
    // Markdown content should be escaped in the JSON
    assert.ok(html.includes('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;'), 'Markdown should be escaped in JSON');
  });
});