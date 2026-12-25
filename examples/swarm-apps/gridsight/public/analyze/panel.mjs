/**
 * Analyze Panel (US0074 + US0244)
 *
 * The Analyze screen inside the GridSight shell:
 *  - choose a sheet / range and Run the analysis
 *  - insight cards (correlation, trend, outlier, cluster, seasonality), each with a
 *    one-line plain-English sentence and a small chart
 *  - the fractal insight map beside the cards (pan, zoom, click a node to jump to cells)
 *  - an ML function side sheet (=ML.REGRESS, =ML.KMEANS, =ML.FORECAST, ...) whose
 *    examples can be inserted into the selected cell
 *
 * Reused (not rewritten):
 *  - public/analyze/fractalMap.mjs  -> FractalMap (canvas renderer, pan/zoom/nodeClick)
 *  - src/analyze/fractalLayout.mjs  -> computeFractalLayout (run server side, see below)
 *  - src/ml/insights.mjs             -> computeInsights (run server side, see below)
 *
 * MISMATCH (documented in .stitap/notes/US0244.md): src/ml/insights.mjs imports
 * TypeScript modules (./kmeans.ts), which a browser cannot execute. The insights
 * engine and the fractal layout therefore run on the server (POST /api/analyze),
 * and the browser only renders what it returns.
 *
 * @module public/analyze/panel.mjs
 */

import { FractalMap } from './fractalMap.mjs';

/** Default options for AnalyzePanel */
const DEFAULT_OPTIONS = {
  canvasSelector: '#fractal-canvas',
  insightsContainer: '#insights-panel',
};

/** ML functions offered in the side sheet, with a runnable example each. */
export const ML_FUNCTIONS = [
  {
    name: 'ML.REGRESS',
    example: '=ML.REGRESS(A2:A41,B2:B41)',
    description: 'Linear regression of B on A (coefficients, R², predictions).',
  },
  {
    name: 'ML.KMEANS',
    example: '=ML.KMEANS(A2:D41,3)',
    description: 'K-means clustering of the selected block into 3 groups.',
  },
  {
    name: 'ML.FORECAST',
    example: '=ML.FORECAST(A2:A41,3,4)',
    description: 'Holt-Winters forecast of the next 3 periods (seasonal period 4).',
  },
];

/** Deterministic sample workbook used when the grid has no data yet. */
export function buildSampleTable(rows = 40) {
  const header = ['Trend', 'Seasonal', 'Group', 'Correlated'];
  const table = [header];
  for (let i = 0; i < rows; i++) {
    const seasonal = Math.sin((i * Math.PI) / 2) * 10 + (i === 23 ? 300 : 0);
    const group = Math.floor(i / 13) * 20;
    const correlated = i * 2 + Math.sin((i * Math.PI) / 2) * 5;
    table.push([i, Math.round(seasonal * 100) / 100, group, Math.round(correlated * 100) / 100]);
  }
  return table;
}

function esc(value) {
  return String(value ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&', '<': '<', '>': '>', '"': '"' }[c]));
}

function num(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

/** Column index (0-based) for an A1 column label. */
function colIndex(label) {
  let index = 0;
  for (const char of String(label).toUpperCase()) index = index * 26 + (char.charCodeAt(0) - 64);
  return index - 1;
}

/** Parse "A1:C10" into {startRow, startCol, endRow, endCol} (0-based). */
export function parseRange(range) {
  const match = /^([A-Z]+)(\d+):([A-Z]+)(\d+)$/i.exec(String(range ?? '').trim());
  if (!match) return null;
  return {
    startCol: colIndex(match[1]),
    startRow: parseInt(match[2], 10) - 1,
    endCol: colIndex(match[3]),
    endRow: parseInt(match[4], 10) - 1,
  };
}

/** Read the CSRF cookie so state-changing requests can echo it in the header. */
function csrfToken() {
  const match = /(?:^|;\s*)gridsight_csrf=([^;]+)/.exec(document.cookie || '');
  return match ? decodeURIComponent(match[1]) : '';
}

/** JSON POST helper that sends the CSRF token. */
async function postJson(url, body) {
  const headers = { 'Content-Type': 'application/json' };
  const token = csrfToken();
  if (token) headers['x-csrf-token'] = token;
  return fetch(url, { method: 'POST', headers, body: JSON.stringify(body) });
}

/**
 * AnalyzePanel class for managing the fractal insight map and navigation
 */
export class AnalyzePanel {
  /**
   * @param {Object} options - Configuration options
   * @param {string} [options.canvasSelector='#fractal-canvas'] - Selector for the canvas element
   * @param {string} [options.insightsContainer='#insights-panel'] - Selector for the insights panel container
   * @param {HTMLElement} [options.container] - Element the panel renders itself into
   * @param {Object} [options.app] - Reference to the main GridSightApp instance
   */
  constructor(options = {}) {
    this.options = { ...DEFAULT_OPTIONS, ...options };
    this.app = this.options.app || null;
    this.fractalMap = null;
    this.currentInsights = null;
    this.currentTableData = null;
    this.currentSheetName = 'Sheet1';
    this.currentLayoutNodes = [];
    this.lastEvaluation = null;

    this._handleNodeClick = this._handleNodeClick.bind(this);
    this._handleComputeInsights = this._handleComputeInsights.bind(this);
    this._handleRun = this._handleRun.bind(this);
    this._handleLoadSample = this._handleLoadSample.bind(this);
    this._handleInsertExample = this._handleInsertExample.bind(this);

    this._init();
  }

  /**
   * Initialize the panel: build the DOM, the fractal map and the ML side sheet.
   * @private
   */
  _init() {
    const container = this.options.container || document.getElementById('analyze-view');
    if (container) {
      container.innerHTML = this._renderShell();
      this.container = container;
    }

    const canvas = document.querySelector(this.options.canvasSelector);
    if (!canvas) {
      console.warn(`AnalyzePanel: Canvas not found: ${this.options.canvasSelector}`);
      return;
    }

    this.fractalMap = new FractalMap(canvas);
    canvas.addEventListener('nodeClick', this._handleNodeClick);

    const runBtn = document.getElementById('generate-btn');
    if (runBtn) runBtn.addEventListener('click', this._handleRun);

    const sampleBtn = document.getElementById('load-sample-btn');
    if (sampleBtn) sampleBtn.addEventListener('click', this._handleLoadSample);
    document.querySelector('[data-empty-sample]')?.addEventListener('click', () => document.getElementById('load-sample-btn')?.click());

    const list = document.getElementById('ml-function-list');
    if (list) {
      list.addEventListener('click', (event) => {
        const button = event.target.closest('.ml-insert');
        if (button) this._handleInsertExample(button.dataset.function);
      });
    }

    this._renderMLFunctions();
    this._refreshSheetPicker();

    // Expose computeInsights method for external use
    window.computeInsights = this._handleComputeInsights;
    window.gridSightAnalyze = this;
  }

  /** Markup for the whole Analyze screen. */
  _renderShell() {
    return `
      <div id="analyze-panel">
        <div id="analyze-controls">
          <label for="sheet-picker">Sheet</label>
          <select id="sheet-picker"></select>
          <label for="range-input">Range</label>
          <input id="range-input" type="text" value="A1:D41" aria-label="Range" />
          <button id="load-sample-btn" type="button" class="gs-btn">Load sample data</button>
          <button id="generate-btn" type="button" class="gs-btn gs-btn-primary">Run</button>
          <span id="analyze-status" role="status"></span>
        </div>
        <div id="analyze-body">
          <div id="insights-panel" aria-live="polite"><div class="empty-state" id="insights-empty"><strong>No insights yet</strong><span>Pick a range and press Run, or try it with sample data.</span><button type="button" class="primary" data-empty-sample>Load sample data</button></div></div>
          <div id="fractal-container">
            <canvas id="fractal-canvas" width="640" height="480" aria-label="Fractal insight map"></canvas>
          </div>
        </div>
        <aside id="ml-side-sheet" aria-label="ML functions">
          <h3>ML functions</h3>
          <ul id="ml-function-list"></ul>
          <div id="ml-eval-result" role="status"></div>
        </aside>
      </div>`;
  }

  /** Fill the ML side sheet with the function list and one example each. */
  _renderMLFunctions() {
    const list = document.getElementById('ml-function-list');
    if (!list) return;
    list.innerHTML = ML_FUNCTIONS.map((fn) => `
      <li class="ml-function" data-function="${esc(fn.name)}">
        <code class="ml-example">${esc(fn.example)}</code>
        <p class="ml-description">${esc(fn.description)}</p>
        <button type="button" class="ml-insert" data-function="${esc(fn.name)}">Insert into selected cell</button>
      </li>`).join('');
  }

  /** Populate the sheet picker from the app, when available. */
  _refreshSheetPicker() {
    const picker = document.getElementById('sheet-picker');
    if (!picker) return;
    const names = this.app && typeof this.app.getSheetNames === 'function'
      ? this.app.getSheetNames()
      : ['Sheet1'];
    picker.innerHTML = names.map((name) => `<option value="${esc(name)}">${esc(name)}</option>`).join('');
    if (names.length) picker.value = names[0];
    this.currentSheetName = names[0] ?? 'Sheet1';
  }

  /** Current sheet data as a 2D array (first row = headers), or null. */
  _readTable() {
    if (this.app && typeof this.app.getSheetTable === 'function') {
      const table = this.app.getSheetTable();
      if (table && table.length > 1) return table;
    }
    return null;
  }

  /** Load the deterministic sample workbook into the grid. */
  _handleLoadSample() {
    const table = buildSampleTable();
    if (this.app && typeof this.app.setSheetTable === 'function') {
      this.app.setSheetTable(table);
    }
    const rangeInput = document.getElementById('range-input');
    if (rangeInput) {
      const lastCol = String.fromCharCode(64 + table[0].length);
      rangeInput.value = `A1:${lastCol}${table.length}`;
    }
    this._setStatus('Sample data loaded.');
    return table;
  }

  /** Run the analysis for the selected sheet/range. */
  async _handleRun() {
    const picker = document.getElementById('sheet-picker');
    const rangeInput = document.getElementById('range-input');
    const sheetName = picker?.value || this.currentSheetName;
    const range = rangeInput?.value?.trim() || '';

    let table = this._readTable();
    if (!table) {
      table = buildSampleTable();
      this._setStatus('No data in the grid — analysed the sample workbook.');
    } else {
      this._setStatus('Analysing…');
    }

    const sliced = this._sliceTable(table, range);
    try {
      const response = await postJson('/api/analyze', { table: sliced, sheetName, range });
      const payload = await response.json();
      if (!response.ok || payload.status === 'error') {
        throw new Error(payload.message || 'Analysis failed');
      }
      this.currentInsights = payload.insights;
      this.currentLayoutNodes = payload.layoutNodes || [];
      this.currentTableData = sliced;
      this.currentSheetName = sheetName;

      if (this.fractalMap) { this.fractalMap.draw(this.currentLayoutNodes); this.fractalMap.fitToView(); }
      this._updateInsightsPanel(payload.insights, sliced);
      this._setStatus(`${this._countInsights(payload.insights)} insights found.`);
      return payload.insights;
    } catch (error) {
      this._setStatus(`Analysis failed: ${error.message}`);
      throw error;
    }
  }

  /** Slice a 2D table down to an A1 range (inclusive). */
  _sliceTable(table, range) {
    const parsed = parseRange(range);
    if (!parsed) return table;
    const out = [];
    for (let r = parsed.startRow; r <= Math.min(parsed.endRow, table.length - 1); r++) {
      const row = table[r] || [];
      out.push(row.slice(parsed.startCol, parsed.endCol + 1));
    }
    return out.length ? out : table;
  }

  _countInsights(insights) {
    if (!insights) return 0;
    return ['correlations', 'clusters', 'outliers', 'trends', 'seasonality']
      .reduce((sum, key) => sum + (Array.isArray(insights[key]) ? insights[key].length : 0), 0);
  }

  _setStatus(text) {
    const status = document.getElementById('analyze-status');
    if (status) status.textContent = text;
  }

  /**
   * Compute insights from table data and render the fractal map
   * @param {Array} tableData - Table data (array of objects or 2D array)
   * @param {Object} [options] - Options for computeInsights
   * @param {string} [options.sheetName='Sheet1'] - Sheet name for insightRef ranges
   */
  async computeInsights(tableData, options = {}) {
    const sheetName = options.sheetName || this.currentSheetName;
    this.currentSheetName = sheetName;
    this.currentTableData = tableData;

    const response = await postJson('/api/analyze', { table: tableData, sheetName, options });
    const payload = await response.json();
    if (!response.ok || payload.status === 'error') {
      throw new Error(payload.message || 'Analysis failed');
    }

    this.currentInsights = payload.insights;
    this.currentLayoutNodes = payload.layoutNodes || [];

    if (this.fractalMap) { this.fractalMap.draw(this.currentLayoutNodes); this.fractalMap.fitToView(); }
    this._updateInsightsPanel(payload.insights, tableData);
    return payload.insights;
  }

  /**
   * Handle nodeClick event from FractalMap
   * @param {CustomEvent} event - The nodeClick event with detail.node
   * @private
   */
  _handleNodeClick(event) {
    const node = event.detail?.node;
    if (!node || !node.insightRef) {
      return;
    }

    const insightRef = node.insightRef;
    switch (insightRef.type) {
      case 'chart':
        this._navigateToChart(insightRef.chartId, node);
        break;
      case 'cells':
        this._navigateToCells(insightRef.sheetName, insightRef.range, node);
        break;
      default:
        break;
    }
  }

  /**
   * Navigate to a chart tile in the dashboard
   * @param {string} chartId - The chart tile ID
   * @param {Object} node - The clicked node
   * @private
   */
  _navigateToChart(chartId, node) {
    if (!this.app) return;
    if (typeof this.app.showDashboardTab === 'function') {
      this.app.showDashboardTab(chartId);
    }
    if (typeof this.app.highlightTile === 'function') {
      this.app.highlightTile(chartId);
    }
  }

  /**
   * Navigate to cells in the grid
   * @param {string} sheetName - The sheet name
   * @param {string} range - The cell range in A1 notation (e.g., 'A1:B100')
   * @param {Object} node - The clicked node
   * @private
   */
  _navigateToCells(sheetName, range, node) {
    if (!this.app) return;
    if (typeof this.app.showGridTab === 'function') {
      this.app.showGridTab(sheetName);
    }
    if (typeof this.app.selectRange === 'function') {
      this.app.selectRange(range);
    }
    if (typeof this.app.scrollToRange === 'function') {
      this.app.scrollToRange(range);
    }
    if (typeof this.app.flashCells === 'function') {
      this.app.flashCells(range);
    }
    document.dispatchEvent(new CustomEvent('analyze:select-range', {
      detail: { sheetName, range, nodeId: node?.id ?? null },
    }));
  }

  /**
   * Render the insight cards: one per insight type, each with a plain-English
   * sentence and a small chart.
   * @param {Object} insights - The computed insights object
   * @param {Array} table - The analysed table (2D array)
   * @private
   */
  _updateInsightsPanel(insights, table = this.currentTableData || []) {
    const container = document.querySelector(this.options.insightsContainer);
    if (!container) return;

    const cards = [];
    const correlations = insights?.correlations ?? [];
    const clusters = insights?.clusters ?? [];
    const outliers = insights?.outliers ?? [];
    const trends = insights?.trends ?? [];
    const seasonality = insights?.seasonality ?? [];

    if (correlations.length) {
      const top = correlations[0];
      const strength = Math.abs(top.value) >= 0.7 ? 'strongly' : Math.abs(top.value) >= 0.4 ? 'moderately' : 'weakly';
      const direction = top.value >= 0 ? 'positively' : 'negatively';
      cards.push({
        type: 'correlation',
        title: 'Correlation',
        sentence: `${top.column} and ${top.targetColumn} are ${strength} ${direction} related (r = ${top.value.toFixed(2)}).`,
        chart: { kind: 'bars', values: correlations.map((c) => Math.abs(c.value)), labels: correlations.map((c) => c.column) },
      });
    }

    if (trends.length) {
      const top = trends.reduce((best, t) => (Math.abs(t.slope) > Math.abs(best.slope) ? t : best), trends[0]);
      const direction = top.slope >= 0 ? 'rises' : 'falls';
      cards.push({
        type: 'trend',
        title: 'Trend',
        sentence: `${top.column} ${direction} by about ${Math.abs(top.slope).toFixed(2)} per row (R² = ${num(top.rSquared).toFixed(2)}).`,
        chart: { kind: 'line', values: this._columnSeries(table, top.column) },
      });
    }

    if (outliers.length) {
      const top = outliers[0];
      cards.push({
        type: 'outlier',
        title: 'Outlier',
        sentence: `${top.column} in row ${num(top.rowIndex) + 1} is unusually ${num(top.value) > 0 ? 'high' : 'low'} (${num(top.value)}).`,
        chart: { kind: 'scatter', values: this._columnSeries(table, top.column), highlight: num(top.rowIndex) },
      });
    }

    if (clusters.length) {
      const top = clusters[0];
      cards.push({
        type: 'cluster',
        title: 'Cluster',
        sentence: `The rows fall into ${top.k} groups (silhouette ${num(top.silhouette).toFixed(2)}).`,
        chart: { kind: 'clusters', values: this._numericColumns(table), labels: top.assignments },
      });
    }

    if (seasonality.length) {
      const top = seasonality[0];
      cards.push({
        type: 'seasonality',
        title: 'Seasonality',
        sentence: `${top.column} repeats every ${top.period} rows (strength ${num(top.strength).toFixed(2)}).`,
        chart: { kind: 'line', values: this._columnSeries(table, top.column) },
      });
    }

    container.innerHTML = cards.map((card) => `
      <article class="insight-card" data-insight-type="${esc(card.type)}">
        <h4 class="insight-title">${esc(card.title)}</h4>
        <p class="insight-sentence">${esc(card.sentence)}</p>
        <canvas class="insight-chart" width="260" height="90" data-chart-kind="${esc(card.chart.kind)}"></canvas>
      </article>`).join('');

    cards.forEach((card, index) => this._drawInsightChart(container.querySelectorAll('.insight-chart')[index], card.chart));
    return cards;
  }

  /** Numeric series of one named column of the analysed table. */
  _columnSeries(table, column) {
    if (!Array.isArray(table) || table.length < 2) return [];
    const headers = table[0] || [];
    const index = headers.indexOf(column);
    if (index < 0) return [];
    return table.slice(1).map((row) => num(row[index], NaN)).filter((v) => Number.isFinite(v));
  }

  /** All numeric columns of the analysed table as arrays of numbers. */
  _numericColumns(table) {
    if (!Array.isArray(table) || table.length < 2) return [];
    const headers = table[0] || [];
    const columns = [];
    for (let c = 0; c < headers.length; c++) {
      const values = table.slice(1).map((row) => num(row[c], NaN));
      if (values.every((v) => Number.isFinite(v))) columns.push(values);
    }
    return columns;
  }

  /** Draw a small chart inside an insight card. */
  _drawInsightChart(canvas, spec) {
    if (!canvas || !spec) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);

    const values = (spec.values || []).flat().filter((v) => Number.isFinite(v));
    if (!values.length) return;
    const min = Math.min(...values);
    const max = Math.max(...values);
    const span = max - min || 1;

    if (spec.kind === 'bars') {
      const count = values.length;
      const barWidth = Math.max(4, (w - 20) / count - 4);
      values.forEach((value, i) => {
        const barHeight = ((value - min) / span) * (h - 24) + 2;
        ctx.fillStyle = '#3b82f6';
        ctx.fillRect(10 + i * (barWidth + 4), h - 12 - barHeight, barWidth, barHeight);
      });
      return;
    }

    if (spec.kind === 'scatter' || spec.kind === 'clusters') {
      const columns = spec.kind === 'clusters' ? (spec.values || []) : [values];
      const x = columns[0] || [];
      const y = columns[1] || columns[0] || [];
      const xMin = Math.min(...x);
      const xSpan = Math.max(...x) - xMin || 1;
      const yMin = Math.min(...y);
      const ySpan = Math.max(...y) - yMin || 1;
      x.forEach((value, i) => {
        const px = 10 + ((value - xMin) / xSpan) * (w - 20);
        const py = h - 12 - (((y[i] ?? yMin) - yMin) / ySpan) * (h - 24);
        ctx.fillStyle = spec.kind === 'clusters' ? ['#3b82f6', '#22c55e', '#f97316', '#a855f7'][i % 4] : '#64748b';
        ctx.beginPath();
        ctx.arc(px, py, 3, 0, 2 * Math.PI);
        ctx.fill();
      });
      if (spec.kind === 'scatter' && Number.isFinite(spec.highlight)) {
        ctx.strokeStyle = '#ef4444';
        ctx.lineWidth = 2;
        ctx.strokeRect(0, 0, w, h);
      }
      return;
    }

    // line chart
    ctx.strokeStyle = '#3b82f6';
    ctx.lineWidth = 2;
    ctx.beginPath();
    values.forEach((value, i) => {
      const px = 10 + (i / Math.max(1, values.length - 1)) * (w - 20);
      const py = h - 12 - ((value - min) / span) * (h - 24);
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    });
    ctx.stroke();
  }

  /**
   * Insert an ML example into the selected cell and evaluate it.
   * @param {string} name - ML function name, e.g. 'ML.FORECAST'
   * @private
   */
  async _handleInsertExample(name) {
    const fn = ML_FUNCTIONS.find((f) => f.name === name);
    if (!fn) return null;
    const formula = fn.example;

    if (this.app && typeof this.app.insertFormula === 'function') {
      this.app.insertFormula(formula);
    } else if (this.app?.spreadsheet?.setActiveCellFormula) {
      this.app.spreadsheet.setActiveCellFormula(formula);
    }

    const result = document.getElementById('ml-eval-result');
    if (result) result.textContent = `${name} inserted.`;

    const table = this.currentTableData || this._readTable() || buildSampleTable();
    try {
      const response = await postJson('/api/ml/evaluate', { formula, table });
      const payload = await response.json();
      this.lastEvaluation = payload;
      if (result) {
        result.textContent = payload.status === 'ok'
          ? `${name} → ${payload.display}`
          : `${name} → error: ${payload.message}`;
      }
      if (payload.status === 'ok' && this.app && typeof this.app.applyFormulaResult === 'function') {
        this.app.applyFormulaResult(formula, payload.display);
      }
      return payload;
    } catch (error) {
      if (result) result.textContent = `${name} → error: ${error.message}`;
      return { status: 'error', message: error.message };
    }
  }

  /**
   * Handle compute insights request from external call
   * @param {Array} tableData - Table data
   * @param {Object} options - Options
   * @private
   */
  async _handleComputeInsights(tableData, options = {}) {
    return this.computeInsights(tableData, options);
  }

  /**
   * Set the app reference for navigation
   * @param {Object} app - The GridSightApp instance
   */
  setApp(app) {
    this.app = app;
    this._refreshSheetPicker();
  }

  /**
   * Clean up event listeners
   */
  destroy() {
    if (this.fractalMap) {
      const canvas = this.fractalMap.canvas;
      canvas.removeEventListener('nodeClick', this._handleNodeClick);
      this.fractalMap.destroy();
      this.fractalMap = null;
    }
    this.app = null;
  }
}

/**
 * Create an AnalyzePanel instance
 * @param {Object} options - Options
 * @returns {AnalyzePanel}
 */
export function createAnalyzePanel(options = {}) {
  return new AnalyzePanel(options);
}

export default AnalyzePanel;
