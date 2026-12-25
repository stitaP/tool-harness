// NO REUSE: dineflow live-sales.js is an SSE restaurant dashboard screen with no workbook binding, debounce or chart-render logic to reuse.
// US0047 — ChartTile: workbook range binding + debounced updates.
// Reuse: extends the layout ChartTile from public/dashboard/tiles.js (US0032),
// which provides tile id/geometry, the chartType config schema and render
// markup. This subclass adds the data-binding layer the card asks for:
// workbook subscription, range intersection gating, debounced + rAF-scheduled
// updateChart() and destroy() cleanup. Runs in browser and node --test.

import { ChartTile as LayoutChartTile } from '../dashboard/tiles.js';

const DEFAULT_DEBOUNCE_MS = 100;

function now() {
  return (typeof performance !== 'undefined' && performance.now)
    ? performance.now()
    : Date.now();
}

function scheduleRaf(fn) {
  if (typeof requestAnimationFrame === 'function') {
    return requestAnimationFrame(() => fn());
  }
  return setTimeout(fn, 16); // node --test fallback
}

function cancelRaf(id) {
  if (typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(id);
  } else {
    clearTimeout(id);
  }
}

/**
 * ChartTile binds one chart to one workbook range and re-renders it
 * (debounced) whenever cells in that range change.
 * Extends the layout ChartTile (public/dashboard/tiles.js, US0032).
 */
export class ChartTile extends LayoutChartTile {
  /**
   * @param {object} options
   * @param {string} options.chartType    chart type identifier (registry key)
   * @param {object} [options.chartOptions] options passed to the chart engine
   * @param {number} [options.debounceMs=100]
   * @param {object} [options.chartEngine] engine with render(); optional at
   *        construction, can be set later via setChartEngine()
   */
  constructor(options = {}) {
    if (!options.chartType) {
      throw new Error('ChartTile: options.chartType is required');
    }
    // Layout tile: id/x/y/w/h geometry + config schema validation (chartType).
    super({ chartType: options.chartType, options: options.chartOptions || {} });
    this.chartType = options.chartType;
    this.chartOptions = options.chartOptions || {};
    this.debounceMs = options.debounceMs != null ? options.debounceMs : DEFAULT_DEBOUNCE_MS;
    this.chartEngine = options.chartEngine || null;

    this.workbook = null;
    this.rangeRef = null;
    this._unsubscribe = null;
    this._debounceTimer = null;
    this._rafId = null;
    this._destroyed = false;
    this.updateCount = 0; // test/observability counter
  }

  /** Remove an existing workbook subscription (without destroying the tile). */
  unbind() {
    if (this._debounceTimer != null) {
      clearTimeout(this._debounceTimer);
      this._debounceTimer = null;
    }
    if (this._rafId != null) {
      cancelRaf(this._rafId);
      this._rafId = null;
    }
    if (this._unsubscribe) {
      this._unsubscribe();
      this._unsubscribe = null;
    }
    this.workbook = null;
    this.rangeRef = null;
  }

  /**
   * Subscribe to workbook 'range-changed' events for the given range.
   * @param {object} workbook object with on/off (or addEventListener) + getRangeData
   * @param {{sheetId:*, startRow:number, startCol:number, endRow:number, endCol:number}} rangeRef
   */
  bindToWorkbook(workbook, rangeRef) {
    if (this._destroyed) {
      throw new Error('ChartTile: bindToWorkbook called after destroy()');
    }
    if (!workbook || typeof workbook.getRangeData !== 'function') {
      throw new Error('ChartTile: workbook.getRangeData is required');
    }
    if (!rangeRef) {
      throw new Error('ChartTile: rangeRef is required');
    }
    this.unbind();
    this.workbook = workbook;
    this.rangeRef = { ...rangeRef };

    const handler = (event) => this._onRangeChanged(event);
    this._unsubscribe = this._subscribe(workbook, 'range-changed', handler);
    return this;
  }

  _subscribe(workbook, eventName, handler) {
    if (typeof workbook.on === 'function') {
      workbook.on(eventName, handler);
      return () => {
        if (typeof workbook.off === 'function') workbook.off(eventName, handler);
        else if (typeof workbook.removeEventListener === 'function') workbook.removeEventListener(eventName, handler);
      };
    }
    if (typeof workbook.addEventListener === 'function') {
      workbook.addEventListener(eventName, handler);
      return () => workbook.removeEventListener(eventName, handler);
    }
    throw new Error('ChartTile: workbook must expose on()/off() or addEventListener()');
  }

  /** Event gate: only schedule when the changed range intersects ours. */
  _onRangeChanged(event) {
    if (this._destroyed) return;
    const changed = this._normalizeEventRange(event);
    if (!changed) return;
    if (!this._rangesIntersect(changed, this.rangeRef)) return;
    this._scheduleUpdate();
  }

  _normalizeEventRange(event) {
    if (!event) return null;
    // event payload shapes accepted: the range itself, {range}, {detail:{range}}
    const range = event.sheetId !== undefined || event.startRow !== undefined
      ? event
      : (event.range || (event.detail && event.detail.range));
    if (!range) return null;
    return {
      sheetId: range.sheetId,
      startRow: range.startRow,
      startCol: range.startCol,
      endRow: range.endRow != null ? range.endRow : range.startRow,
      endCol: range.endCol != null ? range.endCol : range.startCol,
    };
  }

  _rangesIntersect(a, b) {
    if (!a || !b) return false;
    if (a.sheetId !== undefined && b.sheetId !== undefined && a.sheetId !== b.sheetId) return false;
    return !(a.endRow < b.startRow || a.startRow > b.endRow ||
             a.endCol < b.startCol || a.startCol > b.endCol);
  }

  /** Debounce: collapse bursts of edits into one update. */
  _scheduleUpdate() {
    if (this._destroyed) return;
    if (this._debounceTimer != null) clearTimeout(this._debounceTimer);
    this._debounceTimer = setTimeout(() => {
      this._debounceTimer = null;
      this._rafId = scheduleRaf(() => {
        this._rafId = null;
        this.updateChart();
      });
    }, this.debounceMs);
  }

  /**
   * Fetch the bound range data, transform it and render via the chart engine.
   * @returns {Promise<object>} the chart data that was rendered
   */
  async updateChart() {
    if (this._destroyed) return null;
    if (!this.workbook || !this.rangeRef) {
      throw new Error('ChartTile: updateChart called before bindToWorkbook');
    }
    const raw = await this.workbook.getRangeData(this.rangeRef);
    const chartData = this.transformRangeData(raw);
    this.updateCount += 1;
    if (this.chartEngine && typeof this.chartEngine.render === 'function') {
      this.chartEngine.render(chartData, this.chartOptions);
    }
    return chartData;
  }

  /**
   * Transform workbook range data into chart data in the format the project's
   * chart engine (public/charts/chart2d.js) consumes:
   *   {categories: string[], series: [{name, values: number[]}]}
   * Convention: first column = category labels, first row = series headers,
   * each remaining column = one series (spreadsheet chart convention).
   * Accepted raw shapes: {values: rows[][]}, {rows: [{...}]}, rows[][] directly.
   */
  transformRangeData(raw) {
    let values = raw;
    if (raw && Array.isArray(raw.values)) values = raw.values;
    else if (raw && Array.isArray(raw.rows)) values = raw.rows;
    if (!Array.isArray(values)) return { categories: [], series: [] };

    const rows = values;
    if (rows.length === 0) return { categories: [], series: [] };

    const header = rows[0];
    const seriesNames = header.slice(1).map((h, i) => (h == null ? `series${i + 1}` : String(h)));
    const categories = rows.slice(1).map((row) => (row[0] == null ? '' : String(row[0])));
    const dataRows = rows.slice(1);
    const series = seriesNames.map((name, j) => ({
      name,
      values: dataRows.map((row) => (row[j + 1] == null ? null : Number(row[j + 1]))),
    }));
    // the first column's heading: a 3D scatter of three number columns uses that column as its x axis
    return { categories, series, categoryName: header[0] == null ? '' : String(header[0]) };
  }

  /** Replace/attach the chart engine (e.g. after registry lookup). */
  setChartEngine(engine) {
    this.chartEngine = engine;
    return this;
  }

  /**
   * Look up the chart engine for this.chartType in the chart registry
   * (chart-registry.js is created in a later story — absent registry is fine).
   */
  async resolveChartEngine() {
    if (this.chartEngine) return this.chartEngine;
    try {
      const mod = await import('./chart-registry.js');
      const create = mod.createChart || (mod.registry && mod.registry.get) || null;
      if (typeof create === 'function') {
        this.chartEngine = create(this.chartType, this.chartOptions);
      }
    } catch (_err) {
      // registry not built yet (later story) — keep engine null, no throw
    }
    return this.chartEngine;
  }

  /** Remove debounce/raf timers and the workbook subscription. */
  destroy() {
    this._destroyed = true;
    if (this._debounceTimer != null) {
      clearTimeout(this._debounceTimer);
      this._debounceTimer = null;
    }
    if (this._rafId != null) {
      cancelRaf(this._rafId);
      this._rafId = null;
    }
    if (this._unsubscribe) {
      this._unsubscribe();
      this._unsubscribe = null;
    }
    this.workbook = null;
    this.rangeRef = null;
  }
}

export default ChartTile;
