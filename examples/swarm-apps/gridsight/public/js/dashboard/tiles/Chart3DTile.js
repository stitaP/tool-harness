// GridSight 3D chart dashboard tiles (US0055).
// Rendering is supplied by the project's WebGL renderer; this class owns the
// dashboard lifecycle, configuration, filtering, resizing and standalone export.

import { TileBase, registerTileType } from '../../../dashboard/tiles.js';
import { Chart3DInteraction } from '../../charts/Chart3DInteraction.js';

export const CHART3D_TYPES = Object.freeze(['chart3d-surface', 'chart3d-scatter', 'chart3d-column']);
export const CHART3D_SNAP_SIZE = 20;

const TYPE_TO_CHART = Object.freeze({
  'chart3d-surface': 'surface',
  'chart3d-scatter': 'scatter',
  'chart3d-column': 'column',
});

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);
}

function safeJson(value) {
  return JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}

function snap(value) {
  return Math.max(CHART3D_SNAP_SIZE, Math.round(value / CHART3D_SNAP_SIZE) * CHART3D_SNAP_SIZE);
}

function eventDetail(event) {
  return event?.detail ?? event ?? {};
}

/** A TileBase-compatible 3D chart with an injectable WebGL renderer. */
export class Chart3DTile extends TileBase {
  static type = 'chart3d-surface';
  static defaultSize = { w: 400, h: 300 };
  static defaultConfig = { chartType: 'surface', dataRange: '', series: {}, options: {} };
  type = 'chart3d-surface';

  static getConfigSchema() {
    return {
      type: 'object', required: ['chartType', 'dataRange'], additionalProperties: false,
      properties: {
        chartType: { type: 'string', enum: ['surface', 'scatter', 'column'] },
        dataRange: { type: 'string' },
        series: { type: 'object' },
        options: { type: 'object' },
      },
    };
  }

  constructor(config = {}) {
    const { renderer, rendererFactory, canvas, interaction, interactionFactory, eventBus, ...tileConfig } = config;
    const type = config.type && CHART3D_TYPES.includes(config.type) ? config.type : 'chart3d-surface';
    const chartType = config.chartType ?? TYPE_TO_CHART[type];
    super({ ...tileConfig, chartType });
    this.type = type;
    this.chartType = chartType;
    this.canvas = canvas ?? null;
    this.renderer = renderer ?? rendererFactory?.(this.canvas, this) ?? null;
    this.interaction = interaction ?? null;
    this.eventBus = eventBus ?? null;
    this.unsubscribers = [];
    this.renderCount = 0;
    this.lastSnapshot = null;
    if (this.canvas && !this.interaction && this.canvas.addEventListener) {
      this.interaction = interactionFactory?.(this.canvas, this) ?? new Chart3DInteraction(this.canvas, this.config.options.interaction);
    }
    if (eventBus) this.connectSlicer(eventBus);
  }

  get chartTypeName() { return TYPE_TO_CHART[this.type] ?? this.config.chartType; }

  validateConfig() {
    super.validateConfig();
    if (!['surface', 'scatter', 'column'].includes(this.config.chartType)) {
      throw new Error(`Unsupported 3D chart type: ${this.config.chartType}`);
    }
  }

  /** Return a DOM-independent description consumed by the dashboard property panel. */
  getConfigPanel() {
    return {
      title: '3D chart',
      fields: [
        { name: 'chartType', label: 'Chart type', input: 'select', values: ['surface', 'scatter', 'column'], value: this.chartTypeName },
        { name: 'dataRange', label: 'Data range', input: 'text', value: this.config.dataRange, placeholder: 'Sheet1!A1:C20' },
        { name: 'series', label: 'Series', input: 'json', value: this.config.series },
        { name: 'options', label: 'Chart options', input: 'json', value: this.config.options },
      ],
    };
  }

  renderConfigPanel(documentRef = globalThis.document) {
    if (!documentRef?.createElement) return this.getConfigPanel();
    const form = documentRef.createElement('form');
    form.className = 'chart3d-config';
    form.dataset.tileId = this.id;
    for (const field of this.getConfigPanel().fields) {
      const label = documentRef.createElement('label');
      label.textContent = field.label;
      const input = documentRef.createElement(field.input === 'select' ? 'select' : 'input');
      input.name = field.name;
      input.dataset.configField = field.name;
      if (field.input === 'select') {
        for (const value of field.values) {
          const option = documentRef.createElement('option');
          option.value = value;
          option.textContent = value;
          option.selected = value === field.value;
          input.appendChild(option);
        }
      } else {
        input.type = 'text';
        input.value = typeof field.value === 'object' ? JSON.stringify(field.value) : field.value;
        if (field.placeholder) input.placeholder = field.placeholder;
      }
      input.addEventListener('change', () => this.updateConfig({ [field.name]: input.value }));
      label.appendChild(input);
      form.appendChild(label);
    }
    return form;
  }

  updateConfig(patch = {}) {
    const next = { ...patch };
    for (const name of ['series', 'options']) {
      if (typeof next[name] === 'string') next[name] = JSON.parse(next[name]);
    }
    if (next.chartType) {
      if (!['surface', 'scatter', 'column'].includes(next.chartType)) throw new Error(`Unsupported 3D chart type: ${next.chartType}`);
      this.type = `chart3d-${next.chartType}`;
    }
    Object.assign(this.config, next);
    this.chartType = this.chartTypeName;
    this.validateConfig();
    this.updateChart();
    return this;
  }

  setData(rows) {
    super.setData(rows);
    this.updateChart();
    return this;
  }

  setFilterIndices(indices) {
    super.setFilterIndices(indices);
    this.updateChart();
    return this;
  }

  /** Convert row-oriented filtered data to the renderer's x/y/z contract. */
  getChartData() {
    const rows = this.getFilteredData();
    if (!Array.isArray(rows)) return { x: [], y: [], z: [], seriesName: 'Value' };
    if (!Array.isArray(rows[0]) && typeof rows[0] === 'object' && rows[0]?.z !== undefined && Array.isArray(rows[0]?.x)) return rows[0];
    const matrix = rows.map((row) => Array.isArray(row) ? row : [row?.x ?? 0, row?.y ?? 0, row?.z ?? row?.value ?? 0]);
    return {
      x: matrix[0]?.map((_, index) => index) ?? [],
      y: matrix.map((_, index) => index),
      z: matrix.map((row) => row.map((value) => Number.isFinite(Number(value)) ? Number(value) : 0)),
      seriesName: this.config.series?.name ?? this.config.seriesName ?? 'Value',
    };
  }

  updateChart() {
    if (!this.renderer) return null;
    const data = this.getChartData();
    this.renderer.setData?.(data, this.chartTypeName);
    this.renderer.render?.();
    this.renderCount += 1;
    return data;
  }

  render(ctx) {
    if (ctx) {
      this.drawFrame(ctx, `${this.chartTypeName} 3D chart`);
      ctx.restore?.();
    }
    this.updateChart();
    return `<div class="tile tile-chart3d" data-tile-id="${escapeHtml(this.id)}" data-chart-type="${this.chartTypeName}" data-point-count="${this.getFilteredData().length}"></div>`;
  }

  /** Snap dimensions to the dashboard's 20px grid and forward them to WebGL. */
  resize(width, height) {
    this.w = snap(width);
    this.h = snap(height);
    if (this.canvas) {
      this.canvas.width = this.w;
      this.canvas.height = this.h;
      if (this.canvas.style) {
        this.canvas.style.width = `${this.w}px`;
        this.canvas.style.height = `${this.h}px`;
      }
    }
    this.renderer?.resize?.(this.w, this.h);
    this.interaction?.resize?.(this.w, this.h);
    this.renderer?.render?.();
    return { width: this.w, height: this.h };
  }

  /** Connect the dashboard slicer bus; detail.indices/filterIndices selects rows. */
  connectSlicer(eventBus) {
    this.disconnectSlicer();
    this.eventBus = eventBus;
    const listener = (event) => {
      const detail = eventDetail(event);
      if (detail.tileId && detail.tileId !== this.id && detail.targetTileId !== this.id) return;
      const indices = detail.indices ?? detail.filterIndices;
      if (indices !== undefined || detail.clear) this.setFilterIndices(detail.clear ? null : indices);
    };
    for (const name of ['slicer-filter', 'slicer-change']) {
      if (typeof eventBus?.on === 'function') {
        const off = eventBus.on(name, listener);
        this.unsubscribers.push(typeof off === 'function' ? off : () => eventBus.off?.(name, listener));
      } else if (typeof eventBus?.addEventListener === 'function') {
        eventBus.addEventListener(name, listener);
        this.unsubscribers.push(() => eventBus.removeEventListener(name, listener));
      }
    }
    return () => this.disconnectSlicer();
  }

  disconnectSlicer() {
    for (const unsubscribe of this.unsubscribers.splice(0)) unsubscribe();
    this.eventBus = null;
  }

  /** Export a self-contained document with a rendered PNG and safe embedded data. */
  exportStandaloneHTML(options = {}) {
    this.renderer?.render?.();
    const snapshot = this.canvas?.toDataURL?.('image/png') ?? this.lastSnapshot ?? '';
    this.lastSnapshot = snapshot;
    const title = options.title ?? `${this.chartTypeName} 3D chart`;
    const payload = {
      type: this.type, chartType: this.chartTypeName, config: this.config,
      data: this.getFilteredData(), chartData: this.getChartData(), width: this.w, height: this.h,
    };
    return `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)}</title><style>html,body{margin:0;background:#f8fafc;font-family:system-ui,sans-serif}main{padding:20px}img{display:block;max-width:100%;width:${this.w}px;height:${this.h}px;background:white}</style></head>
<body><main><h1>${escapeHtml(title)}</h1>${snapshot ? `<img id="chart3d-snapshot" alt="${escapeHtml(title)}" src="${escapeHtml(snapshot)}">` : '<p>No WebGL snapshot is available.</p>'}</main>
<script type="application/json" id="chart3d-data">${safeJson(payload)}</script></body></html>`;
  }

  destroy() {
    this.disconnectSlicer();
    this.interaction?.destroy?.();
    this.renderer?.destroy?.();
    this.canvas = null;
    this.renderer = null;
    this.interaction = null;
  }
}

export class Chart3DSurfaceTile extends Chart3DTile {
  static type = 'chart3d-surface';
  type = 'chart3d-surface';
  constructor(config = {}) { super({ ...config, type: 'chart3d-surface', chartType: 'surface' }); }
}
export class Chart3DScatterTile extends Chart3DTile {
  static type = 'chart3d-scatter';
  type = 'chart3d-scatter';
  constructor(config = {}) { super({ ...config, type: 'chart3d-scatter', chartType: 'scatter' }); }
}
export class Chart3DColumnTile extends Chart3DTile {
  static type = 'chart3d-column';
  type = 'chart3d-column';
  constructor(config = {}) { super({ ...config, type: 'chart3d-column', chartType: 'column' }); }
}

export function registerChart3DTiles(register = registerTileType) {
  register('chart3d-surface', Chart3DSurfaceTile);
  register('chart3d-scatter', Chart3DScatterTile);
  register('chart3d-column', Chart3DColumnTile);
}

registerChart3DTiles();

export default Chart3DTile;
