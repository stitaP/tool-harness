// GridSight - Toolbar Component
// Top toolbar with file, edit, format actions.
// Plain ES module, no build step.

export class Toolbar {
  constructor(container, spreadsheet) {
    this.container = container;
    this.spreadsheet = spreadsheet;
    this.listeners = new Map();
    this.init();
  }

  init() {
    this.render();
    this.bindEvents();
  }

  render() {
    this.container.innerHTML = `
      <div class="toolbar" role="toolbar" aria-label="Spreadsheet toolbar">
        <div class="toolbar-group">
          <button class="toolbar-btn" data-action="new" title="New (Ctrl+N)" aria-label="New spreadsheet">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
              <polyline points="14 2 14 8 20 8"></polyline>
              <line x1="12" y1="18" x2="12" y2="12"></line>
              <line x1="9" y1="15" x2="15" y2="15"></line>
            </svg>
          </button>
          <button class="toolbar-btn" data-action="open" title="Open (Ctrl+O)" aria-label="Open spreadsheet">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"></path>
              <circle cx="12" cy="13" r="4"></circle>
            </svg>
          </button>
          <button class="toolbar-btn" data-action="save" title="Save (Ctrl+S)" aria-label="Save spreadsheet">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"></path>
              <polyline points="17 21 17 13 7 13 7 21"></polyline>
              <polyline points="7 3 7 8 15 8"></polyline>
            </svg>
          </button>
        </div>
        <div class="toolbar-divider"></div>
        <div class="toolbar-group">
          <button class="toolbar-btn" data-action="undo" title="Undo (Ctrl+Z)" aria-label="Undo">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M3 7v6h6"></path>
              <path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13"></path>
            </svg>
          </button>
          <button class="toolbar-btn" data-action="redo" title="Redo (Ctrl+Y)" aria-label="Redo">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M21 7v6h-6"></path>
              <path d="M3 17a9 9 0 0 1 9-9 9 9 0 0 1 6 2.3l3 2.7"></path>
            </svg>
          </button>
        </div>
        <div class="toolbar-divider"></div>
        <div class="toolbar-group">
          <button class="toolbar-btn" data-action="bold" title="Bold (Ctrl+B)" aria-label="Bold">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M6 4h8a4 4 0 0 1 4 4 4 4 0 0 1-4 4H6z"></path>
              <path d="M6 12h9a4 4 0 0 1 4 4 4 4 0 0 1-4 4H6z"></path>
            </svg>
          </button>
          <button class="toolbar-btn" data-action="italic" title="Italic (Ctrl+I)" aria-label="Italic">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <line x1="19" y1="4" x2="10" y2="4"></line>
              <line x1="14" y1="20" x2="5" y2="20"></line>
              <line x1="15" y1="4" x2="9" y2="20"></line>
            </svg>
          </button>
          <button class="toolbar-btn" data-action="underline" title="Underline (Ctrl+U)" aria-label="Underline">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M6 4v6a6 6 0 0 0 12 0V4"></path>
              <line x1="4" y1="20" x2="20" y2="20"></line>
            </svg>
          </button>
        </div>
        <div class="toolbar-divider"></div>
        <div class="toolbar-group">
          <select class="toolbar-select" data-action="font-size" aria-label="Font size">
            <option value="10">10</option>
            <option value="11">11</option>
            <option value="12" selected>12</option>
            <option value="14">14</option>
            <option value="16">16</option>
            <option value="18">18</option>
            <option value="20">20</option>
            <option value="24">24</option>
          </select>
          <select class="toolbar-select" data-action="number-format" aria-label="Number format">
            <option value="General">General</option>
            <option value="0.00">0.00</option>
            <option value="#,##0">#,##0</option>
            <option value="0%">0%</option>
            <option value="yyyy-mm-dd">yyyy-mm-dd</option>
          </select>
          <label class="toolbar-color" title="Fill colour">
            <span class="visually-hidden">Fill colour</span>
            <input type="color" class="toolbar-select" data-action="fill" value="#fff3bf" aria-label="Fill colour">
          </label>
        </div>
        <div class="toolbar-divider"></div>
        <div class="toolbar-group">
          <button class="toolbar-btn" data-action="align-left" title="Align Left" aria-label="Align left">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <line x1="3" y1="6" x2="21" y2="6"></line>
              <line x1="3" y1="12" x2="15" y2="12"></line>
              <line x1="3" y1="18" x2="18" y2="18"></line>
            </svg>
          </button>
          <button class="toolbar-btn" data-action="align-center" title="Align Center" aria-label="Align center">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <line x1="3" y1="6" x2="21" y2="6"></line>
              <line x1="6" y1="12" x2="18" y2="12"></line>
              <line x1="3" y1="18" x2="21" y2="18"></line>
            </svg>
          </button>
          <button class="toolbar-btn" data-action="align-right" title="Align Right" aria-label="Align right">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <line x1="3" y1="6" x2="21" y2="6"></line>
              <line x1="9" y1="12" x2="21" y2="12"></line>
              <line x1="3" y1="18" x2="18" y2="18"></line>
            </svg>
          </button>
        </div>
        <div class="toolbar-divider"></div>
        <div class="toolbar-group">
          <button class="toolbar-btn" data-action="insert-chart" title="Insert chart from the selection" aria-label="Insert chart">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <line x1="18" y1="20" x2="18" y2="10"></line>
              <line x1="12" y1="20" x2="12" y2="4"></line>
              <line x1="6" y1="20" x2="6" y2="14"></line>
            </svg>
          </button>
        </div>
      </div>
    `;
  }

  bindEvents() {
    this.container.addEventListener('click', (e) => {
      const btn = e.target.closest('.toolbar-btn');
      if (btn) {
        this.handleAction(btn.dataset.action);
      }
    });

    this.container.addEventListener('change', (e) => {
      const select = e.target.closest('.toolbar-select');
      if (select) {
        this.handleAction(select.dataset.action, select.value);
      }
    });
  }

  handleAction(action, value) {
    switch (action) {
      case 'new':
        this.emit('new');
        break;
      case 'open':
        this.emit('open');
        break;
      case 'save':
        this.emit('save');
        break;
      case 'undo':
        this.emit('undo');
        break;
      case 'redo':
        this.emit('redo');
        break;
      case 'bold':
      case 'italic':
      case 'underline':
        this.emit('toggle-format', action);
        break;
      case 'font-size':
        this.emit('format', { key: 'fontSize', value: Number(value) || null });
        break;
      case 'number-format':
        this.emit('format', { key: 'numFmt', value });
        break;
      case 'fill':
        this.emit('format', { key: 'fill', value });
        break;
      case 'align-left':
      case 'align-center':
      case 'align-right':
        this.emit('format', { key: 'align', value: action.slice(6) });
        break;
      case 'insert-chart':
        this.emit('insert-chart');
        break;
      default:
        break;
    }
  }

  /** Show the active cell's number format in the menu. */
  setNumberFormat(fmt) {
    const sel = this.container.querySelector('[data-action="number-format"]');
    if (sel) sel.value = fmt || 'General';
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

export function createToolbar(container, spreadsheet) {
  return new Toolbar(container, spreadsheet);
}
