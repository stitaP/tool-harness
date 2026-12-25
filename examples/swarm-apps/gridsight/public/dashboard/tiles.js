// Browser-side GridSight tile classes (US0032), mirroring src/dashboard/tiles.ts.
// No framework or build step; Canvas 2D contexts and HTML renderers are supported.

let nextTileId = 1;

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);
}

export function markdownToHtml(markdown) {
  const output = [];
  let paragraph = [];
  const inline = (value) => escapeHtml(value)
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*]+)\*/g, '<em>$1</em>');
  const flush = () => {
    if (paragraph.length) output.push(`<p>${inline(paragraph.join(' '))}</p>`);
    paragraph = [];
  };
  for (const line of String(markdown ?? '').split(/\r?\n/)) {
    const heading = /^(#{1,6})\s+(.+)$/.exec(line);
    if (heading) {
      flush();
      const level = heading[1].length;
      output.push(`<h${level}>${inline(heading[2])}</h${level}>`);
    } else if (line.trim()) paragraph.push(line.trim());
    else flush();
  }
  flush();
  return output.join('');
}

export class TileBase {
  static getConfigSchema() { throw new Error('Tile subclass must provide a schema'); }

  constructor(config = {}) {
    const { id, x, y, w, h, z, ...properties } = config;
    this.id = id ?? `tile-${nextTileId++}`;
    this.x = Number.isFinite(x) ? x : 0;
    this.y = Number.isFinite(y) ? y : 0;
    this.w = Math.max(1, Number.isFinite(w) ? w : this.constructor.defaultSize.w);
    this.h = Math.max(1, Number.isFinite(h) ? h : this.constructor.defaultSize.h);
    this.z = Number.isFinite(z) ? z : 0;
    this.config = { ...this.constructor.defaultConfig, ...properties };
    this.data = [];
    this.filterIndices = null;
    this.validateConfig();
  }

  get width() { return this.w; }
  set width(value) { this.w = value; }
  get height() { return this.h; }
  set height(value) { this.h = value; }
  get zIndex() { return this.z; }
  set zIndex(value) { this.z = value; }
  get kind() { return this.type; }

  getConfigSchema() { return this.constructor.getConfigSchema(); }

  validateConfig() {
    for (const field of this.getConfigSchema().required) {
      const value = this.config[field];
      if (value === undefined || value === null || value === '') {
        throw new Error(`${this.type} tile requires config.${field}`);
      }
    }
  }

  setData(rows) {
    this.data = Array.isArray(rows) ? rows : [];
    return this;
  }

  setFilterIndices(indices) {
    this.filterIndices = indices == null ? null : [...indices];
    return this;
  }

  getFilteredData() {
    return this.filterIndices == null
      ? [...this.data]
      : this.filterIndices.filter((index) => index >= 0 && index < this.data.length).map((index) => this.data[index]);
  }

  drawFrame(ctx, title) {
    ctx.save?.();
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#cbd5e1';
    ctx.fillRect?.(this.x, this.y, this.w, this.h);
    ctx.strokeRect?.(this.x, this.y, this.w, this.h);
    ctx.fillStyle = '#0f172a';
    ctx.font = '13px system-ui, sans-serif';
    ctx.textBaseline = 'top';
    ctx.fillText?.(title, this.x + 10, this.y + 10, Math.max(0, this.w - 20));
  }

  render(ctx) {
    this.drawFrame(ctx, this.type);
    ctx.restore?.();
    return '';
  }
}

export class ChartTile extends TileBase {
  static type = 'chart';
  static defaultSize = { w: 400, h: 300 };
  static defaultConfig = { chartType: 'column', dataRange: '', options: {} };
  type = 'chart';
  static getConfigSchema() {
    return { type: 'object', required: ['chartType'], additionalProperties: false, properties: {
      chartType: { type: 'string', enum: ['column', 'bar', 'line', 'area', 'pie', 'donut', 'scatter', 'histogram', 'box', 'heatmap', 'waterfall', 'funnel'] },
      dataRange: { type: 'string' }, options: { type: 'object' },
    } };
  }
  render(ctx) {
    this.drawFrame(ctx, `${this.config.chartType} chart`);
    ctx.restore?.();
    return `<div class="tile tile-chart" data-chart-type="${escapeHtml(this.config.chartType)}" data-point-count="${this.getFilteredData().length}"></div>`;
  }
}

export class KPITile extends TileBase {
  static type = 'kpi';
  static defaultSize = { w: 200, h: 120 };
  static defaultConfig = { valueRange: '', label: 'KPI', format: 'number', trendRange: '' };
  type = 'kpi';
  static getConfigSchema() {
    return { type: 'object', required: ['valueRange'], additionalProperties: false, properties: {
      valueRange: { type: 'string' }, label: { type: 'string' }, format: { type: 'string' }, trendRange: { type: 'string' },
    } };
  }
  getValue() {
    const key = String(this.config.valueRange).split('!').at(-1);
    return this.getFilteredData().reduce((sum, row) => {
      const value = Array.isArray(row) ? row[0] : row?.[key];
      return sum + (Number.isFinite(Number(value)) ? Number(value) : 0);
    }, 0);
  }
  render(ctx) {
    this.drawFrame(ctx, String(this.config.label));
    ctx.restore?.();
    return `<div class="tile tile-kpi"><span>${escapeHtml(this.config.label)}</span><output data-range="${escapeHtml(this.config.valueRange)}">${this.getValue()}</output></div>`;
  }
}

export class TableTile extends TileBase {
  static type = 'table';
  static defaultSize = { w: 400, h: 300 };
  static defaultConfig = { dataRange: '', columns: [], pagination: { enabled: true, pageSize: 25 } };
  type = 'table';
  static getConfigSchema() {
    return { type: 'object', required: ['dataRange'], additionalProperties: false, properties: {
      dataRange: { type: 'string' }, columns: { type: 'array', items: { type: 'string' } },
      pagination: { type: 'object', properties: { enabled: { type: 'boolean' }, pageSize: { type: 'number', minimum: 1 } } },
    } };
  }
  render(ctx) {
    this.drawFrame(ctx, 'Table');
    ctx.restore?.();
    return `<div class="tile tile-table" data-range="${escapeHtml(this.config.dataRange)}" data-row-count="${this.getFilteredData().length}"><table></table></div>`;
  }
}

export class SlicerTile extends TileBase {
  static type = 'slicer';
  static defaultSize = { w: 200, h: 150 };
  static defaultConfig = { columnRange: '', values: [], multiSelect: true };
  type = 'slicer';
  static getConfigSchema() {
    return { type: 'object', required: ['columnRange'], additionalProperties: false, properties: {
      columnRange: { type: 'string' }, values: { type: 'array', items: {} }, multiSelect: { type: 'boolean' },
    } };
  }
  validateConfig() {
    super.validateConfig();
    if (!Array.isArray(this.config.values)) throw new Error('slicer tile config.values must be an array');
    if (!this.config.multiSelect && this.config.values.length > 1) {
      throw new Error('slicer tile allows multiple values only when multiSelect is true');
    }
  }
  setColumnValues(values) {
    const counts = new Map();
    for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
    this.valueCounts = [...counts].map(([value, count]) => ({ value, count }));
    this.config.values = this.config.values.filter((value) => counts.has(value));
    return this.valueCounts;
  }
  getValueCounts() { return (this.valueCounts ?? []).map((entry) => ({ ...entry })); }
  setFilterValues(values) {
    const selected = [...new Set(values)];
    this.config.values = this.config.multiSelect ? selected : selected.slice(-1);
    this.config.onChange?.([...this.config.values]);
    return this;
  }
  render(ctx) {
    this.drawFrame(ctx, 'Slicer');
    ctx.restore?.();
    const multiple = this.config.multiSelect ? ' multiple' : '';
    const inputType = this.config.multiSelect ? 'checkbox' : 'radio';
    const options = this.getValueCounts().map(({ value, count }) => `<label><input type="${inputType}" name="${escapeHtml(this.id)}" value="${escapeHtml(value)}">${escapeHtml(value)} (${count})</label>`).join('');
    return `<div class="tile tile-slicer"><select${multiple}>${this.config.values.map((value) => `<option>${escapeHtml(value)}</option>`).join('')}</select><div class="slicer-values">${options}</div></div>`;
  }
}

export class TextTile extends TileBase {
  static type = 'text';
  static defaultSize = { w: 300, h: 100 };
  static defaultConfig = { markdown: '', fontSize: 14 };
  type = 'text';
  static getConfigSchema() {
    return { type: 'object', required: ['markdown'], additionalProperties: false, properties: {
      markdown: { type: 'string' }, fontSize: { type: 'number', minimum: 1 },
    } };
  }
  render(ctx) {
    this.drawFrame(ctx, 'Text');
    ctx.restore?.();
    return `<div class="tile tile-text" style="font-size:${Number(this.config.fontSize)}px">${markdownToHtml(this.config.markdown)}</div>`;
  }
}

const registry = new Map();

export function registerTileType(type, TileClass) {
  if (!type || typeof TileClass !== 'function') throw new Error('A tile type and constructor are required');
  registry.set(type, TileClass);
}

export function createTile(type, config = {}) {
  const TileClass = registry.get(type);
  if (!TileClass) throw new Error(`Unknown tile type: ${type}`);
  return new TileClass(config);
}

export function getTileTypes() { return [...registry.keys()]; }

registerTileType('chart', ChartTile);
registerTileType('kpi', KPITile);
registerTileType('table', TableTile);
registerTileType('slicer', SlicerTile);
registerTileType('text', TextTile);
