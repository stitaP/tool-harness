// GridSight Canvas 2D dashboard grid (US0031).
// Adapted from live-sales.js's plain-JS renderAll/start structure; sales-specific
// sections are replaced by a model-driven tile renderer and pointer interactions.

export const HANDLE_SIZE = 8;
export const HANDLE_NAMES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

export function handlePositions(tile) {
  const { x, y, width: w, height: h } = tile;
  return {
    nw: { x, y }, n: { x: x + w / 2, y }, ne: { x: x + w, y },
    e: { x: x + w, y: y + h / 2 }, se: { x: x + w, y: y + h },
    s: { x: x + w / 2, y: y + h }, sw: { x, y: y + h }, w: { x, y: y + h / 2 },
  };
}

export class DashboardGrid {
  constructor(canvas, model, options = {}) {
    if (!canvas?.getContext) throw new Error('DashboardGrid requires a canvas');
    if (!model) throw new Error('DashboardGrid requires a GridModel');
    this.canvas = canvas;
    this.model = model;
    this.ctx = canvas.getContext('2d');
    this.selectedId = null;
    this.onChange = options.onChange ?? (() => {});
    this.onSelect = options.onSelect ?? (() => {});
    this.handleSize = options.handleSize ?? HANDLE_SIZE;
    this.abortController = new AbortController();
    this.unsubscribeFilters = this.model.subscribeFilters?.(() => this.render()) ?? (() => {});
    this.bindEvents();
    this.render();
  }

  render() {
    const ctx = this.ctx;
    const width = this.canvas.width;
    const height = this.canvas.height;
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, width, height);
    this.drawGrid(ctx, width, height);
    const tiles = this.model.getTiles().sort((a, b) => a.zIndex - b.zIndex);
    for (const tile of tiles) this.drawTile(ctx, tile);
    const selected = tiles.find((tile) => tile.id === this.selectedId);
    if (selected) this.drawHandles(ctx, selected);
    return this;
  }

  drawGrid(ctx, width, height) {
    const step = this.model.snapSize;
    ctx.save();
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x <= width; x += step) { ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, height); }
    for (let y = 0; y <= height; y += step) { ctx.moveTo(0, y + 0.5); ctx.lineTo(width, y + 0.5); }
    ctx.stroke();
    ctx.restore();
  }

  drawTile(ctx, tile) {
    const selected = tile.id === this.selectedId;
    ctx.save();
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = selected ? '#2563eb' : '#94a3b8';
    ctx.lineWidth = selected ? 2 : 1;
    ctx.fillRect(tile.x, tile.y, tile.width, tile.height);
    ctx.strokeRect(tile.x, tile.y, tile.width, tile.height);
    ctx.fillStyle = '#0f172a';
    ctx.font = '13px system-ui, sans-serif';
    ctx.textBaseline = 'top';
    ctx.fillText(tile.title || tile.kind, tile.x + 10, tile.y + 10, Math.max(0, tile.width - 20));
    ctx.restore();
  }

  drawHandles(ctx, tile) {
    ctx.save();
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#2563eb';
    ctx.lineWidth = 1.5;
    for (const point of Object.values(handlePositions(tile))) {
      ctx.fillRect(point.x - this.handleSize / 2, point.y - this.handleSize / 2, this.handleSize, this.handleSize);
      ctx.strokeRect(point.x - this.handleSize / 2, point.y - this.handleSize / 2, this.handleSize, this.handleSize);
    }
    ctx.restore();
  }

  point(event) {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: (event.clientX - rect.left) * this.canvas.width / rect.width,
      y: (event.clientY - rect.top) * this.canvas.height / rect.height,
    };
  }

  hitHandle(point) {
    const tile = this.model.getTile(this.selectedId);
    if (!tile) return null;
    for (const [name, position] of Object.entries(handlePositions(tile))) {
      if (Math.abs(point.x - position.x) <= this.handleSize && Math.abs(point.y - position.y) <= this.handleSize) return name;
    }
    return null;
  }

  hitTile(point) {
    return this.model.getTiles().sort((a, b) => b.zIndex - a.zIndex)
      .find((tile) => point.x >= tile.x && point.x <= tile.x + tile.width && point.y >= tile.y && point.y <= tile.y + tile.height);
  }

  pointerDown(event) {
    const point = this.point(event);
    const handle = this.hitHandle(point);
    if (handle) this.model.beginResize(this.selectedId, handle, point.x, point.y);
    else {
      const tile = this.hitTile(point);
      this.selectedId = tile?.id ?? null;
      this.onSelect(this.selectedId);
      if (tile) this.model.beginDrag(tile.id, point.x, point.y);
    }
    this.canvas.classList.toggle('is-dragging', Boolean(this.model.dragState));
    this.canvas.classList.toggle('is-resizing', Boolean(this.model.resizeState));
    this.canvas.setPointerCapture?.(event.pointerId);
    this.render();
  }

  pointerMove(event) {
    const point = this.point(event);
    if (this.model.dragState) this.model.updateDrag(point.x, point.y);
    else if (this.model.resizeState) this.model.updateResize(point.x, point.y);
    else {
      const handle = this.hitHandle(point);
      this.canvas.dataset.handle = handle ?? '';
      this.canvas.style.cursor = handle ? `${handle}-resize` : this.hitTile(point) ? 'move' : 'default';
    }
    this.render();
  }

  pointerUp(event) {
    if (!this.model.dragState && !this.model.resizeState) return;
    this.model.endDrag();
    this.model.endResize();
    this.canvas.classList.remove('is-dragging', 'is-resizing');
    this.canvas.releasePointerCapture?.(event.pointerId);
    this.render();
    this.onChange(this.model.toJSON());
  }

  bindEvents() {
    const signal = this.abortController.signal;
    this.canvas.addEventListener('pointerdown', (event) => this.pointerDown(event), { signal });
    this.canvas.addEventListener('pointermove', (event) => this.pointerMove(event), { signal });
    this.canvas.addEventListener('pointerup', (event) => this.pointerUp(event), { signal });
    this.canvas.addEventListener('pointercancel', (event) => this.pointerUp(event), { signal });
  }

  destroy() {
    this.unsubscribeFilters();
    this.abortController.abort();
  }
}

export function createDashboardGrid(canvas, model, options) {
  return new DashboardGrid(canvas, model, options);
}
