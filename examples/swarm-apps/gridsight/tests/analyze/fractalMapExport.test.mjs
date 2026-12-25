import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { DOMParser } from '@xmldom/xmldom';
import { FractalMap } from '../../public/analyze/fractalMap.mjs';
import { computeFractalLayout } from '../../src/analyze/fractalLayout.mjs';

const dom = new JSDOM('<!DOCTYPE html><canvas id="map"></canvas>', { pretendToBeVisual: true });
const canvas = dom.window.document.getElementById('map');
canvas.width = 800;
canvas.height = 600;

function parseSVG(svg) {
  const document = new DOMParser({
    onError: (level, message) => { throw new Error(`${level}: ${message}`); },
  }).parseFromString(svg, 'image/svg+xml');
  assert.equal(document.documentElement.tagName, 'svg');
  return document;
}

function elements(document, tagName) {
  return Array.from(document.getElementsByTagName(tagName));
}

function threeNodes() {
  return [
    { id: 'root', label: 'Dataset', x: 0, y: 0, radius: 15, children: ['a', 'b'], parentId: null, insightType: 'dataset', expanded: true },
    { id: 'a', label: 'Correlation', x: 100, y: 0, radius: 12, children: [], parentId: 'root', insightType: 'correlation', expanded: true },
    { id: 'b', label: 'Cluster', x: -100, y: 50, radius: 10, children: [], parentId: 'root', insightType: 'cluster', expanded: true },
  ];
}

describe('FractalMap.exportSVG()', () => {
  let map;

  beforeEach(() => {
    map = new FractalMap(canvas);
  });

  afterEach(() => {
    map.destroy();
  });

  it('exports a well-formed SVG with one circle/text per node and one line per visible link', () => {
    map.draw(threeNodes());
    const svg = map.exportSVG();
    assert.match(svg, /^<svg\b/);
    const document = parseSVG(svg);
    assert.equal(document.documentElement.getAttribute('width'), '800');
    assert.equal(document.documentElement.getAttribute('height'), '600');
    assert.equal(document.documentElement.getAttribute('viewBox'), '0 0 800 600');
    assert.equal(elements(document, 'circle').length, 3);
    assert.equal(elements(document, 'text').length, 3);
    assert.equal(elements(document, 'line').length, 2);
    assert.equal(elements(document, 'style').length, 1);
    assert.deepEqual(elements(document, 'text').map(node => node.textContent), ['Dataset', 'Correlation', 'Cluster']);
  });

  it('matches Canvas positions, radii, colors, and link geometry after pan/zoom', () => {
    map.draw(threeNodes());
    map.setTransform({ translateX: 120, translateY: -40, scale: 2 });
    const document = parseSVG(map.exportSVG());
    assert.equal(document.documentElement.getAttribute('viewBox'), '-60 20 400 300');
    const group = elements(document, 'g')[0];
    assert.equal(group.getAttribute('transform'), 'translate(120 -40) scale(2)');

    const circles = elements(document, 'circle');
    assert.deepEqual(circles.map(circle => [circle.getAttribute('cx'), circle.getAttribute('cy'), circle.getAttribute('r')]), [
      ['0', '0', '15'], ['100', '0', '12'], ['-100', '50', '10'],
    ]);
    assert.deepEqual(circles.map(circle => circle.getAttribute('fill')), ['#111827', '#3b82f6', '#22c55e']);
    const rootScreenX = 0 * 2 + 120;
    const rootScreenY = 0 * 2 - 40;
    assert.equal(rootScreenX, 120);
    assert.equal(rootScreenY, -40);
    const firstLine = elements(document, 'line')[0];
    assert.deepEqual(['x1', 'y1', 'x2', 'y2'].map(name => firstLine.getAttribute(name)), ['0', '0', '100', '0']);
    assert.equal(firstLine.getAttribute('stroke'), '#9ca3af');
    assert.equal(firstLine.getAttribute('stroke-width'), '0.75');
  });

  it('omits nodes and links hidden by a collapsed parent', () => {
    const nodes = threeNodes();
    nodes[0].expanded = false;
    map.draw(nodes);
    const document = parseSVG(map.exportSVG());
    assert.equal(elements(document, 'circle').length, 1);
    assert.equal(elements(document, 'text').length, 1);
    assert.equal(elements(document, 'line').length, 0);
    assert.equal(elements(document, 'text')[0].textContent, 'Dataset');
  });

  it('escapes labels and ids so exported XML remains well-formed', () => {
    const nodes = threeNodes();
    nodes[1].label = 'A < B & "C"';
    nodes[1].id = "a&'b";
    map.draw(nodes);
    const document = parseSVG(map.exportSVG());
    assert.ok(elements(document, 'text').some(node => node.textContent === 'A < B & "C"'));
    assert.ok(elements(document, 'circle').some(node => node.getAttribute('data-node-id') === "a&'b"));
  });

  it('exports nodes produced by computeFractalLayout', () => {
    const nodes = computeFractalLayout({ correlation: [{ label: 'A vs B', value: 0.8 }] });
    map.draw(nodes);
    const document = parseSVG(map.exportSVG());
    assert.equal(elements(document, 'circle').length, nodes.length);
    assert.equal(elements(document, 'text').length, nodes.length);
    assert.equal(elements(document, 'line').length, nodes.length - 1);
  });
});

describe('FractalMap exportMarkdown', () => {
  let fractalMap;

  beforeEach(() => {
    fractalMap = new FractalMap(canvas);
  });

  it('should export markdown starting with # Dataset', () => {
    // Create a minimal node tree with just the center node
    const nodes = [
      {
        id: 'dataset-center',
        label: 'Dataset',
        insightType: 'dataset',
        children: [],
        expanded: true,
        insightRef: null,
      },
    ];
    fractalMap.draw(nodes);
    
    const markdown = fractalMap.exportMarkdown();
    
    assert.ok(markdown.startsWith('# Dataset'), 'Markdown should start with # Dataset');
  });

  it('should include five second-level headers for insight types', () => {
    // Create nodes with all five insight types
    const nodes = [
      {
        id: 'dataset-center',
        label: 'Dataset',
        insightType: 'dataset',
        children: ['type-correlations', 'type-clusters', 'type-outliers', 'type-trends', 'type-seasonality'],
        expanded: true,
        insightRef: null,
      },
      {
        id: 'type-correlations',
        label: 'Correlations',
        insightType: 'type',
        children: [],
        expanded: true,
        insightRef: null,
      },
      {
        id: 'type-clusters',
        label: 'Clusters',
        insightType: 'type',
        children: [],
        expanded: true,
        insightRef: null,
      },
      {
        id: 'type-outliers',
        label: 'Outliers',
        insightType: 'type',
        children: [],
        expanded: true,
        insightRef: null,
      },
      {
        id: 'type-trends',
        label: 'Trends',
        insightType: 'type',
        children: [],
        expanded: true,
        insightRef: null,
      },
      {
        id: 'type-seasonality',
        label: 'Seasonality',
        insightType: 'type',
        children: [],
        expanded: true,
        insightRef: null,
      },
    ];
    fractalMap.draw(nodes);
    
    const markdown = fractalMap.exportMarkdown();
    
    // Check for five H2 headers
    assert.ok(markdown.includes('## Correlations'), 'Should have ## Correlations');
    assert.ok(markdown.includes('## Clusters'), 'Should have ## Clusters');
    assert.ok(markdown.includes('## Outliers'), 'Should have ## Outliers');
    assert.ok(markdown.includes('## Trends'), 'Should have ## Trends');
    assert.ok(markdown.includes('## Seasonality'), 'Should have ## Seasonality');
  });

  it('should include third-level items for each specific insight with metrics', () => {
    const nodes = [
      {
        id: 'dataset-center',
        label: 'Dataset',
        insightType: 'dataset',
        children: ['type-correlations'],
        expanded: true,
        insightRef: null,
      },
      {
        id: 'type-correlations',
        label: 'Correlations',
        insightType: 'type',
        children: ['correlation-0'],
        expanded: true,
        insightRef: null,
      },
      {
        id: 'correlation-0',
        label: 'Sales vs Marketing',
        insightType: 'correlation',
        children: [],
        expanded: true,
        insightRef: { value: 0.856 },
      },
    ];
    fractalMap.draw(nodes);
    
    const markdown = fractalMap.exportMarkdown();
    
    // Check for H3 with correlation metric
    assert.ok(markdown.includes('### Sales vs Marketing (r=0.856)'), 'Should have correlation with r value');
  });

  it('should include fourth-level for sub-insights (e.g., cluster members)', () => {
    const nodes = [
      {
        id: 'dataset-center',
        label: 'Dataset',
        insightType: 'dataset',
        children: ['type-clusters'],
        expanded: true,
        insightRef: null,
      },
      {
        id: 'type-clusters',
        label: 'Clusters',
        insightType: 'type',
        children: ['cluster-0'],
        expanded: true,
        insightRef: null,
      },
      {
        id: 'cluster-0',
        label: 'Cluster 1',
        insightType: 'cluster',
        children: ['cluster-0-sub-0', 'cluster-0-sub-1'],
        expanded: true,
        insightRef: { size: 50, silhouette: 0.8 },
      },
      {
        id: 'cluster-0-sub-0',
        label: 'Member A',
        insightType: 'sub-insight',
        children: [],
        expanded: false,
        insightRef: null,
      },
      {
        id: 'cluster-0-sub-1',
        label: 'Member B',
        insightType: 'sub-insight',
        children: [],
        expanded: false,
        insightRef: null,
      },
    ];
    fractalMap.draw(nodes);
    
    const markdown = fractalMap.exportMarkdown();
    
    // Check for cluster with metrics (H3)
    assert.ok(markdown.includes('### Cluster 1 (size=50, silhouette=0.80)'), 'Should have cluster with size and silhouette');
    
    // Check for sub-insights (H4) with checkboxes
    assert.ok(markdown.includes('    - [ ] #### Member A'), 'Should have sub-insight Member A with unchecked checkbox');
    assert.ok(markdown.includes('    - [ ] #### Member B'), 'Should have sub-insight Member B with unchecked checkbox');
  });

  it('should show checkbox state matching node expanded/collapsed state', () => {
    const nodes = [
      {
        id: 'dataset-center',
        label: 'Dataset',
        insightType: 'dataset',
        children: ['type-correlations'],
        expanded: true,
        insightRef: null,
      },
      {
        id: 'type-correlations',
        label: 'Correlations',
        insightType: 'type',
        children: ['correlation-0', 'correlation-1'],
        expanded: true,
        insightRef: null,
      },
      {
        id: 'correlation-0',
        label: 'Expanded Insight',
        insightType: 'correlation',
        children: [],
        expanded: true,
        insightRef: { value: 0.5 },
      },
      {
        id: 'correlation-1',
        label: 'Collapsed Insight',
        insightType: 'correlation',
        children: [],
        expanded: false,
        insightRef: { value: 0.3 },
      },
    ];
    fractalMap.draw(nodes);
    
    const markdown = fractalMap.exportMarkdown();
    
    // Check expanded node has [x]
    assert.ok(markdown.includes('- [x] ### Expanded Insight'), 'Expanded node should have [x] checkbox');
    
    // Check collapsed node has [ ]
    assert.ok(markdown.includes('- [ ] ### Collapsed Insight'), 'Collapsed node should have [ ] checkbox');
  });

  it('should not include children of collapsed nodes', () => {
    const nodes = [
      {
        id: 'dataset-center',
        label: 'Dataset',
        insightType: 'dataset',
        children: ['type-clusters'],
        expanded: true,
        insightRef: null,
      },
      {
        id: 'type-clusters',
        label: 'Clusters',
        insightType: 'type',
        children: ['cluster-0'],
        expanded: true,
        insightRef: null,
      },
      {
        id: 'cluster-0',
        label: 'Cluster 1',
        insightType: 'cluster',
        children: ['cluster-0-sub-0'],
        expanded: false, // Collapsed!
        insightRef: { size: 50 },
      },
      {
        id: 'cluster-0-sub-0',
        label: 'Member A',
        insightType: 'sub-insight',
        children: [],
        expanded: true,
        insightRef: null,
      },
    ];
    fractalMap.draw(nodes);
    
    const markdown = fractalMap.exportMarkdown();
    
    // Cluster should be shown but not its children
    assert.ok(markdown.includes('### Cluster 1 (size=50)'), 'Should show collapsed cluster');
    assert.ok(!markdown.includes('Member A'), 'Should not show children of collapsed node');
  });

  it('should include outlier count metric', () => {
    const nodes = [
      {
        id: 'dataset-center',
        label: 'Dataset',
        insightType: 'dataset',
        children: ['type-outliers'],
        expanded: true,
        insightRef: null,
      },
      {
        id: 'type-outliers',
        label: 'Outliers',
        insightType: 'type',
        children: ['outlier-0'],
        expanded: true,
        insightRef: null,
      },
      {
        id: 'outlier-0',
        label: 'Outlier Group 1',
        insightType: 'outlier',
        children: [],
        expanded: true,
        insightRef: { count: 5 },
      },
    ];
    fractalMap.draw(nodes);
    
    const markdown = fractalMap.exportMarkdown();
    
    assert.ok(markdown.includes('### Outlier Group 1 (count=5)'), 'Should have outlier count');
  });

  it('should include trend slope metric', () => {
    const nodes = [
      {
        id: 'dataset-center',
        label: 'Dataset',
        insightType: 'dataset',
        children: ['type-trends'],
        expanded: true,
        insightRef: null,
      },
      {
        id: 'type-trends',
        label: 'Trends',
        insightType: 'type',
        children: ['trend-0'],
        expanded: true,
        insightRef: null,
      },
      {
        id: 'trend-0',
        label: 'Upward Trend',
        insightType: 'trend',
        children: [],
        expanded: true,
        insightRef: { slope: 0.023 },
      },
    ];
    fractalMap.draw(nodes);
    
    const markdown = fractalMap.exportMarkdown();
    
    assert.ok(markdown.includes('### Upward Trend (slope=0.023)'), 'Should have trend slope');
  });

  it('should include seasonality period metric', () => {
    const nodes = [
      {
        id: 'dataset-center',
        label: 'Dataset',
        insightType: 'dataset',
        children: ['type-seasonality'],
        expanded: true,
        insightRef: null,
      },
      {
        id: 'type-seasonality',
        label: 'Seasonality',
        insightType: 'type',
        children: ['seasonality-0'],
        expanded: true,
        insightRef: null,
      },
      {
        id: 'seasonality-0',
        label: 'Quarterly Pattern',
        insightType: 'seasonality',
        children: [],
        expanded: true,
        insightRef: { period: 4 },
      },
    ];
    fractalMap.draw(nodes);
    
    const markdown = fractalMap.exportMarkdown();
    
    assert.ok(markdown.includes('### Quarterly Pattern (period=4)'), 'Should have seasonality period');
  });

  it('should handle 3-node tree with 1 h1, 1 h2, 1 h3', () => {
    const nodes = [
      {
        id: 'dataset-center',
        label: 'Dataset',
        insightType: 'dataset',
        children: ['type-correlations'],
        expanded: true,
        insightRef: null,
      },
      {
        id: 'type-correlations',
        label: 'Correlations',
        insightType: 'type',
        children: ['correlation-0'],
        expanded: true,
        insightRef: null,
      },
      {
        id: 'correlation-0',
        label: 'Sales vs Marketing',
        insightType: 'correlation',
        children: [],
        expanded: true,
        insightRef: { value: 0.75 },
      },
    ];
    fractalMap.draw(nodes);
    
    const markdown = fractalMap.exportMarkdown();
    
    // Count heading levels (accounting for checkbox prefix "- [x] ")
    // H1: starts with "# "
    // H2: starts with "- [x] ## " or "- [ ] ## "
    // H3: starts with "  - [x] ### " or "  - [ ] ### "
    const h1Count = (markdown.match(/^# /gm) || []).length;
    const h2Count = (markdown.match(/^- \[.\] ## /gm) || []).length;
    const h3Count = (markdown.match(/^  - \[.\] ### /gm) || []).length;
    
    assert.equal(h1Count, 1, 'Should have exactly 1 H1');
    assert.equal(h2Count, 1, 'Should have exactly 1 H2');
    assert.equal(h3Count, 1, 'Should have exactly 1 H3');
  });

  it('should handle cluster node with 2 sub-insights', () => {
    const nodes = [
      {
        id: 'dataset-center',
        label: 'Dataset',
        insightType: 'dataset',
        children: ['type-clusters'],
        expanded: true,
        insightRef: null,
      },
      {
        id: 'type-clusters',
        label: 'Clusters',
        insightType: 'type',
        children: ['cluster-0'],
        expanded: true,
        insightRef: null,
      },
      {
        id: 'cluster-0',
        label: 'Cluster 1',
        insightType: 'cluster',
        children: ['cluster-0-sub-0', 'cluster-0-sub-1'],
        expanded: true,
        insightRef: { size: 50, silhouette: 0.8 },
      },
      {
        id: 'cluster-0-sub-0',
        label: 'Member A',
        insightType: 'sub-insight',
        children: [],
        expanded: false,
        insightRef: null,
      },
      {
        id: 'cluster-0-sub-1',
        label: 'Member B',
        insightType: 'sub-insight',
        children: [],
        expanded: false,
        insightRef: null,
      },
    ];
    fractalMap.draw(nodes);
    
    const markdown = fractalMap.exportMarkdown();
    
    // Check cluster with metrics
    assert.ok(markdown.includes('- [x] ### Cluster 1 (size=50, silhouette=0.80)'), 'Should have expanded cluster with metrics');
    
    // Check two sub-insights with unchecked checkboxes
    assert.ok(markdown.includes('    - [ ] #### Member A'), 'Should have first sub-insight');
    assert.ok(markdown.includes('    - [ ] #### Member B'), 'Should have second sub-insight');
  });

  it('should return fallback when no dataset node', () => {
    const nodes = [
      {
        id: 'type-correlations',
        label: 'Correlations',
        insightType: 'type',
        children: [],
        expanded: true,
        insightRef: null,
      },
    ];
    fractalMap.draw(nodes);
    
    const markdown = fractalMap.exportMarkdown();
    
    assert.equal(markdown, '# Dataset\n', 'Should return fallback when no dataset node');
  });

  it('should handle empty nodes array', () => {
    fractalMap.draw([]);
    
    const markdown = fractalMap.exportMarkdown();
    
    assert.equal(markdown, '# Dataset\n', 'Should return fallback for empty nodes');
  });

  it('should handle null nodes', () => {
    fractalMap.draw(null);
    
    const markdown = fractalMap.exportMarkdown();
    
    assert.equal(markdown, '# Dataset\n', 'Should return fallback for null nodes');
  });
});