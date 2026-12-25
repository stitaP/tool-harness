// GridSight dashboard tile types and registry (US0032).
// Pure TypeScript: rendering accepts a CanvasRenderingContext2D-like object.

import type { TileKind } from './grid';

export interface RenderContext {
  fillStyle?: string;
  strokeStyle?: string;
  font?: string;
  textBaseline?: string;
  save?(): void;
  restore?(): void;
  fillRect?(x: number, y: number, w: number, h: number): void;
  strokeRect?(x: number, y: number, w: number, h: number): void;
  fillText?(text: string, x: number, y: number, maxWidth?: number): void;
}

export interface ConfigSchema {
  type: 'object';
  properties: Record<string, Record<string, unknown>>;
  required: string[];
  additionalProperties: boolean;
}

export interface TileOptions {
  id?: string;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  z?: number;
  [key: string]: unknown;
}

export type TileConfig = Record<string, unknown> & TileOptions;
export type TileConstructor = new (config?: TileConfig) => TileBase;

let nextTileId = 1;

function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character] as string);
}

/** Small safe markdown subset used by text tiles (headings, emphasis, paragraphs). */
export function markdownToHtml(markdown: unknown): string {
  const lines = String(markdown ?? '').split(/\r?\n/);
  const output: string[] = [];
  let paragraph: string[] = [];
  const inline = (value: string) => escapeHtml(value)
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*]+)\*/g, '<em>$1</em>');
  const flush = () => {
    if (paragraph.length) output.push(`<p>${inline(paragraph.join(' '))}</p>`);
    paragraph = [];
  };
  for (const line of lines) {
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

export abstract class TileBase {
  static readonly type: TileKind;
  static readonly defaultSize: { w: number; h: number };
  static readonly defaultConfig: Record<string, unknown>;
  static getConfigSchema(): ConfigSchema { throw new Error('Tile subclass must provide a schema'); }

  readonly id: string;
  abstract readonly type: TileKind;
  x: number;
  y: number;
  w: number;
  h: number;
  z: number;
  config: Record<string, unknown>;
  data: unknown[] = [];
  filterIndices: number[] | null = null;

  constructor(config: TileConfig = {}) {
    const ctor = this.constructor as typeof TileBase;
    const { id, x, y, w, h, z, ...properties } = config;
    this.id = id ?? `tile-${nextTileId++}`;
    this.x = Number.isFinite(x) ? Number(x) : 0;
    this.y = Number.isFinite(y) ? Number(y) : 0;
    this.w = Math.max(1, Number.isFinite(w) ? Number(w) : ctor.defaultSize.w);
    this.h = Math.max(1, Number.isFinite(h) ? Number(h) : ctor.defaultSize.h);
    this.z = Number.isFinite(z) ? Number(z) : 0;
    this.config = { ...ctor.defaultConfig, ...properties };
    this.validateConfig();
  }

  // Aliases keep tiles compatible with the existing GridModel/DashboardGrid.
  get width(): number { return this.w; }
  set width(value: number) { this.w = value; }
  get height(): number { return this.h; }
  set height(value: number) { this.h = value; }
  get zIndex(): number { return this.z; }
  set zIndex(value: number) { this.z = value; }
  get kind(): TileKind { return this.type; }

  getConfigSchema(): ConfigSchema {
    return (this.constructor as typeof TileBase).getConfigSchema();
  }

  validateConfig(): void {
    const schema = this.getConfigSchema();
    for (const field of schema.required) {
      const value = this.config[field];
      if (value === undefined || value === null || value === '') {
        throw new Error(`${this.type} tile requires config.${field}`);
      }
    }
  }

  setData(rows: unknown[]): this {
    this.data = Array.isArray(rows) ? rows : [];
    return this;
  }

  setFilterIndices(indices: Iterable<number> | null): this {
    this.filterIndices = indices == null ? null : [...indices];
    return this;
  }

  getFilteredData(): unknown[] {
    return this.filterIndices == null
      ? [...this.data]
      : this.filterIndices.filter((index) => index >= 0 && index < this.data.length).map((index) => this.data[index]);
  }

  protected drawFrame(ctx: RenderContext, title: string): void {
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

  protected finishFrame(ctx: RenderContext): void { ctx.restore?.(); }

  render(ctx: RenderContext): string {
    this.drawFrame(ctx, this.type);
    this.finishFrame(ctx);
    return '';
  }
}

export class ChartTile extends TileBase {
  static readonly type = 'chart' as const;
  static readonly defaultSize = { w: 400, h: 300 };
  static readonly defaultConfig = { chartType: 'column', dataRange: '', options: {} };
  readonly type = 'chart' as const;
  static getConfigSchema(): ConfigSchema {
    return { type: 'object', required: ['chartType'], additionalProperties: false, properties: {
      chartType: { type: 'string', enum: ['column', 'bar', 'line', 'area', 'pie', 'donut', 'scatter', 'histogram', 'box', 'heatmap', 'waterfall', 'funnel'] },
      dataRange: { type: 'string' }, options: { type: 'object' },
    } };
  }
  render(ctx: RenderContext): string {
    this.drawFrame(ctx, `${this.config.chartType} chart`);
    this.finishFrame(ctx);
    return `<div class="tile tile-chart" data-chart-type="${escapeHtml(this.config.chartType)}" data-point-count="${this.getFilteredData().length}"></div>`;
  }
}

export class KPITile extends TileBase {
  static readonly type = 'kpi' as const;
  static readonly defaultSize = { w: 200, h: 120 };
  static readonly defaultConfig = { valueRange: '', label: 'KPI', format: 'number', trendRange: '' };
  readonly type = 'kpi' as const;
  static getConfigSchema(): ConfigSchema {
    return { type: 'object', required: ['valueRange'], additionalProperties: false, properties: {
      valueRange: { type: 'string' }, label: { type: 'string' }, format: { type: 'string' }, trendRange: { type: 'string' },
    } };
  }
  getValue(): number {
    const key = String(this.config.valueRange).split('!').at(-1) ?? '';
    return this.getFilteredData().reduce((sum: number, row) => {
      const value = Array.isArray(row) ? row[0] : (row as Record<string, unknown>)?.[key];
      return sum + (Number.isFinite(Number(value)) ? Number(value) : 0);
    }, 0);
  }
  render(ctx: RenderContext): string {
    this.drawFrame(ctx, String(this.config.label));
    this.finishFrame(ctx);
    return `<div class="tile tile-kpi"><span>${escapeHtml(this.config.label)}</span><output data-range="${escapeHtml(this.config.valueRange)}">${this.getValue()}</output></div>`;
  }
}

export class TableTile extends TileBase {
  static readonly type = 'table' as const;
  static readonly defaultSize = { w: 400, h: 300 };
  static readonly defaultConfig = { dataRange: '', columns: [], pagination: { enabled: true, pageSize: 25 } };
  readonly type = 'table' as const;
  static getConfigSchema(): ConfigSchema {
    return { type: 'object', required: ['dataRange'], additionalProperties: false, properties: {
      dataRange: { type: 'string' }, columns: { type: 'array', items: { type: 'string' } },
      pagination: { type: 'object', properties: { enabled: { type: 'boolean' }, pageSize: { type: 'number', minimum: 1 } } },
    } };
  }
  render(ctx: RenderContext): string {
    this.drawFrame(ctx, 'Table');
    this.finishFrame(ctx);
    return `<div class="tile tile-table" data-range="${escapeHtml(this.config.dataRange)}" data-row-count="${this.getFilteredData().length}"><table></table></div>`;
  }
}

export class SlicerTile extends TileBase {
  static readonly type = 'slicer' as const;
  static readonly defaultSize = { w: 200, h: 150 };
  static readonly defaultConfig = { columnRange: '', values: [], multiSelect: true };
  readonly type = 'slicer' as const;
  valueCounts: Array<{ value: unknown; count: number }> = [];
  static getConfigSchema(): ConfigSchema {
    return { type: 'object', required: ['columnRange'], additionalProperties: false, properties: {
      columnRange: { type: 'string' }, values: { type: 'array', items: {} }, multiSelect: { type: 'boolean' },
    } };
  }
  validateConfig(): void {
    super.validateConfig();
    if (!Array.isArray(this.config.values)) throw new Error('slicer tile config.values must be an array');
    if (!this.config.multiSelect && this.config.values.length > 1) {
      throw new Error('slicer tile allows multiple values only when multiSelect is true');
    }
  }
  setColumnValues(values: unknown[]): Array<{ value: unknown; count: number }> {
    const counts = new Map<unknown, number>();
    for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
    this.valueCounts = [...counts].map(([value, count]) => ({ value, count }));
    this.config.values = (this.config.values as unknown[]).filter((value) => counts.has(value));
    return this.getValueCounts();
  }
  getValueCounts(): Array<{ value: unknown; count: number }> {
    return this.valueCounts.map((entry) => ({ ...entry }));
  }
  setFilterValues(values: unknown[]): this {
    const selected = [...new Set(values)];
    this.config.values = this.config.multiSelect ? selected : selected.slice(-1);
    (this.config.onChange as ((values: unknown[]) => void) | undefined)?.([...selected]);
    return this;
  }
  render(ctx: RenderContext): string {
    this.drawFrame(ctx, 'Slicer');
    this.finishFrame(ctx);
    const multiple = this.config.multiSelect ? ' multiple' : '';
    const inputType = this.config.multiSelect ? 'checkbox' : 'radio';
    const options = this.valueCounts.map(({ value, count }) => `<label><input type="${inputType}" name="${escapeHtml(this.id)}" value="${escapeHtml(value)}">${escapeHtml(value)} (${count})</label>`).join('');
    return `<div class="tile tile-slicer"><select${multiple}>${(this.config.values as unknown[]).map((value) => `<option>${escapeHtml(value)}</option>`).join('')}</select><div class="slicer-values">${options}</div></div>`;
  }
}

export class TextTile extends TileBase {
  static readonly type = 'text' as const;
  static readonly defaultSize = { w: 300, h: 100 };
  static readonly defaultConfig = { markdown: '', fontSize: 14 };
  readonly type = 'text' as const;
  static getConfigSchema(): ConfigSchema {
    return { type: 'object', required: ['markdown'], additionalProperties: false, properties: {
      markdown: { type: 'string' }, fontSize: { type: 'number', minimum: 1 },
    } };
  }
  render(ctx: RenderContext): string {
    this.drawFrame(ctx, 'Text');
    this.finishFrame(ctx);
    return `<div class="tile tile-text" style="font-size:${Number(this.config.fontSize)}px">${markdownToHtml(this.config.markdown)}</div>`;
  }
}

const registry = new Map<TileKind, TileConstructor>();

export function registerTileType(type: TileKind, TileClass: TileConstructor): void {
  if (!type || typeof TileClass !== 'function') throw new Error('A tile type and constructor are required');
  registry.set(type, TileClass);
}

export function createTile(type: TileKind, config: TileConfig = {}): TileBase {
  const TileClass = registry.get(type);
  if (!TileClass) throw new Error(`Unknown tile type: ${type}`);
  return new TileClass(config);
}

export function getTileTypes(): TileKind[] { return [...registry.keys()]; }

registerTileType('chart', ChartTile);
registerTileType('kpi', KPITile);
registerTileType('table', TableTile);
registerTileType('slicer', SlicerTile);
registerTileType('text', TextTile);
