// GridSight dashboard tile layout model (US0031).
// Pure TypeScript: no DOM dependency, so the same model drives Canvas and tests.

export const SNAP_SIZE = 20;
export const MIN_TILE_SIZE = 20;
export const RESIZE_HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const;

export type ResizeHandle = typeof RESIZE_HANDLES[number];
export type TileKind = 'chart' | 'kpi' | 'table' | 'slicer' | 'text';

export interface DashboardTile {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  zIndex: number;
  kind: TileKind;
  title: string;
}

export interface TileInput {
  id?: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  zIndex?: number;
  kind?: TileKind;
  title?: string;
}

export interface GridOptions {
  width?: number;
  height?: number;
  snapSize?: number;
  tiles?: TileInput[];
}

export interface GridSnapshot {
  width: number;
  height: number;
  snapSize: number;
  tiles: DashboardTile[];
}

export interface DragState {
  tileId: string;
  startX: number;
  startY: number;
  originX: number;
  originY: number;
}

export interface FilterableTile {
  id: string;
  kind?: TileKind;
  type?: TileKind;
  data?: unknown[];
  setFilterIndices?(indices: number[] | null): unknown;
}

export interface ResizeState {
  tileId: string;
  handle: ResizeHandle;
  startX: number;
  startY: number;
  originX: number;
  originY: number;
  originWidth: number;
  originHeight: number;
}

function finite(value: number | undefined, fallback: number): number {
  return Number.isFinite(value) ? value as number : fallback;
}

function cloneTile(tile: DashboardTile): DashboardTile {
  return { ...tile };
}

/** Snap-to-grid dashboard with deterministic z-order and JSON persistence. */
export class GridModel {
  width: number;
  height: number;
  readonly snapSize: number;
  private tiles = new Map<string, DashboardTile>();
  private nextId = 1;
  private nextZ = 1;
  readonly activeFilters = new Map<string, Set<unknown>>();
  private filterColumns = new Map<string, string>();
  private filterListeners = new Set<() => void>();
  private boundTiles: FilterableTile[] = [];
  dragState: DragState | null = null;
  resizeState: ResizeState | null = null;

  constructor(options: GridOptions = {}) {
    this.width = Math.max(0, finite(options.width, 1200));
    this.height = Math.max(0, finite(options.height, 800));
    this.snapSize = Math.max(1, finite(options.snapSize, SNAP_SIZE));
    for (const tile of options.tiles ?? []) this.addTile(tile);
  }

  snap(value: number): number {
    const safe = finite(value, 0);
    // Exact half-grid values stay on the lower grid line (10 -> 0 at 20px).
    const tolerance = 1e-9;
    return safe >= 0
      ? Math.floor((safe + this.snapSize / 2 - tolerance) / this.snapSize) * this.snapSize
      : Math.ceil((safe - this.snapSize / 2 + tolerance) / this.snapSize) * this.snapSize;
  }

  addTile(input: TileInput = {}): DashboardTile {
    const id = input.id ?? `tile-${this.nextId++}`;
    if (this.tiles.has(id)) throw new Error(`Tile already exists: ${id}`);
    const tile: DashboardTile = {
      id,
      x: Math.max(0, this.snap(finite(input.x, 0))),
      y: Math.max(0, this.snap(finite(input.y, 0))),
      // Initial dimensions are preserved; explicit resize operations snap them.
      width: Math.max(MIN_TILE_SIZE, finite(input.width, 200)),
      height: Math.max(MIN_TILE_SIZE, finite(input.height, 160)),
      zIndex: finite(input.zIndex, this.nextZ),
      kind: input.kind ?? 'chart',
      title: input.title ?? '',
    };
    this.nextZ = Math.max(this.nextZ, tile.zIndex + 1);
    this.tiles.set(id, tile);
    return cloneTile(tile);
  }

  removeTile(id: string): boolean {
    if (this.dragState?.tileId === id) this.dragState = null;
    if (this.resizeState?.tileId === id) this.resizeState = null;
    return this.tiles.delete(id);
  }

  getTile(id: string): DashboardTile | undefined {
    const tile = this.tiles.get(id);
    return tile ? cloneTile(tile) : undefined;
  }

  getTiles(): DashboardTile[] {
    return [...this.tiles.values()].map(cloneTile);
  }

  moveTile(id: string, x: number, y: number): DashboardTile {
    const tile = this.requireTile(id);
    tile.x = Math.max(0, this.snap(x));
    tile.y = Math.max(0, this.snap(y));
    return cloneTile(tile);
  }

  resizeTile(id: string, width: number, height: number): DashboardTile {
    const tile = this.requireTile(id);
    tile.width = Math.max(MIN_TILE_SIZE, this.snap(width));
    tile.height = Math.max(MIN_TILE_SIZE, this.snap(height));
    return cloneTile(tile);
  }

  bringToFront(id: string): DashboardTile {
    const tile = this.requireTile(id);
    tile.zIndex = this.nextZ++;
    return cloneTile(tile);
  }

  sendToBack(id: string): DashboardTile {
    const tile = this.requireTile(id);
    const minimum = Math.min(...this.getTiles().map((item) => item.zIndex));
    tile.zIndex = minimum - 1;
    return cloneTile(tile);
  }

  beginDrag(id: string, pointerX: number, pointerY: number): DragState {
    const tile = this.requireTile(id);
    this.bringToFront(id);
    this.dragState = { tileId: id, startX: pointerX, startY: pointerY, originX: tile.x, originY: tile.y };
    this.resizeState = null;
    return { ...this.dragState };
  }

  updateDrag(pointerX: number, pointerY: number): DashboardTile | null {
    if (!this.dragState) return null;
    const state = this.dragState;
    return this.moveTile(state.tileId, state.originX + pointerX - state.startX, state.originY + pointerY - state.startY);
  }

  endDrag(): DashboardTile | null {
    const tile = this.dragState ? this.getTile(this.dragState.tileId) : null;
    this.dragState = null;
    return tile ?? null;
  }

  beginResize(id: string, handle: ResizeHandle, pointerX: number, pointerY: number): ResizeState {
    if (!RESIZE_HANDLES.includes(handle)) throw new Error(`Unknown resize handle: ${handle}`);
    const tile = this.requireTile(id);
    this.bringToFront(id);
    this.resizeState = {
      tileId: id, handle, startX: pointerX, startY: pointerY,
      originX: tile.x, originY: tile.y, originWidth: tile.width, originHeight: tile.height,
    };
    this.dragState = null;
    return { ...this.resizeState };
  }

  updateResize(pointerX: number, pointerY: number): DashboardTile | null {
    if (!this.resizeState) return null;
    const state = this.resizeState;
    const dx = pointerX - state.startX;
    const dy = pointerY - state.startY;
    const west = state.handle.includes('w');
    const north = state.handle.includes('n');
    const east = state.handle.includes('e');
    const south = state.handle.includes('s');
    const right = state.originX + state.originWidth;
    const bottom = state.originY + state.originHeight;
    const left = west ? Math.min(this.snap(state.originX + dx), right - MIN_TILE_SIZE) : state.originX;
    const top = north ? Math.min(this.snap(state.originY + dy), bottom - MIN_TILE_SIZE) : state.originY;
    // Derive both north/west dimensions from the snapped moving edge. Snapping
    // the delta independently would detach that edge from the tile position.
    // Normalize an off-grid origin before extending its south/east edge. This
    // keeps repeated resizes stable when a tile was created at e.g. 150px.
    const width = east ? this.snap(state.originWidth) + dx : west ? right - left : state.originWidth;
    const height = south ? this.snap(state.originHeight) + dy : north ? bottom - top : state.originHeight;
    const tile = this.requireTile(state.tileId);
    tile.x = Math.max(0, left);
    tile.y = Math.max(0, top);
    // A north/west edge is already snapped, so its derived size must not be
    // snapped a second time (which would move the anchored opposite edge).
    tile.width = Math.max(MIN_TILE_SIZE, west ? width : this.snap(width));
    tile.height = Math.max(MIN_TILE_SIZE, north ? height : this.snap(height));
    return cloneTile(tile);
  }

  endResize(): DashboardTile | null {
    const tile = this.resizeState ? this.getTile(this.resizeState.tileId) : null;
    this.resizeState = null;
    return tile ?? null;
  }

  setFilter(tileId: string, values: Iterable<unknown>, columnRange: string): void {
    const selected = new Set(values);
    if (selected.size) {
      this.activeFilters.set(tileId, selected);
      this.filterColumns.set(tileId, columnRange);
    } else this.clearFilter(tileId);
    this.notifyFilters();
  }

  clearFilter(tileId: string): void {
    this.activeFilters.delete(tileId);
    this.filterColumns.delete(tileId);
    this.notifyFilters();
  }

  clearFilters(): void {
    this.activeFilters.clear();
    this.filterColumns.clear();
    this.notifyFilters();
  }

  applyFilters(dataRange: unknown[]): number[] {
    const indices = dataRange.map((_, index) => index);
    return indices.filter((index) => [...this.activeFilters].every(([tileId, selected]) => {
      const row = dataRange[index] as Record<string, unknown> | unknown[];
      const column = this.filterColumns.get(tileId) ?? '';
      const key = column.split('!').at(-1)?.split(':')[0] ?? '';
      const value = Array.isArray(row)
        ? row[/^[A-Z]+$/i.test(key) ? [...key.toUpperCase()].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1 : 0]
        : row?.[key];
      return selected.has(value);
    }));
  }

  subscribeFilters(listener: () => void): () => void {
    this.filterListeners.add(listener);
    return () => this.filterListeners.delete(listener);
  }

  bindTiles(tiles: FilterableTile[]): void {
    this.boundTiles = tiles;
    this.updateBoundTiles();
  }

  private notifyFilters(): void {
    this.updateBoundTiles();
    for (const listener of this.filterListeners) listener();
  }

  private updateBoundTiles(): void {
    for (const tile of this.boundTiles) {
      if ((tile.kind ?? tile.type) === 'slicer') continue;
      tile.setFilterIndices?.(this.applyFilters(tile.data ?? []));
    }
  }

  toJSON(): GridSnapshot {
    return { width: this.width, height: this.height, snapSize: this.snapSize, tiles: this.getTiles() };
  }

  static fromJSON(value: GridSnapshot | string): GridModel {
    const data: GridSnapshot = typeof value === 'string' ? JSON.parse(value) : value;
    if (!data || !Array.isArray(data.tiles)) throw new Error('Invalid dashboard grid JSON');
    return new GridModel({ width: data.width, height: data.height, snapSize: data.snapSize, tiles: data.tiles });
  }

  private requireTile(id: string): DashboardTile {
    const tile = this.tiles.get(id);
    if (!tile) throw new Error(`Unknown tile: ${id}`);
    return tile;
  }
}
