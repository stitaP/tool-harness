import test from 'node:test';
import assert from 'node:assert/strict';
import { PieChart, normalizeAngle } from '../../src/charts/pie-chart.js';

const TAU = Math.PI * 2;
const BOUNDS = { cx: 200, cy: 150, outerRadius: 100 };
const DATA = [
  { label: 'A', value: 30, color: '#111111' },
  { label: 'B', value: 20, color: '#222222' },
  { label: 'C', value: 50, color: '#333333' },
];

function close(actual, expected, tolerance = 0.0001, message = '') {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    message || `expected ${actual} to be within ${tolerance} of ${expected}`,
  );
}

test('computeSlices: values [30,20,50] produce exact radian angles', () => {
  const chart = new PieChart();
  const slices = chart.computeSlices(DATA, BOUNDS);

  assert.equal(slices.length, 3);

  close(slices[0].startAngle, -1.5708);
  // exact math: -π/2 + 30/100·2π = 0.314159 (the card's "0.310" is a typo)
  close(slices[0].endAngle, 0.31416);
  close(slices[1].startAngle, 0.31416);
  close(slices[1].endAngle, 1.5708);
  close(slices[2].startAngle, 1.5708);
  close(slices[2].endAngle, 4.7124);

  // individual slice angles (card values are rounded to 3 decimals)
  close(slices[0].endAngle - slices[0].startAngle, 1.885, 0.001);
  close(slices[1].endAngle - slices[1].startAngle, 1.257, 0.001);
  close(slices[2].endAngle - slices[2].startAngle, 3.142, 0.001);
});

test('computeSlices: slice angles sum to 2π', () => {
  const chart = new PieChart();
  const slices = chart.computeSlices(DATA, BOUNDS);
  const total = slices.reduce((sum, s) => sum + (s.endAngle - s.startAngle), 0);
  close(total, TAU);
  close(slices[slices.length - 1].endAngle - slices[0].startAngle, TAU);
});

test('computeSlices: slices carry label, value and color', () => {
  const chart = new PieChart();
  const slices = chart.computeSlices(DATA, BOUNDS);
  assert.deepEqual(slices.map((s) => s.label), ['A', 'B', 'C']);
  assert.deepEqual(slices.map((s) => s.value), [30, 20, 50]);
  assert.deepEqual(slices.map((s) => s.color), ['#111111', '#222222', '#333333']);
});

test('computeSlices: centroid uses mid angle and 0.7 * outerRadius', () => {
  const chart = new PieChart();
  const slices = chart.computeSlices(DATA, BOUNDS);
  for (const slice of slices) {
    const mid = (slice.startAngle + slice.endAngle) / 2;
    close(slice.centroid.angle, mid);
    close(slice.centroid.radius, 70);
    close(slice.centroid.x, 200 + 70 * Math.cos(mid));
    close(slice.centroid.y, 150 + 70 * Math.sin(mid));
  }
});

test('computeSlices: four equal values give four π/2 slices', () => {
  const chart = new PieChart();
  const data = [1, 2, 3, 4].map((i) => ({ label: `s${i}`, value: 1 }));
  const slices = chart.computeSlices(data, BOUNDS);
  assert.equal(slices.length, 4);
  for (const slice of slices) {
    close(slice.endAngle - slice.startAngle, Math.PI / 2);
  }
  close(slices[0].startAngle, -Math.PI / 2);
  close(slices[3].endAngle, -Math.PI / 2 + TAU);
});

test('computeSlices: single value spans the full 2π', () => {
  const chart = new PieChart();
  const slices = chart.computeSlices([{ label: 'only', value: 100 }], BOUNDS);
  assert.equal(slices.length, 1);
  close(slices[0].endAngle - slices[0].startAngle, TAU);
  close(slices[0].startAngle, -Math.PI / 2);
  close(slices[0].endAngle, -Math.PI / 2 + TAU);
});

test('computeSlices: custom startAngle offset is honoured', () => {
  const chart = new PieChart({ startAngle: 0 });
  const slices = chart.computeSlices(DATA, BOUNDS);
  close(slices[0].startAngle, 0);
  close(slices[0].endAngle, 1.885);
});

test('computeSlices: missing color falls back to the shared palette', () => {
  const chart = new PieChart();
  const slices = chart.computeSlices([{ label: 'x', value: 1 }], BOUNDS);
  assert.equal(typeof slices[0].color, 'string');
  assert.ok(slices[0].color.length > 0);
});

test('validation: empty data, non-positive and non-finite values throw', () => {
  const chart = new PieChart();
  assert.throws(() => chart.computeSlices([], BOUNDS), RangeError);
  assert.throws(() => chart.computeSlices(null, BOUNDS), RangeError);
  assert.throws(() => chart.computeSlices([{ label: 'a', value: 0 }], BOUNDS), RangeError);
  assert.throws(() => chart.computeSlices([{ label: 'a', value: -5 }], BOUNDS), RangeError);
  assert.throws(() => chart.computeSlices([{ label: 'a', value: NaN }], BOUNDS), TypeError);
  assert.throws(() => chart.computeSlices([{ label: 'a', value: Infinity }], BOUNDS), TypeError);
  assert.throws(() => chart.computeSlices([{ label: 'a', value: '5' }], BOUNDS), TypeError);
});

test('validation: invalid bounds and startAngle throw', () => {
  const chart = new PieChart();
  assert.throws(() => chart.computeSlices(DATA, { cx: 0, cy: 0, outerRadius: 0 }), RangeError);
  assert.throws(() => chart.computeSlices(DATA, { cx: 0, cy: 0, outerRadius: -1 }), RangeError);
  assert.throws(() => chart.computeSlices(DATA, { cx: NaN, cy: 0, outerRadius: 10 }), TypeError);
  assert.throws(() => new PieChart({ startAngle: NaN }), TypeError);
});

test('getSliceAtAngle: boundaries resolve to the slice that ends there', () => {
  const chart = new PieChart();
  chart.computeSlices(DATA, BOUNDS);
  assert.equal(chart.getSliceAtAngle(0.310), 0);
  assert.equal(chart.getSliceAtAngle(0.31416), 0);
  assert.equal(chart.getSliceAtAngle(1.5708), 1);
  assert.equal(chart.getSliceAtAngle(4.7124), 2);
});

test('getSliceAtAngle: interior angles resolve to the containing slice', () => {
  const chart = new PieChart();
  chart.computeSlices(DATA, BOUNDS);
  assert.equal(chart.getSliceAtAngle(0), 0);
  assert.equal(chart.getSliceAtAngle(3.14), 2);
  // the wrap-around boundary belongs to the slice that ends there (slice 2)
  assert.equal(chart.getSliceAtAngle(-Math.PI / 2), 2);
  assert.equal(chart.getSliceAtAngle(Math.PI), 2);
});

test('getSliceAtAngle: normalizes angles into [0, 2π)', () => {
  const chart = new PieChart();
  chart.computeSlices(DATA, BOUNDS);
  assert.equal(chart.getSliceAtAngle(0), chart.getSliceAtAngle(TAU));
  assert.equal(chart.getSliceAtAngle(0), chart.getSliceAtAngle(-TAU));
  assert.equal(chart.getSliceAtAngle(3.14), chart.getSliceAtAngle(3.14 + TAU));
  close(normalizeAngle(-Math.PI / 2), 3 * Math.PI / 2);
  close(normalizeAngle(TAU + 1), 1);
});

test('getSliceAtAngle: returns -1 without slices or for invalid angles', () => {
  const chart = new PieChart();
  assert.equal(chart.getSliceAtAngle(1), -1);
  chart.computeSlices(DATA, BOUNDS);
  assert.equal(chart.getSliceAtAngle(NaN), -1);
  assert.equal(chart.getSliceAtAngle('x'), -1);
});

test('render: draws one filled arc per slice with the slice color', () => {
  const chart = new PieChart();
  const slices = chart.computeSlices(DATA, BOUNDS);
  const calls = [];
  const ctx = {
    fillStyle: '',
    beginPath() { calls.push(['beginPath']); },
    moveTo(x, y) { calls.push(['moveTo', x, y]); },
    arc(cx, cy, r, start, end, ccw) { calls.push(['arc', cx, cy, r, start, end, ccw]); },
    closePath() { calls.push(['closePath']); },
    fill() { calls.push(['fill', this.fillStyle]); },
  };

  chart.render(ctx, slices);

  const arcs = calls.filter((c) => c[0] === 'arc');
  const fills = calls.filter((c) => c[0] === 'fill');
  assert.equal(arcs.length, 3);
  assert.equal(fills.length, 3);
  assert.deepEqual(fills.map((c) => c[1]), ['#111111', '#222222', '#333333']);
  assert.deepEqual(arcs[0].slice(1, 4), [200, 150, 100]);
  close(arcs[0][4], slices[0].startAngle);
  close(arcs[0][5], slices[0].endAngle);
  close(arcs[2][4], slices[2].startAngle);
  close(arcs[2][5], slices[2].endAngle);
});

test('render: rejects a missing context or slice array', () => {
  const chart = new PieChart();
  const slices = chart.computeSlices(DATA, BOUNDS);
  assert.throws(() => chart.render(null, slices), TypeError);
  assert.throws(() => chart.render({}, slices), TypeError);
  assert.throws(() => chart.render({ arc() {}, fill() {} }, null), TypeError);
});
