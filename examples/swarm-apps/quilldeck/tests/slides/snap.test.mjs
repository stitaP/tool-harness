/**
 * Unit tests for the snap guide engine (public/js/slides/snap.mjs).
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import { SnapGuide, SNAP_THRESHOLD, GUIDE_COLOR } from '../../public/js/slides/snap.mjs';

// --- Card test case: object at x=198 dragged near slide center 200 snaps to 200 ---
test('object dragged to x=198 snaps to slide center 200', () => {
  const snap = new SnapGuide({ slideWidth: 400, slideHeight: 300, threshold: 5 });
  const moving = { x: 198, y: 10, width: 20, height: 10 };
  const result = snap.computeSnap(moving, []);
  assert.equal(result.dx, 2, 'dx should pull x from 198 to 200');
  assert.equal(moving.x + result.dx, 200, 'snapped x should be 200');
  assert.ok(
    result.guides.some((g) => g.orientation === 'vertical' && g.position === 200),
    'a vertical guide at x=200 should be reported',
  );
});

// --- Slide center guide on default 100x75 slide ---
test('default slide center guides at 50 and 37.5', () => {
  const snap = new SnapGuide(); // 100 x 75
  const moving = { x: 49.5, y: 36.5, width: 10, height: 10 };
  const result = snap.computeSnap(moving, []);
  assert.equal(moving.x + result.dx, 50, 'x should snap to horizontal center 50');
  assert.equal(moving.y + result.dy, 37.5, 'y should snap to vertical center 37.5');
  const orientations = result.guides.map((g) => g.orientation).sort();
  assert.deepEqual(orientations, ['horizontal', 'vertical']);
});

// --- Card acceptance: dragging object edge near another object edge shows a guide ---
test('object edge near another object edge snaps and reports guide', () => {
  const snap = new SnapGuide({ slideWidth: 400, slideHeight: 300, threshold: 3 });
  const other = { x: 100, y: 50, width: 40, height: 40 }; // right edge at 140
  const moving = { x: 138, y: 200, width: 20, height: 20 }; // right edge at 158? no: left edge 138 near 140
  const result = snap.computeSnap(moving, [other]);
  // left edge 138 is 2 away from other's right edge 140 -> snap dx=+2
  assert.equal(result.dx, 2, 'should snap left edge to other right edge');
  assert.ok(
    result.guides.some((g) => g.orientation === 'vertical' && g.position === 140),
    'vertical guide at x=140 should be reported',
  );
});

// --- Object center near another object center ---
test('object center snaps to another object center', () => {
  const snap = new SnapGuide({ slideWidth: 400, slideHeight: 300, threshold: 3 });
  const other = { x: 100, y: 100, width: 40, height: 40 }; // center (120, 120)
  const moving = { x: 111, y: 111, width: 20, height: 20 }; // center (121, 121)
  const result = snap.computeSnap(moving, [other]);
  assert.equal(result.dx, -1, 'dx should be -1 to align centers horizontally');
  assert.equal(result.dy, -1, 'dy should be -1 to align centers vertically');
});

// --- No snap beyond threshold ---
test('no snap when farther than threshold', () => {
  const snap = new SnapGuide({ slideWidth: 400, slideHeight: 300, threshold: 2 });
  const moving = { x: 10, y: 10, width: 20, height: 20 };
  const result = snap.computeSnap(moving, []);
  assert.equal(result.dx, 0);
  assert.equal(result.dy, 0);
  assert.equal(result.guides.length, 0);
});

// --- Slide edges are guides ---
test('slide edges act as guides', () => {
  const snap = new SnapGuide({ slideWidth: 400, slideHeight: 300, threshold: 2 });
  const moving = { x: 1, y: 299, width: 20, height: 20 }; // near left edge 0 and bottom edge 300
  const result = snap.computeSnap(moving, []);
  assert.equal(result.dx, -1, 'should snap to left edge 0');
  assert.equal(result.dy, 1, 'bottom edge 320? no: y+height=319 -> snap to 300 gives dy=-19, too far; y anchor 299 near 300 -> dy=+1');
  assert.ok(result.guides.some((g) => g.orientation === 'vertical' && g.position === 0));
  assert.ok(result.guides.some((g) => g.orientation === 'horizontal' && g.position === 300));
});

// --- snap() applies offsets and returns snapped bounds ---
test('snap() returns snapped bounds with guides', () => {
  const snap = new SnapGuide({ slideWidth: 400, slideHeight: 300, threshold: 5 });
  const moving = { x: 198, y: 50, width: 20, height: 20 };
  const snapped = snap.snap(moving, []);
  assert.equal(snapped.x, 200);
  assert.equal(snapped.y, 50);
  assert.equal(snapped.width, 20);
  assert.equal(snapped.height, 20);
  assert.ok(Array.isArray(snapped.guides));
});

// --- Dragged object is excluded from others (pass others without it) ---
test('nearest guide wins when multiple candidates within threshold', () => {
  const snap = new SnapGuide({ slideWidth: 400, slideHeight: 300, threshold: 5 });
  const other = { x: 196, y: 0, width: 10, height: 10 }; // left edge 196, center 201
  const moving = { x: 198, y: 100, width: 20, height: 20 }; // left edge 198: dist 2 to 196, 2 to 200 center
  const result = snap.computeSnap(moving, [other]);
  assert.ok(Math.abs(result.dx) <= 5, 'dx within threshold');
  // center of slide (200) and other's left edge (196) both within 5; nearest is 200 (offset +2) vs 196 (offset -2) -> tie, either acceptable
  assert.ok([196, 200].includes(moving.x + result.dx));
});

test('constants exported', () => {
  assert.equal(typeof SNAP_THRESHOLD, 'number');
  assert.equal(GUIDE_COLOR, '#ff00ff', 'guides are magenta');
});
