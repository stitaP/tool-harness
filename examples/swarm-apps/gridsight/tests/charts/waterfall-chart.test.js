import test from 'node:test';
import assert from 'node:assert/strict';
import { WaterfallChart } from '../../src/charts/waterfall-chart.js';

/**
 * Test helper to create a WaterfallChart with standard colors
 */
function createTestChart() {
  return new WaterfallChart({
    colors: {
      positive: '#22c55e',
      negative: '#ef4444',
      total: '#3b82f6',
      connector: '#9ca3af'
    },
    barWidth: 40,
    gap: 8
  });
}

test('WaterfallChart: constructor validates colors and dimensions', () => {
  const chart = createTestChart();
  assert.ok(chart instanceof WaterfallChart);
  assert.equal(chart.barWidth, 40);
  assert.equal(chart.gap, 8);

  // Missing colors
  assert.throws(
    () => new WaterfallChart({}),
    /colors must be an object/
  );

  // Missing color properties
  assert.throws(
    () => new WaterfallChart({ colors: {} }),
    /colors.positive must be a string/
  );

  // Invalid barWidth
  assert.throws(
    () => new WaterfallChart({ colors: { positive: '#fff', negative: '#000', total: '#00f', connector: '#aaa' }, barWidth: -10 }),
    /barWidth must be a positive number/
  );

  // Invalid gap
  assert.throws(
    () => new WaterfallChart({ colors: { positive: '#fff', negative: '#000', total: '#00f', connector: '#aaa' }, gap: -5 }),
    /gap must be a non-negative number/
  );
});

test('WaterfallChart: computeRunningTotals returns correct running totals', () => {
  const chart = createTestChart();

  // Test case 1: [Start:100, +20, -10, Total:110] → [100, 120, 110, 110]
  const data1 = [
    { label: 'Start', value: 100, type: 'total' },
    { label: '+20', value: 20, type: 'positive' },
    { label: '-10', value: -10, type: 'negative' },
    { label: 'Total', value: 110, type: 'total' }
  ];
  const runningTotals1 = chart.computeRunningTotals(data1);
  assert.deepEqual(runningTotals1, [100, 120, 110, 110]);

  // Test case 2: [+10, +20, Total:30] → [10, 30, 30]
  const data2 = [
    { label: '+10', value: 10, type: 'positive' },
    { label: '+20', value: 20, type: 'positive' },
    { label: 'Total', value: 30, type: 'total' }
  ];
  const runningTotals2 = chart.computeRunningTotals(data2);
  assert.deepEqual(runningTotals2, [10, 30, 30]);
});

test('WaterfallChart: computeLayout Bar 0 (Start) baseline=0, top=100, height=100', () => {
  const chart = createTestChart();
  const chartBounds = { x: 50, y: 30, width: 400, height: 300 };

  const data = [
    { label: 'Start', value: 100, type: 'total' },
    { label: '+20', value: 20, type: 'positive' },
    { label: '-10', value: -10, type: 'negative' },
    { label: 'Total', value: 110, type: 'total' }
  ];

  const layout = chart.computeLayout(data, chartBounds);

  // Bar 0 (Start): baseline=0, top=100, height=100 (DATA values)
  const bar0 = layout.bars[0];
  assert.equal(bar0.baseline, 0);
  assert.equal(bar0.top, 100);
  assert.equal(bar0.height, 100);
  assert.equal(bar0.type, 'total');
  assert.equal(bar0.runningTotal, 100);
});

test('WaterfallChart: computeLayout Bar 1 (+20) baseline=100, top=120, height=20', () => {
  const chart = createTestChart();
  const chartBounds = { x: 50, y: 30, width: 400, height: 300 };

  const data = [
    { label: 'Start', value: 100, type: 'total' },
    { label: '+20', value: 20, type: 'positive' },
    { label: '-10', value: -10, type: 'negative' },
    { label: 'Total', value: 110, type: 'total' }
  ];

  const layout = chart.computeLayout(data, chartBounds);

  // Bar 1 (+20): baseline=100, top=120, height=20 (DATA values)
  const bar1 = layout.bars[1];
  assert.equal(bar1.baseline, 100);
  assert.equal(bar1.top, 120);
  assert.equal(bar1.height, 20);
  assert.equal(bar1.type, 'positive');
  assert.equal(bar1.runningTotal, 120);
});

test('WaterfallChart: computeLayout Bar 2 (-10) baseline=120, top=110, height=10', () => {
  const chart = createTestChart();
  const chartBounds = { x: 50, y: 30, width: 400, height: 300 };

  const data = [
    { label: 'Start', value: 100, type: 'total' },
    { label: '+20', value: 20, type: 'positive' },
    { label: '-10', value: -10, type: 'negative' },
    { label: 'Total', value: 110, type: 'total' }
  ];

  const layout = chart.computeLayout(data, chartBounds);

  // Bar 2 (-10): baseline=120, top=110, height=10 (DATA values)
  const bar2 = layout.bars[2];
  assert.equal(bar2.baseline, 120);
  assert.equal(bar2.top, 110);
  assert.equal(bar2.height, 10);
  assert.equal(bar2.type, 'negative');
  assert.equal(bar2.runningTotal, 110);
});

test('WaterfallChart: computeLayout Bar 3 (Total) baseline=0, top=110, height=110', () => {
  const chart = createTestChart();
  const chartBounds = { x: 50, y: 30, width: 400, height: 300 };

  const data = [
    { label: 'Start', value: 100, type: 'total' },
    { label: '+20', value: 20, type: 'positive' },
    { label: '-10', value: -10, type: 'negative' },
    { label: 'Total', value: 110, type: 'total' }
  ];

  const layout = chart.computeLayout(data, chartBounds);

  // Bar 3 (Total): baseline=0, top=110, height=110 (DATA values)
  const bar3 = layout.bars[3];
  assert.equal(bar3.baseline, 0);
  assert.equal(bar3.top, 110);
  assert.equal(bar3.height, 110);
  assert.equal(bar3.type, 'total');
  assert.equal(bar3.runningTotal, 110);
});

test('WaterfallChart: computeLayout Connector 0→1 from (x1,100) to (x2,100) horizontal', () => {
  const chart = createTestChart();
  const chartBounds = { x: 50, y: 30, width: 400, height: 300 };

  const data = [
    { label: 'Start', value: 100, type: 'total' },
    { label: '+20', value: 20, type: 'positive' },
    { label: '-10', value: -10, type: 'negative' },
    { label: 'Total', value: 110, type: 'total' }
  ];

  const layout = chart.computeLayout(data, chartBounds);

  // Connector 0→1: from (x1, 100) to (x2, 100) horizontal
  // y1 and y2 are DATA values (100 = bar0.top = bar1.baseline)
  const connector0 = layout.connectors[0];
  assert.equal(connector0.y1, 100);
  assert.equal(connector0.y2, 100);
  assert.equal(connector0.y1, connector0.y2); // horizontal line
});

test('WaterfallChart: computeLayout Connector 1→2 from (x1,120) to (x2,120) horizontal', () => {
  const chart = createTestChart();
  const chartBounds = { x: 50, y: 30, width: 400, height: 300 };

  const data = [
    { label: 'Start', value: 100, type: 'total' },
    { label: '+20', value: 20, type: 'positive' },
    { label: '-10', value: -10, type: 'negative' },
    { label: 'Total', value: 110, type: 'total' }
  ];

  const layout = chart.computeLayout(data, chartBounds);

  // Connector 1→2: from (x1, 120) to (x2, 120) horizontal
  // y1 and y2 are DATA values (120 = bar1.top = bar2.baseline)
  const connector1 = layout.connectors[1];
  assert.equal(connector1.y1, 120);
  assert.equal(connector1.y2, 120);
  assert.equal(connector1.y1, connector1.y2); // horizontal line
});

test('WaterfallChart: negative first item throws Error', () => {
  const chart = createTestChart();
  const chartBounds = { x: 50, y: 30, width: 400, height: 300 };

  const data = [
    { label: '-10', value: -10, type: 'negative' }
  ];

  assert.throws(
    () => chart.computeLayout(data, chartBounds),
    /First item cannot be negative without prior total/
  );
});

test('WaterfallChart: single total item → one bar from 0', () => {
  const chart = createTestChart();
  const chartBounds = { x: 50, y: 30, width: 400, height: 300 };

  const data = [
    { label: 'Total', value: 110, type: 'total' }
  ];

  const layout = chart.computeLayout(data, chartBounds);

  assert.equal(layout.bars.length, 1);
  assert.equal(layout.connectors.length, 0); // No connectors for single bar

  const bar = layout.bars[0];
  assert.equal(bar.baseline, 0);
  assert.equal(bar.top, 110);
  assert.equal(bar.height, 110);
});

test('WaterfallChart: render draws bars and connectors', () => {
  const chart = createTestChart();
  const chartBounds = { x: 50, y: 30, width: 400, height: 300 };

  const data = [
    { label: 'Start', value: 100, type: 'total' },
    { label: '+20', value: 20, type: 'positive' },
    { label: '-10', value: -10, type: 'negative' },
    { label: 'Total', value: 110, type: 'total' }
  ];

  const layout = chart.computeLayout(data, chartBounds);

  // Create mock canvas context
  const fillRectCalls = [];
  const strokePathCalls = [];
  const ctx = {
    fillStyle: null,
    strokeStyle: null,
    fillRect: (x, y, w, h) => fillRectCalls.push({ x, y, w, h }),
    beginPath: () => {},
    moveTo: () => {},
    lineTo: () => {},
    stroke: () => strokePathCalls.push({})
  };

  chart.render(ctx, layout);

  // Should have 4 bars drawn
  assert.equal(fillRectCalls.length, 4);

  // Should have 3 connectors drawn
  assert.equal(strokePathCalls.length, 3);
});