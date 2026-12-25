// Spreadsheet Component (US0242: works like a desktop spreadsheet)
//
// - Formulas are computed by the project's formula engine (src/sheets/formula.mjs, US0097) and recalculated after every
//   change; number formats come from src/grid/formats.mjs (US00214); copy/paste and fill shift references with
//   src/grid/clipboard.mjs and continue number series with src/grid/fill.mjs.
// - The DOM is built once per sheet; changes update cells in place, so focus and listeners survive (US0241: listeners
//   live on the container).
// - Selection: click, drag, Shift+click, Shift+arrows; a fill handle on the selection; arrows / Tab / Enter move,
//   F2 or typing edits, Escape cancels, Delete clears, Ctrl/Cmd+C/X/V copy and paste, Ctrl/Cmd+D fills down,
//   Ctrl/Cmd+B/I/U format. Undo/redo (Ctrl/Cmd+Z/Y) is driven by app.mjs and covers every change made here.
//
// Also caches the last opened workbook for offline use (main's feature).
import { saveWorkbook as cacheWorkbook } from '../../../src/offline/workbook-cache.mjs';
import { evaluateFormula, CYCLE_ERROR } from '../../../src/sheets/formula.mjs';
import { formatValue as formatNumber } from '../../../src/grid/formats.mjs';
import { adjustFormulaReferences } from '../../../src/grid/clipboard.mjs';
import { detectPattern, generatePatternValues } from '../../../src/grid/fill.mjs';

const ROWS = 100;          // rows drawn on screen
const COLS = 26;           // A..Z
const ERROR_TEXT = {
    '#DIV/0!': 'Division by zero: the formula divides by 0 or by an empty cell.',
    '#REF!': 'Invalid reference: the formula points to a cell that does not exist.',
    '#NAME?': 'Unknown function name in the formula.',
    '#N/A': 'Value not available.',
    '#VALUE!': 'Wrong type of value in the formula.',
    '#CYCLE!': 'Circular reference: the formula depends on itself.',
    '#ERROR!': 'The formula could not be read.',
};
export const NUMBER_FORMATS = [
    { id: 'General', label: 'General' },
    { id: '0.00', label: 'Number (0.00)' },
    { id: '#,##0', label: 'Thousands (#,##0)' },
    { id: '0%', label: 'Percent (0%)' },
    { id: 'yyyy-mm-dd', label: 'Date (yyyy-mm-dd)' },
];

const isErrorValue = (v) => typeof v === 'string' && /^#(DIV\/0!|REF!|NAME\?|N\/A|VALUE!|CYCLE!|ERROR!|NUM!|NULL!)$/.test(v);
const emptyCell = () => ({ value: '', formula: '', format: {} });
const clone = (c) => (c ? { value: c.value ?? '', formula: c.formula ?? '', format: { ...(c.format ?? {}) } } : emptyCell());
const sameCell = (a, b) => JSON.stringify(clone(a)) === JSON.stringify(clone(b));

/** Excel-style serial date (days since 1899-12-30) → yyyy-mm-dd. */
function serialToIso(n) {
    const d = new Date(Date.UTC(1899, 11, 30) + Math.round(n) * 86400000);
    return d.toISOString().slice(0, 10);
}

/** Show a computed value with a number format id. */
export function displayValue(value, numFmt) {
    if (value === '' || value === null || value === undefined) return '';
    if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
    if (typeof value !== 'number') return String(value);
    if (!numFmt || numFmt === 'General') return String(Math.round(value * 1e10) / 1e10);
    if (numFmt === 'yyyy-mm-dd') return serialToIso(value);
    if (numFmt === '#,##0') return Math.round(value).toLocaleString('en-US');
    try { return formatNumber(value, numFmt); } catch { return String(value); }
}

/** A typed entry: numbers become numbers, everything else text. */
export function parseInput(text) {
    const s = String(text ?? '');
    if (s.trim() !== '' && /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(s.trim())) return Number(s.trim());
    return s;
}

export class Spreadsheet {
    constructor(container) {
        this.container = container;
        this.sheets = [];
        this.activeSheetIndex = 0;
        this.selection = { start: { row: 0, col: 0 }, end: { row: 0, col: 0 } };
        this.listeners = new Map();
        this.history = [];
        this.historyIndex = -1;
        this.maxHistory = 100;
        this.cache = new Map();
        this.clipboard = null;
        this.editor = null;
        this.init();
    }

    init() {
        this.createDefaultSheet();
        this.render();
        this.bindEvents();
    }

    createDefaultSheet() {
        this.sheets = [{ name: 'Sheet1', grid: [], rows: 1000, cols: COLS }];
        this.activeSheetIndex = 0;
    }

    get activeSheet() {
        return this.sheets[this.activeSheetIndex];
    }

    // ---- cells ----
    getCellKey(row, col) { return `${row},${col}`; }

    /** The stored cell (input, formula, format) plus its computed value and display text. */
    getCell(row, col) {
        const c = this.activeSheet.grid[row]?.[col] ?? emptyCell();
        const computed = this.computed(row, col);
        return { value: c.value ?? '', formula: c.formula ?? '', format: c.format ?? {}, computed, formatted: displayValue(computed, c.format?.numFmt) };
    }

    /** Write a cell (no history: use setCellInput / setActiveCellFormula for user edits). */
    putCell(row, col, cell, sheet = this.activeSheet) {
        if (!sheet.grid[row]) sheet.grid[row] = [];
        sheet.grid[row][col] = clone(cell);
    }

    /**
     * Kept for app.mjs (applyFormulaResult): set a value and, optionally, the formula that produced it. With both,
     * the value is kept as the formula's result for formulas only the server can run (ML.FORECAST, US0244).
     */
    setCell(row, col, value, formula = null) {
        const f = formula ?? (String(value ?? '').startsWith('=') ? String(value) : '');
        const v = String(value ?? '');
        this.change([[row, col, { ...clone(this.activeSheet.grid[row]?.[col]), value: f && v === f ? '' : v, formula: f }]]);
    }

    /** What the user typed into a cell: "=..." is a formula, anything else a value. */
    setCellInput(row, col, text) {
        const t = String(text ?? '');
        const cur = clone(this.activeSheet.grid[row]?.[col]);
        this.change([[row, col, { ...cur, value: t.startsWith('=') ? '' : t, formula: t.startsWith('=') ? t : '' }]]);
    }

    /** Apply cell changes as one undoable step: [[row, col, cell], ...]. Recalculates, redraws and emits cell-change. */
    change(list, label = 'edit') {
        const sheet = this.activeSheet;
        const changes = [];
        for (const [row, col, after] of list) {
            if (row < 0 || col < 0 || row >= sheet.rows || col >= COLS) continue;
            const before = clone(sheet.grid[row]?.[col]);
            if (sameCell(before, after)) continue;
            changes.push({ row, col, before, after: clone(after) });
            this.putCell(row, col, after);
        }
        if (!changes.length) { this.renderGrid(); return 0; }
        this.pushHistory({ label, sheet: this.activeSheetIndex, changes });
        this.afterChange(changes);
        return changes.length;
    }

    afterChange(changes) {
        this.recalc();
        this.renderGrid();
        for (const { row, col } of changes.slice(0, 50)) {
            const c = this.getCell(row, col);
            this.emit('cell-change', { address: this.getCellAddress(row, col), row, col, ...c });
        }
        this.emitSelection();
    }

    getCellAddress(row, col) { return `${this.colToLetter(col)}${row + 1}`; }

    colToLetter(col) {
        let result = '';
        while (col >= 0) { result = String.fromCharCode(65 + (col % 26)) + result; col = Math.floor(col / 26) - 1; }
        return result;
    }

    letterToCol(letter) {
        let result = 0;
        for (let i = 0; i < letter.length; i++) result = result * 26 + (letter.charCodeAt(i) - 64);
        return result - 1;
    }

    rangeAddress(sel = this.selection) {
        const r = this.bounds(sel);
        const a = this.getCellAddress(r.minRow, r.minCol), b = this.getCellAddress(r.maxRow, r.maxCol);
        return a === b ? a : `${a}:${b}`;
    }

    bounds(sel = this.selection) {
        const { start, end } = sel;
        return { minRow: Math.min(start.row, end.row), maxRow: Math.max(start.row, end.row), minCol: Math.min(start.col, end.col), maxCol: Math.max(start.col, end.col) };
    }

    // ---- formulas ----
    formatValue(value) {
        return displayValue(parseInput(value), 'General');
    }

    evaluateFormula(formula) {
        return this.evalIn(this.activeSheet, formula, []);
    }

    recalc() {
        this.cache = new Map();
    }

    computed(row, col, sheet = this.activeSheet, stack = []) {
        const key = `${this.sheets.indexOf(sheet)}!${row},${col}`;
        if (this.cache.has(key)) return this.cache.get(key);
        const c = sheet.grid[row]?.[col];
        let v;
        if (c?.formula) {
            if (stack.includes(key)) return CYCLE_ERROR;
            v = this.evalIn(sheet, c.formula, [...stack, key]);
            // a formula the grid's engine cannot run (ML.* runs on the server) keeps the result the server gave
            if (isErrorValue(v) && v !== CYCLE_ERROR && c.value !== '' && c.value != null) v = parseInput(c.value);
        } else v = parseInput(c?.value ?? '');
        this.cache.set(key, v);
        return v;
    }

    /** Formula text → computed value with the formula engine; errors become #REF!, #NAME?, #CYCLE!, #ERROR!. */
    evalIn(sheet, formula, stack) {
        const target = (name) => {
            if (!name) return sheet;
            const s = this.sheets.find((x) => x.name.toLowerCase() === String(name).replace(/^'|'$/g, '').toLowerCase());
            if (!s) throw new Error('invalid cell reference: sheet');
            return s;
        };
        const cellValue = (s, r1, c1) => {
            if (r1 < 1 || c1 < 1 || r1 > s.rows || c1 > COLS) throw new Error('invalid cell reference');
            const v = this.computed(r1 - 1, c1 - 1, s, stack);
            if (v === CYCLE_ERROR) throw Object.assign(new Error('cycle'), { cycle: true });
            return v;
        };
        try {
            const v = evaluateFormula(formula, {
                cell: (name, r, c) => cellValue(target(name), r, c),
                range: (name, a, b) => {
                    const s = target(name), out = [], table = [];
                    for (let r = Math.min(a.row, b.row); r <= Math.max(a.row, b.row); r++) {
                        const row = [];
                        for (let c = Math.min(a.col, b.col); c <= Math.max(a.col, b.col); c++) { const v = cellValue(s, r, c); out.push(v); row.push(v); }
                        table.push(row);
                    }
                    out.table = table;   // lookup functions read the range as rows
                    return out;
                },
            });
            return typeof v === 'number' && !Number.isFinite(v) ? '#DIV/0!' : v;
        } catch (e) {
            if (e.cycle) return CYCLE_ERROR;
            const m = String(e.message);
            if (/invalid cell reference|range end/.test(m)) return '#REF!';
            if (/unknown function/.test(m)) return '#NAME?';
            return '#ERROR!';
        }
    }

    // ---- drawing ----
    render() {
        const doc = this.container.ownerDocument ?? globalThis.document;
        this.container.innerHTML = `
            <div class="grid-canvas" role="grid" aria-label="Spreadsheet" aria-rowcount="${ROWS}" aria-colcount="${COLS}"></div>
            <div class="copy-overlay" hidden></div>
            <div class="selection-overlay"><div class="fill-handle" title="Drag to fill" aria-hidden="true"></div></div>
        `;
        this.gridEl = this.container;
        this.colHeadersEl = doc.getElementById('col-headers') ?? this.container.querySelector('.col-headers');
        this.rowHeadersEl = doc.getElementById('row-headers') ?? this.container.querySelector('.row-headers');
        this.viewportEl = doc.getElementById('grid-viewport') ?? this.container.querySelector('.viewport');
        this.canvasEl = this.container.querySelector('.grid-canvas');
        this.selectionEl = this.container.querySelector('.selection-overlay');
        this.copyEl = this.container.querySelector('.copy-overlay');
        this.fillHandle = this.container.querySelector('.fill-handle');
        this.editor = null;

        this.renderHeaders();
        const { rowHeight, colWidth } = this.getDimensions();
        this.canvasEl.style.width = `${COLS * colWidth}px`;
        this.canvasEl.style.height = `${ROWS * rowHeight}px`;
        const frag = doc.createDocumentFragment();
        this.cellEls = [];
        for (let r = 0; r < ROWS; r++) {
            const rowEls = [];
            for (let c = 0; c < COLS; c++) {
                const el = doc.createElement('div');
                el.className = 'cell';
                el.dataset.row = r;
                el.dataset.col = c;
                el.style.width = `${colWidth}px`;
                el.style.height = `${rowHeight}px`;
                el.setAttribute('role', 'gridcell');
                el.setAttribute('aria-label', this.getCellAddress(r, c));
                el.tabIndex = r === 0 && c === 0 ? 0 : -1;
                rowEls.push(el);
                frag.appendChild(el);
            }
            this.cellEls.push(rowEls);
        }
        this.canvasEl.appendChild(frag);
        this.recalc();
        this.renderGrid();
        this.updateSelection();
    }

    renderHeaders() {
        const { rowHeight, colWidth } = this.getDimensions();
        if (!this.colHeadersEl || !this.rowHeadersEl) return;
        this.colHeadersEl.style.height = `${rowHeight}px`;
        this.colHeadersEl.innerHTML = '';
        for (let c = 0; c < COLS; c++) {
            const header = document.createElement('div');
            header.className = 'col-header';
            header.textContent = this.colToLetter(c);
            header.style.width = `${colWidth}px`;
            this.colHeadersEl.appendChild(header);
        }
        this.rowHeadersEl.innerHTML = '';
        for (let r = 0; r < ROWS; r++) {
            const header = document.createElement('div');
            header.className = 'row-header';
            header.textContent = r + 1;
            header.style.height = `${rowHeight}px`;
            this.rowHeadersEl.appendChild(header);
        }
    }

    getDimensions() {
        return { rowHeight: 24, colWidth: 80, headerWidth: 40, headerHeight: 24 };
    }

    /** Update every drawn cell's text, number format, style and error state in place. */
    renderGrid() {
        if (!this.cellEls) return;
        for (let r = 0; r < ROWS; r++) {
            for (let c = 0; c < COLS; c++) {
                const el = this.cellEls[r][c];
                if (this.editor && this.editor.row === r && this.editor.col === c) continue;
                const cell = this.getCell(r, c);
                const f = cell.format ?? {};
                el.textContent = cell.formatted;
                const err = isErrorValue(cell.computed);
                el.classList.toggle('cell-error', err);
                el.classList.toggle('cell-number', typeof cell.computed === 'number');
                if (err) el.title = ERROR_TEXT[cell.computed] ?? 'Error'; else el.removeAttribute('title');
                el.style.fontWeight = f.bold ? '700' : '';
                el.style.fontStyle = f.italic ? 'italic' : '';
                el.style.textDecoration = f.underline ? 'underline' : '';
                el.style.justifyContent = f.align === 'center' ? 'center' : f.align === 'right' ? 'flex-end' : f.align === 'left' ? 'flex-start' : (typeof cell.computed === 'number' ? 'flex-end' : '');
                el.style.background = f.fill ?? '';
                el.style.fontSize = f.fontSize ? `${f.fontSize}px` : '';
            }
        }
    }

    // ---- events ----
    bindEvents() {
        // Listeners sit on the container, which render() keeps: render() replaces .grid-canvas.
        this.viewportEl?.addEventListener('scroll', () => {
            if (this.colHeadersEl) this.colHeadersEl.scrollLeft = this.viewportEl.scrollLeft;
            if (this.rowHeadersEl) this.rowHeadersEl.scrollTop = this.viewportEl.scrollTop;
        });

        const cellOf = (e) => {
            const el = e.target.closest?.('.cell');
            return el ? { row: Number(el.dataset.row), col: Number(el.dataset.col) } : null;
        };
        const doc = this.container.ownerDocument ?? document;
        // elementsFromPoint, not elementFromPoint: during a drag the fill handle (and its larger touch area) sits on the
        // corner of the next cell, and the top element there is the handle, which stopped range drags one cell short.
        const cellAtPoint = (x, y) => {
            const el = (doc.elementsFromPoint?.(x, y) ?? [doc.elementFromPoint(x, y)]).find((n) => n?.classList?.contains('cell'));
            return el && this.container.contains(el) ? { row: Number(el.dataset.row), col: Number(el.dataset.col) } : null;
        };

        this.container.addEventListener('mousedown', (e) => {
            if (e.button !== 0) return;
            if (e.target === this.fillHandle) {
                e.preventDefault();
                this.drag = { mode: 'fill', target: null };
                return;
            }
            const at = cellOf(e);
            if (!at || e.target.closest('.cell-editor')) return;
            if (this.editor) this.commitEdit();
            this.selectCell(at.row, at.col, e.shiftKey);
            this.drag = { mode: 'select' };
        });
        doc.addEventListener('mousemove', (e) => {
            if (!this.drag || !(e.buttons & 1)) return;
            const at = cellAtPoint(e.clientX, e.clientY);
            if (!at) return;
            if (this.drag.mode === 'select') {
                const { end } = this.selection;
                if (end.row !== at.row || end.col !== at.col) this.selectCell(at.row, at.col, true);
            } else {
                this.drag.target = at;
                this.showFillPreview(at);
            }
        });
        doc.addEventListener('mouseup', (e) => {
            if (!this.drag) return;
            const d = this.drag;
            this.drag = null;
            if (d.mode === 'fill') {
                const at = cellAtPoint(e.clientX, e.clientY) ?? d.target;
                this.copyEl.hidden = true;
                this.copyEl.classList.remove('fill-preview');
                if (at) this.fillTo(at.row, at.col);
            }
        });

        this.container.addEventListener('dblclick', (e) => {
            const at = cellOf(e);
            if (at && !e.target.closest('.cell-editor')) this.startEditing(at.row, at.col);
        });

        this.container.addEventListener('keydown', (e) => {
            if (e.target.closest?.('.cell-editor')) return;   // the editor has its own keys
            this.handleKeyDown(e);
        });

        this.container.addEventListener('focusin', (e) => {
            const el = e.target.closest?.('.cell');
            if (el) el.classList.add('focused');
        });
        this.container.addEventListener('focusout', (e) => {
            const el = e.target.closest?.('.cell');
            if (el) el.classList.remove('focused');
        });
    }

    // ---- selection ----
    selectCell(row, col, extend = false) {
        row = Math.max(0, Math.min(ROWS - 1, row));
        col = Math.max(0, Math.min(COLS - 1, col));
        if (!extend) this.selection = { start: { row, col }, end: { row, col } };
        else this.selection = { start: { ...this.selection.start }, end: { row, col } };
        this.updateSelection();
        this.focusCell(extend ? this.selection.end : this.selection.start);
        const a = this.selection.start;
        this.emit('cell-select', { address: this.getCellAddress(a.row, a.col), range: this.rangeAddress(), row: a.row, col: a.col, ...this.getCell(a.row, a.col) });
        this.emit('selection-change', this.selection);
        this.emitSelection();
    }

    focusCell({ row, col }) {
        const el = this.cellEls?.[row]?.[col];
        if (!el) return;
        if (this.focusedEl && this.focusedEl !== el) this.focusedEl.tabIndex = -1;
        this.cellEls[0][0].tabIndex = el === this.cellEls[0][0] ? 0 : -1;
        el.tabIndex = 0;
        this.focusedEl = el;
        if ((this.container.ownerDocument ?? document).activeElement !== el) el.focus({ preventScroll: false });
    }

    /** Status-bar figures for the selected range: count of non-empty cells, count/sum/average of the numbers. */
    selectionStats(sel = this.selection) {
        const b = this.bounds(sel);
        let count = 0, numbers = 0, sum = 0;
        for (let r = b.minRow; r <= b.maxRow; r++) {
            for (let c = b.minCol; c <= b.maxCol; c++) {
                const v = this.computed(r, c);
                if (v === '' || v === null || v === undefined) continue;
                count++;
                if (typeof v === 'number') { numbers++; sum += v; }
            }
        }
        const cells = (b.maxRow - b.minRow + 1) * (b.maxCol - b.minCol + 1);
        return { range: this.rangeAddress(sel), cells, count, numbers, sum, average: numbers ? sum / numbers : null };
    }

    emitSelection() {
        this.emit('selection-stats', this.selectionStats());
    }

    updateSelection() {
        if (!this.selectionEl) return;
        const { rowHeight, colWidth } = this.getDimensions();
        const b = this.bounds();
        Object.assign(this.selectionEl.style, {
            left: `${b.minCol * colWidth}px`, top: `${b.minRow * rowHeight}px`,
            width: `${(b.maxCol - b.minCol + 1) * colWidth}px`, height: `${(b.maxRow - b.minRow + 1) * rowHeight}px`,
        });
        const { start } = this.selection;
        for (let r = 0; r < ROWS; r++) {
            for (let c = 0; c < COLS; c++) {
                const el = this.cellEls?.[r]?.[c];
                if (!el) continue;
                const inside = r >= b.minRow && r <= b.maxRow && c >= b.minCol && c <= b.maxCol;
                el.classList.toggle('active', r === start.row && c === start.col);
                el.classList.toggle('selected', inside);
                el.setAttribute('aria-selected', inside ? 'true' : 'false');
            }
        }
    }

    handleKeyDown(e) {
        const mod = e.ctrlKey || e.metaKey;
        const { start, end } = this.selection;
        const b = this.bounds();
        const move = (dr, dc) => {
            e.preventDefault();
            if (e.shiftKey) this.selectCell(end.row + dr, end.col + dc, true);
            else this.selectCell(start.row + dr, start.col + dc);
        };
        if (mod) {
            const k = e.key.toLowerCase();
            if (k === 'c' || k === 'x') { e.preventDefault(); this.copySelection(k === 'x'); return; }
            if (k === 'v') { e.preventDefault(); this.pasteAt(start.row, start.col); return; }
            if (k === 'd') { e.preventDefault(); if (b.maxRow > b.minRow) this.fillRange(b.minRow, b.minCol, b.minRow, b.maxCol, b.maxRow, b.maxCol); return; }
            if (k === 'b' || k === 'i' || k === 'u') { e.preventDefault(); this.toggleFormat({ b: 'bold', i: 'italic', u: 'underline' }[k]); return; }
            return;   // undo/redo and the rest are handled by app.mjs
        }
        switch (e.key) {
            case 'ArrowUp': return move(-1, 0);
            case 'ArrowDown': return move(1, 0);
            case 'ArrowLeft': return move(0, -1);
            case 'ArrowRight': return move(0, 1);
            case 'Enter': e.preventDefault(); return this.selectCell(start.row + (e.shiftKey ? -1 : 1), start.col);
            case 'Tab': e.preventDefault(); return this.selectCell(start.row, start.col + (e.shiftKey ? -1 : 1));
            case 'F2': e.preventDefault(); return this.startEditing(start.row, start.col);
            case 'Escape':
                if (this.clipboard) { this.clipboard = null; this.copyEl.hidden = true; }
                if (b.minRow !== b.maxRow || b.minCol !== b.maxCol) this.selectCell(start.row, start.col);
                return;
            case 'Delete':
            case 'Backspace':
                e.preventDefault();
                return this.clearSelection();
            default:
                if (e.key.length === 1 && !e.altKey) { e.preventDefault(); this.startEditing(start.row, start.col, e.key); }
        }
    }

    // ---- editing ----
    get editing() { return !!this.editor; }

    /** Edit a cell in place; `initial` replaces the content (typing on a cell), otherwise the input or formula is shown. */
    startEditing(row, col, initial = null) {
        if (this.editor) this.commitEdit();
        this.selectCell(row, col);
        const el = this.cellEls?.[row]?.[col];
        if (!el) return;
        const cell = this.activeSheet.grid[row]?.[col] ?? emptyCell();
        const input = document.createElement('input');
        input.type = 'text';
        input.className = 'cell-editor';
        input.setAttribute('aria-label', `Edit ${this.getCellAddress(row, col)}`);
        input.value = initial ?? (cell.formula || cell.value || '');
        el.textContent = '';
        el.appendChild(input);
        el.classList.add('editing');
        this.editor = { row, col, input, original: initial === null ? input.value : (cell.formula || cell.value || '') };
        input.focus();
        if (initial === null) input.select(); else input.setSelectionRange(input.value.length, input.value.length);

        this.emit('cell-edit', { address: this.getCellAddress(row, col), row, col, ...this.getCell(row, col) });
        input.addEventListener('input', () => this.emit('edit-input', input.value));
        input.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === 'Tab') {
                e.preventDefault();
                e.stopPropagation();
                this.commitEdit();
                if (e.key === 'Enter') this.selectCell(row + (e.shiftKey ? -1 : 1), col);
                else this.selectCell(row, col + (e.shiftKey ? -1 : 1));
            } else if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                this.cancelEditing();
            }
        });
        input.addEventListener('blur', () => { if (this.editor?.input === input) this.commitEdit(); });
    }

    commitEdit() {
        const ed = this.editor;
        if (!ed) return;
        this.editor = null;
        ed.input.closest('.cell')?.classList.remove('editing');
        const value = ed.input.value;
        ed.input.remove();
        if (value !== ed.original) this.setCellInput(ed.row, ed.col, value);
        else this.renderGrid();
    }

    cancelEditing() {
        const ed = this.editor;
        if (!ed) return;
        this.editor = null;
        ed.input.closest('.cell')?.classList.remove('editing');
        ed.input.remove();
        this.renderGrid();
        this.focusCell(ed);
        this.emit('edit-cancel', { row: ed.row, col: ed.col });
    }

    cancelEdit() { this.cancelEditing(); }

    setActiveCellFormula(formula) {
        if (this.editor) { this.editor.input.value = this.editor.original; this.commitEdit(); }
        const { start } = this.selection;
        this.setCellInput(start.row, start.col, formula ?? '');
    }

    get selectedCell() {
        const { start } = this.selection;
        return { row: start.row, col: start.col, ...this.getCell(start.row, start.col) };
    }

    getActiveCell() { return this.selectedCell; }

    getCellValue(row, col) { return this.getCell(row, col).computed; }

    setCellValue(row, col, value) { this.setCellInput(row, col, value); }

    /** Values of the selected range as a 2D array (for charts and analysis). */
    getSelectionValues() {
        const b = this.bounds();
        const out = [];
        for (let r = b.minRow; r <= b.maxRow; r++) {
            const row = [];
            for (let c = b.minCol; c <= b.maxCol; c++) row.push(this.computed(r, c));
            out.push(row);
        }
        return out;
    }

    clearSelection() {
        const b = this.bounds(), list = [];
        for (let r = b.minRow; r <= b.maxRow; r++) for (let c = b.minCol; c <= b.maxCol; c++) {
            const cur = clone(this.activeSheet.grid[r]?.[c]);
            list.push([r, c, { ...cur, value: '', formula: '' }]);
        }
        this.change(list, 'clear');
    }

    // ---- formatting ----
    /** Set one format key on every selected cell (bold, italic, underline, align, fill, fontSize, numFmt). */
    applyFormat(key, value) {
        const b = this.bounds(), list = [];
        for (let r = b.minRow; r <= b.maxRow; r++) for (let c = b.minCol; c <= b.maxCol; c++) {
            const cur = clone(this.activeSheet.grid[r]?.[c]);
            const format = { ...cur.format };
            if (value === null || value === undefined || value === false || value === '' || (key === 'numFmt' && value === 'General')) delete format[key];
            else format[key] = value;
            list.push([r, c, { ...cur, format }]);
        }
        return this.change(list, 'format');
    }

    /** Bold / italic / underline: on for the whole range unless every cell already has it. */
    toggleFormat(key) {
        const b = this.bounds();
        let all = true;
        for (let r = b.minRow; r <= b.maxRow && all; r++) for (let c = b.minCol; c <= b.maxCol; c++) {
            if (!this.activeSheet.grid[r]?.[c]?.format?.[key]) { all = false; break; }
        }
        return this.applyFormat(key, !all);
    }

    // ---- copy, paste, fill ----
    copySelection(cut = false) {
        const b = this.bounds();
        const cells = [];
        for (let r = b.minRow; r <= b.maxRow; r++) {
            const row = [];
            for (let c = b.minCol; c <= b.maxCol; c++) row.push(clone(this.activeSheet.grid[r]?.[c]));
            cells.push(row);
        }
        this.clipboard = { cells, row: b.minRow, col: b.minCol, cut, sheet: this.activeSheetIndex };
        const text = this.getSelectionValues().map((row) => row.map((v) => displayValue(v)).join('\t')).join('\n');
        try { navigator.clipboard?.writeText?.(text)?.catch?.(() => {}); } catch { /* clipboard permission is optional */ }
        this.showOverlay(this.copyEl, b);
        this.copyEl.classList.toggle('cut', cut);
        this.emit('notice', `${cut ? 'Cut' : 'Copied'} ${this.rangeAddress()}`);
    }

    /** Paste the copied cells at (row, col); formulas shift by the distance moved, like a desktop spreadsheet. */
    pasteAt(row, col) {
        const cb = this.clipboard;
        if (!cb) return 0;
        const dr = row - cb.row, dc = col - cb.col, list = [];
        if (cb.cut && cb.sheet === this.activeSheetIndex) {
            cb.cells.forEach((cells, i) => cells.forEach((_, j) => list.push([cb.row + i, cb.col + j, emptyCell()])));
        }
        cb.cells.forEach((cells, i) => cells.forEach((cell, j) => {
            const formula = cell.formula ? adjustFormulaReferences(cell.formula, dr, dc) : '';
            list.push([row + i, col + j, { ...clone(cell), formula }]);
        }));
        // later entries win: a cut range overlapping its target keeps the pasted cells
        const last = new Map();
        for (const e of list) last.set(`${e[0]},${e[1]}`, e);
        const n = this.change([...last.values()], 'paste');
        this.selection = { start: { row, col }, end: { row: row + cb.cells.length - 1, col: col + cb.cells[0].length - 1 } };
        this.updateSelection();
        this.emitSelection();
        if (cb.cut) { this.clipboard = null; this.copyEl.hidden = true; }
        this.emit('notice', `Pasted ${this.rangeAddress()}`);
        return n;
    }

    showOverlay(el, b) {
        const { rowHeight, colWidth } = this.getDimensions();
        Object.assign(el.style, { left: `${b.minCol * colWidth}px`, top: `${b.minRow * rowHeight}px`, width: `${(b.maxCol - b.minCol + 1) * colWidth}px`, height: `${(b.maxRow - b.minRow + 1) * rowHeight}px` });
        el.hidden = false;
    }

    showFillPreview(at) {
        const b = this.bounds();
        const down = at.row - b.maxRow >= at.col - b.maxCol;
        const t = down ? { ...b, maxRow: Math.max(b.maxRow, at.row) } : { ...b, maxCol: Math.max(b.maxCol, at.col) };
        this.showOverlay(this.copyEl, t);
        this.copyEl.classList.add('fill-preview');
    }

    /** The fill handle was dropped on (row, col): fill down or right from the selection. */
    fillTo(row, col) {
        const b = this.bounds();
        if (row > b.maxRow && (row - b.maxRow >= col - b.maxCol)) return this.fillRange(b.minRow, b.minCol, b.maxRow, b.maxCol, row, b.maxCol);
        if (col > b.maxCol) return this.fillRange(b.minRow, b.minCol, b.maxRow, b.maxCol, b.maxRow, col);
        return 0;
    }

    /**
     * Fill (r0,c0)-(r1,c1) into the larger range ending at (toRow, toCol). Formulas repeat with shifted references;
     * two or more numbers continue their series; other values repeat.
     */
    fillRange(r0, c0, r1, c1, toRow, toCol) {
        const g = (r, c) => clone(this.activeSheet.grid[r]?.[c]);
        const run = (src, count) => {
            const numbers = src.length >= 2 && src.every((x) => !x.formula && typeof parseInput(x.value) === 'number');
            return numbers ? generatePatternValues(detectPattern(src.map((x) => parseInput(x.value))), count) : null;
        };
        const list = [];
        if (toRow > r1) {
            const h = r1 - r0 + 1;
            for (let c = c0; c <= c1; c++) {
                const src = [];
                for (let r = r0; r <= r1; r++) src.push(g(r, c));
                const series = run(src, toRow - r1);
                for (let r = r1 + 1; r <= toRow; r++) {
                    const i = (r - r0) % h, s = src[i];
                    list.push([r, c, s.formula ? { ...s, formula: adjustFormulaReferences(s.formula, r - (r0 + i), 0) } : { ...s, value: series ? String(series[r - r1 - 1]) : s.value }]);
                }
            }
            this.change(list, 'fill');
            this.selection = { start: { row: r0, col: c0 }, end: { row: toRow, col: c1 } };
        } else if (toCol > c1) {
            const w = c1 - c0 + 1;
            for (let r = r0; r <= r1; r++) {
                const src = [];
                for (let c = c0; c <= c1; c++) src.push(g(r, c));
                const series = run(src, toCol - c1);
                for (let c = c1 + 1; c <= toCol; c++) {
                    const i = (c - c0) % w, s = src[i];
                    list.push([r, c, s.formula ? { ...s, formula: adjustFormulaReferences(s.formula, 0, c - (c0 + i)) } : { ...s, value: series ? String(series[c - c1 - 1]) : s.value }]);
                }
            }
            this.change(list, 'fill');
            this.selection = { start: { row: r0, col: c0 }, end: { row: r1, col: toCol } };
        } else return 0;
        this.updateSelection();
        this.emitSelection();
        this.emit('notice', `Filled ${this.rangeAddress()}`);
        return list.length;
    }

    // ---- data in / out ----
    /** Load a sheet: a 2D array of cells ({value, formula, format}) or values; edits are written back into it. */
    setData(data) {
        const sheet = this.activeSheet;
        if (this.editor) this.cancelEditing();
        if (Array.isArray(data)) {
            for (let r = 0; r < data.length; r++) {
                const row = data[r] || (data[r] = []);
                for (let c = 0; c < row.length; c++) {
                    const cell = row[c];
                    row[c] = typeof cell === 'object' && cell !== null
                        ? { value: String(cell.value ?? ''), formula: String(cell.formula ?? ''), format: typeof cell.format === 'object' && cell.format ? cell.format : {} }
                        : { value: String(cell ?? ''), formula: String(cell ?? '').startsWith('=') ? String(cell) : '', format: {} };
                }
            }
            sheet.grid = data;
            sheet.rows = Math.max(1000, data.length);
        } else if (data instanceof Map) {
            sheet.grid = [];
            for (const [key, cell] of data.entries()) {
                const [r, c] = String(key).split(',').map(Number);
                this.putCell(r, c, { value: String(cell?.value ?? ''), formula: String(cell?.formula ?? ''), format: cell?.format ?? {} });
            }
        }
        this.history = [];
        this.historyIndex = -1;
        this.recalc();
        this.renderGrid();
        this.updateSelection();
        this.emitSelection();
    }

    setZoom(zoom) {
        const factor = Math.max(0.5, Math.min(2.0, Number(zoom) || 1));
        this.zoom = factor;
        const root = this.container.ownerDocument?.documentElement ?? globalThis.document?.documentElement;
        root?.style.setProperty('--zoom', String(factor));
    }

    /** Live preview while typing in the formula bar: the active cell shows what is being typed. */
    previewFormula(formula) {
        const { start } = this.selection;
        const el = this.cellEls?.[start.row]?.[start.col];
        if (el && !this.editor) el.textContent = formula ?? '';
    }

    // ---- sheets (the app keeps one data array per sheet and calls setData on switch) ----
    switchSheet(index) {
        if (index >= 0 && index < this.sheets.length) {
            this.activeSheetIndex = index;
            this.recalc();
            this.renderGrid();
            this.emit('sheet-change', index);
        }
    }

    addSheet() {
        this.sheets.push({ name: `Sheet${this.sheets.length + 1}`, grid: [], rows: 1000, cols: COLS });
        this.emit('sheets-change', this.sheets.map((s) => s.name));
    }

    renameSheet(index, name) {
        if (index >= 0 && index < this.sheets.length) {
            this.sheets[index].name = name;
            this.emit('sheets-change', this.sheets.map((s) => s.name));
        }
    }

    deleteSheet(index) {
        if (this.sheets.length <= 1 || index < 0 || index >= this.sheets.length) return;
        this.sheets.splice(index, 1);
        if (this.activeSheetIndex >= this.sheets.length) this.activeSheetIndex = this.sheets.length - 1;
        this.recalc();
        this.renderGrid();
        this.emit('sheets-change', this.sheets.map((s) => s.name));
    }

    // ---- history ----
    pushHistory(action) {
        this.history = this.history.slice(0, this.historyIndex + 1);
        this.history.push(action);
        if (this.history.length > this.maxHistory) this.history.shift();
        this.historyIndex = this.history.length - 1;
    }

    canUndo() { return this.historyIndex >= 0; }
    canRedo() { return this.historyIndex < this.history.length - 1; }

    undo() {
        if (this.editor) { this.cancelEditing(); return; }
        if (!this.canUndo()) return;
        const action = this.history[this.historyIndex--];
        this.applyAction(action, true);
        this.emit('undo', action);
        this.emit('notice', `Undid ${action.label}`);
    }

    redo() {
        if (!this.canRedo()) return;
        const action = this.history[++this.historyIndex];
        this.applyAction(action, false);
        this.emit('redo', action);
        this.emit('notice', `Redid ${action.label}`);
    }

    applyAction(action, isUndo) {
        if (!action?.changes) return;
        for (const ch of action.changes) this.putCell(ch.row, ch.col, isUndo ? ch.before : ch.after);
        this.afterChange(action.changes);
    }

    // ---- file operations ----
    newWorkbook() {
        this.createDefaultSheet();
        this.render();
        this.emit('workbook-new');
    }

    openWorkbook() {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.json,.csv';
        input.onchange = (e) => {
            const file = e.target.files[0];
            if (file) this.loadWorkbook(file);
        };
        input.click();
    }

    async loadWorkbook(file) {
        const text = await file.text();
        try {
            const data = JSON.parse(text);
            this.sheets = (data.sheets || [data]).map((s, i) => ({ name: s.name ?? `Sheet${i + 1}`, grid: s.grid ?? [], rows: s.rows ?? 1000, cols: COLS }));
            this.activeSheetIndex = 0;
            this.recalc();
            this.renderGrid();
            this.emit('sheets-change', this.sheets.map((s) => s.name));
            this.emit('workbook-open', data);
            const workbookId = data.id ?? 'last-opened';
            cacheWorkbook(workbookId, data).catch((err) => {
                console.error('Failed to cache workbook for offline use:', err);
            });
        } catch (err) {
            console.error('Failed to load workbook:', err);
        }
    }

    saveWorkbook() {
        const data = { sheets: this.sheets, activeSheet: this.activeSheetIndex };
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'spreadsheet.json';
        a.click();
        URL.revokeObjectURL(url);
        this.emit('workbook-save', data);
    }

    handleResize() {
        this.renderHeaders();
        this.renderGrid();
        this.updateSelection();
    }

    // ---- events ----
    on(event, callback) {
        if (!this.listeners.has(event)) this.listeners.set(event, []);
        this.listeners.get(event).push(callback);
    }

    off(event, callback) {
        if (this.listeners.has(event)) {
            const callbacks = this.listeners.get(event);
            const index = callbacks.indexOf(callback);
            if (index > -1) callbacks.splice(index, 1);
        }
    }

    emit(event, data) {
        if (this.listeners.has(event)) this.listeners.get(event).forEach((cb) => cb(data));
    }
}

export default Spreadsheet;
