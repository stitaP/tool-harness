// Interactive slicer panel built on the existing SlicerTile model (US0035).
import { SlicerTile } from './tiles.js';

const ROW_HEIGHT = 28;
const VIRTUAL_THRESHOLD = 100;
const VISIBLE_ROWS = 5;

export class SlicerPanel {
  constructor(element, tile = new SlicerTile({ columnRange: 'A:A' })) {
    if (!element?.ownerDocument) throw new Error('SlicerPanel requires a DOM element');
    this.element = element;
    this.tile = tile;
    this.query = '';
    this.scrollTop = 0;
    const AbortControllerClass = element.ownerDocument.defaultView?.AbortController ?? AbortController;
    this.abortController = new AbortControllerClass();
    this.element.classList.add('slicer-panel');
    this.element.replaceChildren();
    const document = element.ownerDocument;
    this.searchInput = document.createElement('input');
    this.searchInput.type = 'search';
    this.searchInput.className = 'slicer-search';
    this.searchInput.placeholder = 'Search values';
    this.searchInput.setAttribute('aria-label', 'Search slicer values');
    const controls = document.createElement('div');
    controls.className = 'slicer-controls';
    this.selectAllButton = this.button(controls, 'Select all', () => this.selectAll());
    this.clearButton = this.button(controls, 'Clear', () => this.clear());
    this.options = document.createElement('div');
    this.options.className = 'slicer-options';
    this.options.setAttribute('role', 'group');
    this.element.append(this.searchInput, controls, this.options);
    const signal = this.abortController.signal;
    this.searchInput.addEventListener('input', () => this.search(this.searchInput.value), { signal });
    this.options.addEventListener('scroll', () => {
      this.scrollTop = this.options.scrollTop;
      this.renderOptions();
    }, { signal });
    this.renderOptions();
  }

  button(parent, label, action) {
    const button = parent.ownerDocument.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.addEventListener('click', action, { signal: this.abortController.signal });
    parent.append(button);
    return button;
  }

  filteredValues() {
    const query = this.query.toLocaleLowerCase();
    return this.tile.getValueCounts().filter(({ value }) => String(value).toLocaleLowerCase().includes(query));
  }

  search(query) {
    this.query = String(query);
    this.searchInput.value = this.query;
    this.scrollTop = 0;
    this.options.scrollTop = 0;
    this.renderOptions();
  }

  selectAll() {
    this.tile.setFilterValues(this.filteredValues().map(({ value }) => value));
    this.renderOptions();
  }

  clear() {
    this.tile.setFilterValues([]);
    this.renderOptions();
  }

  renderOptions() {
    const values = this.filteredValues();
    const virtual = values.length > VIRTUAL_THRESHOLD;
    const start = virtual ? Math.floor(this.scrollTop / ROW_HEIGHT) : 0;
    const end = virtual ? Math.min(values.length, start + VISIBLE_ROWS + 2) : values.length;
    this.options.dataset.virtual = String(virtual);
    this.options.replaceChildren();
    const spacer = this.element.ownerDocument.createElement('div');
    spacer.className = 'slicer-spacer';
    spacer.style.height = `${values.length * ROW_HEIGHT}px`;
    spacer.style.paddingTop = `${start * ROW_HEIGHT}px`;
    for (const { value, count } of values.slice(start, end)) {
      const label = this.element.ownerDocument.createElement('label');
      label.className = 'slicer-option';
      label.style.height = `${ROW_HEIGHT}px`;
      const input = this.element.ownerDocument.createElement('input');
      input.type = this.tile.config.multiSelect ? 'checkbox' : 'radio';
      input.name = `slicer-${this.tile.id}`;
      input.value = String(value);
      input.checked = this.tile.config.values.includes(value);
      input.addEventListener('change', () => {
        const selected = this.tile.config.multiSelect
          ? input.checked ? [...this.tile.config.values, value] : this.tile.config.values.filter((item) => item !== value)
          : [value];
        this.tile.setFilterValues(selected);
        this.renderOptions();
      }, { signal: this.abortController.signal });
      const text = this.element.ownerDocument.createElement('span');
      text.textContent = `${value} (${count})`;
      label.append(input, text);
      spacer.append(label);
    }
    this.options.append(spacer);
  }

  destroy() {
    this.abortController.abort();
    this.element.replaceChildren();
    this.element.classList.remove('slicer-panel');
  }
}

export function createSlicerPanel(element, tile) {
  return new SlicerPanel(element, tile);
}
