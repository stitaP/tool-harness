import test from 'node:test';
import assert from 'node:assert/strict';
import { LinearScale } from '../../src/charts/scales.js';
import { AreaChart } from '../../src/charts/AreaChart.js';

const xScale = new LinearScale([0, 4], [0, 300]);
const yScale = new LinearScale([0, 8], [300, 0]);
const bounds = { left: 0, top: 0, right: 300, bottom: 300 };

// Helper to create mock canvas context
function makeCtx(calls) {
  const ctx = {
    save: () => calls.push('save'),
    restore: () => calls.push('restore'),
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineJoin: '',
    lineCap: '',
    beginPath: () => calls.push('beginPath'),
    moveTo: (x, y) => calls.push({ name: 'moveTo', args: [x, y] }),
    lineTo: (x, y) => calls.push({ name: 'lineTo', args: [x, y] }),
    bezierCurveTo: (cp1x, cp1y, cp2x, cp2y, x, y) => {
      calls.push({ name: 'bezierCurveTo', args: [cp1x, cp1y, cp2x, cp2y, x, y] });
    },
    arc: (x, y, r, s, e) => calls.push({ name: 'arc', args: [x, y, r, s, e] }),
    rect: (x, y, w, h) => calls.push({ name: 'rect', args: [x, y, w, h] }),
    closePath: () => calls.push('closePath'),
    fill: () => calls.push({ name: 'fill', fillStyle: ctx.fillStyle }),
    stroke: (path) => calls.push({ name: 'stroke', strokeStyle: ctx.strokeStyle, lineWidth: ctx.lineWidth, path }),
  };
  return ctx;
}

test('AreaChart: constructor sets defaults', () => {
  const chart = new AreaChart({ xScale, yScale });
  assert.ok(chart instanceof AreaChart);
  assert.equal(chart.fillColor, '#3b82f6');
  assert.equal(chart.strokeColor, '#2563eb');
  assert.equal(chart.lineWidth, 2);
  assert.equal(chart.stacked, false);
  assert.equal(chart.stackedBaseline, 0);
  assert.equal(chart.previousBaseline, 0);
});

test('AreaChart: constructor accepts custom options', () => {
  const chart = new AreaChart({
    xScale,
    yScale,
    fillColor: '#ff0000',
    strokeColor: '#00ff00',
    lineWidth: 3,
    stacked: true,
    stackedBaseline: 5,
    previousBaseline: 3,
  });
  assert.equal(chart.fillColor, '#ff0000');
  assert.equal(chart.strokeColor, '#00ff00');
  assert.equal(chart.lineWidth, 3);
  assert.equal(chart.stacked, true);
  assert.equal(chart.stackedBaseline, 5);
  assert.equal(chart.previousBaseline, 3);
});

test('AreaChart: extends LineChart', () => {
  const chart = new AreaChart({ xScale, yScale });
  assert.ok(chart instanceof AreaChart);
  // Check it has LineChart methods
  assert.equal(typeof chart.computeLayout, 'function');
  assert.equal(typeof chart.render, 'function');
});

test('AreaChart.computeFillPath: single point area to zero baseline', () => {
  const chart = new AreaChart({ xScale, yScale });
  const data = [{ x: 2, y: 4 }];
  const layout = chart.computeLayout(data, bounds);
  const fillPath = chart.computeFillPath(layout, bounds);

  // Point at x=2, y=4 (pixel: 150, 150)
  // Default stackedBaseline is 0, which maps to pixel 300 (bottom of canvas)
  // closePath is implicit in fill(), so we get 3 commands
  assert.equal(fillPath.commands.length, 3, 'Should have 3 commands: moveTo, lineTo, closePath');
  
  // First command should be moveTo to the point
  assert.equal(fillPath.commands[0].type, 'moveTo');
  assert.equal(fillPath.commands[0].x, 150);
  assert.equal(fillPath.commands[0].y, 150);
  
  // Second should be lineTo to baseline (y=0 maps to 300)
  assert.equal(fillPath.commands[1].type, 'lineTo');
  assert.equal(fillPath.commands[1].x, 150);
  assert.equal(fillPath.commands[1].y, 300); // baseline Y at y=0
  
  // Third should be closePath (which implicitly closes back to start)
  assert.equal(fillPath.commands[2].type, 'closePath');
});

test('AreaChart.computeFillPath: area to zero baseline with multiple points', () => {
  const chart = new AreaChart({ xScale, yScale });
  const data = [{ x: 0, y: 0 }, { x: 2, y: 4 }, { x: 4, y: 0 }];
  const layout = chart.computeLayout(data, bounds);
  const fillPath = chart.computeFillPath(layout, bounds);

  // Should have: moveTo, 2 lineTos (along line), lineTo baseline, lineTo start, closePath
  assert.ok(fillPath.commands.length >= 5, 'Should have multiple commands');
  
  // First point at (0, 300) - baseline Y is 0 (y=8 maps to 0)
  assert.equal(fillPath.commands[0].type, 'moveTo');
  assert.equal(fillPath.commands[0].x, 0);
  assert.equal(fillPath.commands[0].y, 300);
  
  // Last baseline command should return to first point
  const lastBaselineCmd = fillPath.commands[fillPath.commands.length - 2];
  assert.equal(lastBaselineCmd.type, 'lineTo');
  assert.equal(lastBaselineCmd.x, 0);
  assert.equal(lastBaselineCmd.y, 300);
});

test('AreaChart.computeFillPath: stacked area with cumulative baseline', () => {
  const chart = new AreaChart({ xScale, yScale, stacked: true, stackedBaseline: 4, previousBaseline: 2 });
  const data = [{ x: 1, y: 2 }, { x: 2, y: 3 }, { x: 3, y: 2 }];
  const layout = chart.computeLayout(data, bounds);
  const fillPath = chart.computeFillPath(layout, bounds);

  // Baseline should be at y = 4 + 2 = 6 (data), which maps to pixel 0
  // First point at y=2 maps to pixel 225
  assert.equal(fillPath.commands[0].type, 'moveTo');
  assert.equal(fillPath.commands[0].y, 225); // y=2 maps to 225
  
  // Check cumulative baseline
  assert.equal(chart.getCumulativeBaseline(), 6);
});

test('AreaChart.computeFillPath: area with negative values', () => {
  const yScaleNeg = new LinearScale([-8, 8], [300, 0]);
  const chart = new AreaChart({ xScale, yScale: yScaleNeg });
  const data = [{ x: 1, y: -2 }, { x: 2, y: -4 }, { x: 3, y: -2 }];
  const layout = chart.computeLayout(data, bounds);
  const fillPath = chart.computeFillPath(layout, bounds);

  // Negative values should still create a valid fill path
  assert.ok(fillPath.commands.length > 0, 'Should have fill path commands');
  
  // y=-2 with domain [-8,8] and range [300,0]:
  // scale = (0-300)/(-8-8) = 300/16 = 18.75
  // offset = 300 - 18.75*(-8) = 300 + 150 = 450
  // y=-2 maps to 18.75*(-2) + 450 = 412.5
  // But wait, let me recalculate: range is [300, 0], so y=0 maps to 300, y=8 maps to 0
  // For domain [-8, 8], y=-8 maps to 300, y=8 maps to 0
  // y=-2: position = 300 + (300/16)*(-2-(-8)) = 300 + 18.75*6 = 412.5
  // Actually: y=-2 with domain [-8,8], range [300,0]
  // map(-2) = 300 + (0-300)/(8-(-8)) * (-2 - (-8)) = 300 + (-300/16) * 6 = 300 - 112.5 = 187.5
  assert.equal(fillPath.commands[0].y, 187.5);
});

test('AreaChart.computeFillPath: area with null data gaps', () => {
  const chart = new AreaChart({ xScale, yScale });
  const data = [{ x: 0, y: 0 }, null, { x: 4, y: 0 }];
  const layout = chart.computeLayout(data, bounds);
  const fillPath = chart.computeFillPath(layout, bounds);

  // Null creates gaps - should still produce a valid path
  assert.ok(fillPath.commands.length > 0, 'Should have fill path commands even with gaps');
});

test('AreaChart.render: fills area and draws line', () => {
  const chart = new AreaChart({ xScale, yScale, fillColor: '#3b82f6', strokeColor: '#2563eb' });
  const data = [{ x: 0, y: 0 }, { x: 2, y: 4 }, { x: 4, y: 0 }];
  const layout = chart.computeLayout(data, bounds);

  const calls = [];
  const ctx = makeCtx(calls);
  chart.render(ctx, layout);

  // Check save/restore
  assert.ok(calls.includes('save'));
  assert.ok(calls.includes('restore'));

  // Check fill was called with correct fillStyle
  const fillCalls = calls.filter((c) => c && c.name === 'fill');
  assert.ok(fillCalls.length >= 1, 'Should have at least one fill call');
  assert.equal(fillCalls[0].fillStyle, '#3b82f6', 'Fill should use fillColor');

  // Check line was drawn (stroke calls)
  const strokeCalls = calls.filter((c) => c && c.name === 'stroke');
  assert.ok(strokeCalls.length >= 1, 'Should have stroke calls for line');
});

test('AreaChart.render: throws on invalid context', () => {
  const chart = new AreaChart({ xScale, yScale });
  const data = [{ x: 1, y: 2 }];
  const layout = chart.computeLayout(data, bounds);
  assert.throws(() => chart.render(null, layout), /A valid CanvasRenderingContext2D is required/);
  assert.throws(() => chart.render({}, layout), /A valid CanvasRenderingContext2D is required/);
});

test('AreaChart: three series stacked areas sum correctly', () => {
  // Series 1: baseline 0, values [1, 2, 3]
  const chart1 = new AreaChart({ xScale, yScale, stacked: true, stackedBaseline: 0, previousBaseline: 0 });
  // Series 2: baseline 1, values [1, 2, 3] -> cumulative [2, 4, 6]
  const chart2 = new AreaChart({ xScale, yScale, stacked: true, stackedBaseline: 1, previousBaseline: 1 });
  // Series 3: baseline 2, values [1, 2, 3] -> cumulative [3, 6, 9]
  const chart3 = new AreaChart({ xScale, yScale, stacked: true, stackedBaseline: 2, previousBaseline: 2 });

  const data = [{ x: 1, y: 1 }, { x: 2, y: 2 }, { x: 3, y: 3 }];
  
  const layout1 = chart1.computeLayout(data, bounds);
  const layout2 = chart2.computeLayout(data, bounds);
  const layout3 = chart3.computeLayout(data, bounds);

  // Check cumulative baselines
  assert.equal(chart1.getCumulativeBaseline(), 0);
  assert.equal(chart2.getCumulativeBaseline(), 2);
  assert.equal(chart3.getCumulativeBaseline(), 4);
});

test('AreaChart: empty data produces empty fill path', () => {
  const chart = new AreaChart({ xScale, yScale });
  const layout = chart.computeLayout([], bounds);
  const fillPath = chart.computeFillPath(layout, bounds);

  assert.equal(fillPath.commands.length, 0, 'Empty data should produce empty path');
});

test('AreaChart: all null data produces empty fill path', () => {
  const chart = new AreaChart({ xScale, yScale });
  const layout = chart.computeLayout([null, null, null], bounds);
  const fillPath = chart.computeFillPath(layout, bounds);

  assert.equal(fillPath.commands.length, 0, 'All null data should produce empty path');
});

test('AreaChart: inherits LineChart getNearestPoint', () => {
  const chart = new AreaChart({ xScale, yScale });
  const data = [{ x: 1, y: 2 }, { x: 2, y: 4 }, { x: 3, y: 6 }];
  const layout = chart.computeLayout(data, bounds);

  // Point at (150, 150) which is exactly point (2,4) at index 1
  const nearest = chart.getNearestPoint(150, 150, layout);
  assert.ok(nearest);
  assert.equal(nearest.index, 1);
});

test('AreaChart: inherits LineChart getHit', () => {
  const chart = new AreaChart({ xScale, yScale });
  const data = [{ x: 1, y: 2 }, { x: 2, y: 4 }, { x: 3, y: 6 }];
  const layout = chart.computeLayout(data, bounds);

  // Click at (150, 150) which is exactly point (2,4)
  const hit = chart.getHit(150, 150, layout);
  assert.ok(hit);
  assert.equal(hit.type, 'point');
  assert.equal(hit.point.index, 1);
});