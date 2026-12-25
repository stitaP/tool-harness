import test from 'node:test';
import assert from 'node:assert/strict';
import { LinearScale, TimeScale } from '../../src/charts/scales.js';
import { ScatterChart } from '../../src/charts/scatter-chart.js';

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
    font: '',
    textAlign: '',
    beginPath: () => calls.push('beginPath'),
    moveTo: (x, y) => calls.push({ name: 'moveTo', args: [x, y] }),
    lineTo: (x, y) => calls.push({ name: 'lineTo', args: [x, y] }),
    arc: (x, y, r, s, e) => calls.push({ name: 'arc', args: [x, y, r, s, e] }),
    closePath: () => calls.push('closePath'),
    fill: () => calls.push({ name: 'fill', fillStyle: ctx.fillStyle }),
    stroke: (path) => calls.push({ name: 'stroke', strokeStyle: ctx.strokeStyle, lineWidth: ctx.lineWidth, path }),
    fillText: (text, x, y) => calls.push({ name: 'fillText', args: [text, x, y] }),
  };
  return ctx;
}

test('ScatterChart: constructor requires valid scales', () => {
  assert.throws(() => new ScatterChart({ xScale: null, yScale }), /xScale must be a Scale instance/);
  assert.throws(() => new ScatterChart({ xScale, yScale: null }), /yScale must be a Scale instance/);
  assert.throws(() => new ScatterChart({ xScale: {}, yScale }), /xScale must be a Scale instance/);
  assert.throws(() => new ScatterChart({ xScale, yScale: {} }), /yScale must be a Scale instance/);
});

test('ScatterChart: constructor sets defaults', () => {
  const chart = new ScatterChart({ xScale, yScale });
  assert.ok(chart instanceof ScatterChart);
  assert.equal(chart.defaultRadius, 4);
  assert.equal(chart.trendlineOptions.enabled, true);
  assert.equal(chart.trendlineOptions.color, '#64748b');
  assert.equal(chart.trendlineOptions.lineWidth, 2);
});

test('ScatterChart: constructor accepts custom options', () => {
  const chart = new ScatterChart({
    xScale,
    yScale,
    defaultRadius: 6,
    trendlineOptions: { enabled: false, color: '#ff0000', lineWidth: 3 },
  });
  assert.equal(chart.defaultRadius, 6);
  assert.equal(chart.trendlineOptions.enabled, false);
  assert.equal(chart.trendlineOptions.color, '#ff0000');
  assert.equal(chart.trendlineOptions.lineWidth, 3);
});

test('ScatterChart.leastSquaresFit: perfect linear [(1,2),(2,4),(3,6)] → slope=2, intercept=0, r2=1', () => {
  const points = [{ x: 1, y: 2 }, { x: 2, y: 4 }, { x: 3, y: 6 }];
  const result = ScatterChart.leastSquaresFit(points);
  assert.equal(result.slope, 2);
  assert.equal(result.intercept, 0);
  assert.equal(result.r2, 1);
});

test('ScatterChart.leastSquaresFit: perfect linear [(1,1),(2,2),(3,3),(4,4)] → slope=1, intercept=0, r2=1', () => {
  const points = [{ x: 1, y: 1 }, { x: 2, y: 2 }, { x: 3, y: 3 }, { x: 4, y: 4 }];
  const result = ScatterChart.leastSquaresFit(points);
  assert.equal(result.slope, 1);
  assert.equal(result.intercept, 0);
  assert.equal(result.r2, 1);
});

test('ScatterChart.leastSquaresFit: points with noise → r2 < 1', () => {
  const points = [{ x: 1, y: 2.1 }, { x: 2, y: 3.9 }, { x: 3, y: 6.2 }, { x: 4, y: 7.8 }];
  const result = ScatterChart.leastSquaresFit(points);
  assert.ok(result.r2 < 1);
  assert.ok(result.r2 > 0.9);
  assert.ok(Number.isFinite(result.slope));
  assert.ok(Number.isFinite(result.intercept));
});

test('ScatterChart.leastSquaresFit: single point throws', () => {
  assert.throws(() => ScatterChart.leastSquaresFit([{ x: 1, y: 2 }]), /At least 2 points are required/);
});

test('ScatterChart.leastSquaresFit: empty array throws', () => {
  assert.throws(() => ScatterChart.leastSquaresFit([]), /At least 2 points are required/);
});

test('ScatterChart.leastSquaresFit: non-finite coordinates throw', () => {
  assert.throws(
    () => ScatterChart.leastSquaresFit([{ x: 1, y: 2 }, { x: NaN, y: 4 }]),
    /All point coordinates must be finite numbers/,
  );
  assert.throws(
    () => ScatterChart.leastSquaresFit([{ x: 1, y: 2 }, { x: Infinity, y: 4 }]),
    /All point coordinates must be finite numbers/,
  );
});

test('ScatterChart.leastSquaresFit: identical x values throws', () => {
  assert.throws(
    () => ScatterChart.leastSquaresFit([{ x: 1, y: 2 }, { x: 1, y: 4 }, { x: 1, y: 6 }]),
    /all x values are identical/,
  );
});

test('ScatterChart.computeLayout: maps points correctly with xScale [0,4]→[0,300], yScale [0,8]→[300,0]', () => {
  const chart = new ScatterChart({ xScale, yScale, trendlineOptions: { enabled: false } });
  const points = [{ x: 1, y: 2 }, { x: 2, y: 4 }, { x: 3, y: 6 }];
  const layout = chart.computeLayout(points, bounds);

  assert.equal(layout.points.length, 3);
  // x=1 → 75, y=2 → 225
  assert.equal(layout.points[0].x, 75);
  assert.equal(layout.points[0].y, 225);
  assert.equal(layout.points[0].originalIndex, 0);
  // x=2 → 150, y=4 → 150
  assert.equal(layout.points[1].x, 150);
  assert.equal(layout.points[1].y, 150);
  assert.equal(layout.points[1].originalIndex, 1);
  // x=3 → 225, y=6 → 75
  assert.equal(layout.points[2].x, 225);
  assert.equal(layout.points[2].y, 75);
  assert.equal(layout.points[2].originalIndex, 2);
});

test('ScatterChart.computeLayout: uses defaultRadius when not specified', () => {
  const chart = new ScatterChart({ xScale, yScale, defaultRadius: 5, trendlineOptions: { enabled: false } });
  const layout = chart.computeLayout([{ x: 1, y: 2 }], bounds);
  assert.equal(layout.points[0].radius, 5);
});

test('ScatterChart.computeLayout: uses point-specific radius when specified', () => {
  const chart = new ScatterChart({ xScale, yScale, defaultRadius: 5, trendlineOptions: { enabled: false } });
  const layout = chart.computeLayout([{ x: 1, y: 2, radius: 8 }], bounds);
  assert.equal(layout.points[0].radius, 8);
});

test('ScatterChart.computeLayout: uses default color when not specified', () => {
  const chart = new ScatterChart({ xScale, yScale, trendlineOptions: { enabled: false } });
  const layout = chart.computeLayout([{ x: 1, y: 2 }], bounds);
  assert.equal(layout.points[0].color, '#2563eb');
});

test('ScatterChart.computeLayout: uses point-specific color when specified', () => {
  const chart = new ScatterChart({ xScale, yScale, trendlineOptions: { enabled: false } });
  const layout = chart.computeLayout([{ x: 1, y: 2, color: '#ff0000' }], bounds);
  assert.equal(layout.points[0].color, '#ff0000');
});

test('ScatterChart.computeLayout: includes label when specified', () => {
  const chart = new ScatterChart({ xScale, yScale, trendlineOptions: { enabled: false } });
  const layout = chart.computeLayout([{ x: 1, y: 2, label: 'Point A' }], bounds);
  assert.equal(layout.points[0].label, 'Point A');
});

test('ScatterChart.computeLayout: throws on non-finite point coordinates', () => {
  const chart = new ScatterChart({ xScale, yScale });
  assert.throws(
    () => chart.computeLayout([{ x: 1, y: 2 }, { x: NaN, y: 4 }], bounds),
    /Point at index 1 has non-finite coordinates/,
  );
});

test('ScatterChart.computeLayout: throws on non-array points', () => {
  const chart = new ScatterChart({ xScale, yScale });
  assert.throws(() => chart.computeLayout('not an array', bounds), /points must be an array/);
});

test('ScatterChart.computeLayout: computes trendline with correct slope, intercept, r2', () => {
  const chart = new ScatterChart({ xScale, yScale });
  const points = [{ x: 1, y: 2 }, { x: 2, y: 4 }, { x: 3, y: 6 }];
  const layout = chart.computeLayout(points, bounds);

  assert.ok(layout.trendline);
  assert.equal(layout.trendline.slope, 2);
  assert.equal(layout.trendline.intercept, 0);
  assert.equal(layout.trendline.r2, 1);
  assert.ok(layout.trendline.path);
  assert.equal(typeof layout.trendline.path.moveTo, 'function');
  assert.equal(typeof layout.trendline.path.lineTo, 'function');
});

test('ScatterChart.computeLayout: trendline path goes from (0,300) to (300,0) in pixel coords', () => {
  const chart = new ScatterChart({ xScale, yScale });
  const points = [{ x: 1, y: 2 }, { x: 2, y: 4 }, { x: 3, y: 6 }];
  const layout = chart.computeLayout(points, bounds);

  // The trendline is y = 2x, so at x=0, y=0 → pixel (0, 300); at x=4, y=8 → pixel (300, 0).
  assert.equal(layout.trendline.slope, 2);
  assert.equal(layout.trendline.intercept, 0);
  assert.equal(layout.trendline.path.x, 0);
  assert.equal(layout.trendline.path.y, 300);
  assert.equal(layout.trendline.path.x2, 300);
  assert.equal(layout.trendline.path.y2, 0);
});

test('ScatterChart.computeLayout: no trendline when disabled', () => {
  const chart = new ScatterChart({ xScale, yScale, trendlineOptions: { enabled: false } });
  const layout = chart.computeLayout([{ x: 1, y: 2 }, { x: 2, y: 4 }, { x: 3, y: 6 }], bounds);
  assert.equal(layout.trendline, undefined);
});

test('ScatterChart.computeLayout: no trendline with single point', () => {
  const chart = new ScatterChart({ xScale, yScale });
  const layout = chart.computeLayout([{ x: 1, y: 2 }], bounds);
  assert.equal(layout.trendline, undefined);
});

test('ScatterChart.computeLayout: no trendline with empty array', () => {
  const chart = new ScatterChart({ xScale, yScale });
  const layout = chart.computeLayout([], bounds);
  assert.equal(layout.trendline, undefined);
  assert.equal(layout.points.length, 0);
});

test('ScatterChart.render: draws points and trendline', () => {
  const chart = new ScatterChart({ xScale, yScale });
  const points = [{ x: 1, y: 2 }, { x: 2, y: 4 }, { x: 3, y: 6 }];
  const layout = chart.computeLayout(points, bounds);

  const calls = [];
  const ctx = makeCtx(calls);
  chart.render(ctx, layout);

  assert.ok(calls.includes('save'));
  assert.ok(calls.includes('restore'));
  const arcCalls = calls.filter((c) => c && c.name === 'arc');
  assert.equal(arcCalls.length, 3);
  const moveToCalls = calls.filter((c) => c && c.name === 'moveTo');
  const lineToCalls = calls.filter((c) => c && c.name === 'lineTo');
  assert.equal(moveToCalls.length, 1);
  assert.equal(lineToCalls.length, 1);
  assert.deepEqual(moveToCalls[0].args, [0, 300]);
  assert.deepEqual(lineToCalls[0].args, [300, 0]);
  const strokeCalls = calls.filter((c) => c && c.name === 'stroke');
  assert.equal(strokeCalls.length, 1);
});

test('ScatterChart.render: does not draw trendline when disabled', () => {
  const chart = new ScatterChart({ xScale, yScale, trendlineOptions: { enabled: false } });
  const layout = chart.computeLayout([{ x: 1, y: 2 }, { x: 2, y: 4 }, { x: 3, y: 6 }], bounds);

  const calls = [];
  const ctx = makeCtx(calls);
  chart.render(ctx, layout);

  const strokeCalls = calls.filter((c) => c && c.name === 'stroke');
  assert.equal(strokeCalls.length, 0);
});

test('ScatterChart.render: throws on invalid context', () => {
  const chart = new ScatterChart({ xScale, yScale });
  const layout = chart.computeLayout([{ x: 1, y: 2 }], bounds);
  assert.throws(() => chart.render(null, layout), /A valid CanvasRenderingContext2D is required/);
  assert.throws(() => chart.render({}, layout), /A valid CanvasRenderingContext2D is required/);
});

test('ScatterChart.getNearestPoint: returns nearest point', () => {
  const chart = new ScatterChart({ xScale, yScale });
  const points = [{ x: 1, y: 2 }, { x: 2, y: 4 }, { x: 3, y: 6 }];
  const layout = chart.computeLayout(points, bounds);

  // Click at (150, 150) which is exactly point (2,4) at index 1
  const nearest = chart.getNearestPoint(150, 150, layout);
  assert.ok(nearest);
  assert.equal(nearest.originalIndex, 1);
  assert.equal(nearest.x, 150);
  assert.equal(nearest.y, 150);
});

test('ScatterChart.getNearestPoint: returns null for empty layout', () => {
  const chart = new ScatterChart({ xScale, yScale });
  assert.equal(chart.getNearestPoint(100, 100, { points: [] }), null);
});

test('ScatterChart.getNearestPoint: returns null for undefined/null layout', () => {
  const chart = new ScatterChart({ xScale, yScale });
  assert.equal(chart.getNearestPoint(100, 100, undefined), null);
  assert.equal(chart.getNearestPoint(100, 100, null), null);
});

test('ScatterChart.getNearestPoint: returns null for layout without points', () => {
  const chart = new ScatterChart({ xScale, yScale });
  assert.equal(chart.getNearestPoint(100, 100, {}), null);
});

test('ScatterChart: works with TimeScale for x-axis', () => {
  const timeScale = new TimeScale([new Date('2024-01-01'), new Date('2024-01-04')], [0, 300]);
  const chart = new ScatterChart({ xScale: timeScale, yScale, trendlineOptions: { enabled: false } });
  const points = [
    { x: new Date('2024-01-01').getTime(), y: 2 },
    { x: new Date('2024-01-02').getTime(), y: 4 },
    { x: new Date('2024-01-03').getTime(), y: 6 },
  ];
  const layout = chart.computeLayout(points, bounds);
  assert.equal(layout.points.length, 3);
  assert.ok(Number.isFinite(layout.points[0].x));
  assert.ok(Number.isFinite(layout.points[0].y));
});
