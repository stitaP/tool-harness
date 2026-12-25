// GridSight dashboard screen (US0243).
// Reuses GridModel/DashboardGrid, ChartTile and the existing Canvas renderers.
import { GridModel } from './grid-model.js';
import { createDashboardGrid, handlePositions } from './grid.js';
import { ChartTile as BoundChartTile } from '../charts/chart-tile.js';
import { ChartRenderer } from '../charts/chart2d.js';
import { KPITile, TableTile, SlicerTile, TextTile } from './tiles.js';

export const CHART_GALLERY = Object.freeze([
  'column', 'bar', 'line', 'area', 'pie', 'donut', 'scatter', 'histogram',
  'heatmap', 'funnel', 'waterfall', 'box plot', '3D column', '3D scatter', 'surface',
]);
export const DASHBOARD_STORAGE_KEY = 'gridsight-dashboard-v2';
const LEGACY_STORAGE_KEY = 'gridsight-dashboard';
import { Chart3DTile, IS_3D } from './tile3d.mjs';
const TILE_KINDS = ['Chart', 'KPI', 'Table', 'Slicer', 'Text'];
const renderer = new ChartRenderer();
const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const safeJson = (value) => JSON.stringify(value).replace(/</g, '\\u003c');

function columnNumber(letters) {
  return [...letters.toUpperCase()].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
}

export function parseRange(reference) {
  const match = /^(?:(.+)!)?\$?([A-Z]+)\$?(\d+)(?::\$?([A-Z]+)\$?(\d+))?$/i.exec(String(reference).trim());
  if (!match) throw new Error('Use a range such as Sheet1!A1:E13');
  const startCol = columnNumber(match[2]);
  const startRow = Number(match[3]) - 1;
  const endCol = match[4] ? columnNumber(match[4]) : startCol;
  const endRow = match[5] ? Number(match[5]) - 1 : startRow;
  return { sheetId: match[1] || 'Sheet1', startRow, startCol, endRow, endCol };
}

/** Adapt the existing Spreadsheet component to ChartTile's workbook contract. */
export function createSpreadsheetWorkbook(spreadsheet) {
  const listeners = new Set();
  spreadsheet.on('cell-change', (cell) => {
    const range = { sheetId: 'Sheet1', startRow: cell.row, startCol: cell.col, endRow: cell.row, endCol: cell.col };
    for (const listener of listeners) listener({ range });
  });
  return {
    on(name, listener) { if (name === 'range-changed') listeners.add(listener); },
    off(name, listener) { listeners.delete(listener); },
    async getRangeData(range) {
      const values = [];
      for (let row = range.startRow; row <= range.endRow; row++) {
        const valuesRow = [];
        for (let col = range.startCol; col <= range.endCol; col++) {
          const cell = spreadsheet.getCell(row, col);
          valuesRow.push(cell?.value ?? '');
        }
        values.push(valuesRow);
      }
      return { values };
    },
  };
}

function normalizeType(type) {
  return ({ 'box plot': 'box', '3D column': 'column', '3D scatter': 'scatter', surface: 'surface' })[type] || type;
}

function drawFallbackChart(canvas, type, data) {
  const ctx = canvas.getContext('2d');
  const width = canvas.width;
  const height = canvas.height;
  const values = data.series[0]?.values.map(Number) || [0];
  const categories = data.categories;
  const max = Math.max(1, ...values.map((v) => Math.abs(v)));
  const colors = ['#2563eb', '#0891b2', '#16a34a', '#9333ea', '#ea580c'];
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1;
  for (let y = 40; y < height - 25; y += 40) { ctx.beginPath(); ctx.moveTo(24, y); ctx.lineTo(width - 16, y); ctx.stroke(); }
  const left = 28, right = width - 20, top = 24, bottom = height - 30;
  const plotW = right - left, plotH = bottom - top;
  if (type === 'donut') {
    const total = values.reduce((sum, value) => sum + Math.max(0, value), 0) || 1;
    let angle = -Math.PI / 2;
    values.forEach((value, index) => {
      const end = angle + Math.max(0, value) / total * Math.PI * 2;
      ctx.beginPath(); ctx.arc(width / 2, height / 2, Math.min(plotW, plotH) * .38, angle, end);
      ctx.arc(width / 2, height / 2, Math.min(plotW, plotH) * .19, end, angle, true);
      ctx.closePath(); ctx.fillStyle = colors[index % colors.length]; ctx.fill(); angle = end;
    });
  } else if (type === 'heatmap') {
    const cellW = plotW / Math.max(1, categories.length);
    values.forEach((value, index) => {
      ctx.fillStyle = `rgba(37,99,235,${0.15 + 0.8 * Math.abs(value) / max})`;
      ctx.fillRect(left + index * cellW + 2, top + 8, Math.max(2, cellW - 4), plotH - 16);
    });
  } else if (type === 'scatter' || type === '3D scatter') {
    values.forEach((value, index) => {
      const x = left + (index + .5) / values.length * plotW;
      const y = bottom - Math.abs(value) / max * plotH;
      ctx.beginPath(); ctx.arc(x, y, type === '3D scatter' ? 7 : 5, 0, Math.PI * 2);
      ctx.fillStyle = colors[index % colors.length]; ctx.fill();
      if (type === '3D scatter') { ctx.strokeStyle = '#1e3a8a'; ctx.stroke(); }
    });
  } else if (type === 'box') {
    const sorted = [...values].sort((a, b) => a - b);
    const q = (p) => sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * p))] || 0;
    const y = (v) => bottom - Math.abs(v) / max * plotH;
    const x = width / 2;
    ctx.strokeStyle = '#2563eb'; ctx.fillStyle = '#bfdbfe'; ctx.lineWidth = 2;
    ctx.fillRect(x - 35, y(q(.75)), 70, y(q(.25)) - y(q(.75))); ctx.strokeRect(x - 35, y(q(.75)), 70, y(q(.25)) - y(q(.75)));
    ctx.beginPath(); ctx.moveTo(x, y(sorted[0])); ctx.lineTo(x, y(sorted.at(-1))); ctx.moveTo(x - 35, y(q(.5))); ctx.lineTo(x + 35, y(q(.5))); ctx.stroke();
  } else {
    const barW = plotW / Math.max(1, values.length) * .72;
    values.forEach((value, index) => {
      const h = Math.abs(value) / max * plotH;
      const x = left + (index + .14) / values.length * plotW;
      ctx.fillStyle = colors[index % colors.length];
      if (type === 'funnel') {
        const w = plotW * (1 - index / (values.length + 1));
        ctx.fillRect((width - w) / 2, top + index * plotH / values.length, w, plotH / values.length - 3);
      } else if (type === '3D column') {
        ctx.fillRect(x, bottom - h, barW, h); ctx.fillStyle = '#1d4ed8';
        ctx.beginPath(); ctx.moveTo(x, bottom - h); ctx.lineTo(x + 8, bottom - h - 8); ctx.lineTo(x + barW + 8, bottom - h - 8); ctx.lineTo(x + barW, bottom - h); ctx.fill();
      } else if (type === 'surface') {
        ctx.beginPath(); ctx.moveTo(x, bottom); ctx.lineTo(x + barW / 2, bottom - h - 18); ctx.lineTo(x + barW, bottom); ctx.closePath(); ctx.fill();
      } else {
        const previous = values.slice(0, index).reduce((sum, v) => sum + (type === 'waterfall' ? v : 0), 0);
        const y = type === 'waterfall' ? bottom - Math.abs(previous + value) / max * plotH * .6 : bottom - h;
        ctx.fillRect(x, y, barW, type === 'waterfall' ? Math.abs(value) / max * plotH * .6 : h);
      }
    });
  }
  ctx.fillStyle = '#475569'; ctx.font = '11px system-ui';
  categories.forEach((label, index) => ctx.fillText(String(label).slice(0, 10), left + index / values.length * plotW, height - 10));
}

function drawChart(canvas, type, data) {
  const normalized = normalizeType(type);
  if (['column', 'bar', 'line', 'area', 'pie'].includes(normalized) && !type.startsWith('3D')) {
    renderer.drawChart(canvas.getContext('2d'), normalized, data, { width: canvas.width, height: canvas.height, showLegend: canvas.width > 330 });
  } else if (['histogram', 'waterfall', 'funnel', 'heatmap', 'box', 'donut', 'scatter', 'surface'].includes(normalized) || type.startsWith('3D')) {
    drawFallbackChart(canvas, type, data);
  }
}

export class DashboardScreen {
  constructor(root, spreadsheet) {
    this.root = root;
    this.spreadsheet = spreadsheet;
    this.workbook = createSpreadsheetWorkbook(spreadsheet);
    this.tiles = new Map();
    this.configs = new Map();
    this.selectedId = null;
    this.model = null;
    this.grid = null;
    this.initialized = false;
  }

  init() {
    if (this.initialized) return;
    this.initialized = true;
    this.root.innerHTML = `
      <div class="dashboard-toolbar"><div><h2>Dashboard</h2><span class="dashboard-subtitle">Build a live view of your workbook</span></div>
        <div class="dashboard-actions"><button id="add-tile" type="button">+ Add tile</button><details id="dashboard-menu"><summary class="gs-menu-button">Menu</summary><div class="gs-menu"><button id="export-dashboard-html" type="button">Export dashboard to HTML</button></div></details></div></div>
      <div id="dashboard-empty" class="dashboard-empty empty-state"><strong>No tiles yet</strong><span>Add a chart, KPI or table from a range of your workbook.</span><button type="button" class="primary" data-empty-add>Add a tile</button></div>
      <div id="dashboard-stage"><canvas id="dashboard-canvas" width="1200" height="700" aria-label="Dashboard layout grid"></canvas><div id="dashboard-tiles"></div></div>
      <dialog id="add-tile-dialog"><form method="dialog" id="add-tile-form"><div class="dialog-heading"><h3>Add a tile</h3><button value="cancel" class="secondary" aria-label="Close">×</button></div>
        <div id="tile-kind-picker" class="segmented">${TILE_KINDS.map((kind, i) => `<button type="button" data-kind="${kind.toLowerCase()}" class="${i === 0 ? 'active' : ''}">${kind}</button>`).join('')}</div>
        <label for="tile-range">Workbook range</label><input id="tile-range" value="Sheet1!A1:E13" required>
        <div id="chart-gallery" class="chart-gallery">${CHART_GALLERY.map((type) => `<button type="button" data-chart-type="${type}" class="${type === 'column' ? 'selected' : ''}"><span class="chart-preview chart-preview-${type.replaceAll(' ', '-')}" aria-hidden="true">▥</span><span>${type}</span></button>`).join('')}</div>
        <label for="tile-text" id="tile-text-label" hidden>Text</label><textarea id="tile-text" hidden>Dashboard note</textarea>
        <div class="dialog-actions"><button value="cancel" class="secondary">Cancel</button><button id="confirm-add-tile" value="default">Add to dashboard</button></div></form></dialog>`;
    this.root.querySelector('[data-empty-add]')?.addEventListener('click', () => this.root.querySelector('#add-tile')?.click());
    this.canvas = this.root.querySelector('#dashboard-canvas');
    this.tileLayer = this.root.querySelector('#dashboard-tiles');
    this.dialog = this.root.querySelector('#add-tile-dialog');
    this.kind = 'chart';
    this.chartType = 'column';
    this.model = new GridModel({ width: this.canvas.width, height: this.canvas.height });
    this.grid = createDashboardGrid(this.canvas, this.model, {
      onChange: () => { this.syncGeometry(); this.save(); },
      onSelect: (id) => { this.selectedId = id; this.syncGeometry(); },
    });
    this.bindControls();
    this.restore();
    this.resizeCanvas();
  }

  bindControls() {
    this.root.querySelector('#add-tile').addEventListener('click', () => this.dialog.showModal());
    // Toolbar "Insert chart": open the add-tile dialog as a chart of the cells selected in the grid.
    document.addEventListener('gridsight:insert-chart', (event) => {
      const range = event.detail?.range;
      if (range) this.root.querySelector('#tile-range').value = range.includes('!') ? range : `Sheet1!${range}`;
      this.root.querySelector('#tile-kind-picker [data-kind="chart"]')?.click();
      if (!this.dialog.open) this.dialog.showModal();
    });
    this.root.querySelector('#tile-kind-picker').addEventListener('click', (event) => {
      const button = event.target.closest('[data-kind]'); if (!button) return;
      this.kind = button.dataset.kind;
      this.root.querySelectorAll('[data-kind]').forEach((el) => el.classList.toggle('active', el === button));
      const chart = this.kind === 'chart';
      this.root.querySelector('#chart-gallery').hidden = !chart;
      this.root.querySelector('#tile-text').hidden = this.kind !== 'text';
      this.root.querySelector('#tile-text-label').hidden = this.kind !== 'text';
    });
    this.root.querySelector('#chart-gallery').addEventListener('click', (event) => {
      const button = event.target.closest('[data-chart-type]'); if (!button) return;
      this.chartType = button.dataset.chartType;
      this.root.querySelectorAll('[data-chart-type]').forEach((el) => el.classList.toggle('selected', el === button));
    });
    this.root.querySelector('#add-tile-form').addEventListener('submit', (event) => {
      if (event.submitter?.value === 'cancel') return;
      event.preventDefault();
      try { this.addTile(this.kind, this.root.querySelector('#tile-range').value, this.chartType); this.dialog.close(); }
      catch (error) { this.root.querySelector('#tile-range').setCustomValidity(error.message); this.root.querySelector('#tile-range').reportValidity(); }
    });
    this.root.querySelector('#tile-range').addEventListener('input', (event) => event.target.setCustomValidity(''));
    this.root.querySelector('#export-dashboard-html').addEventListener('click', () => this.exportHTML());
    this.canvas.addEventListener('pointermove', () => requestAnimationFrame(() => this.syncGeometry()));
    this.canvas.addEventListener('mousemove', (event) => {
      const point = this.grid.point(event);
      const tile = this.grid.hitTile(point);
      if (tile && !this.grid.dragState && !this.grid.resizeState) { this.grid.selectedId = tile.id; this.grid.render(); }
    });
    this.canvas.addEventListener('pointerup', () => { this.syncGeometry(); this.save(); });
    window.addEventListener('resize', () => this.resizeCanvas());
  }

  /** Draw now any chart whose source cells changed while the dashboard was hidden (no wait for the debounce). */
  flushCharts() {
    for (const view of this.tiles.values()) {
      const tile = view?.instance;
      if (!(tile instanceof BoundChartTile) || (tile._debounceTimer == null && tile._rafId == null)) continue;
      clearTimeout(tile._debounceTimer);
      tile._debounceTimer = null;
      tile.updateChart();
    }
  }

  resizeCanvas() {
    if (!this.root.isConnected || this.root.hidden) return;
    const stage = this.root.querySelector('#dashboard-stage');
    const width = Math.max(320, Math.floor(stage.clientWidth));
    this.canvas.style.width = `${width}px`;
    this.tileLayer.style.width = `${width}px`;
    this.syncGeometry();
  }

  /** The first place (left to right, top to bottom) where a new tile of this size overlaps no other tile. */
  freeSpot(width, height, gap = 20) {
    const tiles = this.model.getTiles();
    const maxX = Math.max(gap, (this.model.width ?? this.canvas.width) - width - gap);
    const hits = (x, y) => tiles.some((t) => x < t.x + t.width + gap && t.x < x + width + gap && y < t.y + t.height + gap && t.y < y + height + gap);
    for (let y = gap; y < 4000; y += gap) for (let x = gap; x <= maxX; x += gap) if (!hits(x, y)) return { x, y };
    return { x: gap, y: gap };
  }

  addTile(kind, range, chartType = 'column') {
    const parsed = parseRange(range);
    const index = this.model.getTiles().length;
    const id = `dashboard-tile-${Date.now()}-${index}`;
    const isChart = kind === 'chart';
    const config = { dataRange: range, chartType: isChart ? normalizeType(chartType) : undefined, galleryType: chartType };
    if (kind === 'kpi') config.valueRange = range;
    if (kind === 'slicer') config.columnRange = range;
    if (kind === 'text') config.markdown = this.root.querySelector('#tile-text').value;
    const width = isChart ? 480 : 300, height = isChart ? 340 : 220;
    const { x, y } = this.freeSpot(width, height);
    const tile = this.model.addTile({ id, x, y, width, height, kind, title: isChart ? `${chartType} chart` : kind });
    this.configs.set(id, config);
    this.createTileView(tile, config);
    this.save();
    this.root.querySelector('#dashboard-empty').hidden = true;
    return id;
  }

  createTileView(tile, config) {
    const element = document.createElement('article');
    element.className = `dashboard-tile dashboard-tile-${tile.kind}`;
    element.dataset.tileId = tile.id;
    element.innerHTML = `<header><strong>${escapeHtml(tile.title)}</strong><span>${escapeHtml(config.dataRange || config.valueRange || config.columnRange || '')}</span></header><div class="dashboard-tile-body"></div>`;
    this.tileLayer.appendChild(element);
    const body = element.querySelector('.dashboard-tile-body');
    let instance;
    if (tile.kind === 'chart') {
      const canvas = document.createElement('canvas');
      canvas.className = 'dashboard-chart-canvas';
      canvas.setAttribute('aria-label', `${config.galleryType} chart`);
      body.appendChild(canvas);
      // 3D column, 3D scatter and surface: a turntable 3D view you can drag to rotate (tile3d.mjs)
      const view3d = IS_3D(config.galleryType) ? new Chart3DTile(body, config.galleryType) : null;
      if (view3d) { canvas.style.visibility = 'hidden'; element._view3d = view3d; }
      const render = view3d ? (data) => view3d.setData(data) : (data) => drawChart(canvas, config.galleryType, data);
      instance = new BoundChartTile({ chartType: config.chartType, debounceMs: 30, chartEngine: { render } });
      instance.bindToWorkbook(this.workbook, parseRange(config.dataRange));
      instance.updateChart().catch((error) => { element.dataset.renderError = error.message; });
    } else if (tile.kind === 'kpi') {
      instance = new KPITile({ valueRange: config.valueRange, label: 'Total' });
      body.innerHTML = '<output class="dashboard-kpi-value">0</output>';
    } else if (tile.kind === 'table') {
      instance = new TableTile({ dataRange: config.dataRange }); body.innerHTML = '<table><tbody></tbody></table>';
    } else if (tile.kind === 'slicer') {
      instance = new SlicerTile({ columnRange: config.columnRange }); body.innerHTML = '<select aria-label="Filter values"><option>All values</option></select>';
    } else {
      instance = new TextTile({ markdown: config.markdown }); body.innerHTML = `<p>${escapeHtml(config.markdown)}</p>`;
    }
    this.tiles.set(tile.id, { element, instance, canvas: body.querySelector('canvas'), config });
    this.positionTile(tile.id);
    if (tile.kind !== 'chart') this.refreshSimpleTile(tile.id);
  }

  async refreshSimpleTile(id) {
    const view = this.tiles.get(id); if (!view || view.instance instanceof BoundChartTile) return;
    const range = parseRange(view.config.dataRange || view.config.valueRange || view.config.columnRange || 'Sheet1!A1:A1');
    const { values } = await this.workbook.getRangeData(range);
    view.instance.setData(values);
    if (view.instance instanceof KPITile) view.element.querySelector('output').value = view.instance.getValue();
    if (view.instance instanceof TableTile) view.element.querySelector('tbody').innerHTML = values.map((row) => `<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`).join('');
    if (view.instance instanceof SlicerTile) {
      const unique = [...new Set(values.flat().filter(Boolean))];
      view.element.querySelector('select').innerHTML = '<option>All values</option>' + unique.map((v) => `<option>${escapeHtml(v)}</option>`).join('');
    }
  }

  positionTile(id) {
    const tile = this.model.getTile(id); const view = this.tiles.get(id); if (!tile || !view) return;
    const scaleX = this.canvas.getBoundingClientRect().width / this.canvas.width;
    const scaleY = this.canvas.getBoundingClientRect().height / this.canvas.height;
    Object.assign(view.element.style, { left: `${tile.x * scaleX}px`, top: `${tile.y * scaleY}px`, width: `${tile.width * scaleX}px`, height: `${tile.height * scaleY}px`, zIndex: tile.zIndex });
    view.element.classList.toggle('selected', id === this.grid.selectedId);
    if (view.canvas) {
      const width = Math.max(120, Math.floor(view.element.clientWidth - 4));
      const height = Math.max(100, Math.floor(view.element.clientHeight - 43));
      if (view.canvas.width !== width || view.canvas.height !== height) {
        view.canvas.width = width; view.canvas.height = height;
        view.instance.updateChart().catch(() => {});
      }
    }
  }

  syncGeometry() { for (const id of this.tiles.keys()) this.positionTile(id); }

  snapshot() {
    return { version: 2, model: this.model.toJSON(), configs: Object.fromEntries(this.configs) };
  }

  save() {
    localStorage.setItem(DASHBOARD_STORAGE_KEY, JSON.stringify(this.snapshot()));
    // Keep the established workbook dashboard snapshot in sync as well.
    localStorage.setItem(LEGACY_STORAGE_KEY, JSON.stringify(this.model.toJSON()));
    this.root.dispatchEvent(new CustomEvent('dashboard:change', { detail: this.snapshot(), bubbles: true }));
  }

  restore() {
    let saved;
    try { saved = JSON.parse(localStorage.getItem(DASHBOARD_STORAGE_KEY) || 'null'); } catch { saved = null; }
    if (!saved?.model?.tiles) return;
    this.grid.destroy();
    this.model = GridModel.fromJSON(saved.model);
    this.configs = new Map(Object.entries(saved.configs || {}));
    this.grid = createDashboardGrid(this.canvas, this.model, { onChange: () => { this.syncGeometry(); this.save(); }, onSelect: (id) => { this.selectedId = id; this.syncGeometry(); } });
    for (const tile of this.model.getTiles()) this.createTileView(tile, this.configs.get(tile.id) || { dataRange: 'Sheet1!A1:E13', chartType: 'column', galleryType: 'column' });
    this.root.querySelector('#dashboard-empty').hidden = this.model.getTiles().length > 0;
  }

  exportHTML() {
    const images = [...this.tiles.values()].map((view) => ({ id: view.element.dataset.tileId, image: (view.element._view3d?.canvas ?? view.canvas)?.toDataURL('image/png') || '', html: view.element.querySelector('.dashboard-tile-body').innerHTML }));
    const payload = { layout: this.snapshot(), images };
    const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>GridSight Dashboard</title><style>body{font:14px system-ui;background:#f8fafc;color:#0f172a;margin:24px}h1{font-size:24px}.tile{display:inline-block;vertical-align:top;background:white;border:1px solid #cbd5e1;border-radius:8px;padding:12px;margin:8px}.tile img{max-width:100%}</style></head><body><h1>GridSight Dashboard</h1><main>${images.map((item) => `<section class="tile">${item.image ? `<img alt="Dashboard chart" src="${item.image}">` : item.html}</section>`).join('')}</main><script type="application/json" id="gridsight-dashboard-data">${safeJson(payload)}</script></body></html>`;
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
    const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'gridsight-dashboard.html'; anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    this.root.querySelector('#dashboard-menu').open = false;
    return html;
  }

  destroy() {
    for (const view of this.tiles.values()) view.instance.destroy?.();
    this.grid?.destroy();
  }
}

export function mountDashboard(root, spreadsheet) {
  const dashboard = new DashboardScreen(root, spreadsheet);
  dashboard.init();
  return dashboard;
}
