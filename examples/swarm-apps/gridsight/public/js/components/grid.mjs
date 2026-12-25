/**
 * Grid Component
 * A simpler grid component for basic table rendering
 */

export class Grid {
  constructor(container, options = {}) {
    this.container = container;
    this.rows = options.rows || 10;
    this.cols = options.cols || 10;
    this.data = options.data || {};
    this.onChange = options.onChange;
    this.element = null;
    this.selectedCell = null;
  }

  render() {
    this.element = document.createElement('table');
    this.element.className = 'grid';
    this.element.setAttribute('role', 'grid');

    // Header row
    const thead = document.createElement('thead');
    const headerRow = document.createElement('tr');
    const cornerTh = document.createElement('th');
    cornerTh.setAttribute('scope', 'col');
    headerRow.appendChild(cornerTh);

    for (let c = 0; c < this.cols; c++) {
      const th = document.createElement('th');
      th.setAttribute('scope', 'col');
      th.textContent = this.colIndexToLabel(c);
      headerRow.appendChild(th);
    }
    thead.appendChild(headerRow);
    this.element.appendChild(thead);

    // Body
    const tbody = document.createElement('tbody');
    for (let r = 0; r < this.rows; r++) {
      const row = document.createElement('tr');
      const rowTh = document.createElement('th');
      rowTh.setAttribute('scope', 'row');
      rowTh.textContent = r + 1;
      row.appendChild(rowTh);

      for (let c = 0; c < this.cols; c++) {
        const td = document.createElement('td');
        td.setAttribute('role', 'gridcell');
        td.setAttribute('tabindex', '0');
        td.dataset.row = r;
        td.dataset.col = c;
        const key = `${r},${c}`;
        td.textContent = this.data[key] ?? '';
        td.addEventListener('click', () => this.selectCell(r, c));
        td.addEventListener('dblclick', () => this.startEdit(r, c, td));
        row.appendChild(td);
      }
      tbody.appendChild(row);
    }
    this.element.appendChild(tbody);

    if (this.container) {
      this.container.appendChild(this.element);
    }

    return this.element;
  }

  colIndexToLabel(index) {
    let label = '';
    index += 1;
    while (index > 0) {
      const remainder = (index - 1) % 26;
      label = String.fromCharCode(65 + remainder) + label;
      index = Math.floor((index - 1) / 26);
    }
    return label;
  }

  selectCell(row, col) {
    if (this.selectedCell) {
      const [prevRow, prevCol] = this.selectedCell;
      const prevTd = this.element?.querySelector(`td[data-row="${prevRow}"][data-col="${prevCol}"]`);
      if (prevTd) prevTd.classList.remove('selected');
    }
    this.selectedCell = [row, col];
    const td = this.element?.querySelector(`td[data-row="${row}"][data-col="${col}"]`);
    if (td) {
      td.classList.add('selected');
      td.focus();
    }
  }

  startEdit(row, col, td) {
    const currentValue = td.textContent;
    td.innerHTML = '';
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'cell-editor';
    input.value = currentValue;
    input.addEventListener('blur', () => this.finishEdit(row, col, input.value));
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        this.finishEdit(row, col, input.value);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        td.textContent = currentValue;
      }
    });
    td.appendChild(input);
    input.focus();
    input.select();
  }

  finishEdit(row, col, value) {
    const td = this.element?.querySelector(`td[data-row="${row}"][data-col="${col}"]`);
    if (td) {
      td.textContent = value;
      if (this.onChange) {
        this.onChange(row, col, value);
      }
    }
  }

  setCellValue(row, col, value) {
    const td = this.element?.querySelector(`td[data-row="${row}"][data-col="${col}"]`);
    if (td) td.textContent = value;
  }

  getCellValue(row, col) {
    const td = this.element?.querySelector(`td[data-row="${row}"][data-col="${col}"]`);
    return td?.textContent ?? '';
  }

  destroy() {
    this.element?.remove();
    this.element = null;
  }
}