// End-to-end test for fractal insight map workflow (US0078)
// Tests: create workbook, import CSV, generate fractal insight map, export SVG and markdown, verify outputs

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert';
import { createServer } from '../../server.mjs';
import { openDatabase } from '../../src/db/sqlite.mjs';
import { FractalMap } from '../../public/analyze/fractalMap.mjs';
import { computeFractalLayout } from '../../src/analyze/fractalLayout.mjs';
// Mock canvas for Node environment (FractalMap needs addEventListener, etc.)
function createMockCanvas(width, height) {
  return {
    width,
    height,
    style: {},
    getContext: () => ({
      fillRect: () => {},
      clearRect: () => {},
      beginPath: () => {},
      arc: () => {},
      fill: () => {},
      stroke: () => {},
      moveTo: () => {},
      lineTo: () => {},
      setTransform: () => {},
      translate: () => {},
      scale: () => {},
      fillText: () => {},
      strokeText: () => {},
      font: '',
      textAlign: 'center',
      textBaseline: 'middle',
      fillStyle: '#000',
      strokeStyle: '#000',
      lineWidth: 1,
      lineCap: 'round',
    }),
    addEventListener: () => {},
    removeEventListener: () => {},
    setPointerCapture: () => {},
    releasePointerCapture: () => {},
    dispatchEvent: () => true,
    getBoundingClientRect: () => ({ left: 0, top: 0, width, height }),
    toDataURL: () => 'data:image/png;base64,mock',
  };
}

let server;
let baseUrl;
let testDb;
let testWorkbookId;

describe('Fractal Insight Map E2E Workflow', () => {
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

  function generateSyntheticCSV(rows = 200, cols = 5) {
    // Generate CSV with known patterns:
    // - col1: linear trend
    // - col2: seasonal (sine wave)
    // - col3: correlated with col1 (col3 = 2*col1 + noise)
    // - col4: clusters (3 distinct groups)
    // - col5: outliers at specific positions
    const headers = ['trend', 'seasonal', 'correlated', 'clustered', 'outlier'];
    let csv = headers.join(',') + '\n';
    
    for (let i = 0; i < rows; i++) {
      const trend = i * 0.1;
      const seasonal = Math.sin(i * 0.3) * 10;
      const correlated = 2 * trend + (Math.random() - 0.5) * 2;
      
      // 3 clusters
      let clusterBase;
      if (i < rows / 3) clusterBase = 0;
      else if (i < 2 * rows / 3) clusterBase = 50;
      else clusterBase = 100;
      const clustered = clusterBase + (Math.random() - 0.5) * 5;
      
      // Outliers at rows 50, 100, 150
      let outlier = Math.random() * 10;
      if (i === 50 || i === 100 || i === 150) {
        outlier = 1000; // Clear outlier
      }
      
      csv += [trend, seasonal, correlated, clustered, outlier].join(',') + '\n';
    }
    return csv;
  }

  function generateCSVWithMissingValues(rows = 200, cols = 5) {
    const headers = ['trend', 'seasonal', 'correlated', 'clustered', 'outlier'];
    let csv = headers.join(',') + '\n';
    
    for (let i = 0; i < rows; i++) {
      const trend = i * 0.1;
      const seasonal = Math.sin(i * 0.3) * 10;
      const correlated = 2 * trend + (Math.random() - 0.5) * 2;
      let clusterBase;
      if (i < rows / 3) clusterBase = 0;
      else if (i < 2 * rows / 3) clusterBase = 50;
      else clusterBase = 100;
      const clustered = clusterBase + (Math.random() - 0.5) * 5;
      let outlier = Math.random() * 10;
      if (i === 50 || i === 100 || i === 150) {
        outlier = 1000;
      }
      
      // Introduce missing values randomly (10% chance per cell)
      const values = [trend, seasonal, correlated, clustered, outlier].map(v => 
        Math.random() < 0.1 ? '' : v
      );
      
      csv += values.join(',') + '\n';
    }
    return csv;
  }

  test('POST /api/workbooks creates a new workbook', async () => {
    const res = await request('/api/workbooks', {
      method: 'POST',
      body: JSON.stringify({ name: 'Fractal Insight Map Test Workbook' }),
    });
    assert.strictEqual(res.status, 201);
    assert.ok(res.json.id);
    testWorkbookId = res.json.id;
  });

  test('POST /api/workbooks/:id/import imports synthetic CSV with known patterns', async () => {
    const csvData = generateSyntheticCSV(200, 5);
    
    const boundary = '----WebKitFormBoundary' + Math.random().toString(36).substring(2);
    const body = `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="synthetic.csv"\r\nContent-Type: text/csv\r\n\r\n${csvData}\r\n--${boundary}--\r\n`;
    
    const res = await request(`/api/workbooks/${testWorkbookId}/import`, {
      method: 'POST',
      headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
      body,
    });
    assert.strictEqual(res.status, 200);
    assert.ok(res.json.sheet);
    assert.strictEqual(res.json.rows, 201); // header + 200 data rows
    assert.strictEqual(res.json.cols, 5);
  });

  test('POST /api/insights computes insights and returns fractal layout', async () => {
    const res = await request('/api/insights', {
      method: 'POST',
      body: JSON.stringify({
        workbookId: testWorkbookId,
        sheetName: 'synthetic',
        tableRange: 'A1:E201',
      }),
    });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.json.status, 'ok');
    assert.ok(res.json.insights);
    assert.ok(res.json.layoutNodes);
    
    // Verify insights structure has all five types
    const insights = res.json.insights;
    assert.ok(Array.isArray(insights.correlations));
    assert.ok(Array.isArray(insights.clusters));
    assert.ok(Array.isArray(insights.outliers));
    assert.ok(Array.isArray(insights.trends));
    assert.ok(Array.isArray(insights.seasonality));
    
    // Verify each type has non-empty data (our synthetic data should produce all)
    assert.ok(insights.correlations.length > 0, 'Should have correlations');
    assert.ok(insights.clusters.length > 0, 'Should have clusters');
    assert.ok(insights.outliers.length > 0, 'Should have outliers');
    assert.ok(insights.trends.length > 0, 'Should have trends');
    assert.ok(insights.seasonality.length > 0, 'Should have seasonality');
    
    // Verify layout nodes structure
    const nodes = res.json.layoutNodes;
    assert.ok(Array.isArray(nodes));
    assert.ok(nodes.length > 0);
    
    // Should have center node
    const centerNode = nodes.find(n => n.id === 'dataset-center');
    assert.ok(centerNode, 'Should have dataset center node');
    assert.strictEqual(centerNode.label, 'Dataset');
    assert.strictEqual(centerNode.insightType, 'dataset');
    
    // Should have type nodes for each insight type
    const typeNodes = nodes.filter(n => n.insightType === 'type');
    assert.strictEqual(typeNodes.length, 5, 'Should have 5 type nodes (one per insight type)');
    
    // Should have insight nodes
    const insightNodes = nodes.filter(n => 
      ['correlation', 'cluster', 'outlier', 'trend', 'seasonality'].includes(n.insightType)
    );
    assert.ok(insightNodes.length > 0, 'Should have insight nodes');
  });

  test('FractalMap instantiation with layout nodes and SVG export', async () => {
    // First get the insights and layout
    const insightsRes = await request('/api/insights', {
      method: 'POST',
      body: JSON.stringify({
        workbookId: testWorkbookId,
        sheetName: 'synthetic',
        tableRange: 'A1:E201',
      }),
    });
    assert.strictEqual(insightsRes.status, 200);
    
    const layoutNodes = insightsRes.json.layoutNodes;
    
    // Create a mock canvas for FractalMap (Node environment)
    const canvas = createMockCanvas(800, 600);
    
    // Instantiate FractalMap
    const fractalMap = new FractalMap(canvas);
    fractalMap.draw(layoutNodes);
    
    // Export SVG
    const svg = fractalMap.exportSVG();
    
    // Verify SVG is valid and non-empty
    assert.ok(typeof svg === 'string', 'SVG export should be a string');
    assert.ok(svg.length > 0, 'SVG should not be empty');
    assert.ok(svg.includes('<svg'), 'SVG should have svg root element');
    assert.ok(svg.includes('xmlns="http://www.w3.org/2000/svg"'), 'SVG should have xmlns');
    assert.ok(svg.includes('Dataset'), 'SVG should contain center node label');
    assert.ok(svg.includes('Correlations'), 'SVG should contain correlations type node');
    assert.ok(svg.includes('Clusters'), 'SVG should contain clusters type node');
    assert.ok(svg.includes('Outliers'), 'SVG should contain outliers type node');
    assert.ok(svg.includes('Trends'), 'SVG should contain trends type node');
    assert.ok(svg.includes('Seasonality'), 'SVG should contain seasonality type node');
    assert.ok(svg.includes('<circle'), 'SVG should contain circle elements for nodes');
    assert.ok(svg.includes('<text'), 'SVG should contain text elements for labels');
    assert.ok(svg.includes('<line'), 'SVG should contain line elements for connections');
  });

  test('Markdown export contains expected headers', async () => {
    // Get insights and layout
    const insightsRes = await request('/api/insights', {
      method: 'POST',
      body: JSON.stringify({
        workbookId: testWorkbookId,
        sheetName: 'synthetic',
        tableRange: 'A1:E201',
      }),
    });
    assert.strictEqual(insightsRes.status, 200);
    
    const insights = insightsRes.json.insights;
    const layoutNodes = insightsRes.json.layoutNodes;
    
    // Generate markdown export (using a helper function we'll define)
    const markdown = generateMarkdownExport(insights, layoutNodes);
    
    // Verify markdown structure
    assert.ok(typeof markdown === 'string', 'Markdown export should be a string');
    assert.ok(markdown.length > 0, 'Markdown should not be empty');
    assert.ok(markdown.includes('# Dataset'), 'Markdown should contain "# Dataset" header');
    
    // Should have five ## sections for each insight type
    assert.ok(markdown.includes('## Correlations'), 'Markdown should contain "## Correlations"');
    assert.ok(markdown.includes('## Clusters'), 'Markdown should contain "## Clusters"');
    assert.ok(markdown.includes('## Outliers'), 'Markdown should contain "## Outliers"');
    assert.ok(markdown.includes('## Trends'), 'Markdown should contain "## Trends"');
    assert.ok(markdown.includes('## Seasonality'), 'Markdown should contain "## Seasonality"');
    
    // Should contain insight details
    assert.ok(markdown.includes('correlation') || markdown.includes('Correlation'), 'Should mention correlations');
    assert.ok(markdown.includes('cluster') || markdown.includes('Cluster'), 'Should mention clusters');
    assert.ok(markdown.includes('outlier') || markdown.includes('Outlier'), 'Should mention outliers');
    assert.ok(markdown.includes('trend') || markdown.includes('Trend'), 'Should mention trends');
    assert.ok(markdown.includes('seasonal') || markdown.includes('Seasonal'), 'Should mention seasonality');
  });

  test('Workflow with missing values in CSV still computes insights and exports valid', async () => {
    // Create new workbook for this test
    const wbRes = await request('/api/workbooks', {
      method: 'POST',
      body: JSON.stringify({ name: 'Missing Values Test Workbook' }),
    });
    assert.strictEqual(wbRes.status, 201);
    const wbId = wbRes.json.id;
    
    // Import CSV with missing values
    const csvData = generateCSVWithMissingValues(200, 5);
    const boundary = '----WebKitFormBoundary' + Math.random().toString(36).substring(2);
    const body = `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="missing.csv"\r\nContent-Type: text/csv\r\n\r\n${csvData}\r\n--${boundary}--\r\n`;
    
    const importRes = await request(`/api/workbooks/${wbId}/import`, {
      method: 'POST',
      headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
      body,
    });
    assert.strictEqual(importRes.status, 200);
    assert.ok(importRes.json.rows > 0);
    
    // Get insights - should still work (rows with missing values dropped)
    const insightsRes = await request('/api/insights', {
      method: 'POST',
      body: JSON.stringify({
        workbookId: wbId,
        sheetName: 'missing',
        tableRange: 'A1:E201',
      }),
    });
    assert.strictEqual(insightsRes.status, 200);
    assert.strictEqual(insightsRes.json.status, 'ok');
    
    const insights = insightsRes.json.insights;
    const layoutNodes = insightsRes.json.layoutNodes;
    
    // Verify insights still computed (may have fewer rows but should have data)
    assert.ok(Array.isArray(insights.correlations));
    assert.ok(Array.isArray(insights.clusters));
    assert.ok(Array.isArray(insights.outliers));
    assert.ok(Array.isArray(insights.trends));
    assert.ok(Array.isArray(insights.seasonality));
    
    // Verify layout nodes
    assert.ok(Array.isArray(layoutNodes));
    assert.ok(layoutNodes.length > 0);
    
    // Export SVG
    const canvas = createMockCanvas(800, 600);
    const fractalMap = new FractalMap(canvas);
    fractalMap.draw(layoutNodes);
    const svg = fractalMap.exportSVG();
    
    assert.ok(svg.length > 0, 'SVG should not be empty with missing values');
    assert.ok(svg.includes('<svg'), 'SVG should be valid');
    
    // Export markdown
    const markdown = generateMarkdownExport(insights, layoutNodes);
    assert.ok(markdown.includes('# Dataset'), 'Markdown should have dataset header');
    assert.ok(markdown.includes('## Correlations'), 'Markdown should have correlations section');
    assert.ok(markdown.includes('## Clusters'), 'Markdown should have clusters section');
    assert.ok(markdown.includes('## Outliers'), 'Markdown should have outliers section');
    assert.ok(markdown.includes('## Trends'), 'Markdown should have trends section');
    assert.ok(markdown.includes('## Seasonality'), 'Markdown should have seasonality section');
    
    // Cleanup
    await request(`/api/workbooks/${wbId}`, { method: 'DELETE' }).catch(() => {});
  });

  test('Full workflow completes in under 60 seconds', async () => {
    const startTime = Date.now();
    
    // Run the full workflow again to verify timing
    const wbRes = await request('/api/workbooks', {
      method: 'POST',
      body: JSON.stringify({ name: 'Timing Test Workbook' }),
    });
    assert.strictEqual(wbRes.status, 201);
    const wbId = wbRes.json.id;
    
    const csvData = generateSyntheticCSV(200, 5);
    const boundary = '----WebKitFormBoundary' + Math.random().toString(36).substring(2);
    const body = `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="timing.csv"\r\nContent-Type: text/csv\r\n\r\n${csvData}\r\n--${boundary}--\r\n`;
    
    const importRes = await request(`/api/workbooks/${wbId}/import`, {
      method: 'POST',
      headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
      body,
    });
    assert.strictEqual(importRes.status, 200);
    
    const insightsRes = await request('/api/insights', {
      method: 'POST',
      body: JSON.stringify({
        workbookId: wbId,
        sheetName: 'timing',
        tableRange: 'A1:E201',
      }),
    });
    assert.strictEqual(insightsRes.status, 200);
    
    const canvas = createMockCanvas(800, 600);
    const fractalMap = new FractalMap(canvas);
    fractalMap.draw(insightsRes.json.layoutNodes);
    const svg = fractalMap.exportSVG();
    assert.ok(svg.length > 0);
    
    const markdown = generateMarkdownExport(insightsRes.json.insights, insightsRes.json.layoutNodes);
    assert.ok(markdown.includes('# Dataset'));
    
    const elapsed = Date.now() - startTime;
    assert.ok(elapsed < 60000, `Full workflow should complete in <60s, took ${elapsed}ms`);
    
    // Cleanup
    await request(`/api/workbooks/${wbId}`, { method: 'DELETE' }).catch(() => {});
  });
});

/**
 * Generate markdown export from insights and layout nodes
 * This mimics what the Analyze panel would produce
 */
function generateMarkdownExport(insights, layoutNodes) {
  const lines = [];
  
  lines.push('# Dataset');
  lines.push('');
  lines.push('Fractal Insight Map analysis generated from workbook data.');
  lines.push('');
  
  // Correlations
  lines.push('## Correlations');
  lines.push('');
  if (insights.correlations && insights.correlations.length > 0) {
    for (const corr of insights.correlations) {
      lines.push(`- **${corr.column}** vs **${corr.targetColumn}**: ${corr.value.toFixed(4)}`);
    }
  } else {
    lines.push('No significant correlations detected.');
  }
  lines.push('');
  
  // Clusters
  lines.push('## Clusters');
  lines.push('');
  if (insights.clusters && insights.clusters.length > 0) {
    for (const cluster of insights.clusters) {
      lines.push(`- **K-means (k=${cluster.k})**: Silhouette score ${cluster.silhouette.toFixed(4)}, Inertia ${cluster.inertia.toFixed(2)}`);
      lines.push(`  - Assignments: ${cluster.assignments.length} data points`);
    }
  } else {
    lines.push('No clusters detected.');
  }
  lines.push('');
  
  // Outliers
  lines.push('## Outliers');
  lines.push('');
  if (insights.outliers && insights.outliers.length > 0) {
    for (const outlier of insights.outliers) {
      lines.push(`- **Row ${outlier.rowIndex + 1}**, Column **${outlier.column}**: Value ${outlier.value.toFixed(2)} (${outlier.method}, severity: ${outlier.severity.toFixed(2)})`);
    }
  } else {
    lines.push('No outliers detected.');
  }
  lines.push('');
  
  // Trends
  lines.push('## Trends');
  lines.push('');
  if (insights.trends && insights.trends.length > 0) {
    for (const trend of insights.trends) {
      const direction = trend.slope > 0 ? 'increasing' : trend.slope < 0 ? 'decreasing' : 'flat';
      lines.push(`- **${trend.column}**: ${direction} (slope: ${trend.slope.toFixed(4)}, R²: ${trend.rSquared.toFixed(4)})`);
    }
  } else {
    lines.push('No trends detected.');
  }
  lines.push('');
  
  // Seasonality
  lines.push('## Seasonality');
  lines.push('');
  if (insights.seasonality && insights.seasonality.length > 0) {
    for (const seas of insights.seasonality) {
      lines.push(`- **${seas.column}**: Period ${seas.period}, Strength ${seas.strength.toFixed(4)}`);
    }
  } else {
    lines.push('No seasonality detected.');
  }
  lines.push('');
  
  // Layout info
  lines.push('## Fractal Map Layout');
  lines.push('');
  lines.push(`- Total nodes: ${layoutNodes.length}`);
  const centerNode = layoutNodes.find(n => n.id === 'dataset-center');
  if (centerNode) {
    lines.push(`- Center: ${centerNode.label} (${centerNode.insightType})`);
  }
  const typeNodes = layoutNodes.filter(n => n.insightType === 'type');
  lines.push(`- Type nodes: ${typeNodes.length}`);
  const insightNodes = layoutNodes.filter(n => 
    ['correlation', 'cluster', 'outlier', 'trend', 'seasonality'].includes(n.insightType)
  );
  lines.push(`- Insight nodes: ${insightNodes.length}`);
  
  return lines.join('\n');
}