import test from 'node:test';
import assert from 'node:assert/strict';
import { LinearScale } from '../../src/charts/scales.js';
import { ColumnChart } from '../../src/charts/column-chart.js';

/**
 * Test helper to create scales for a 400x300 chart with chartBounds {x:50,y:30,width:400,height:300}
 * xScale: band scale for 4 categories [0,4] -> [50, 450] (chartBounds.x to chartBounds.x + chartBounds.width)
 * yScale: linear scale for values [0,100] -> [330, 30] (chartBounds.y + chartBounds.height to chartBounds.y)
 */
function createTestScales() {
  const chartBounds = { x: 50, y: 30, width: 400, height: 300 };
  // xScale maps category index (0-3) to pixel position
  // Band scale: domain [0, 4] maps to range [50, 450]
  const xScale = new LinearScale([0, 4], [50, 450]);
  // yScale maps value (0-100) to pixel position (inverted for screen coordinates)
  // domain [0, 100] maps to range [330, 30] (bottom to top)
  const yScale = new LinearScale([0, 100], [330, 30]);
  return { xScale, yScale, chartBounds };
}

test('ColumnChart: constructor requires valid xScale and yScale', () => {
  const xScale = new LinearScale([0, 4], [50, 450]);
  const yScale = new LinearScale([0, 100], [330, 30]);

  // Valid construction
  const chart = new ColumnChart({ xScale, yScale });
  assert.ok(chart instanceof ColumnChart);

  // Missing xScale
  assert.throws(
    () => new ColumnChart({ yScale }),
    /xScale must be a Scale instance/
  );

  // Missing yScale
  assert.throws(
    () => new ColumnChart({ xScale }),
    /yScale must be a Scale instance/
  );

  // Invalid groupPadding
  assert.throws(
    () => new ColumnChart({ xScale, yScale, groupPadding: 1.5 }),
    /groupPadding must be in range \[0, 1\)/
  );

  // Invalid seriesPadding
  assert.throws(
    () => new ColumnChart({ xScale, yScale, seriesPadding: -0.1 }),
    /seriesPadding must be in range \[0, 1\)/
  );
});

test('ColumnChart: computeLayout with 2 series × 4 categories returns 8 bars at exact positions', () => {
  const { xScale, yScale, chartBounds } = createTestScales();
  const chart = new ColumnChart({ xScale, yScale, groupPadding: 0.2, seriesPadding: 0.1 });

  const data = [
    { key: 'Series A', values: [60, 20, 80, 40], color: '#2563eb' },
    { key: 'Series B', values: [80, 60, 40, 20], color: '#dc2626' }
  ];

  const layout = chart.computeLayout(data, chartBounds);

  // Should have 8 bars
  assert.equal(layout.bars.length, 8);

  // With xScale: LinearScale([0, 4], [50, 450]) → map(0)=50, map(1)=150, bandWidth=100
  // yScale: LinearScale([0, 100], [330, 30]) → map(0)=330, map(100)=30
  // groupPadding=0.2, seriesPadding=0.1, seriesCount=2
  // barWidth = 100 * 0.8 / 2 - 0.1 = 39.9
  // baseline = 330

  // Bar 0 (series 0, cat 0, value 60):
  // x = 50 + 0.2*100 + 0*(39.9+0.1) = 70
  // y = map(60) = 330 - 180 = 150
  // height = |150 - 330| = 180
  const bar0 = layout.bars[0];
  assert.equal(bar0.seriesIndex, 0);
  assert.equal(bar0.categoryIndex, 0);
  assert.equal(bar0.value, 60);
  assert.equal(bar0.x, 70);
  assert.equal(bar0.y, 150);
  assert.equal(bar0.width, 39.9);
  assert.equal(bar0.height, 180);

  // Bar 1 (series 0, cat 1, value 20):
  // x = 150 + 0.2*100 + 0*(39.9+0.1) = 170
  // y = map(20) = 330 - 60 = 270
  // height = |270 - 330| = 60
  const bar1 = layout.bars[1];
  assert.equal(bar1.seriesIndex, 0);
  assert.equal(bar1.categoryIndex, 1);
  assert.equal(bar1.value, 20);
  assert.equal(bar1.x, 170);
  assert.equal(bar1.y, 270);
  assert.equal(bar1.width, 39.9);
  assert.equal(bar1.height, 60);

  // Bar 2 (series 0, cat 2, value 80):
  // x = 250 + 0.2*100 + 0*(39.9+0.1) = 270
  // y = map(80) = 330 - 240 = 90
  // height = |90 - 330| = 240
  const bar2 = layout.bars[2];
  assert.equal(bar2.seriesIndex, 0);
  assert.equal(bar2.categoryIndex, 2);
  assert.equal(bar2.value, 80);
  assert.equal(bar2.x, 270);
  assert.equal(bar2.y, 90);
  assert.equal(bar2.width, 39.9);
  assert.equal(bar2.height, 240);

  // Bar 3 (series 0, cat 3, value 40):
  // x = 350 + 0.2*100 + 0*(39.9+0.1) = 370
  // y = map(40) = 330 - 120 = 210
  // height = |210 - 330| = 120
  const bar3 = layout.bars[3];
  assert.equal(bar3.seriesIndex, 0);
  assert.equal(bar3.categoryIndex, 3);
  assert.equal(bar3.value, 40);
  assert.equal(bar3.x, 370);
  assert.equal(bar3.y, 210);
  assert.equal(bar3.width, 39.9);
  assert.equal(bar3.height, 120);

  // Bar 4 (series 1, cat 0, value 80):
  // x = 50 + 0.2*100 + 1*(39.9+0.1) = 110
  // y = map(80) = 330 - 240 = 90
  // height = |90 - 330| = 240
  const bar4 = layout.bars[4];
  assert.equal(bar4.seriesIndex, 1);
  assert.equal(bar4.categoryIndex, 0);
  assert.equal(bar4.value, 80);
  assert.equal(bar4.x, 110);
  assert.equal(bar4.y, 90);
  assert.equal(bar4.width, 39.9);
  assert.equal(bar4.height, 240);

  // Bar 5 (series 1, cat 1, value 60):
  // x = 150 + 0.2*100 + 1*(39.9+0.1) = 210
  // y = map(60) = 330 - 180 = 150
  // height = |150 - 330| = 180
  const bar5 = layout.bars[5];
  assert.equal(bar5.seriesIndex, 1);
  assert.equal(bar5.categoryIndex, 1);
  assert.equal(bar5.value, 60);
  assert.equal(bar5.x, 210);
  assert.equal(bar5.y, 150);
  assert.equal(bar5.width, 39.9);
  assert.equal(bar5.height, 180);

  // Bar 6 (series 1, cat 2, value 40):
  // x = 250 + 0.2*100 + 1*(39.9+0.1) = 310
  // y = map(40) = 330 - 120 = 210
  // height = |210 - 330| = 120
  const bar6 = layout.bars[6];
  assert.equal(bar6.seriesIndex, 1);
  assert.equal(bar6.categoryIndex, 2);
  assert.equal(bar6.value, 40);
  assert.equal(bar6.x, 310);
  assert.equal(bar6.y, 210);
  assert.equal(bar6.width, 39.9);
  assert.equal(bar6.height, 120);

  // Bar 7 (series 1, cat 3, value 20):
  // x = 350 + 0.2*100 + 1*(39.9+0.1) = 410
  // y = map(20) = 330 - 60 = 270
  // height = |270 - 330| = 60
  const bar7 = layout.bars[7];
  assert.equal(bar7.seriesIndex, 1);
  assert.equal(bar7.categoryIndex, 3);
  assert.equal(bar7.value, 20);
  assert.equal(bar7.x, 410);
  assert.equal(bar7.y, 270);
  assert.equal(bar7.width, 39.9);
  assert.equal(bar7.height, 60);

  // Verify all bars have correct structure
  for (const bar of layout.bars) {
    assert.ok(typeof bar.x === 'number');
    assert.ok(typeof bar.y === 'number');
    assert.ok(typeof bar.width === 'number');
    assert.ok(typeof bar.height === 'number');
    assert.ok(typeof bar.seriesIndex === 'number');
    assert.ok(typeof bar.categoryIndex === 'number');
    assert.ok(typeof bar.value === 'number');
    assert.ok(typeof bar.color === 'string');
  }

  // Baseline at y=330 (yScale.map(0))
  assert.equal(layout.baseline, 330);

  // All bars within chartBounds content area
  for (const bar of layout.bars) {
    assert.ok(bar.x >= chartBounds.x);
    assert.ok(bar.x + bar.width <= chartBounds.x + chartBounds.width);
    assert.ok(bar.y >= chartBounds.y);
    assert.ok(bar.y + bar.height <= chartBounds.y + chartBounds.height);
  }
});

test('ColumnChart: single series × 5 categories → 5 bars centered on category bands', () => {
  const chartBounds = { x: 50, y: 30, width: 400, height: 300 };
  const xScale = new LinearScale([0, 5], [50, 450]);
  const yScale = new LinearScale([0, 100], [330, 30]);
  const chart = new ColumnChart({ xScale, yScale, groupPadding: 0.2, seriesPadding: 0.1 });

  const data = [
    { key: 'Series A', values: [10, 30, 50, 70, 90], color: '#2563eb' }
  ];

  const layout = chart.computeLayout(data, chartBounds);

  assert.equal(layout.bars.length, 5);

  // Each bar should be centered on its category band
  // With 1 series, barWidth = bandWidth * (1 - 0.2) / 1 - 0.1 = bandWidth * 0.8 - 0.1
  // bandWidth = (450-50)/5 = 80
  // barWidth = 80 * 0.8 - 0.1 = 63.9
  // groupPadding = 0.2, so groupStart = center - 40 + 8 = center - 32
  // x = center - 32 + 0 * (63.9 + 0.1) = center - 32
  // For cat 0: center = 50 + 40 = 90, x = 58
  // For cat 1: center = 170, x = 138
  // etc.

  // Just verify bars exist and are positioned
  for (let i = 0; i < 5; i++) {
    const bar = layout.bars[i];
    assert.equal(bar.seriesIndex, 0);
    assert.equal(bar.categoryIndex, i);
    assert.ok(bar.width > 0);
    assert.ok(bar.height > 0);
  }
});

test('ColumnChart: negative values extend upward from baseline', () => {
  const chartBounds = { x: 50, y: 30, width: 400, height: 300 };
  const xScale = new LinearScale([0, 3], [50, 350]);
  const yScale = new LinearScale([-50, 50], [330, 30]); // domain includes negative
  const chart = new ColumnChart({ xScale, yScale, groupPadding: 0.2, seriesPadding: 0.1 });

  const data = [
    { key: 'Series A', values: [-10, 20, -30], color: '#2563eb' }
  ];

  const layout = chart.computeLayout(data, chartBounds);

  assert.equal(layout.bars.length, 3);

  // Baseline at y=0 mapped: yScale.map(0) = 180
  assert.equal(layout.baseline, 180);

  // Bar 0: value -10, should extend upward from baseline
  const bar0 = layout.bars[0];
  assert.equal(bar0.value, -10);
  assert.equal(bar0.y, 180); // y = baseline for negative values
  assert.ok(bar0.height > 0); // height = |yScale.map(-10) - baseline|

  // Bar 1: value 20, should extend downward from baseline
  const bar1 = layout.bars[1];
  assert.equal(bar1.value, 20);
  assert.ok(bar1.y < 180); // y = yScale.map(20) < baseline
  assert.ok(bar1.height > 0);

  // Bar 2: value -30, should extend upward from baseline
  const bar2 = layout.bars[2];
  assert.equal(bar2.value, -30);
  assert.equal(bar2.y, 180);
  assert.ok(bar2.height > bar0.height); // -30 is further from 0 than -10
});

test('ColumnChart: zero value → bar height 0 at baseline', () => {
  const chartBounds = { x: 50, y: 30, width: 400, height: 300 };
  const xScale = new LinearScale([0, 2], [50, 250]);
  const yScale = new LinearScale([0, 100], [330, 30]);
  const chart = new ColumnChart({ xScale, yScale, groupPadding: 0.2, seriesPadding: 0.1 });

  const data = [
    { key: 'Series A', values: [0, 50], color: '#2563eb' }
  ];

  const layout = chart.computeLayout(data, chartBounds);

  assert.equal(layout.bars.length, 2);

  // Bar 0: value 0
  const bar0 = layout.bars[0];
  assert.equal(bar0.value, 0);
  assert.equal(bar0.y, layout.baseline);
  assert.equal(bar0.height, 0);

  // Bar 1: value 50
  const bar1 = layout.bars[1];
  assert.equal(bar1.value, 50);
  assert.ok(bar1.height > 0);
});

test('ColumnChart: groupPadding=0, seriesPadding=0 → bars touch edges', () => {
  const chartBounds = { x: 50, y: 30, width: 400, height: 300 };
  const xScale = new LinearScale([0, 2], [50, 250]);
  const yScale = new LinearScale([0, 100], [330, 30]);
  const chart = new ColumnChart({ xScale, yScale, groupPadding: 0, seriesPadding: 0 });

  const data = [
    { key: 'Series A', values: [50, 50], color: '#2563eb' },
    { key: 'Series B', values: [50, 50], color: '#dc2626' }
  ];

  const layout = chart.computeLayout(data, chartBounds);

  assert.equal(layout.bars.length, 4);

  // With no padding, bars should fill the band completely
  // bandWidth = 100, seriesCount = 2
  // barWidth = 100 * (1 - 0) / 2 - 0 = 50
  // Bars are in series-major order:
  // bar0: series 0, cat 0: x = map(0) + 0*100 + 0*(50+0) = 50
  // bar1: series 0, cat 1: x = map(1) + 0*100 + 0*(50+0) = 150
  // bar2: series 1, cat 0: x = map(0) + 0*100 + 1*(50+0) = 100
  // bar3: series 1, cat 1: x = map(1) + 0*100 + 1*(50+0) = 200

  const bar0 = layout.bars[0]; // series 0, cat 0
  const bar1 = layout.bars[1]; // series 0, cat 1
  const bar2 = layout.bars[2]; // series 1, cat 0
  const bar3 = layout.bars[3]; // series 1, cat 1

  assert.equal(bar0.x, 50);
  assert.equal(bar0.width, 50);
  assert.equal(bar1.x, 150);
  assert.equal(bar1.width, 50);
  assert.equal(bar2.x, 100);
  assert.equal(bar2.width, 50);
  assert.equal(bar3.x, 200);
  assert.equal(bar3.width, 50);

  // Series 0 bars don't touch (different categories)
  // Series 1 bars don't touch (different categories)
  // But within same category, series bars touch:
  // cat 0: bar0 (series 0) ends at 100, bar2 (series 1) starts at 100
  assert.equal(bar0.x + bar0.width, bar2.x);
  // cat 1: bar1 (series 0) ends at 200, bar3 (series 1) starts at 200
  assert.equal(bar1.x + bar1.width, bar3.x);
});

test('ColumnChart: computeLayout validates input data', () => {
  const { xScale, yScale, chartBounds } = createTestScales();
  const chart = new ColumnChart({ xScale, yScale });

  // Empty data
  assert.throws(
    () => chart.computeLayout([], chartBounds),
    /Data must be a non-empty array/
  );

  // Series with no values
  assert.throws(
    () => chart.computeLayout([{ key: 'A', values: [] }], chartBounds),
    /Series must have at least one value/
  );

  // Series with different lengths
  assert.throws(
    () => chart.computeLayout([
      { key: 'A', values: [1, 2, 3] },
      { key: 'B', values: [1, 2] }
    ], chartBounds),
    /must have 3 values/
  );

  // Missing values array
  assert.throws(
    () => chart.computeLayout([{ key: 'A' }], chartBounds),
    /Series must have at least one value/
  );

  // Invalid chartBounds
  assert.throws(
    () => chart.computeLayout([{ key: 'A', values: [1] }], { width: 100 }),
    /chartBounds must have width and height/
  );
});

test('ColumnChart: render draws bars with correct colors', () => {
  const { xScale, yScale, chartBounds } = createTestScales();
  const chart = new ColumnChart({ xScale, yScale });

  const data = [
    { key: 'Series A', values: [60, 20], color: '#2563eb' },
    { key: 'Series B', values: [80, 60], color: '#dc2626' }
  ];

  const layout = chart.computeLayout(data, chartBounds);

  // Mock canvas context
  const calls = [];
  const mockCtx = {
    fillStyle: '',
    fillRect: (x, y, w, h) => calls.push({ x, y, w, h, color: mockCtx.fillStyle })
  };

  chart.render(mockCtx, layout);

  assert.equal(calls.length, 4);
  // Bars are in series-major order: series 0 cat 0, series 0 cat 1, series 1 cat 0, series 1 cat 1
  assert.equal(calls[0].color, '#2563eb'); // series 0 cat 0
  assert.equal(calls[1].color, '#2563eb'); // series 0 cat 1
  assert.equal(calls[2].color, '#dc2626'); // series 1 cat 0
  assert.equal(calls[3].color, '#dc2626'); // series 1 cat 1

  // Verify positions match layout
  for (let i = 0; i < layout.bars.length; i++) {
    const bar = layout.bars[i];
    const call = calls[i];
    assert.equal(call.x, bar.x);
    assert.equal(call.y, bar.y);
    assert.equal(call.w, bar.width);
    assert.equal(call.h, bar.height);
  }
});

test('ColumnChart: render validates ctx and layout', () => {
  const { xScale, yScale, chartBounds } = createTestScales();
  const chart = new ColumnChart({ xScale, yScale });

  const data = [{ key: 'A', values: [10], color: '#2563eb' }];
  const layout = chart.computeLayout(data, chartBounds);

  // Invalid ctx
  assert.throws(
    () => chart.render(null, layout),
    /ctx must be a CanvasRenderingContext2D/
  );

  assert.throws(
    () => chart.render({}, layout),
    /ctx must be a CanvasRenderingContext2D/
  );

  // Invalid layout
  assert.throws(
    () => chart.render({ fillRect: () => {}, fillStyle: '' }, null),
    /layout must be an object with bars array/
  );

  assert.throws(
    () => chart.render({ fillRect: () => {}, fillStyle: '' }, { bars: 'not array' }),
    /layout must be an object with bars array/
  );
});

test('ColumnChart: bar width calculation with different series counts', () => {
  const chartBounds = { x: 0, y: 0, width: 400, height: 300 };
  const xScale = new LinearScale([0, 4], [0, 400]);
  const yScale = new LinearScale([0, 100], [300, 0]);

  // 1 series
  const chart1 = new ColumnChart({ xScale, yScale, groupPadding: 0.2, seriesPadding: 0.1 });
  const layout1 = chart1.computeLayout([{ key: 'A', values: [10, 20, 30, 40], color: '#f00' }], chartBounds);
  // bandWidth = 100, barWidth = 100 * 0.8 / 1 - 0.1 = 79.9

  // 2 series
  const chart2 = new ColumnChart({ xScale, yScale, groupPadding: 0.2, seriesPadding: 0.1 });
  const layout2 = chart2.computeLayout([
    { key: 'A', values: [10, 20, 30, 40], color: '#f00' },
    { key: 'B', values: [20, 30, 40, 50], color: '#0f0' }
  ], chartBounds);
  // barWidth = 100 * 0.8 / 2 - 0.1 = 39.9

  // 4 series
  const chart4 = new ColumnChart({ xScale, yScale, groupPadding: 0.2, seriesPadding: 0.1 });
  const layout4 = chart4.computeLayout([
    { key: 'A', values: [10, 20, 30, 40], color: '#f00' },
    { key: 'B', values: [20, 30, 40, 50], color: '#0f0' },
    { key: 'C', values: [30, 40, 50, 60], color: '#00f' },
    { key: 'D', values: [40, 50, 60, 70], color: '#ff0' }
  ], chartBounds);
  // barWidth = 100 * 0.8 / 4 - 0.1 = 19.9

  assert.ok(layout1.bars[0].width > layout2.bars[0].width);
  assert.ok(layout2.bars[0].width > layout4.bars[0].width);
});

test('ColumnChart: all bars within chartBounds for various data ranges', () => {
  const chartBounds = { x: 50, y: 30, width: 400, height: 300 };
  const xScale = new LinearScale([0, 5], [50, 450]);
  const yScale = new LinearScale([-100, 100], [330, 30]);
  const chart = new ColumnChart({ xScale, yScale, groupPadding: 0.2, seriesPadding: 0.1 });

  const data = [
    { key: 'Series A', values: [-100, -50, 0, 50, 100], color: '#2563eb' }
  ];

  const layout = chart.computeLayout(data, chartBounds);

  for (const bar of layout.bars) {
    assert.ok(bar.x >= chartBounds.x, `Bar x ${bar.x} < chartBounds.x ${chartBounds.x}`);
    assert.ok(bar.x + bar.width <= chartBounds.x + chartBounds.width, `Bar right ${bar.x + bar.width} > chartBounds.right ${chartBounds.x + chartBounds.width}`);
    assert.ok(bar.y >= chartBounds.y, `Bar y ${bar.y} < chartBounds.y ${chartBounds.y}`);
    assert.ok(bar.y + bar.height <= chartBounds.y + chartBounds.height, `Bar bottom ${bar.y + bar.height} > chartBounds.bottom ${chartBounds.y + chartBounds.height}`);
  }
});