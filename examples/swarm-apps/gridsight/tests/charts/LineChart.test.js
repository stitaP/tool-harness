import test from 'node:test';
import assert from 'node:assert/strict';
import { LinearScale, TimeScale } from '../../src/charts/scales.js';
import { LineChart } from '../../src/charts/LineChart.js';

const xScale = new LinearScale([0, 4], [0, 300]);
const yScale = new LinearScale([0, 8], [300, 0]);
const bounds = { left: 0, top: 0, right: 300, bottom: 300 };

function makeCtx(calls) {
  const ctx = {
    save: () => calls.push('save'),
    restore: () => calls.push('restore'),
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineJoin: '',
    lineCap: '',
    font: '',
    textAlign: '',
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

test('LineChart: constructor requires valid scales', () => {
  assert.throws(() => new LineChart({ xScale: null, yScale }), /xScale must be a Scale instance/);
  assert.throws(() => new LineChart({ xScale, yScale: null }), /yScale must be a Scale instance/);
  assert.throws(() => new LineChart({ xScale: {}, yScale }), /xScale must be a Scale instance/);
  assert.throws(() => new LineChart({ xScale, yScale: {} }), /yScale must be a Scale instance/);
});

test('LineChart: constructor sets defaults', () => {
  const chart = new LineChart({ xScale, yScale });
  assert.ok(chart instanceof LineChart);
  assert.equal(chart.tension, 0);
  assert.equal(chart.pointStyle, 'circle');
  assert.equal(chart.pointRadius, 4);
  assert.equal(chart.strokeColor, '#2563eb');
  assert.equal(chart.lineWidth, 2);
  assert.equal(chart.lineJoin, 'round');
  assert.equal(chart.lineCap, 'round');
  assert.equal(chart.pointColor, '#2563eb');
});

test('LineChart: constructor accepts custom options', () => {
  const chart = new LineChart({
    xScale,
    yScale,
    tension: 0.5,
    pointStyle: 'square',
    pointRadius: 6,
    strokeColor: '#ff0000',
    lineWidth: 3,
    lineJoin: 'miter',
    lineCap: 'butt',
    pointColor: '#00ff00',
  });
  assert.equal(chart.tension, 0.5);
  assert.equal(chart.pointStyle, 'square');
  assert.equal(chart.pointRadius, 6);
  assert.equal(chart.strokeColor, '#ff0000');
  assert.equal(chart.lineWidth, 3);
  assert.equal(chart.lineJoin, 'miter');
  assert.equal(chart.lineCap, 'butt');
  assert.equal(chart.pointColor, '#00ff00');
});

test('LineChart: tension must be non-negative', () => {
  assert.throws(() => new LineChart({ xScale, yScale, tension: -1 }), /tension must be a non-negative number/);
});

test('LineChart: pointStyle must be circle or square', () => {
  assert.throws(() => new LineChart({ xScale, yScale, pointStyle: 'triangle' }), /pointStyle must be "circle" or "square"/);
});

test('LineChart.computeLayout: maps points correctly with xScale [0,4]→[0,300], yScale [0,8]→[300,0]', () => {
  const chart = new LineChart({ xScale, yScale, tension: 0 });
  const data = [{ x: 1, y: 2 }, { x: 2, y: 4 }, { x: 3, y: 6 }];
  const layout = chart.computeLayout(data, bounds);

  assert.equal(layout.points.length, 3);
  // x=1 → 75, y=2 → 225
  assert.equal(layout.points[0].x, 75);
  assert.equal(layout.points[0].y, 225);
  assert.equal(layout.points[0].index, 0);
  // x=2 → 150, y=4 → 150
  assert.equal(layout.points[1].x, 150);
  assert.equal(layout.points[1].y, 150);
  assert.equal(layout.points[1].index, 1);
  // x=3 → 225, y=6 → 75
  assert.equal(layout.points[2].x, 225);
  assert.equal(layout.points[2].y, 75);
  assert.equal(layout.points[2].index, 2);
});

test('LineChart.computeLayout: straight line segments between points (tension=0)', () => {
  const chart = new LineChart({ xScale, yScale, tension: 0 });
  const data = [{ x: 0, y: 0 }, { x: 2, y: 4 }, { x: 4, y: 0 }];
  const layout = chart.computeLayout(data, bounds);

  assert.equal(layout.points.length, 3);
  // Should have 1 segment with 3 points
  assert.equal(layout.segments.length, 1);
  assert.equal(layout.segments[0].length, 3);

  // Check path uses lineTo for straight lines
  const path = layout.paths[0];
  const lineToCalls = path.commands.filter(c => c.type === 'lineTo');
  assert.equal(lineToCalls.length, 2);
});

test('LineChart.computeLayout: smooth curve with tension=0.5', () => {
  const chart = new LineChart({ xScale, yScale, tension: 0.5 });
  const data = [{ x: 0, y: 0 }, { x: 2, y: 4 }, { x: 4, y: 0 }];
  const layout = chart.computeLayout(data, bounds);

  assert.equal(layout.points.length, 3);
  // Should have bezierCurveTo commands for smooth curve
  const path = layout.paths[0];
  const bezierCalls = path.commands.filter(c => c.type === 'bezierCurveTo');
  assert.ok(bezierCalls.length > 0, 'Should have bezierCurveTo commands for smooth curve');
});

test('LineChart.computeLayout: missing data (null) creates gaps', () => {
  const chart = new LineChart({ xScale, yScale, tension: 0 });
  const data = [{ x: 0, y: 0 }, null, { x: 4, y: 0 }];
  const layout = chart.computeLayout(data, bounds);

  // Should have 2 points (null is skipped)
  assert.equal(layout.points.length, 2);
  // Should have 2 segments (gap created by null)
  assert.equal(layout.segments.length, 2);
  assert.equal(layout.segments[0].length, 1);
  assert.equal(layout.segments[1].length, 1);
});

test('LineChart.computeLayout: throws on non-array data', () => {
  const chart = new LineChart({ xScale, yScale });
  assert.throws(() => chart.computeLayout('not an array'), /data must be an array/);
});

test('LineChart.computeLayout: throws on non-finite coordinates', () => {
  const chart = new LineChart({ xScale, yScale });
  assert.throws(
    () => chart.computeLayout([{ x: 1, y: 2 }, { x: NaN, y: 4 }], bounds),
    /Point at index 1 has non-finite coordinates/,
  );
});

test('LineChart.computeLayout: throws on non-numeric x/y', () => {
  const chart = new LineChart({ xScale, yScale });
  assert.throws(
    () => chart.computeLayout([{ x: 'a', y: 2 }], bounds),
    /must have numeric x and y properties/,
  );
});

test('LineChart.render: draws line and points', () => {
  const chart = new LineChart({ xScale, yScale, tension: 0 });
  const data = [{ x: 0, y: 0 }, { x: 2, y: 4 }, { x: 4, y: 0 }];
  const layout = chart.computeLayout(data, bounds);

  const calls = [];
  const ctx = makeCtx(calls);
  chart.render(ctx, layout);

  assert.ok(calls.includes('save'));
  assert.ok(calls.includes('restore'));

  // Check line was drawn
  const moveToCalls = calls.filter((c) => c && c.name === 'moveTo');
  const lineToCalls = calls.filter((c) => c && c.name === 'lineTo');
  assert.ok(moveToCalls.length >= 1, 'Should have moveTo calls');
  assert.ok(lineToCalls.length >= 1, 'Should have lineTo calls');

  // Check points were drawn
  const arcCalls = calls.filter((c) => c && c.name === 'arc');
  assert.equal(arcCalls.length, 3, 'Should have 3 arc calls for 3 points');
});

test('LineChart.render: uses square points when pointStyle=square', () => {
  const chart = new LineChart({ xScale, yScale, pointStyle: 'square', tension: 0 });
  const data = [{ x: 2, y: 4 }];
  const layout = chart.computeLayout(data, bounds);

  const calls = [];
  const ctx = makeCtx(calls);
  chart.render(ctx, layout);

  const rectCalls = calls.filter((c) => c && c.name === 'rect');
  assert.equal(rectCalls.length, 1, 'Should have 1 rect call for square point');
});

test('LineChart.render: throws on invalid context', () => {
  const chart = new LineChart({ xScale, yScale });
  const data = [{ x: 1, y: 2 }];
  const layout = chart.computeLayout(data, bounds);
  assert.throws(() => chart.render(null, layout), /A valid CanvasRenderingContext2D is required/);
  assert.throws(() => chart.render({}, layout), /A valid CanvasRenderingContext2D is required/);
});

test('LineChart.getNearestPoint: returns nearest point', () => {
  const chart = new LineChart({ xScale, yScale });
  const data = [{ x: 1, y: 2 }, { x: 2, y: 4 }, { x: 3, y: 6 }];
  const layout = chart.computeLayout(data, bounds);

  // Click at (150, 150) which is exactly point (2,4) at index 1
  const nearest = chart.getNearestPoint(150, 150, layout);
  assert.ok(nearest);
  assert.equal(nearest.index, 1);
  assert.equal(nearest.x, 150);
  assert.equal(nearest.y, 150);
});

test('LineChart.getNearestPoint: returns null for empty layout', () => {
  const chart = new LineChart({ xScale, yScale });
  assert.equal(chart.getNearestPoint(100, 100, { points: [] }), null);
});

test('LineChart.getNearestPoint: returns null for undefined/null layout', () => {
  const chart = new LineChart({ xScale, yScale });
  assert.equal(chart.getNearestPoint(100, 100, undefined), null);
  assert.equal(chart.getNearestPoint(100, 100, null), null);
});

test('LineChart.getNearestPoint: returns null for layout without points', () => {
  const chart = new LineChart({ xScale, yScale });
  assert.equal(chart.getNearestPoint(100, 100, {}), null);
});

test('LineChart.getNearestPoint: respects hitRadius', () => {
  const chart = new LineChart({ xScale, yScale });
  const data = [{ x: 1, y: 2 }];
  const layout = chart.computeLayout(data, bounds);

  // Point is at (75, 225), try to hit at (100, 100) which is far away
  const nearest = chart.getNearestPoint(100, 100, layout, 10);
  assert.equal(nearest, null);
});

test('LineChart.getHit: returns point when clicking near it', () => {
  const chart = new LineChart({ xScale, yScale });
  const data = [{ x: 1, y: 2 }, { x: 2, y: 4 }, { x: 3, y: 6 }];
  const layout = chart.computeLayout(data, bounds);

  // Click at (150, 150) which is exactly point (2,4)
  const hit = chart.getHit(150, 150, layout);
  assert.ok(hit);
  assert.equal(hit.type, 'point');
  assert.equal(hit.point.index, 1);
});

test('LineChart.getHit: returns segment when clicking on line', () => {
  const chart = new LineChart({ xScale, yScale, tension: 0 });
  const data = [{ x: 0, y: 0 }, { x: 4, y: 0 }];
  const layout = chart.computeLayout(data, bounds);

  // Click at (150, 300) which is on the line y=0
  const hit = chart.getHit(150, 300, layout, 10);
  assert.ok(hit);
  assert.equal(hit.type, 'segment');
});

test('LineChart: works with TimeScale for x-axis', () => {
  const timeScale = new TimeScale([new Date('2024-01-01'), new Date('2024-01-04')], [0, 300]);
  const chart = new LineChart({ xScale: timeScale, yScale, tension: 0 });
  const data = [
    { x: new Date('2024-01-01').getTime(), y: 2 },
    { x: new Date('2024-01-02').getTime(), y: 4 },
    { x: new Date('2024-01-03').getTime(), y: 6 },
  ];
  const layout = chart.computeLayout(data, bounds);
  assert.equal(layout.points.length, 3);
  assert.ok(Number.isFinite(layout.points[0].x));
  assert.ok(Number.isFinite(layout.points[0].y));
});

test('LineChart: renders multiple segments with gaps', () => {
  const chart = new LineChart({ xScale, yScale, tension: 0 });
  const data = [{ x: 0, y: 0 }, null, { x: 4, y: 0 }];
  const layout = chart.computeLayout(data, bounds);

  const calls = [];
  const ctx = makeCtx(calls);
  chart.render(ctx, layout);

  // Should have 2 segments, each with its own path
  assert.equal(layout.segments.length, 2);
  assert.equal(layout.paths.length, 2);
});

test('LineChart: curve continuity with multiple points', () => {
  const chart = new LineChart({ xScale, yScale, tension: 0.5 });
  const data = [{ x: 0, y: 0 }, { x: 1, y: 2 }, { x: 2, y: 4 }, { x: 3, y: 6 }, { x: 4, y: 4 }];
  const layout = chart.computeLayout(data, bounds);

  // Should have smooth curve through all points
  const path = layout.paths[0];
  const bezierCalls = path.commands.filter(c => c.type === 'bezierCurveTo');
  assert.ok(bezierCalls.length > 0, 'Should have bezierCurveTo commands for smooth curve');
});

test('LineChart: single point renders as arc', () => {
  const chart = new LineChart({ xScale, yScale, tension: 0 });
  const data = [{ x: 2, y: 4 }];
  const layout = chart.computeLayout(data, bounds);

  const calls = [];
  const ctx = makeCtx(calls);
  chart.render(ctx, layout);

  // Should have moveTo for the point
  const moveToCalls = calls.filter((c) => c && c.name === 'moveTo');
  assert.equal(moveToCalls.length, 1);
});

test('LineChart: empty data array', () => {
  const chart = new LineChart({ xScale, yScale });
  const layout = chart.computeLayout([], bounds);

  assert.equal(layout.points.length, 0);
  assert.equal(layout.segments.length, 0);
  assert.equal(layout.paths.length, 0);
});

test('LineChart: all null data', () => {
  const chart = new LineChart({ xScale, yScale });
  const layout = chart.computeLayout([null, null, null], bounds);

  assert.equal(layout.points.length, 0);
  assert.equal(layout.segments.length, 0);
});