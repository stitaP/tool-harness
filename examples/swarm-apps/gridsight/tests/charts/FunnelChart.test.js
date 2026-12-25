import test from 'node:test';
import assert from 'node:assert/strict';
import { FunnelChart } from '../../src/charts/FunnelChart.js';

const DATA = [
  { label: 'Visited', value: 100 },
  { label: 'Signed up', value: 80 },
  { label: 'Activated', value: 60 },
  { label: 'Subscribed', value: 40 },
  { label: 'Retained', value: 20 },
];
const BOUNDS = { left: 100, top: 20, right: 500, bottom: 420 };

function close(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} !== ${expected}`);
}

function context() {
  const calls = [];
  return {
    calls,
    save() { calls.push(['save']); },
    restore() { calls.push(['restore']); },
    beginPath() { calls.push(['beginPath']); },
    moveTo(x, y) { calls.push(['moveTo', x, y]); },
    lineTo(x, y) { calls.push(['lineTo', x, y]); },
    closePath() { calls.push(['closePath']); },
    fill() { calls.push(['fill', this.fillStyle]); },
    stroke() { calls.push(['stroke', this.strokeStyle]); },
    fillText(text, x, y) { calls.push(['fillText', text, x, y, this.textAlign]); },
  };
}

test('five-stage funnel has exact proportional widths and centered trapezoids', () => {
  const chart = new FunnelChart({ gap: 10 });
  const layout = chart.computeLayout(DATA, BOUNDS);
  assert.equal(layout.segments.length, 5);
  const widths = [400, 320, 240, 160, 80];
  layout.segments.forEach((segment, index) => {
    close(segment.topWidth, widths[index]);
    close(segment.bottomWidth, widths[Math.min(index + 1, 4)]);
    close((segment.vertices[0].x + segment.vertices[1].x) / 2, 300);
    close((segment.vertices[2].x + segment.vertices[3].x) / 2, 300);
    close(segment.height, 72);
    close(segment.y, 20 + index * 82);
  });
  assert.deepEqual(layout.segments[0].vertices, [
    { x: 100, y: 20 }, { x: 500, y: 20 },
    { x: 460, y: 92 }, { x: 140, y: 92 },
  ]);
});

test('top segment uses the maximum value even when stages are unsorted', () => {
  const chart = new FunnelChart();
  const layout = chart.computeLayout([
    { label: 'small', value: 25 }, { label: 'largest', value: 100 }, { label: 'middle', value: 50 },
  ], BOUNDS);
  close(layout.segments[0].topWidth, 100);
  close(layout.segments[1].topWidth, 400);
  close(layout.segments[2].topWidth, 200);
});

test('equal adjacent values form a rectangular neck', () => {
  const chart = new FunnelChart();
  const layout = chart.computeLayout([
    { label: 'A', value: 100 }, { label: 'B', value: 50 }, { label: 'C', value: 50 },
  ], BOUNDS);
  close(layout.segments[1].topWidth, layout.segments[1].bottomWidth);
  assert.deepEqual(layout.segments[1].vertices.map((point) => point.x), [200, 400, 400, 200]);
});

test('single stage renders as a full-height rectangle', () => {
  const chart = new FunnelChart();
  const layout = chart.computeLayout([{ label: 'Only', value: 25 }], BOUNDS);
  assert.equal(layout.segments.length, 1);
  close(layout.segments[0].height, 400);
  close(layout.segments[0].topWidth, 400);
  close(layout.segments[0].bottomWidth, 400);
  assert.deepEqual(layout.segments[0].vertices.map((point) => point.x), [100, 500, 500, 100]);
});

test('segments stack with the configured gap and zero gap is supported', () => {
  const gapped = new FunnelChart({ gap: 25 }).computeLayout(DATA, BOUNDS);
  for (let i = 1; i < gapped.segments.length; i++) {
    close(gapped.segments[i].y - (gapped.segments[i - 1].y + gapped.segments[i - 1].height), 25);
  }
  const flush = new FunnelChart({ gap: 0 }).computeLayout(DATA, BOUNDS);
  close(flush.segments[1].y, flush.segments[0].y + flush.segments[0].height);
});

test('stage labels stay outside segments and value labels stay centered', () => {
  const left = new FunnelChart({ labelGap: 15 }).computeLayout(DATA, BOUNDS);
  for (const segment of left.segments) {
    assert.ok(segment.stageLabel.x < Math.min(...segment.vertices.map((point) => point.x)));
    assert.equal(segment.stageLabel.align, 'right');
    assert.equal(segment.valueLabel.x, segment.centerX);
    assert.equal(segment.valueLabel.y, segment.centerY);
  }
  const right = new FunnelChart({ labelSide: 'right', labelGap: 15 }).computeLayout(DATA, BOUNDS);
  for (const segment of right.segments) {
    assert.ok(segment.stageLabel.x > Math.max(...segment.vertices.map((point) => point.x)));
    assert.equal(segment.stageLabel.align, 'left');
  }
});

test('render draws filled and stroked polygons plus both labels', () => {
  const chart = new FunnelChart({ valueFormatter: (value) => `${value}%` });
  const layout = chart.computeLayout(DATA, BOUNDS);
  const ctx = context();
  assert.equal(chart.render(ctx, layout), 5);
  assert.equal(ctx.calls.filter((call) => call[0] === 'fill').length, 5);
  assert.equal(ctx.calls.filter((call) => call[0] === 'stroke').length, 5);
  assert.equal(ctx.calls.filter((call) => call[0] === 'moveTo').length, 5);
  assert.equal(ctx.calls.filter((call) => call[0] === 'closePath').length, 5);
  const text = ctx.calls.filter((call) => call[0] === 'fillText');
  assert.equal(text.length, 10);
  assert.deepEqual(text[0].slice(1, 3), ['100%', 300]);
  close(text[0][3], layout.segments[0].centerY);
  assert.ok(text.some((call) => call[1] === 'Visited'));
  assert.equal(ctx.calls[0][0], 'save');
  assert.equal(ctx.calls.at(-1)[0], 'restore');
});

test('hitTest returns the stage index and excludes gaps and sloped exterior', () => {
  const chart = new FunnelChart({ gap: 10 });
  const layout = chart.computeLayout(DATA, BOUNDS);
  assert.equal(chart.hitTest(300, 50, layout), 0);
  assert.equal(chart.hitTest(300, 130, layout), 1);
  assert.equal(chart.hitTest(300, 380, layout), 4);
  assert.equal(chart.getStageAtPoint(300, 50, layout), 0);
  assert.equal(chart.hitTest(105, 90, layout), -1);
  assert.equal(chart.hitTest(300, 97, layout), -1);
  assert.equal(chart.hitTest(300, 500, layout), -1);
});

test('empty data and invalid values are handled explicitly', () => {
  const chart = new FunnelChart();
  assert.deepEqual(chart.computeLayout([], BOUNDS).segments, []);
  assert.throws(() => chart.computeLayout([{ label: 'bad', value: -1 }], BOUNDS), RangeError);
  assert.throws(() => chart.computeLayout([{ label: 'bad', value: NaN }], BOUNDS), TypeError);
  assert.throws(() => new FunnelChart({ gap: -1 }), RangeError);
});
