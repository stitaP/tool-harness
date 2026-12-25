// US0293: Box shape creation, hit-testing and resizing.
// NO REUSE: GridSight fill.mjs fills spreadsheet series and workbook-toolbar.mjs
// creates share links; neither implements canvas shapes or pointer geometry.

export const DEFAULT_BOX_STYLE = Object.freeze({
  stroke: '#ef4444',
  fill: 'transparent',
  width: 2,
});

export const RESIZE_HANDLES = Object.freeze(['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']);

// Canvas pointer coordinates are scaled from CSS pixels, so tiny float noise
// creeps into geometry. Round to 2 decimals to keep layer state stable.
export function roundGeometry(value) {
  return Math.round(value * 100) / 100;
}

export function createBox(startX, startY, options = {}) {
  return {
    id: options.id ?? globalThis.crypto.randomUUID(),
    type: 'box',
    geometry: { x: startX, y: startY, w: 0, h: 0 },
    style: { ...DEFAULT_BOX_STYLE, ...(options.style ?? {}) },
    zIndex: options.zIndex ?? 0,
    visible: options.visible ?? true,
    locked: options.locked ?? false,
  };
}

export function updateBoxGeometry(layer, endX, endY) {
  const startX = layer.geometry.startX ?? layer.geometry.x;
  const startY = layer.geometry.startY ?? layer.geometry.y;
  const next = {
    x: roundGeometry(Math.min(startX, endX)),
    y: roundGeometry(Math.min(startY, endY)),
    w: roundGeometry(Math.abs(endX - startX)),
    h: roundGeometry(Math.abs(endY - startY)),
  };
  // Keep the drag origin while the box is being drawn; it is removed on release.
  if (layer.geometry.startX !== undefined) next.startX = startX;
  if (layer.geometry.startY !== undefined) next.startY = startY;
  layer.geometry = next;
  return layer;
}

export function hitTestBox(layer, x, y, tolerance = 5) {
  if (!layer.visible || layer.locked) return false;
  const { x: left, y: top, w, h } = layer.geometry;
  return x >= left - tolerance && x <= left + w + tolerance
    && y >= top - tolerance && y <= top + h + tolerance;
}

export function getResizeHandles(layer) {
  const { x, y, w, h } = layer.geometry;
  return {
    nw: { x, y }, n: { x: x + w / 2, y }, ne: { x: x + w, y },
    e: { x: x + w, y: y + h / 2 }, se: { x: x + w, y: y + h },
    s: { x: x + w / 2, y: y + h }, sw: { x, y: y + h },
    w: { x, y: y + h / 2 },
  };
}

export function hitTestHandle(layer, x, y, radius = 6) {
  for (const [name, point] of Object.entries(getResizeHandles(layer))) {
    if (Math.abs(x - point.x) <= radius && Math.abs(y - point.y) <= radius) return name;
  }
  return null;
}

export function resizeBox(original, handle, x, y) {
  const g = original.geometry;
  let left = g.x;
  let right = g.x + g.w;
  let top = g.y;
  let bottom = g.y + g.h;
  if (handle.includes('w')) left = Math.min(x, right);
  if (handle.includes('e')) right = Math.max(x, left);
  if (handle.includes('n')) top = Math.min(y, bottom);
  if (handle.includes('s')) bottom = Math.max(y, top);
  return {
    x: roundGeometry(left),
    y: roundGeometry(top),
    w: roundGeometry(Math.max(0, right - left)),
    h: roundGeometry(Math.max(0, bottom - top)),
  };
}
