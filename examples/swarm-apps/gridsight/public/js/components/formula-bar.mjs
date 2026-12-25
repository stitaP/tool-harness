// GridSight - Formula Bar Component
// Formula bar for editing cell values.
// Plain ES module, no build step.
// Typing a function name after "=" lists the matching functions with their syntax; inside a call a hint shows the
// syntax with the current argument in bold. The Functions button opens the full list, searchable by name or category.
import { FUNCTION_CATALOG, FUNCTION_CATEGORIES, suggestFunctions, findFunction, callAtCaret, nameAtCaret, syntaxArgs } from '../function-catalog.mjs';

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export class FormulaBar {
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
      <div class="formula-bar" role="toolbar" aria-label="Formula bar">
        <div class="formula-bar-address" id="formula-bar-cell-ref" aria-live="polite">A1</div>
        <div class="formula-bar-input-wrapper">
          <button type="button" id="formula-bar-functions" class="formula-bar-functions" aria-haspopup="dialog" aria-expanded="false" aria-controls="functions-panel" title="Functions: browse every function and insert one">
            <span aria-hidden="true">ƒx</span><span class="formula-bar-functions-label">Functions</span>
          </button>
          <input
            type="text"
            id="formula-bar-input"
            class="formula-bar-input"
            aria-label="Cell formula or value"
            autocomplete="off"
            spellcheck="false"
            role="combobox"
            aria-autocomplete="list"
            aria-expanded="false"
            aria-controls="formula-suggest"
          >
          <ul id="formula-suggest" class="formula-suggest" role="listbox" aria-label="Matching functions" hidden></ul>
          <div id="formula-hint" class="formula-hint" role="status" hidden></div>
        </div>
        <div class="formula-bar-actions">
          <button class="formula-bar-btn" id="formula-bar-cancel" title="Cancel (Esc)" aria-label="Cancel edit">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <line x1="18" y1="6" x2="6" y2="18"></line>
              <line x1="6" y1="6" x2="18" y2="18"></line>
            </svg>
          </button>
          <button class="formula-bar-btn" id="formula-bar-confirm" title="Confirm (Enter)" aria-label="Confirm edit">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <polyline points="20 6 9 17 4 12"></polyline>
            </svg>
          </button>
        </div>
      </div>
    `;

    this.cellRefEl = this.container.querySelector('#formula-bar-cell-ref');
    this.inputEl = this.container.querySelector('#formula-bar-input');
    this.cancelBtn = this.container.querySelector('#formula-bar-cancel');
    this.confirmBtn = this.container.querySelector('#formula-bar-confirm');
    this.suggestEl = this.container.querySelector('#formula-suggest');
    this.hintEl = this.container.querySelector('#formula-hint');
    this.functionsBtn = this.container.querySelector('#formula-bar-functions');
    this.suggestions = [];
    this.active = 0;
    this.renderFunctionsPanel();
  }

  /** The Functions panel: a searchable list of every function by category; a click inserts it into the formula. */
  renderFunctionsPanel() {
    document.getElementById('functions-panel')?.remove();
    const panel = document.createElement('div');
    panel.id = 'functions-panel';
    panel.className = 'functions-panel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'Functions');
    panel.hidden = true;
    panel.innerHTML = `
      <div class="functions-panel-head">
        <strong>Functions</strong><span class="functions-count">${FUNCTION_CATALOG.length} functions</span>
        <button type="button" class="functions-close" aria-label="Close functions">×</button>
      </div>
      <input type="search" id="functions-search" placeholder="Search functions, e.g. lookup or average" aria-label="Search functions">
      <div class="functions-cats" role="tablist" aria-label="Categories">
        <button type="button" role="tab" data-cat="" class="active" aria-selected="true">All</button>
        ${FUNCTION_CATEGORIES.map((c) => `<button type="button" role="tab" data-cat="${esc(c)}" aria-selected="false">${esc(c)}</button>`).join('')}
      </div>
      <ul class="functions-list" id="functions-list"></ul>`;
    document.body.appendChild(panel);
    this.panel = panel;
    this.panelCat = '';
    this.renderFunctionsList();
    panel.querySelector('#functions-search').addEventListener('input', () => this.renderFunctionsList());
    panel.querySelector('.functions-cats').addEventListener('click', (e) => {
      const b = e.target.closest('[data-cat]'); if (!b) return;
      this.panelCat = b.dataset.cat;
      panel.querySelectorAll('[data-cat]').forEach((x) => { x.classList.toggle('active', x === b); x.setAttribute('aria-selected', String(x === b)); });
      this.renderFunctionsList();
    });
    panel.querySelector('.functions-close').addEventListener('click', () => this.toggleFunctionsPanel(false));
    panel.querySelector('#functions-list').addEventListener('click', (e) => {
      const item = e.target.closest('[data-fn]'); if (!item) return;
      this.toggleFunctionsPanel(false);
      this.insertFunction(item.dataset.fn);
    });
    panel.addEventListener('keydown', (e) => { if (e.key === 'Escape') { this.toggleFunctionsPanel(false); this.functionsBtn.focus(); } });
  }

  renderFunctionsList() {
    const q = (this.panel.querySelector('#functions-search').value || '').trim().toUpperCase();
    const items = FUNCTION_CATALOG.filter((f) => (!this.panelCat || f.category === this.panelCat)
      && (!q || f.name.includes(q) || f.description.toUpperCase().includes(q) || f.category.toUpperCase().includes(q)));
    this.panel.querySelector('#functions-list').innerHTML = items.length
      ? items.map((f) => `<li><button type="button" class="functions-item" data-fn="${esc(f.name)}"><code>${esc(f.syntax)}</code><span>${esc(f.description)}</span><em>${esc(f.category)}</em></button></li>`).join('')
      : '<li class="functions-none">No function matches.</li>';
  }

  toggleFunctionsPanel(open = this.panel.hidden) {
    this.panel.hidden = !open;
    this.functionsBtn.setAttribute('aria-expanded', String(open));
    if (open) {
      const r = this.functionsBtn.getBoundingClientRect();
      const below = r.bottom < window.innerHeight * 0.55;
      Object.assign(this.panel.style, below
        ? { top: `${r.bottom + 6}px`, bottom: '', left: `${Math.max(8, Math.min(r.left, window.innerWidth - this.panel.offsetWidth - 8))}px` }
        : { top: '', bottom: `${window.innerHeight - r.top + 6}px`, left: '8px' });
      this.panel.querySelector('#functions-search').focus();
    }
  }

  /** Put NAME( at the caret (replacing a half-typed name), starting the formula with = when needed. */
  insertFunction(name) {
    const input = this.inputEl;
    let value = input.value, caret = input.selectionStart ?? value.length;
    if (document.activeElement !== input && this._lastCaret != null) caret = Math.min(this._lastCaret, value.length);
    if (!value.startsWith('=')) { value = '='; caret = 1; }
    const partial = nameAtCaret(value, caret);
    const start = caret - partial.length;
    const text = `${name}(`;
    input.value = value.slice(0, start) + text + value.slice(caret);
    const at = start + text.length;
    input.focus();
    input.setSelectionRange(at, at);
    this.closeSuggestions();
    this.updateAssist();
    this.emit('formula-change', this.getValue());
  }

  /** Suggestions for the name being typed, or the syntax hint of the call the caret is in. */
  updateAssist() {
    const input = this.inputEl, value = input.value, caret = input.selectionStart ?? value.length;
    this._lastCaret = caret;
    const typed = value.startsWith('=') ? nameAtCaret(value, caret) : '';
    this.suggestions = typed ? suggestFunctions(typed) : [];
    if (this.suggestions.length && !(this.suggestions.length === 1 && this.suggestions[0].name === typed.toUpperCase() && value[caret] === '(')) {
      this.active = Math.min(this.active, this.suggestions.length - 1);
      this.suggestEl.innerHTML = this.suggestions.map((f, i) => `<li role="option" id="fs-${i}" data-fn="${esc(f.name)}" aria-selected="${i === this.active}" class="${i === this.active ? 'active' : ''}"><code>${esc(f.syntax)}</code><span>${esc(f.description)}</span></li>`).join('');
      this.suggestEl.hidden = false;
      input.setAttribute('aria-expanded', 'true');
      input.setAttribute('aria-activedescendant', `fs-${this.active}`);
      this.placePopup(this.suggestEl);
      this.hintEl.hidden = true;
      return;
    }
    this.closeSuggestions();
    const call = value.startsWith('=') ? callAtCaret(value, caret) : null;
    const fn = call && findFunction(call.name);
    if (!fn) { this.hintEl.hidden = true; return; }
    const args = syntaxArgs(fn.syntax);
    const at = Math.min(call.arg, args.length - 1);
    const shown = args.map((a, i) => (i === at || (i === args.length - 1 && a === '…' && call.arg >= i) ? `<b>${esc(a)}</b>` : esc(a)));
    this.hintEl.innerHTML = `<code>${esc(fn.name)}(${shown.join(', ')})</code><span>${esc(fn.description)}</span>`;
    this.hintEl.hidden = false;
    this.placePopup(this.hintEl);
  }

  /** Open the popup below the formula bar, or above it when the bar is low on the screen (phone layout). */
  placePopup(el) {
    const r = this.inputEl.getBoundingClientRect();
    el.classList.toggle('above', r.bottom > window.innerHeight * 0.6);
  }

  closeSuggestions() {
    this.suggestions = [];
    this.active = 0;
    this.suggestEl.hidden = true;
    this.suggestEl.innerHTML = '';
    this.inputEl.setAttribute('aria-expanded', 'false');
    this.inputEl.removeAttribute('aria-activedescendant');
  }

  bindEvents() {
    this.inputEl.addEventListener('keydown', (e) => {
      if (this.suggestions.length && !this.suggestEl.hidden) {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          this.active = (this.active + (e.key === 'ArrowDown' ? 1 : -1) + this.suggestions.length) % this.suggestions.length;
          this.updateAssist();
          return;
        }
        if (e.key === 'Enter' || e.key === 'Tab') {
          e.preventDefault();
          this.insertFunction(this.suggestions[this.active].name);
          return;
        }
        if (e.key === 'Escape') { e.preventDefault(); this.closeSuggestions(); return; }
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        this.confirmEdit();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        this.cancelEdit();
      }
    });

    this.inputEl.addEventListener('input', () => {
      this.active = 0;
      this.updateAssist();
      this.emit('formula-change', this.getValue());
    });
    for (const ev of ['click', 'keyup']) {
      this.inputEl.addEventListener(ev, (e) => { if (ev === 'click' || ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) this.updateAssist(); });
    }
    // mousedown, not click: picking a suggestion must not blur the input first
    this.suggestEl.addEventListener('mousedown', (e) => {
      const item = e.target.closest('[data-fn]'); if (!item) return;
      e.preventDefault();
      this.insertFunction(item.dataset.fn);
    });
    this.functionsBtn.addEventListener('click', () => this.toggleFunctionsPanel());
    document.addEventListener('mousedown', (e) => {
      if (!this.panel.hidden && !this.panel.contains(e.target) && !this.functionsBtn.contains(e.target)) this.toggleFunctionsPanel(false);
    });

    this.cancelBtn.addEventListener('click', () => this.cancelEdit());
    this.confirmBtn.addEventListener('click', () => this.confirmEdit());

    this.inputEl.addEventListener('focus', () => {
      this.container.classList.add('editing');
    });

    this.inputEl.addEventListener('blur', () => {
      this.container.classList.remove('editing');
      this._lastCaret = this.inputEl.selectionStart;
      setTimeout(() => { if (document.activeElement !== this.inputEl) { this.closeSuggestions(); this.hintEl.hidden = true; } }, 150);
    });
  }

  /** Update the displayed cell reference (e.g. "B4"). */
  updateCellRef(row, col) {
    const cellRef = `${this.colIndexToLetter(col)}${row + 1}`;
    if (this.cellRefEl) {
      this.cellRefEl.textContent = cellRef;
    }
  }

  /** Set the displayed cell address (e.g. "B4"). */
  setAddress(address) {
    if (this.cellRefEl) {
      this.cellRefEl.textContent = address ?? '';
    }
  }

  /** Set the displayed formula / value. */
  setFormula(formula) {
    this.setValue(formula ?? '');
  }

  setValue(value) {
    if (this.inputEl) {
      this.inputEl.value = value ?? '';
    }
  }

  getValue() {
    return this.inputEl?.value || '';
  }

  focus() {
    this.inputEl?.focus();
  }

  cancelEdit() {
    const { row, col } = this.spreadsheet?.selectedCell ?? { row: 0, col: 0 };
    const currentValue = this.spreadsheet?.getCellValue?.(row, col) ?? '';
    this.setValue(currentValue);
    this.inputEl?.blur();
    this.emit('formula-cancel');
  }

  confirmEdit() {
    const value = this.getValue();
    this.inputEl?.blur();
    this.emit('formula-enter', value);
  }

  colIndexToLetter(index) {
    let letter = '';
    let i = index;
    while (i >= 0) {
      letter = String.fromCharCode(65 + (i % 26)) + letter;
      i = Math.floor(i / 26) - 1;
    }
    return letter;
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

export function createFormulaBar(container, spreadsheet) {
  return new FormulaBar(container, spreadsheet);
}
