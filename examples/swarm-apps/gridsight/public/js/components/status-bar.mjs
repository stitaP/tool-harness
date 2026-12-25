// GridSight - Status Bar Component
// Bottom status bar showing sheet info, zoom, etc.
// Plain ES module, no build step.

export class StatusBar {
  constructor(container) {
    this.container = container;
    this.zoom = 100;
    this.sheetName = 'Sheet1';
    this.sheetCount = 1;
    this.listeners = new Map();
    this.init();
  }

  init() {
    this.render();
  }

  render() {
    this.container.innerHTML = `
      <div class="status-bar" role="status" aria-live="polite">
        <div class="status-bar-left">
          <span class="status-item" id="status-sheet-name">${this.sheetName}</span>
          <button class="status-btn" id="status-add-sheet" title="Add Sheet" aria-label="Add new sheet">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <line x1="12" y1="5" x2="12" y2="19"></line>
              <line x1="5" y1="12" x2="19" y2="12"></line>
            </svg>
          </button>
        </div>
        <div class="status-bar-center">
          <span class="status-item" id="status-cell-info">Ready</span>
          <span class="status-item status-stats" id="status-stats" aria-label="Selection summary"></span>
        </div>
        <div class="status-bar-right">
          <span class="status-item" id="status-zoom">${this.zoom}%</span>
          <div class="zoom-control">
            <button class="zoom-btn" id="zoom-out" title="Zoom Out" aria-label="Zoom out">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <circle cx="11" cy="11" r="8"></circle>
                <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
                <line x1="8" y1="11" x2="14" y2="11"></line>
              </svg>
            </button>
            <input type="range" id="zoom-slider" min="50" max="200" value="${this.zoom}" aria-label="Zoom level">
            <button class="zoom-btn" id="zoom-in" title="Zoom In" aria-label="Zoom in">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <circle cx="11" cy="11" r="8"></circle>
                <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
                <line x1="11" y1="8" x2="11" y2="14"></line>
                <line x1="8" y1="11" x2="14" y2="11"></line>
              </svg>
            </button>
          </div>
        </div>
      </div>
    `;

    this.sheetNameEl = this.container.querySelector('#status-sheet-name');
    this.cellInfoEl = this.container.querySelector('#status-cell-info');
    this.zoomEl = this.container.querySelector('#status-zoom');
    this.statsEl = this.container.querySelector('#status-stats');
    this.zoomSlider = this.container.querySelector('#zoom-slider');
    this.zoomInBtn = this.container.querySelector('#zoom-in');
    this.zoomOutBtn = this.container.querySelector('#zoom-out');
    this.addSheetBtn = this.container.querySelector('#status-add-sheet');

    this.bindEvents();
  }

  bindEvents() {
    this.zoomSlider.addEventListener('input', (e) => {
      this.setZoom(parseInt(e.target.value, 10));
    });

    this.zoomInBtn.addEventListener('click', () => {
      this.setZoom(Math.min(200, this.zoom + 10));
    });

    this.zoomOutBtn.addEventListener('click', () => {
      this.setZoom(Math.max(50, this.zoom - 10));
    });

    this.addSheetBtn.addEventListener('click', () => {
      this.emit('add-sheet');
    });
  }

  /** Set the zoom percentage shown in the status bar. */
  setZoom(zoom) {
    this.zoom = zoom;
    this.zoomEl.textContent = `${zoom}%`;
    this.zoomSlider.value = zoom;
    const root = this.container.ownerDocument?.documentElement ?? globalThis.document?.documentElement;
    root?.style.setProperty('--zoom', String(zoom / 100));
  }

  /** Set the sheet name shown in the status bar. */
  setSheetName(name) {
    this.sheetName = name;
    this.sheetNameEl.textContent = name;
  }

  /** Set the selection / cell information shown in the status bar. */
  setSelectionInfo(info) {
    this.cellInfoEl.textContent = info ?? '';
  }

  /**
   * Show Count / Sum / Average for a selection of more than one cell (empty for a single cell).
   * stats: { cells, count, numbers, sum, average } from Spreadsheet.selectionStats().
   */
  setStats(stats) {
    if (!this.statsEl) return;
    if (!stats || stats.cells < 2) { this.statsEl.textContent = ''; return; }
    const fmt = (n) => Number.isInteger(n) ? n.toLocaleString('en-US') : Number(n.toFixed(4)).toLocaleString('en-US', { maximumFractionDigits: 4 });
    const parts = [`Count: ${stats.count}`];
    if (stats.numbers) parts.push(`Sum: ${fmt(stats.sum)}`, `Average: ${fmt(stats.average)}`);
    this.statsEl.textContent = parts.join('  ');
  }

  /** Set the mode label (Ready / Edit / Saved). */
  setMode(mode) {
    this.cellInfoEl.textContent = mode ?? '';
  }

  /** Register a zoom-change listener (delta in percentage points). */
  onZoomChange(callback) {
    this.on('zoom-change', callback);
  }

  // Event system
  on(event, callback) {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, []);
    }
    this.listeners.get(event).push(callback);
  }

  off(event, callback) {
    const callbacks = this.listeners.get(event);
    if (!callbacks) return;
    const index = callbacks.indexOf(callback);
    if (index > -1) callbacks.splice(index, 1);
  }

  emit(event, data) {
    const callbacks = this.listeners.get(event);
    if (callbacks) callbacks.forEach((cb) => cb(data));
  }
}

export function createStatusBar(container) {
  return new StatusBar(container);
}
