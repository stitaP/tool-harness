/**
 * Unit tests for align/distribute commands (public/js/slides/tools/arrange.mjs).
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  Align,
  Distribute,
  alignLeft,
  alignCenter,
  alignRight,
  alignTop,
  alignMiddle,
  alignBottom,
  distributeHorizontally,
  distributeVertically,
  align,
  distribute,
} from '../../public/js/slides/tools/arrange.mjs';

function obj(x, y, width = 20, height = 10) {
  return { x, y, width, height };
}

// --- Card test case: Align Top on objects at y=50,100,200 -> all y=50 ---
test('alignTop moves all objects to y=50', () => {
  const objects = [obj(10, 50), obj(30, 100), obj(60, 200)];
  alignTop(objects);
  assert.deepEqual(objects.map((o) => o.y), [50, 50, 50]);
});

test('alignLeft aligns all left edges', () => {
  const objects = [obj(10, 0), obj(40, 10), obj(25, 20)];
  alignLeft(objects);
  assert.deepEqual(objects.map((o) => o.x), [10, 10, 10]);
});

test('alignRight aligns all right edges to the rightmost', () => {
  const objects = [obj(10, 0, 20), obj(40, 10, 30), obj(25, 20, 10)];
  alignRight(objects);
  // rightmost right edge = 40+30 = 70
  for (const o of objects) assert.equal(o.x + o.width, 70);
});

test('alignCenter aligns horizontal centers to the average center', () => {
  const objects = [obj(0, 0, 20), obj(40, 0, 20), obj(80, 0, 20)];
  alignCenter(objects);
  const centers = objects.map((o) => o.x + o.width / 2);
  for (const c of centers) assert.ok(Math.abs(c - 50) < 1e-9, `center ${c} should be 50`);
});

test('alignMiddle aligns vertical middles to the average middle', () => {
  const objects = [obj(0, 0, 20, 10), obj(0, 40, 20, 10), obj(0, 80, 20, 10)];
  alignMiddle(objects);
  const middles = objects.map((o) => o.y + o.height / 2);
  for (const m of middles) assert.ok(Math.abs(m - 45) < 1e-9, `middle ${m} should be 45`);
});

test('alignBottom aligns all bottom edges to the bottommost', () => {
  const objects = [obj(0, 10, 20, 10), obj(0, 40, 20, 30), obj(0, 25, 20, 10)];
  alignBottom(objects);
  // bottommost bottom edge = 40+30 = 70
  for (const o of objects) assert.equal(o.y + o.height, 70);
});

// --- Card test case: two objects 100px apart -> distribute makes 50px gaps ---
test('distributeHorizontally equalizes gaps (100px apart -> 50px gaps)', () => {
  // three objects, widths 20; first at x=0, last at x=120 -> span 140, total width 60, gap = (140-60)/2 = 40
  const objects = [obj(0, 0, 20, 10), obj(100, 0, 20, 10), obj(120, 0, 20, 10)];
  distributeHorizontally(objects);
  const sorted = [...objects].sort((a, b) => a.x - b.x);
  const gap1 = sorted[1].x - (sorted[0].x + sorted[0].width);
  const gap2 = sorted[2].x - (sorted[1].x + sorted[1].width);
  assert.ok(Math.abs(gap1 - gap2) < 1e-9, `gaps should be equal (${gap1} vs ${gap2})`);
  assert.ok(Math.abs(gap1 - 40) < 1e-9, `gap should be 40, got ${gap1}`);
  // first and last stay in place
  assert.equal(sorted[0].x, 0);
  assert.equal(sorted[2].x, 120);
});

test('distributeHorizontally with the card scenario: two gaps of 50', () => {
  // objects 100px apart edge-to-edge: first at 0 (w=20), middle at 120 (w=20), last at 240 (w=20)
  // span = 260, total width = 60, gap = (260-60)/2 = 100 -> equal 100px gaps
  const objects = [obj(0, 0, 20, 10), obj(120, 0, 20, 10), obj(240, 0, 20, 10)];
  distributeHorizontally(objects);
  const sorted = [...objects].sort((a, b) => a.x - b.x);
  const gap1 = sorted[1].x - (sorted[0].x + sorted[0].width);
  const gap2 = sorted[2].x - (sorted[1].x + sorted[1].width);
  assert.equal(gap1, gap2);
  assert.equal(gap1, 100);
});

test('distributeVertically equalizes vertical gaps', () => {
  const objects = [obj(0, 0, 20, 10), obj(0, 50, 20, 10), obj(0, 100, 20, 10)];
  distributeVertically(objects);
  const sorted = [...objects].sort((a, b) => a.y - b.y);
  const gap1 = sorted[1].y - (sorted[0].y + sorted[0].height);
  const gap2 = sorted[2].y - (sorted[1].y + sorted[1].height);
  assert.ok(Math.abs(gap1 - gap2) < 1e-9, 'vertical gaps should be equal');
  assert.equal(sorted[0].y, 0, 'first stays');
  assert.equal(sorted[2].y, 100, 'last stays');
});

test('distribute requires 3+ objects (2 objects unchanged)', () => {
  const objects = [obj(0, 0), obj(100, 0)];
  distributeHorizontally(objects);
  assert.equal(objects[0].x, 0);
  assert.equal(objects[1].x, 100);
});

test('align with fewer than 2 objects is a no-op', () => {
  const objects = [obj(5, 7)];
  alignLeft(objects);
  assert.equal(objects[0].x, 5);
  assert.equal(objects[0].y, 7);
});

test('align() dispatch by name', () => {
  const objects = [obj(10, 50), obj(30, 100), obj(60, 200)];
  align(objects, Align.top);
  assert.deepEqual(objects.map((o) => o.y), [50, 50, 50]);
  assert.throws(() => align(objects, 'diagonal'), /Unknown align direction/);
});

test('distribute() dispatch by name', () => {
  const objects = [obj(0, 0, 20, 10), obj(50, 0, 20, 10), obj(100, 0, 20, 10)];
  distribute(objects, Distribute.horizontally);
  const sorted = [...objects].sort((a, b) => a.x - b.x);
  const gap1 = sorted[1].x - (sorted[0].x + sorted[0].width);
  const gap2 = sorted[2].x - (sorted[1].x + sorted[1].width);
  assert.ok(Math.abs(gap1 - gap2) < 1e-9);
  assert.throws(() => distribute(objects, 'diagonal'), /Unknown distribute direction/);
});
