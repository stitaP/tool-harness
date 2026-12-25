// GridSight dependency-free Canvas 2D chart renderer (US0033).
// TODO_OWNER: replace/confirm this provisional categorical palette when the owner supplies it.
export const DEFAULT_PALETTE: readonly string[] = Object.freeze([
  '#2563eb', '#dc2626', '#16a34a', '#9333ea', '#ea580c',
  '#0891b2', '#db2777', '#65a30d', '#4f46e5', '#d97706',
]);
export const LABEL_FONT = '12px system-ui';
export const TITLE_FONT = '14px system-ui';
export const CHART_TYPES = ['column', 'bar', 'line', 'area', 'pie'] as const;

export type ChartType = typeof CHART_TYPES[number];
export interface ChartSeries { name?: string; values: number[] }
export interface ChartData { categories: unknown[]; series: ChartSeries[] }
export interface Margins { top: number; right: number; bottom: number; left: number }
export interface ChartOptions {
  width?: number; height?: number; title?: string; showLegend?: boolean;
  tickCount?: number; palette?: string[]; margins?: Partial<Margins>;
  background?: string; labelFont?: string; titleFont?: string; chartType?: ChartType;
}
export interface Domain { type: 'numeric' | 'categorical'; min?: number; max?: number; values?: string[] }
export interface Tick { value: number | string; label: string; position: number }
export interface Plot { left: number; top: number; right: number; bottom: number; width: number; height: number }
export interface BarGeometry {
  x: number; y: number; width: number; height: number; seriesIndex: number;
  categoryIndex: number; name: string; category: string; value: number;
}
export interface PointGeometry {
  x: number; y: number; value: number; seriesIndex: number;
  categoryIndex: number; name: string; category: string;
}
export interface SliceGeometry {
  cx: number; cy: number; radius: number; startAngle: number; endAngle: number;
  value: number; categoryIndex: number; category: string;
}
export interface ChartLayout {
  categories: string[]; series: { name: string; values: number[] }[];
  width: number; height: number; title: string; showLegend: boolean;
  palette: string[]; labelFont: string; titleFont: string; margins: Margins; plot: Plot;
  xDomain: Domain; yDomain: Domain; xTicks: Tick[]; yTicks: Tick[];
  numericDomain: { min: number; max: number }; horizontal: boolean;
  bars: BarGeometry[]; points: PointGeometry[][]; slices: SliceGeometry[];
}
export interface CanvasContext {
  fillStyle: string; strokeStyle: string; font: string; textAlign: string;
  textBaseline: string; lineWidth: number;
  save(): void; restore(): void; fillRect(x: number, y: number, w: number, h: number): void;
  beginPath(): void; moveTo(x: number, y: number): void; lineTo(x: number, y: number): void;
  closePath(): void; stroke(): void; fill(): void;
  arc(x: number, y: number, radius: number, start: number, end: number): void;
  fillText(text: string, x: number, y: number): void;
}
export interface MousePosition { x: number; y: number }
export type TooltipHit = (Partial<BarGeometry> & Partial<PointGeometry> & Partial<SliceGeometry> & { label?: string }) | null;

const DEFAULTS = { width: 400, height: 300, title: '', showLegend: true, tickCount: 5 };
const finite = (value: unknown): number => Number.isFinite(Number(value)) ? Number(value) : 0;
const clamp = (value: number, min: number, max: number): number => Math.max(min, Math.min(max, value));

function normalizeData(data: ChartData) {
  if (!data || !Array.isArray(data.categories) || !Array.isArray(data.series)) {
    throw new TypeError('Chart data requires categories and series arrays');
  }
  const categories = data.categories.map(String);
  const series = data.series.map((item, index) => {
    if (!item || !Array.isArray(item.values)) throw new TypeError('Each series requires a values array');
    if (item.values.length !== categories.length) {
      throw new RangeError(`Series ${index} must have one value per category`);
    }
    return { name: String(item.name ?? `Series ${index + 1}`), values: item.values.map(finite) };
  });
  if (!categories.length || !series.length) throw new RangeError('Chart data must not be empty');
  return { categories, series };
}

function numericDomain(values: number[]) {
  let min = Math.min(0, ...values);
  let max = Math.max(0, ...values);
  if (min === max) max = min === 0 ? 1 : min + Math.abs(min) * 0.1;
  const padding = (max - min) * 0.05;
  if (min < 0) min -= padding;
  max += padding;
  return { min, max };
}

function ticksFor(domain: { min: number; max: number }, count: number, horizontal: boolean, plot: Plot): Tick[] {
  return Array.from({ length: count + 1 }, (_, index) => {
    const ratio = index / count;
    const value = domain.min + (domain.max - domain.min) * ratio;
    return {
      value,
      label: Math.abs(value) < 1e-10 ? '0' : Number(value.toFixed(6)).toString(),
      position: horizontal ? plot.left + ratio * plot.width : plot.bottom - ratio * plot.height,
    };
  });
}

/** Compute all chart geometry without requiring a DOM or Canvas implementation. */
export function computeLayout(data: ChartData, options: ChartOptions = {}): ChartLayout {
  const normalized = normalizeData(data);
  const settings = { ...DEFAULTS, ...options };
  const width = Math.max(120, finite(settings.width));
  const height = Math.max(100, finite(settings.height));
  const tickCount = clamp(Math.round(finite(settings.tickCount)), 2, 12);
  const margins: Margins = {
    top: settings.title ? 36 : 20,
    right: settings.showLegend ? 112 : 20,
    bottom: 44,
    left: 56,
    ...(settings.margins || {}),
  };
  const plot: Plot = {
    left: margins.left, top: margins.top, right: width - margins.right, bottom: height - margins.bottom,
    width: 0, height: 0,
  };
  plot.width = Math.max(1, plot.right - plot.left);
  plot.height = Math.max(1, plot.bottom - plot.top);
  const values = normalized.series.flatMap((item) => item.values);
  const numeric = numericDomain(values);
  const categorical: Domain = { type: 'categorical', values: [...normalized.categories] };
  const horizontal = settings.chartType === 'bar';
  const xDomain: Domain = horizontal ? { type: 'numeric', ...numeric } : categorical;
  const yDomain: Domain = horizontal ? categorical : { type: 'numeric', ...numeric };
  const categoryTicks: Tick[] = normalized.categories.map((label, index) => ({
    label, value: label,
    position: horizontal
      ? plot.top + (index + 0.5) * plot.height / normalized.categories.length
      : plot.left + (index + 0.5) * plot.width / normalized.categories.length,
  }));
  const numericTicks = ticksFor(numeric, tickCount, horizontal, plot);
  return {
    ...normalized, width, height, title: String(settings.title || ''),
    showLegend: settings.showLegend !== false,
    palette: Array.isArray(settings.palette) && settings.palette.length ? [...settings.palette] : [...DEFAULT_PALETTE],
    labelFont: settings.labelFont || LABEL_FONT, titleFont: settings.titleFont || TITLE_FONT,
    margins, plot, xDomain, yDomain,
    xTicks: horizontal ? numericTicks : categoryTicks,
    yTicks: horizontal ? categoryTicks : numericTicks,
    numericDomain: numeric, horizontal, bars: [], points: [], slices: [],
  };
}

function line(ctx: CanvasContext, x1: number, y1: number, x2: number, y2: number): void {
  ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
}
function text(ctx: CanvasContext, value: unknown, x: number, y: number, align = 'left', baseline = 'middle'): void {
  ctx.textAlign = align; ctx.textBaseline = baseline; ctx.fillText(String(value), x, y);
}

export class ChartRenderer {
  computeLayout(data: ChartData, options: ChartOptions = {}): ChartLayout { return computeLayout(data, options); }

  drawChart(ctx: CanvasContext, chartType: ChartType, data: ChartData, options: ChartOptions = {}): ChartLayout {
    if (!ctx) throw new TypeError('A CanvasRenderingContext2D is required');
    if (!CHART_TYPES.includes(chartType)) throw new RangeError(`Unsupported chart type: ${chartType}`);
    const layout = computeLayout(data, { ...options, chartType });
    ctx.save();
    ctx.fillStyle = options.background || '#ffffff';
    ctx.fillRect(0, 0, layout.width, layout.height);
    if (layout.title) {
      ctx.fillStyle = '#0f172a'; ctx.font = layout.titleFont;
      text(ctx, layout.title, layout.width / 2, 18, 'center');
    }
    if (chartType !== 'pie') this.drawAxes(ctx, layout);
    this.drawSeries(ctx, layout, chartType);
    if (layout.showLegend) this.drawLegend(ctx, layout, chartType);
    ctx.restore();
    return layout;
  }

  drawAxes(ctx: CanvasContext, layout: ChartLayout): void {
    const { plot, xTicks, yTicks, horizontal } = layout;
    ctx.save(); ctx.font = layout.labelFont; ctx.lineWidth = 1;
    const numericTicks = horizontal ? xTicks : yTicks;
    for (const tick of numericTicks) {
      ctx.strokeStyle = '#e2e8f0';
      if (horizontal) line(ctx, tick.position, plot.top, tick.position, plot.bottom);
      else line(ctx, plot.left, tick.position, plot.right, tick.position);
      ctx.fillStyle = '#475569';
      if (horizontal) text(ctx, tick.label, tick.position, plot.bottom + 15, 'center');
      else text(ctx, tick.label, plot.left - 8, tick.position, 'right');
    }
    const categoryTicks = horizontal ? yTicks : xTicks;
    ctx.fillStyle = '#475569';
    for (const tick of categoryTicks) {
      if (horizontal) text(ctx, tick.label, plot.left - 8, tick.position, 'right');
      else text(ctx, tick.label, tick.position, plot.bottom + 15, 'center');
    }
    ctx.strokeStyle = '#64748b';
    line(ctx, plot.left, plot.top, plot.left, plot.bottom);
    line(ctx, plot.left, plot.bottom, plot.right, plot.bottom);
    ctx.restore();
  }

  drawSeries(ctx: CanvasContext, layout: ChartLayout, chartType: ChartType): void {
    if (!CHART_TYPES.includes(chartType)) throw new RangeError(`Unsupported chart type: ${chartType}`);
    if (chartType === 'pie') return this.drawPie(ctx, layout);
    const { plot, numericDomain: domain, categories, series, horizontal } = layout;
    const scaleX = (value: number) => plot.left + (value - domain.min) / (domain.max - domain.min) * plot.width;
    const scaleY = (value: number) => plot.bottom - (value - domain.min) / (domain.max - domain.min) * plot.height;
    const zeroX = scaleX(Math.max(domain.min, Math.min(domain.max, 0)));
    const zeroY = scaleY(Math.max(domain.min, Math.min(domain.max, 0)));
    ctx.save();
    if (chartType === 'column' || chartType === 'bar') {
      const categorySize = (horizontal ? plot.height : plot.width) / categories.length;
      const groupSize = categorySize * 0.76;
      const barThickness = groupSize / series.length;
      series.forEach((item, seriesIndex) => {
        ctx.fillStyle = layout.palette[seriesIndex % layout.palette.length];
        item.values.forEach((value, categoryIndex) => {
          const start = (horizontal ? plot.top : plot.left) + categoryIndex * categorySize
            + (categorySize - groupSize) / 2 + seriesIndex * barThickness;
          const thickness = Math.max(1, barThickness - 1);
          let bar: BarGeometry;
          if (horizontal) {
            const end = scaleX(value);
            bar = { x: Math.min(zeroX, end), y: start, width: Math.abs(end - zeroX), height: thickness,
              seriesIndex, categoryIndex, name: item.name, category: categories[categoryIndex], value };
          } else {
            const end = scaleY(value);
            bar = { x: start, y: Math.min(zeroY, end), width: thickness, height: Math.abs(end - zeroY),
              seriesIndex, categoryIndex, name: item.name, category: categories[categoryIndex], value };
          }
          ctx.fillRect(bar.x, bar.y, bar.width, bar.height);
          layout.bars.push(bar);
        });
      });
    } else {
      series.forEach((item, seriesIndex) => {
        const color = layout.palette[seriesIndex % layout.palette.length];
        const points: PointGeometry[] = item.values.map((value, categoryIndex) => ({
          x: plot.left + (categoryIndex + 0.5) * plot.width / categories.length,
          y: scaleY(value), value, seriesIndex, categoryIndex, name: item.name, category: categories[categoryIndex],
        }));
        if (chartType === 'area') {
          ctx.beginPath(); ctx.moveTo(points[0].x, zeroY);
          for (const point of points) ctx.lineTo(point.x, point.y);
          ctx.lineTo(points[points.length - 1].x, zeroY); ctx.closePath();
          ctx.fillStyle = `${color}55`; ctx.fill();
        }
        ctx.beginPath();
        points.forEach((point, index) => index ? ctx.lineTo(point.x, point.y) : ctx.moveTo(point.x, point.y));
        ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.stroke();
        ctx.fillStyle = color;
        for (const point of points) {
          ctx.beginPath(); ctx.arc(point.x, point.y, 3, 0, Math.PI * 2); ctx.fill();
        }
        layout.points.push(points);
      });
    }
    ctx.restore();
  }

  drawPie(ctx: CanvasContext, layout: ChartLayout): void {
    const values = layout.series[0].values.map((value) => Math.max(0, value));
    const total = values.reduce((sum, value) => sum + value, 0);
    if (total <= 0) throw new RangeError('Pie chart requires at least one positive value');
    const radius = Math.max(8, Math.min(layout.plot.width, layout.plot.height) / 2 - 4);
    const cx = layout.plot.left + layout.plot.width / 2;
    const cy = layout.plot.top + layout.plot.height / 2;
    let angle = -Math.PI / 2;
    ctx.save();
    values.forEach((value, index) => {
      const sweep = value / total * Math.PI * 2;
      const end = index === values.length - 1 ? Math.PI * 1.5 : angle + sweep;
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, radius, angle, end); ctx.closePath();
      ctx.fillStyle = layout.palette[index % layout.palette.length]; ctx.fill();
      layout.slices.push({ cx, cy, radius, startAngle: angle, endAngle: end, value, categoryIndex: index, category: layout.categories[index] });
      angle = end;
    });
    ctx.restore();
  }

  drawLegend(ctx: CanvasContext, layout: ChartLayout, chartType: ChartType = layout.horizontal ? 'bar' : 'column') {
    const entries = chartType === 'pie'
      ? layout.categories.map((name, index) => ({ name, color: layout.palette[index % layout.palette.length] }))
      : layout.series.map((item, index) => ({ name: item.name, color: layout.palette[index % layout.palette.length] }));
    ctx.save(); ctx.font = layout.labelFont;
    entries.forEach((entry, index) => {
      const y = layout.margins.top + index * 20;
      ctx.fillStyle = entry.color;
      ctx.fillRect(layout.width - layout.margins.right + 8, y - 5, 10, 10);
      ctx.fillStyle = '#334155';
      text(ctx, entry.name, layout.width - layout.margins.right + 24, y);
    });
    ctx.restore();
    return entries;
  }

  drawTooltip(ctx: CanvasContext, layout: ChartLayout, mousePos: MousePosition): TooltipHit {
    if (!mousePos) return null;
    const { x, y } = mousePos;
    let hit: TooltipHit = layout.bars.find((bar) => x >= bar.x && x <= bar.x + bar.width && y >= bar.y && y <= bar.y + bar.height) || null;
    if (!hit) {
      const point = layout.points.flat().find((item) => Math.hypot(item.x - x, item.y - y) <= 8);
      if (point) hit = point;
    }
    if (!hit) {
      const slice = layout.slices.find((item) => {
        const angle = Math.atan2(y - item.cy, x - item.cx);
        const start = item.startAngle;
        const normalized = angle < start ? angle + Math.PI * 2 : angle;
        return Math.hypot(x - item.cx, y - item.cy) <= item.radius && normalized >= start && normalized <= item.endAngle;
      });
      if (slice) hit = slice;
    }
    if (!hit) return null;
    const label = `${hit.name ? `${hit.name}: ` : ''}${hit.category}: ${hit.value}`;
    const width = Math.max(80, label.length * 7 + 16);
    const left = clamp(x + 10, 0, layout.width - width);
    const top = clamp(y - 32, 0, layout.height - 26);
    ctx.save(); ctx.fillStyle = '#0f172a'; ctx.fillRect(left, top, width, 26);
    ctx.fillStyle = '#ffffff'; ctx.font = layout.labelFont; text(ctx, label, left + 8, top + 13); ctx.restore();
    return { ...hit, label };
  }
}

export default ChartRenderer;
