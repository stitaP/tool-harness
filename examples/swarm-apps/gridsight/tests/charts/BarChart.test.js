import test from 'node:test';
import assert from 'node:assert/strict';
import { LinearScale } from '../../src/charts/scales.js';
import { BarChart } from '../../src/charts/BarChart.js';

/**
 * Mirrors tests/charts/column-chart.test.js with the axes swapped:
 * 400x300 chart, chartBounds {x:50,y:30,width:400,height:300}
 * yScale: band scale for 4 categories [0,4] -> [30, 330] (maps category index to band TOP y)
 * xScale: linear value scale [0,100] -> [50, 450] (left to right)
 */
function createTestScales() {
  const chartBounds = { x: 50, y: 30, width: 400, height: 300 };
  const yScale = new LinearScale([0, 4], [30, 330]);
  const xScale = new LinearScale([0, 100], [50, 450]);
  return { xScale, yScale, chartBounds };
}

/** Mock Canvas 2D context recording fillRect calls. */
function createMockCtx() {
  const calls = [];
  return {
    fillStyle: null,
    fillRect(x, y, w, h) {
      calls.push({ x, y, width: w, height: h, fillStyle: this.fillStyle });
    },
    calls
  };
}

test('BarChart: constructor requires valid xScale and yScale', () => {
  const xScale = new LinearScale([0, 100], [50, 450]);
  const yScale = new LinearScale([0, 4], [30, 330]);

  const chart = new BarChart({ xScale, yScale });
  assert.ok(chart instanceof BarChart);
  assert.equal(chart.mode, 'grouped');

  assert.throws(() => new BarChart({ yScale }), /xScale must be a Scale instance/);
  assert.throws(() => new BarChart({ xScale }), /yScale must be a Scale instance/);
  assert.throws(() => new BarChart({ xScale, yScale, mode: 'diagonal' }), /mode must be 'grouped' or 'stacked'/);
  assert.throws(() => new BarChart({ xScale, yScale, groupPadding: 1.5 }), /groupPadding must be in range \[0, 1\)/);
  assert.throws(() => new BarChart({ xScale, yScale, seriesPadding: -0.1 }), /seriesPadding must be in range \[0, 1\)/);
});

test('BarChart: single series horizontal bars at exact pixel positions', () => {
  const { xScale, yScale, chartBounds } = createTestScales();
  const chart = new BarChart({ xScale, yScale, groupPadding: 0.2, seriesPadding: 0.1 });

  const data = [{ key: 'Only', values: [60, 20, 80, 40], color: '#2563eb' }];
  const layout = chart.computeLayout(data, chartBounds);

  assert.equal(layout.bars.length, 4);

  // yScale: LinearScale([0,4],[30,330]) -> map(0)=30, map(1)=105, bandHeight=75
  // xScale: LinearScale([0,100],[50,450]) -> map(0)=50 (baseline), map(v)=50+4v
  // groupPadding=0.2, seriesCount=1 -> barHeight = 75*0.8/1 - 0.1 = 59.9
  assert.equal(layout.bandHeight, 75);
  assert.equal(layout.barHeight, 59.9);
  assert.equal(layout.baseline, 50);

  // Bar 0 (cat 0, value 60): y = 30 + 0.2*75 = 45; x = 50; width = map(60)-50 = 240
  const bar0 = layout.bars[0];
  assert.equal(bar0.categoryIndex, 0);
  assert.equal(bar0.seriesIndex, 0);
  assert.equal(bar0.value, 60);
  assert.equal(bar0.x, 50);
  assert.equal(bar0.y, 45);
  assert.equal(bar0.width, 240);
  assert.equal(bar0.height, 59.9);

  // Bar 1 (cat 1, value 20): y = 105+15 = 120; width = map(20)-50 = 80
  const bar1 = layout.bars[1];
  assert.equal(bar1.y, 120);
  assert.equal(bar1.x, 50);
  assert.equal(bar1.width, 80);

  // Bar 2 (cat 2, value 80): y = 180+15 = 195; width = map(80)-50 = 320
  const bar2 = layout.bars[2];
  assert.equal(bar2.y, 195);
  assert.equal(bar2.width, 320);

  // Bar 3 (cat 3, value 40): y = 255+15 = 270; width = map(40)-50 = 160
  const bar3 = layout.bars[3];
  assert.equal(bar3.y, 270);
  assert.equal(bar3.width, 160);
});

test('BarChart: grouped bars with 3 series at exact pixel positions', () => {
  const { xScale, yScale, chartBounds } = createTestScales();
  const chart = new BarChart({ xScale, yScale, groupPadding: 0.2, seriesPadding: 0.1 });

  const data = [
    { key: 'A', values: [60, 20, 80, 40], color: '#2563eb' },
    { key: 'B', values: [80, 60, 40, 20], color: '#dc2626' },
    { key: 'C', values: [40, 40, 40, 40], color: '#16a34a' }
  ];
  const layout = chart.computeLayout(data, chartBounds);

  assert.equal(layout.bars.length, 12);

  // bandHeight=75; barHeight = 75*0.8/3 - 0.1 = 19.9
  assert.equal(layout.barHeight, 19.9);

  // Series 0, cat 0: y = 30 + 15 + 0*(19.9+0.1) = 45; width = 240
  const bar0 = layout.bars[0];
  assert.equal(bar0.seriesIndex, 0);
  assert.equal(bar0.y, 45);
  assert.equal(bar0.height, 19.9);
  assert.equal(bar0.width, 240);

  // Series 1, cat 0: y = 30 + 15 + 1*20 = 65; value 80 -> width = 320
  const bar1 = layout.bars[1];
  assert.equal(bar1.seriesIndex, 1);
  assert.equal(bar1.y, 65);
  assert.equal(bar1.height, 19.9);
  assert.equal(bar1.width, 320);

  // Series 2, cat 0: y = 30 + 15 + 2*20 = 85; value 40 -> width = 160
  const bar2 = layout.bars[2];
  assert.equal(bar2.seriesIndex, 2);
  assert.equal(bar2.y, 85);
  assert.equal(bar2.width, 160);

  // Series 2, cat 3: y = 255 + 15 + 2*20 = 310; bottom = 329.9 within bounds (330)
  const bar11 = layout.bars[11];
  assert.equal(bar11.seriesIndex, 2);
  assert.equal(bar11.categoryIndex, 3);
  assert.equal(bar11.y, 310);
  assert.equal(bar11.width, 160);

  // Default palette applied when a series has no color
  const noColor = chart.computeLayout([{ key: 'X', values: [10] }], chartBounds);
  assert.equal(noColor.bars[0].color, '#2563eb');
});

test('BarChart: stacked bars with negative values at exact pixel positions', () => {
  // Value domain [-100,100] -> [50,450]: map(v) = 250 + 2v, baseline = 250
  // Category band scale [0,3] -> [30,330]: bandHeight = 100
  const xScale = new LinearScale([-100, 100], [50, 450]);
  const yScale = new LinearScale([0, 3], [30, 330]);
  const chart = new BarChart({ xScale, yScale, mode: 'stacked', groupPadding: 0.2 });
  const chartBounds = { x: 50, y: 30, width: 400, height: 300 };

  const data = [
    { key: 'A', values: [60, -30, 40], color: '#2563eb' },
    { key: 'B', values: [30, -20, -70], color: '#dc2626' }
  ];
  const layout = chart.computeLayout(data, chartBounds);

  assert.equal(layout.mode, 'stacked');
  assert.equal(layout.bars.length, 6);

  // Stacked: one bar per category, barHeight = 100*0.8 = 80, centered: top = bandTop + 10
  assert.equal(layout.barHeight, 80);

  // Cat 0: A=60 positive: x = map(0) = 250, width = map(60)-map(0) = 120; y = 30+10 = 40
  const bar0 = layout.bars[0];
  assert.equal(bar0.seriesIndex, 0);
  assert.equal(bar0.categoryIndex, 0);
  assert.equal(bar0.x, 250);
  assert.equal(bar0.y, 40);
  assert.equal(bar0.width, 120);
  assert.equal(bar0.height, 80);

  // Cat 0: B=30 stacks right: x = map(60) = 370, width = map(90)-map(60) = 60
  const bar1 = layout.bars[1];
  assert.equal(bar1.seriesIndex, 1);
  assert.equal(bar1.x, 370);
  assert.equal(bar1.width, 60);

  // Cat 1: A=-30 negative stacks left from 0: x = map(-30) = 190, width = 60; y = 130+10 = 140
  const bar2 = layout.bars[2];
  assert.equal(bar2.seriesIndex, 0);
  assert.equal(bar2.categoryIndex, 1);
  assert.equal(bar2.x, 190);
  assert.equal(bar2.y, 140);
  assert.equal(bar2.width, 60);

  // Cat 1: B=-20 stacks further left: x = map(-50) = 150, width = 40
  const bar3 = layout.bars[3];
  assert.equal(bar3.seriesIndex, 1);
  assert.equal(bar3.x, 150);
  assert.equal(bar3.width, 40);

  // Cat 2: A=40: x = 250, width = 80; B=-70: x = map(-70) = 110, width = 140; y = 230+10 = 240
  const bar4 = layout.bars[4];
  assert.equal(bar4.x, 250);
  assert.equal(bar4.width, 80);
  const bar5 = layout.bars[5];
  assert.equal(bar5.x, 110);
  assert.equal(bar5.width, 140);
  assert.equal(bar5.y, 240);
});

test('BarChart: render draws bars with fillRect in layout order', () => {
  const { xScale, yScale, chartBounds } = createTestScales();
  const chart = new BarChart({ xScale, yScale });
  const data = [{ key: 'Only', values: [60, 20], color: '#2563eb' }];
  const layout = chart.computeLayout(data, chartBounds);

  const ctx = createMockCtx();
  chart.render(ctx, layout);

  assert.equal(ctx.calls.length, 2);
  assert.equal(ctx.calls[0].x, 50);
  assert.equal(ctx.calls[0].y, 45);
  assert.equal(ctx.calls[0].width, 240);
  assert.equal(ctx.calls[0].height, 59.9);
  assert.equal(ctx.calls[0].fillStyle, '#2563eb');

  assert.throws(() => chart.render({}, layout), /ctx must be a CanvasRenderingContext2D/);
  assert.throws(() => chart.render(ctx), /No layout and no bound data/);
});

test('BarChart: hit-test returns correct series/index at centers and edges', () => {
  const { xScale, yScale, chartBounds } = createTestScales();
  const chart = new BarChart({ xScale, yScale, groupPadding: 0.2, seriesPadding: 0.1 });
  const data = [
    { key: 'A', values: [60, 20, 80, 40], color: '#2563eb' },
    { key: 'B', values: [80, 60, 40, 20], color: '#dc2626' }
  ];
  const layout = chart.computeLayout(data, chartBounds);

  // Bar (s0,c0): x 50..290, y 45..74.9. Center:
  let hit = chart.hitTest(170, 59.95, layout);
  assert.deepEqual(hit, { seriesIndex: 0, categoryIndex: 0, value: 60, color: '#2563eb' });

  // Exact edges are inclusive: top-left and bottom-right corners
  assert.equal(chart.hitTest(50, 45, layout).seriesIndex, 0);
  assert.equal(chart.hitTest(290, 74.9, layout).categoryIndex, 0);

  // Series 1 bar (s1,c0): x 50..370, y 75..104.9. Center:
  hit = chart.hitTest(210, 89.95, layout);
  assert.equal(hit.seriesIndex, 1);
  assert.equal(hit.value, 80);

  // Just outside every bar -> null
  assert.equal(chart.hitTest(10, 10, layout), null);
  assert.equal(chart.hitTest(45, 60, layout), null);

  // Without a layout argument uses the last computed layout
  assert.equal(chart.hitTest(170, 59.95).seriesIndex, 0);
  assert.equal(chart.hitTest(170, 59.95, null), null);
});

test('BarChart: updates live when bound data changes (setData + render)', () => {
  const { xScale, yScale, chartBounds } = createTestScales();
  const chart = new BarChart({ xScale, yScale });

  chart.setData([{ key: 'Only', values: [60], color: '#2563eb' }]);
  const ctx = createMockCtx();
  chart.render(ctx, chartBounds);
  assert.equal(ctx.calls[0].width, 240);

  // Change the bound data: next render reflects it without recomputing manually
  chart.setData([{ key: 'Only', values: [20], color: '#dc2626' }]);
  const ctx2 = createMockCtx();
  const layout = chart.render(ctx2, chartBounds);
  assert.equal(ctx2.calls[0].width, 80);
  assert.equal(ctx2.calls[0].fillStyle, '#dc2626');
  assert.equal(layout.bars[0].value, 20);

  // Hit-test works on the live layout too
  assert.equal(chart.hitTest(100, 50).value, 20);

  // Invalid data is rejected
  assert.throws(() => chart.setData([]), /non-empty array/);
  assert.throws(
    () => chart.setData([{ key: 'A', values: [1] }, { key: 'B', values: [1, 2] }]),
    /same as first series/
  );
});
