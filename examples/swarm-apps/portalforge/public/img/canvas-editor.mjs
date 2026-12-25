// US0293: Editable canvas layers, box/select tools and bounded undo/redo.
// NO REUSE: GridSight fill.mjs is spreadsheet autofill and workbook-toolbar.mjs
// is a share-link dialog; neither provides canvas rendering or layer history.

import {
  createBox, updateBoxGeometry, hitTestBox, hitTestHandle, getResizeHandles, resizeBox,
  roundGeometry,
} from './shape-tools.mjs';

export const CANVAS_WIDTH = 1280;
export const CANVAS_HEIGHT = 720;
export const MAX_HISTORY = 100;

const clone = (value) => JSON.parse(JSON.stringify(value));

export class CanvasEditor {
  constructor(canvas, options = {}) {
    if (!canvas) throw new Error('CanvasEditor needs a canvas');
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.width = options.width ?? CANVAS_WIDTH;
    this.height = options.height ?? CANVAS_HEIGHT;
    canvas.width = this.width;
    canvas.height = this.height;
    this.layers = [];
    this.background = null;
    this.tool = 'select';
    this.selectedId = null;
    this.undoStack = [];
    this.redoStack = [];
    this.drag = null;
    this.listeners = new Set();
    this.bindEvents();
    this.render();
  }

  get selectedLayer() {
    return this.layers.find((layer) => layer.id === this.selectedId) ?? null;
  }

  subscribe(listener) {
    this.listeners.add(listener);
    listener(this);
    return () => this.listeners.delete(listener);
  }

  notify() {
    this.render();
    for (const listener of this.listeners) listener(this);
  }

  snapshot() {
    return clone({ layers: this.layers, selectedId: this.selectedId });
  }

  commit(before) {
    this.undoStack.push(before);
    if (this.undoStack.length > MAX_HISTORY) this.undoStack.shift();
    this.redoStack = [];
    this.notify();
  }

  mutate(callback) {
    const before = this.snapshot();
    callback();
    this.commit(before);
  }

  undo() {
    if (!this.undoStack.length) return;
    this.redoStack.push(this.snapshot());
    const state = this.undoStack.pop();
    this.layers = state.layers;
    this.selectedId = state.selectedId;
    this.notify();
  }

  redo() {
    if (!this.redoStack.length) return;
    this.undoStack.push(this.snapshot());
    const state = this.redoStack.pop();
    this.layers = state.layers;
    this.selectedId = state.selectedId;
    this.notify();
  }

  setTool(tool) {
    if (!['select', 'box'].includes(tool)) throw new Error(`Unsupported tool: ${tool}`);
    this.tool = tool;
    this.canvas.dataset.tool = tool;
    this.notify();
  }

  /**
   * Show a captured screenshot behind the annotation layers.
   * @param {string|HTMLImageElement} source - an image URL or an image element
   * @returns {Promise<void>} resolves once the image is on the canvas
   */
  setBackground(source) {
    const image = source instanceof HTMLImageElement ? source : new Image();
    return new Promise((resolve, reject) => {
      image.addEventListener('load', () => {
        this.background = image;
        this.render();
        resolve();
      });
      image.addEventListener('error', () => reject(new Error('Could not load the capture')));
      if (image instanceof HTMLImageElement) image.src = String(source);
      else image.src = String(source);
    });
  }

  selectLayer(id) {
    this.selectedId = id;
    this.notify();
  }

  addLayer(layer) {
    this.mutate(() => {
      layer.zIndex = this.layers.length;
      this.layers.push(layer);
      this.selectedId = layer.id;
    });
    return layer;
  }

  deleteSelected() {
    const layer = this.selectedLayer;
    if (!layer || layer.locked) return;
    this.mutate(() => {
      this.layers = this.layers.filter((item) => item.id !== layer.id);
      this.selectedId = null;
    });
  }

  updateSelectedStyle(patch) {
    const layer = this.selectedLayer;
    if (!layer || layer.locked) return;
    this.mutate(() => { layer.style = { ...layer.style, ...patch }; });
  }

  toggleLayer(id, property) {
    if (!['visible', 'locked'].includes(property)) return;
    const layer = this.layers.find((item) => item.id === id);
    if (!layer) return;
    this.mutate(() => { layer[property] = !layer[property]; });
  }

  point(event) {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: (event.clientX - rect.left) * this.width / rect.width,
      y: (event.clientY - rect.top) * this.height / rect.height,
    };
  }

  bindEvents() {
    this.canvas.addEventListener('pointerdown', (event) => this.pointerDown(event));
    this.canvas.addEventListener('pointermove', (event) => this.pointerMove(event));
    this.canvas.addEventListener('pointerup', (event) => this.pointerUp(event));
    this.canvas.addEventListener('pointercancel', () => { this.drag = null; this.notify(); });
    this.keyHandler = (event) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(event.target?.tagName)) return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault();
        event.shiftKey ? this.redo() : this.undo();
      } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'y') {
        event.preventDefault();
        this.redo();
      } else if (event.key === 'Delete' || event.key === 'Backspace') {
        event.preventDefault();
        this.deleteSelected();
      }
    };
    this.canvas.ownerDocument.addEventListener('keydown', this.keyHandler);
  }

  pointerDown(event) {
    if (event.button !== 0) return;
    const point = this.point(event);
    this.canvas.setPointerCapture(event.pointerId);
    if (this.tool === 'box') {
      const layer = createBox(point.x, point.y, { zIndex: this.layers.length });
      layer.geometry.startX = point.x;
      layer.geometry.startY = point.y;
      this.drag = { mode: 'create', layer, before: this.snapshot() };
      return;
    }
    const selected = this.selectedLayer;
    if (selected && !selected.locked) {
      const handle = hitTestHandle(selected, point.x, point.y);
      if (handle) {
        this.drag = { mode: 'resize', handle, original: clone(selected), before: this.snapshot() };
        return;
      }
    }
    const layer = [...this.layers].reverse().find((item) => hitTestBox(item, point.x, point.y));
    this.selectedId = layer?.id ?? null;
    if (layer) {
      this.drag = {
        mode: 'move', start: point, original: clone(layer), before: this.snapshot(), moved: false,
      };
    }
    this.notify();
  }

  pointerMove(event) {
    if (!this.drag) return;
    const point = this.point(event);
    const drag = this.drag;
    if (drag.mode === 'create') {
      updateBoxGeometry(drag.layer, point.x, point.y);
    } else if (drag.mode === 'move') {
      const layer = this.selectedLayer;
      layer.geometry.x = roundGeometry(drag.original.geometry.x + point.x - drag.start.x);
      layer.geometry.y = roundGeometry(drag.original.geometry.y + point.y - drag.start.y);
      drag.moved = true;
    } else if (drag.mode === 'resize') {
      this.selectedLayer.geometry = resizeBox(drag.original, drag.handle, point.x, point.y);
    }
    this.render();
  }

  pointerUp(event) {
    if (!this.drag) return;
    const drag = this.drag;
    this.drag = null;
    if (drag.mode === 'create') {
      updateBoxGeometry(drag.layer, this.point(event).x, this.point(event).y);
      delete drag.layer.geometry.startX;
      delete drag.layer.geometry.startY;
      if (drag.layer.geometry.w > 0 && drag.layer.geometry.h > 0) {
        this.layers.push(drag.layer);
        this.selectedId = drag.layer.id;
        this.commit(drag.before);
      } else this.notify();
    } else if (drag.mode === 'move' && !drag.moved) {
      this.redoStack = [];
      this.notify();
    } else {
      this.commit(drag.before);
    }
  }

  render() {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.width, this.height);
    if (this.background) {
      ctx.drawImage(this.background, 0, 0, this.width, this.height);
    }
    for (const layer of [...this.layers].sort((a, b) => a.zIndex - b.zIndex)) {
      if (!layer.visible || layer.type !== 'box') continue;
      const { x, y, w, h } = layer.geometry;
      ctx.fillStyle = layer.style.fill;
      ctx.strokeStyle = layer.style.stroke;
      ctx.lineWidth = layer.style.width;
      if (layer.style.fill && layer.style.fill !== 'transparent') ctx.fillRect(x, y, w, h);
      ctx.strokeRect(x, y, w, h);
    }
    const selected = this.selectedLayer;
    if (selected?.visible && this.tool === 'select') {
      ctx.save();
      ctx.strokeStyle = '#2563eb';
      ctx.lineWidth = 1;
      ctx.setLineDash([5, 4]);
      const g = selected.geometry;
      ctx.strokeRect(g.x - 3, g.y - 3, g.w + 6, g.h + 6);
      ctx.setLineDash([]);
      ctx.fillStyle = '#ffffff';
      for (const point of Object.values(getResizeHandles(selected))) {
        ctx.fillRect(point.x - 4, point.y - 4, 8, 8);
        ctx.strokeRect(point.x - 4, point.y - 4, 8, 8);
      }
      ctx.restore();
    }
  }
}

export function createCanvasEditor(canvas, options) {
  return new CanvasEditor(canvas, options);
}
