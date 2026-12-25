/**
 * Align and distribute commands for multi-selection on the slide canvas.
 * Each function takes an array of objects with {x, y, width, height} and
 * mutates their x/y in place, returning the array for chaining.
 */

export const Align = {
  left: 'left',
  center: 'center',
  right: 'right',
  top: 'top',
  middle: 'middle',
  bottom: 'bottom',
};

export const Distribute = {
  horizontally: 'horizontally',
  vertically: 'vertically',
};

function boundsOf(o) {
  return { x: o.x, y: o.y, width: o.width, height: o.height };
}

/** Align all objects' left edges to the leftmost left edge. */
export function alignLeft(objects) {
  if (!objects || objects.length < 2) return objects;
  const min = Math.min(...objects.map((o) => o.x));
  for (const o of objects) o.x = min;
  return objects;
}

/** Align all objects' horizontal centers to the average center. */
export function alignCenter(objects) {
  if (!objects || objects.length < 2) return objects;
  const centers = objects.map((o) => o.x + o.width / 2);
  const target = centers.reduce((a, b) => a + b, 0) / centers.length;
  for (const o of objects) o.x = target - o.width / 2;
  return objects;
}

/** Align all objects' right edges to the rightmost right edge. */
export function alignRight(objects) {
  if (!objects || objects.length < 2) return objects;
  const max = Math.max(...objects.map((o) => o.x + o.width));
  for (const o of objects) o.x = max - o.width;
  return objects;
}

/** Align all objects' top edges to the topmost top edge. */
export function alignTop(objects) {
  if (!objects || objects.length < 2) return objects;
  const min = Math.min(...objects.map((o) => o.y));
  for (const o of objects) o.y = min;
  return objects;
}

/** Align all objects' vertical middles to the average middle. */
export function alignMiddle(objects) {
  if (!objects || objects.length < 2) return objects;
  const middles = objects.map((o) => o.y + o.height / 2);
  const target = middles.reduce((a, b) => a + b, 0) / middles.length;
  for (const o of objects) o.y = target - o.height / 2;
  return objects;
}

/** Align all objects' bottom edges to the bottommost bottom edge. */
export function alignBottom(objects) {
  if (!objects || objects.length < 2) return objects;
  const max = Math.max(...objects.map((o) => o.y + o.height));
  for (const o of objects) o.y = max - o.height;
  return objects;
}

/**
 * Distribute objects horizontally so the gaps between consecutive
 * objects (sorted by x) are equal, keeping the first and last in place.
 * Requires 3+ objects.
 */
export function distributeHorizontally(objects) {
  if (!objects || objects.length < 3) return objects;
  const sorted = [...objects].sort((a, b) => a.x - b.x);
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  const totalWidth = sorted.reduce((sum, o) => sum + o.width, 0);
  const span = last.x + last.width - first.x;
  const gap = (span - totalWidth) / (sorted.length - 1);
  let cursor = first.x + first.width + gap;
  for (let i = 1; i < sorted.length - 1; i++) {
    sorted[i].x = cursor;
    cursor += sorted[i].width + gap;
  }
  return objects;
}

/**
 * Distribute objects vertically so the gaps between consecutive
 * objects (sorted by y) are equal, keeping the first and last in place.
 * Requires 3+ objects.
 */
export function distributeVertically(objects) {
  if (!objects || objects.length < 3) return objects;
  const sorted = [...objects].sort((a, b) => a.y - b.y);
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  const totalHeight = sorted.reduce((sum, o) => sum + o.height, 0);
  const span = last.y + last.height - first.y;
  const gap = (span - totalHeight) / (sorted.length - 1);
  let cursor = first.y + first.height + gap;
  for (let i = 1; i < sorted.length - 1; i++) {
    sorted[i].y = cursor;
    cursor += sorted[i].height + gap;
  }
  return objects;
}

/** Dispatch an align command by name. */
export function align(objects, direction) {
  switch (direction) {
    case Align.left: return alignLeft(objects);
    case Align.center: return alignCenter(objects);
    case Align.right: return alignRight(objects);
    case Align.top: return alignTop(objects);
    case Align.middle: return alignMiddle(objects);
    case Align.bottom: return alignBottom(objects);
    default: throw new Error(`Unknown align direction: ${direction}`);
  }
}

/** Dispatch a distribute command by name. */
export function distribute(objects, direction) {
  switch (direction) {
    case Distribute.horizontally: return distributeHorizontally(objects);
    case Distribute.vertically: return distributeVertically(objects);
    default: throw new Error(`Unknown distribute direction: ${direction}`);
  }
}

/** Snapshot bounds (useful for tests/undo). */
export function snapshotBounds(objects) {
  return objects.map((o) => boundsOf(o));
}

export default {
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
};
