import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  ChartRenderer, computeLayout, DEFAULT_PALETTE, LABEL_FONT, TITLE_FONT, CHART_TYPES,
} from '../../public/charts/chart2d.js';

function recordingContext() {
  const calls = [];
  const record = (name) => (...args) => calls.push({ name, args, fillStyle: ctx.fillStyle, strokeStyle: ctx.strokeStyle, font: ctx.font });
  const ctx = {
    calls, fillStyle: '', strokeStyle: '', font: '', textAlign: '', textBaseline: '', lineWidth: 1,
    save: record('save'), restore: record('restore'), fillRect: record('fillRect'),
    beginPath: record('beginPath'), moveTo: record('moveTo'), lineTo: record('lineTo'),
    closePath: record('closePath'), stroke: record('stroke'), fill: record('fill'),
    arc: record('arc'), fillText: record('fillText'),
  };
  return ctx;
}

const data = {
  categories: ['A', 'B', 'C', 'D', 'E'],
  series: [
    { name: 'North', values: [10, 20, 30, 40, 50] },
    { name: 'South', values: [15, 25, 35, 45, 55] },
    { name: 'West', values: [5, 15, 25, 35, 45] },
  ],
};

test('all five chart types render on a 400x300 Canvas context and restore state', () => {
  assert.deepEqual(CHART_TYPES, ['column', 'bar', 'line', 'area', 'pie']);
  for (const chartType of CHART_TYPES) {
    const ctx = recordingContext();
    const layout = new ChartRenderer().drawChart(ctx, chartType, data, { width: 400, height: 300 });
    assert.equal(layout.width, 400);
    assert.equal(layout.height, 300);
    assert.equal(layout.series.length, data.series.length);
    assert.equal(ctx.calls[0].name, 'save');
    assert.equal(ctx.calls.at(-1).name, 'restore');
    assert.ok(ctx.calls.some((call) => call.name === 'fill' || call.name === 'fillRect'));
  }
});

test('column chart draws 3 series x 5 categories as 15 rectangles with labeled axes', () => {
  const ctx = recordingContext();
  const layout = new ChartRenderer().drawChart(ctx, 'column', data);
  assert.equal(layout.bars.length, 15);
  const bars = ctx.calls.filter((call) => call.name === 'fillRect').slice(1, -3);
  assert.equal(bars.length, 15);
  assert.ok(bars.every((call) => call.args[2] > 0 && call.args[3] > 0));
  const labels = ctx.calls.filter((call) => call.name === 'fillText').map((call) => call.args[0]);
  for (const category of data.categories) assert.ok(labels.includes(category));
  assert.ok(labels.includes('0'));
  assert.equal(layout.xDomain.type, 'categorical');
  assert.equal(layout.yDomain.type, 'numeric');
});

test('bar chart swaps axes and draws horizontal bars', () => {
  const ctx = recordingContext();
  const layout = new ChartRenderer().drawChart(ctx, 'bar', data);
  assert.equal(layout.horizontal, true);
  assert.equal(layout.xDomain.type, 'numeric');
  assert.equal(layout.yDomain.type, 'categorical');
  assert.equal(layout.bars.length, 15);
  assert.ok(layout.bars.every((bar) => bar.width > bar.height));
  assert.ok(layout.xTicks.every((tick) => typeof tick.value === 'number'));
  assert.deepEqual(layout.yTicks.map((tick) => tick.label), data.categories);
});

test('line chart creates two correctly scaled polylines', () => {
  const twoSeries = { categories: ['A', 'B', 'C'], series: data.series.slice(0, 2).map((s) => ({ ...s, values: s.values.slice(0, 3) })) };
  const ctx = recordingContext();
  const layout = new ChartRenderer().drawChart(ctx, 'line', twoSeries, { showLegend: false });
  assert.equal(layout.points.length, 2);
  assert.ok(layout.points.every((points) => points.length === 3));
  const { min, max } = layout.numericDomain;
  for (const points of layout.points) {
    for (const point of points) {
      const expected = layout.plot.bottom - (point.value - min) / (max - min) * layout.plot.height;
      assert.ok(Math.abs(point.y - expected) < 1e-9);
    }
  }
  const strokes = ctx.calls.filter((call) => call.name === 'stroke' && call.strokeStyle === DEFAULT_PALETTE[0]);
  assert.equal(strokes.length, 1);
});

test('area chart fills closed areas under each line', () => {
  const ctx = recordingContext();
  const layout = new ChartRenderer().drawChart(ctx, 'area', data);
  assert.equal(layout.points.length, 3);
  const fills = ctx.calls.filter((call) => call.name === 'fill' && call.fillStyle.endsWith('55'));
  assert.equal(fills.length, 3);
  assert.ok(ctx.calls.some((call) => call.name === 'closePath'));
});

test('pie chart draws four arcs totaling 2π and four legend entries', () => {
  const pieData = { categories: ['A', 'B', 'C', 'D'], series: [{ name: 'Share', values: [1, 2, 3, 4] }] };
  const ctx = recordingContext();
  const renderer = new ChartRenderer();
  const layout = renderer.drawChart(ctx, 'pie', pieData);
  assert.equal(layout.slices.length, 4);
  const arcs = ctx.calls.filter((call) => call.name === 'arc');
  assert.equal(arcs.length, 4);
  const sweep = arcs.reduce((sum, call) => sum + call.args[4] - call.args[3], 0);
  assert.ok(Math.abs(sweep - Math.PI * 2) < 1e-10);
  const legend = renderer.drawLegend(ctx, layout, 'pie');
  assert.deepEqual(legend.map((entry) => entry.name), pieData.categories);
  assert.equal(legend.length, 4);
});

test('layout computes margins, numeric bounds and categorical/numeric tick positions', () => {
  const layout = computeLayout(data, { width: 400, height: 300, title: 'Sales' });
  assert.deepEqual(layout.margins, { top: 36, right: 112, bottom: 44, left: 56 });
  assert.equal(layout.plot.left, 56);
  assert.equal(layout.plot.right, 288);
  assert.equal(layout.plot.bottom, 256);
  assert.equal(layout.numericDomain.min, 0);
  assert.ok(layout.numericDomain.max > 55);
  assert.equal(layout.xTicks.length, 5);
  assert.equal(layout.yTicks.length, 6);
  assert.equal(layout.xTicks[0].position, layout.plot.left + layout.plot.width / 10);
  assert.equal(layout.yTicks[0].position, layout.plot.bottom);
  assert.equal(layout.yTicks.at(-1).position, layout.plot.top);
});

test('series and pie slices use the owner palette cyclically and legend has swatches', () => {
  const many = { categories: ['A'], series: Array.from({ length: 12 }, (_, i) => ({ name: `S${i}`, values: [i + 1] })) };
  const ctx = recordingContext();
  const layout = new ChartRenderer().drawChart(ctx, 'column', many);
  const bars = ctx.calls.filter((call) => call.name === 'fillRect').slice(1, 13);
  assert.equal(bars[0].fillStyle, DEFAULT_PALETTE[0]);
  assert.equal(bars[10].fillStyle, DEFAULT_PALETTE[0]);
  assert.equal(bars[11].fillStyle, DEFAULT_PALETTE[1]);
  const swatches = ctx.calls.filter((call) => call.name === 'fillRect' && call.args[2] === 10 && call.args[3] === 10);
  assert.equal(swatches.length, 12);
  assert.equal(DEFAULT_PALETTE.length, 10);
  assert.ok(DEFAULT_PALETTE.every((color) => /^#[0-9a-f]{6}$/i.test(color)));
});

test('title and label fonts are applied and tooltip hit-tests geometry', () => {
  const ctx = recordingContext();
  const renderer = new ChartRenderer();
  const layout = renderer.drawChart(ctx, 'column', data, { title: 'Revenue' });
  assert.equal(LABEL_FONT, '12px system-ui');
  assert.equal(TITLE_FONT, '14px system-ui');
  assert.ok(ctx.calls.some((call) => call.name === 'fillText' && call.args[0] === 'Revenue' && call.font === TITLE_FONT));
  const bar = layout.bars[0];
  const hit = renderer.drawTooltip(ctx, layout, { x: bar.x + 1, y: bar.y + 1 });
  assert.equal(hit.value, 10);
  assert.match(hit.label, /North: A: 10/);
  assert.equal(renderer.drawTooltip(ctx, layout, { x: 0, y: 299 }), null);
});

test('invalid data and unsupported chart types fail clearly', () => {
  const renderer = new ChartRenderer();
  assert.throws(() => renderer.drawChart(recordingContext(), 'donut', data), /Unsupported chart type/);
  assert.throws(() => computeLayout({ categories: [], series: [] }), /must not be empty/);
  assert.throws(() => computeLayout({ categories: ['A'], series: [{ values: [1, 2] }] }), /one value per category/);
});

test('TypeScript module exposes the same renderer API and constants', async () => {
  const source = await readFile(new URL('../../src/charts/chart2d.ts', import.meta.url), 'utf8');
  assert.match(source, /export class ChartRenderer/);
  for (const method of ['computeLayout', 'drawChart', 'drawAxes', 'drawSeries', 'drawLegend', 'drawTooltip']) {
    assert.match(source, new RegExp(`\\b${method}\\(`), method);
  }
  assert.match(source, /export const DEFAULT_PALETTE/);
  assert.match(source, /TODO_OWNER/);
});
