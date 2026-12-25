// Browser build of the tested GridModel contract from src/dashboard/grid.ts.
// Kept as plain JavaScript because GridSight serves ES modules without a build step.
export const SNAP_SIZE = 20;
export const MIN_TILE_SIZE = 20;
export const RESIZE_HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
const finite = (value, fallback) => Number.isFinite(value) ? value : fallback;
const cloneTile = (tile) => ({ ...tile });

export class GridModel {
  constructor(options = {}) {
    this.width = Math.max(0, finite(options.width, 1200));
    this.height = Math.max(0, finite(options.height, 800));
    this.snapSize = Math.max(1, finite(options.snapSize, SNAP_SIZE));
    this.tiles = new Map(); this.nextId = 1; this.nextZ = 1;
    this.activeFilters = new Map(); this.filterColumns = new Map(); this.filterListeners = new Set(); this.boundTiles = [];
    this.dragState = null; this.resizeState = null;
    for (const tile of options.tiles ?? []) this.addTile(tile);
  }
  snap(value) {
    const safe = finite(value, 0), tolerance = 1e-9;
    return safe >= 0 ? Math.floor((safe + this.snapSize / 2 - tolerance) / this.snapSize) * this.snapSize : Math.ceil((safe - this.snapSize / 2 + tolerance) / this.snapSize) * this.snapSize;
  }
  addTile(input = {}) {
    const id = input.id ?? `tile-${this.nextId++}`;
    if (this.tiles.has(id)) throw new Error(`Tile already exists: ${id}`);
    const tile = { id, x: Math.max(0, this.snap(finite(input.x, 0))), y: Math.max(0, this.snap(finite(input.y, 0))), width: Math.max(MIN_TILE_SIZE, finite(input.width, 200)), height: Math.max(MIN_TILE_SIZE, finite(input.height, 160)), zIndex: finite(input.zIndex, this.nextZ), kind: input.kind ?? 'chart', title: input.title ?? '' };
    this.nextZ = Math.max(this.nextZ, tile.zIndex + 1); this.tiles.set(id, tile); return cloneTile(tile);
  }
  removeTile(id) { if (this.dragState?.tileId === id) this.dragState = null; if (this.resizeState?.tileId === id) this.resizeState = null; return this.tiles.delete(id); }
  getTile(id) { const tile = this.tiles.get(id); return tile ? cloneTile(tile) : undefined; }
  getTiles() { return [...this.tiles.values()].map(cloneTile); }
  requireTile(id) { const tile = this.tiles.get(id); if (!tile) throw new Error(`Unknown tile: ${id}`); return tile; }
  moveTile(id, x, y) { const tile = this.requireTile(id); tile.x = Math.max(0, this.snap(x)); tile.y = Math.max(0, this.snap(y)); return cloneTile(tile); }
  resizeTile(id, width, height) { const tile = this.requireTile(id); tile.width = Math.max(MIN_TILE_SIZE, this.snap(width)); tile.height = Math.max(MIN_TILE_SIZE, this.snap(height)); return cloneTile(tile); }
  bringToFront(id) { const tile = this.requireTile(id); tile.zIndex = this.nextZ++; return cloneTile(tile); }
  sendToBack(id) { const tile = this.requireTile(id); tile.zIndex = Math.min(...this.getTiles().map((item) => item.zIndex)) - 1; return cloneTile(tile); }
  beginDrag(id, pointerX, pointerY) { const tile = this.requireTile(id); this.bringToFront(id); this.dragState = { tileId: id, startX: pointerX, startY: pointerY, originX: tile.x, originY: tile.y }; this.resizeState = null; return { ...this.dragState }; }
  updateDrag(pointerX, pointerY) { if (!this.dragState) return null; const s = this.dragState; return this.moveTile(s.tileId, s.originX + pointerX - s.startX, s.originY + pointerY - s.startY); }
  endDrag() { const tile = this.dragState ? this.getTile(this.dragState.tileId) : null; this.dragState = null; return tile ?? null; }
  beginResize(id, handle, pointerX, pointerY) {
    if (!RESIZE_HANDLES.includes(handle)) throw new Error(`Unknown resize handle: ${handle}`);
    const tile = this.requireTile(id); this.bringToFront(id);
    this.resizeState = { tileId: id, handle, startX: pointerX, startY: pointerY, originX: tile.x, originY: tile.y, originWidth: tile.width, originHeight: tile.height }; this.dragState = null; return { ...this.resizeState };
  }
  updateResize(pointerX, pointerY) {
    if (!this.resizeState) return null;
    const s = this.resizeState, dx = pointerX - s.startX, dy = pointerY - s.startY;
    const west = s.handle.includes('w'), north = s.handle.includes('n'), east = s.handle.includes('e'), south = s.handle.includes('s');
    const right = s.originX + s.originWidth, bottom = s.originY + s.originHeight;
    const left = west ? Math.min(this.snap(s.originX + dx), right - MIN_TILE_SIZE) : s.originX;
    const top = north ? Math.min(this.snap(s.originY + dy), bottom - MIN_TILE_SIZE) : s.originY;
    const width = east ? this.snap(s.originWidth) + dx : west ? right - left : s.originWidth;
    const height = south ? this.snap(s.originHeight) + dy : north ? bottom - top : s.originHeight;
    const tile = this.requireTile(s.tileId); tile.x = Math.max(0, left); tile.y = Math.max(0, top); tile.width = Math.max(MIN_TILE_SIZE, west ? width : this.snap(width)); tile.height = Math.max(MIN_TILE_SIZE, north ? height : this.snap(height)); return cloneTile(tile);
  }
  endResize() { const tile = this.resizeState ? this.getTile(this.resizeState.tileId) : null; this.resizeState = null; return tile ?? null; }
  setFilter(tileId, values, columnRange) { const selected = new Set(values); if (selected.size) { this.activeFilters.set(tileId, selected); this.filterColumns.set(tileId, columnRange); } else this.clearFilter(tileId); this.notifyFilters(); }
  clearFilter(tileId) { this.activeFilters.delete(tileId); this.filterColumns.delete(tileId); this.notifyFilters(); }
  clearFilters() { this.activeFilters.clear(); this.filterColumns.clear(); this.notifyFilters(); }
  applyFilters(dataRange) { return dataRange.map((_, index) => index).filter((index) => [...this.activeFilters].every(([tileId, selected]) => { const row = dataRange[index], column = this.filterColumns.get(tileId) ?? '', key = column.split('!').at(-1)?.split(':')[0] ?? ''; const value = Array.isArray(row) ? row[/^[A-Z]+$/i.test(key) ? [...key.toUpperCase()].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1 : 0] : row?.[key]; return selected.has(value); })); }
  subscribeFilters(listener) { this.filterListeners.add(listener); return () => this.filterListeners.delete(listener); }
  bindTiles(tiles) { this.boundTiles = tiles; this.updateBoundTiles(); }
  notifyFilters() { this.updateBoundTiles(); for (const listener of this.filterListeners) listener(); }
  updateBoundTiles() { for (const tile of this.boundTiles) { if ((tile.kind ?? tile.type) === 'slicer') continue; tile.setFilterIndices?.(this.applyFilters(tile.data ?? [])); } }
  toJSON() { return { width: this.width, height: this.height, snapSize: this.snapSize, tiles: this.getTiles() }; }
  static fromJSON(snapshot) { return new GridModel(snapshot); }
}
