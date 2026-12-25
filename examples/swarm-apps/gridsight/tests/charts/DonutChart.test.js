// US00412 — tests for DonutChart (src/charts/DonutChart.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import { DonutChart } from '../../src/charts/DonutChart.js';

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

test('constructor: default innerRadiusRatio is 0.6', () => {
  const chart = new DonutChart();
  assert.equal(chart.innerRadiusRatio, 0.6);
});

test('constructor: custom innerRadiusRatio is accepted', () => {
  const chart = new DonutChart({ innerRadiusRatio: 0.4 });
  assert.equal(chart.innerRadiusRatio, 0.4);
});

test('constructor: innerRadiusRatio must be in [0, 1)', () => {
  assert.throws(() => new DonutChart({ innerRadiusRatio: -0.1 }), RangeError);
  assert.throws(() => new DonutChart({ innerRadiusRatio: 1 }), RangeError);
  assert.throws(() => new DonutChart({ innerRadiusRatio: 1.5 }), RangeError);
  assert.throws(() => new DonutChart({ innerRadiusRatio: NaN }), RangeError);
});

test('constructor: startAngle is passed to parent', () => {
  const chart = new DonutChart({ startAngle: 0 });
  assert.equal(chart.startAngle, 0);
});

test('computeSlices: stores innerRadius based on outerRadius * innerRadiusRatio', () => {
  const chart = new DonutChart({ innerRadiusRatio: 0.6 });
  chart.computeSlices(DATA, BOUNDS);
  assert.equal(chart.innerRadius, 60); // 100 * 0.6
});

test('computeSlices: custom innerRadiusRatio 0.4 gives innerRadius 40', () => {
  const chart = new DonutChart({ innerRadiusRatio: 0.4 });
  chart.computeSlices(DATA, BOUNDS);
  assert.equal(chart.innerRadius, 40); // 100 * 0.4
});

test('computeSlices: produces same slices as PieChart', () => {
  const chart = new DonutChart();
  const slices = chart.computeSlices(DATA, BOUNDS);
  assert.equal(slices.length, 3);
  close(slices[0].startAngle, -1.5708);
  close(slices[0].endAngle, 0.31416);
  close(slices[1].startAngle, 0.31416);
  close(slices[1].endAngle, 1.5708);
  close(slices[2].startAngle, 1.5708);
  close(slices[2].endAngle, 4.7124);
});

test('computeSlices: slice angles sum to 2π', () => {
  const chart = new DonutChart();
  const slices = chart.computeSlices(DATA, BOUNDS);
  const total = slices.reduce((sum, s) => sum + (s.endAngle - s.startAngle), 0);
  close(total, TAU);
});

test('getSliceAtPoint: point in inner cutout returns -1', () => {
  const chart = new DonutChart({ innerRadiusRatio: 0.6 });
  chart.computeSlices(DATA, BOUNDS);
  // Center point (200, 150) is in the cutout (innerRadius = 60)
  assert.equal(chart.getSliceAtPoint(200, 150), -1);
  // Point at radius 30 (inside cutout)
  assert.equal(chart.getSliceAtPoint(230, 150), -1);
});

test('getSliceAtPoint: point outside outer radius returns -1', () => {
  const chart = new DonutChart({ innerRadiusRatio: 0.6 });
  chart.computeSlices(DATA, BOUNDS);
  // Point at radius 150 (outside outerRadius = 100)
  assert.equal(chart.getSliceAtPoint(350, 150), -1);
});

test('getSliceAtPoint: point on ring returns correct slice', () => {
  const chart = new DonutChart({ innerRadiusRatio: 0.6 });
  chart.computeSlices(DATA, BOUNDS);
  // Point at angle 0 (slice 0), radius 80 (between 60 and 100)
  const x = 200 + 80 * Math.cos(0);
  const y = 150 + 80 * Math.sin(0);
  assert.equal(chart.getSliceAtPoint(x, y), 0);
  // Point at angle π/2 (slice 1), radius 80
  const x2 = 200 + 80 * Math.cos(Math.PI / 2);
  const y2 = 150 + 80 * Math.sin(Math.PI / 2);
  assert.equal(chart.getSliceAtPoint(x2, y2), 1);
});

test('getSliceAtPoint: point exactly at inner radius boundary returns -1', () => {
  const chart = new DonutChart({ innerRadiusRatio: 0.6 });
  chart.computeSlices(DATA, BOUNDS);
  // Point exactly at inner radius (60)
  const x = 200 + 60 * Math.cos(0);
  const y = 150 + 60 * Math.sin(0);
  assert.equal(chart.getSliceAtPoint(x, y), -1);
});

test('getSliceAtPoint: point exactly at outer radius boundary returns slice', () => {
  const chart = new DonutChart({ innerRadiusRatio: 0.6 });
  chart.computeSlices(DATA, BOUNDS);
  // Point exactly at outer radius (100)
  const x = 200 + 100 * Math.cos(0);
  const y = 150 + 100 * Math.sin(0);
  assert.equal(chart.getSliceAtPoint(x, y), 0);
});

test('render: draws ring arcs (outer + inner) for each slice', () => {
  const chart = new DonutChart({ innerRadiusRatio: 0.6 });
  const slices = chart.computeSlices(DATA, BOUNDS);
  const calls = [];
  const ctx = {
    fillStyle: '',
    beginPath() { calls.push(['beginPath']); },
    arc(cx, cy, r, start, end, ccw) { calls.push(['arc', cx, cy, r, start, end, ccw]); },
    closePath() { calls.push(['closePath']); },
    fill() { calls.push(['fill', this.fillStyle]); },
    save() { calls.push(['save']); },
    restore() { calls.push(['restore']); },
    fillText() { calls.push(['fillText']); },
    measureText(text) { return { width: text.length * 10 }; },
  };

  chart.render(ctx, slices);

  const arcs = calls.filter((c) => c[0] === 'arc');
  // Each slice should have 2 arcs (outer + inner)
  assert.equal(arcs.length, 6);
  // Check outer arcs use outerRadius (100)
  assert.deepEqual(arcs[0].slice(1, 4), [200, 150, 100]);
  assert.deepEqual(arcs[2].slice(1, 4), [200, 150, 100]);
  assert.deepEqual(arcs[4].slice(1, 4), [200, 150, 100]);
  // Check inner arcs use innerRadius (60) and go counter-clockwise
  assert.deepEqual(arcs[1].slice(1, 4), [200, 150, 60]);
  assert.equal(arcs[1][6], true); // ccw = true
});

test('render: center text with value only', () => {
  const chart = new DonutChart({
    innerRadiusRatio: 0.6,
    centerText: { value: '100' }
  });
  const slices = chart.computeSlices(DATA, BOUNDS);
  const calls = [];
  const ctx = {
    fillStyle: '',
    beginPath() { calls.push(['beginPath']); },
    arc() { calls.push(['arc']); },
    closePath() { calls.push(['closePath']); },
    fill() { calls.push(['fill', this.fillStyle]); },
    save() { calls.push(['save']); },
    restore() { calls.push(['restore']); },
    fillText(text, x, y) { calls.push(['fillText', text, x, y]); },
    measureText(text) { return { width: text.length * 10 }; },
    font: '',
    textAlign: '',
    textBaseline: '',
  };

  chart.render(ctx, slices);

  const fillTextCalls = calls.filter((c) => c[0] === 'fillText');
  assert.ok(fillTextCalls.length > 0);
  assert.equal(fillTextCalls[0][1], '100');
});

test('render: center text with label only', () => {
  const chart = new DonutChart({
    innerRadiusRatio: 0.6,
    centerText: { label: 'Total' }
  });
  const slices = chart.computeSlices(DATA, BOUNDS);
  const calls = [];
  const ctx = {
    fillStyle: '',
    beginPath() { calls.push(['beginPath']); },
    arc() { calls.push(['arc']); },
    closePath() { calls.push(['closePath']); },
    fill() { calls.push(['fill', this.fillStyle]); },
    save() { calls.push(['save']); },
    restore() { calls.push(['restore']); },
    fillText(text, x, y) { calls.push(['fillText', text, x, y]); },
    measureText(text) { return { width: text.length * 10 }; },
    font: '',
    textAlign: '',
    textBaseline: '',
  };

  chart.render(ctx, slices);

  const fillTextCalls = calls.filter((c) => c[0] === 'fillText');
  assert.ok(fillTextCalls.length > 0);
  assert.equal(fillTextCalls[0][1], 'Total');
});

test('render: center text with value and label (two lines)', () => {
  const chart = new DonutChart({
    innerRadiusRatio: 0.6,
    centerText: { value: '100', label: 'Total' }
  });
  const slices = chart.computeSlices(DATA, BOUNDS);
  const calls = [];
  const ctx = {
    fillStyle: '',
    beginPath() { calls.push(['beginPath']); },
    arc() { calls.push(['arc']); },
    closePath() { calls.push(['closePath']); },
    fill() { calls.push(['fill', this.fillStyle]); },
    save() { calls.push(['save']); },
    restore() { calls.push(['restore']); },
    fillText(text, x, y) { calls.push(['fillText', text, x, y]); },
    measureText(text) { return { width: text.length * 10 }; },
    font: '',
    textAlign: '',
    textBaseline: '',
  };

  chart.render(ctx, slices);

  const fillTextCalls = calls.filter((c) => c[0] === 'fillText');
  assert.equal(fillTextCalls.length, 2);
  assert.equal(fillTextCalls[0][1], '100');
  assert.equal(fillTextCalls[1][1], 'Total');
});

test('render: center text with formatter function', () => {
  const chart = new DonutChart({
    innerRadiusRatio: 0.6,
    centerText: { formatter: (total) => `$${total.toFixed(2)}` }
  });
  const slices = chart.computeSlices(DATA, BOUNDS);
  const calls = [];
  const ctx = {
    fillStyle: '',
    beginPath() { calls.push(['beginPath']); },
    arc() { calls.push(['arc']); },
    closePath() { calls.push(['closePath']); },
    fill() { calls.push(['fill', this.fillStyle]); },
    save() { calls.push(['save']); },
    restore() { calls.push(['restore']); },
    fillText(text, x, y) { calls.push(['fillText', text, x, y]); },
    measureText(text) { return { width: text.length * 10 }; },
    font: '',
    textAlign: '',
    textBaseline: '',
  };

  chart.render(ctx, slices);

  const fillTextCalls = calls.filter((c) => c[0] === 'fillText');
  assert.ok(fillTextCalls.length > 0);
  // Total value = 30 + 20 + 50 = 100
  assert.equal(fillTextCalls[0][1], '$100.00');
});

test('render: no center text when not configured', () => {
  const chart = new DonutChart({ innerRadiusRatio: 0.6 });
  const slices = chart.computeSlices(DATA, BOUNDS);
  const calls = [];
  const ctx = {
    fillStyle: '',
    beginPath() { calls.push(['beginPath']); },
    arc() { calls.push(['arc']); },
    closePath() { calls.push(['closePath']); },
    fill() { calls.push(['fill', this.fillStyle]); },
    save() { calls.push(['save']); },
    restore() { calls.push(['restore']); },
    fillText(text, x, y) { calls.push(['fillText', text, x, y]); },
    measureText(text) { return { width: text.length * 10 }; },
    font: '',
    textAlign: '',
    textBaseline: '',
  };

  chart.render(ctx, slices);

  const fillTextCalls = calls.filter((c) => c[0] === 'fillText');
  assert.equal(fillTextCalls.length, 0);
});

test('render: font scales down to fit cutout', () => {
  const chart = new DonutChart({
    innerRadiusRatio: 0.6,
    centerText: { value: 'Very Long Value That Should Scale Down' }
  });
  const slices = chart.computeSlices(DATA, BOUNDS);
  const calls = [];
  let fontSize = 48;
  const ctx = {
    fillStyle: '',
    beginPath() { calls.push(['beginPath']); },
    arc() { calls.push(['arc']); },
    closePath() { calls.push(['closePath']); },
    fill() { calls.push(['fill', this.fillStyle]); },
    save() { calls.push(['save']); },
    restore() { calls.push(['restore']); },
    fillText(text, x, y) { calls.push(['fillText', text, x, y]); },
    measureText(text) { return { width: text.length * fontSize * 0.6 }; },
    get font() { return `${fontSize}px system-ui`; },
    set font(v) { fontSize = parseInt(v) || 48; },
    textAlign: '',
    textBaseline: '',
  };

  chart.render(ctx, slices);

  // Font should have been scaled down
  assert.ok(fontSize < 48);
});

test('getSliceAtAngle: inherited from PieChart works correctly', () => {
  const chart = new DonutChart();
  chart.computeSlices(DATA, BOUNDS);
  assert.equal(chart.getSliceAtAngle(0.310), 0);
  assert.equal(chart.getSliceAtAngle(0.31416), 0);
  assert.equal(chart.getSliceAtAngle(1.5708), 1);
  assert.equal(chart.getSliceAtAngle(4.7124), 2);
});

test('getSliceAtPoint: returns -1 for invalid inputs', () => {
  const chart = new DonutChart();
  chart.computeSlices(DATA, BOUNDS);
  assert.equal(chart.getSliceAtPoint(NaN, 150), -1);
  assert.equal(chart.getSliceAtPoint(200, NaN), -1);
  assert.equal(chart.getSliceAtPoint('x', 150), -1);
  assert.equal(chart.getSliceAtPoint(200, 'y'), -1);
  assert.equal(chart.getSliceAtPoint(null, 150), -1);
});

test('render: validates context and slices', () => {
  const chart = new DonutChart();
  const slices = chart.computeSlices(DATA, BOUNDS);
  assert.throws(() => chart.render(null, slices), TypeError);
  assert.throws(() => chart.render({}, slices), TypeError);
  assert.throws(() => chart.render({ arc() {}, fill() {} }, null), TypeError);
  assert.throws(() => chart.render({ arc() {}, fill() {} }, 'not array'), TypeError);
});

test('innerRadius getter returns 0 before computeSlices', () => {
  const chart = new DonutChart({ innerRadiusRatio: 0.6 });
  assert.equal(chart.innerRadius, 0);
});

test('centerText with large value fits in cutout', () => {
  const chart = new DonutChart({
    innerRadiusRatio: 0.6,
    centerText: { value: 999999 }
  });
  const slices = chart.computeSlices(DATA, BOUNDS);
  const calls = [];
  let fontSize = 48;
  const ctx = {
    fillStyle: '',
    beginPath() { calls.push(['beginPath']); },
    arc() { calls.push(['arc']); },
    closePath() { calls.push(['closePath']); },
    fill() { calls.push(['fill', this.fillStyle]); },
    save() { calls.push(['save']); },
    restore() { calls.push(['restore']); },
    fillText(text, x, y) { calls.push(['fillText', text, x, y]); },
    measureText(text) { return { width: text.length * fontSize * 0.6 }; },
    get font() { return `${fontSize}px system-ui`; },
    set font(v) { fontSize = parseInt(v) || 48; },
    textAlign: '',
    textBaseline: '',
  };

  chart.render(ctx, slices);

  // Font should scale down to fit
  assert.ok(fontSize < 48);
  assert.ok(fontSize >= 8);
});