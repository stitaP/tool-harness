// GridSight - Main Application Entry Point
// Initializes all components and wires them together.
//
// NO REUSE: the board owner explicitly instructed (card US00210, comment
// c_8040ca7b4c) that the DineFlow "menu photos" module must NOT be vendored
// into GridSight — GridSight has no menu photos and the DineFlow routes
// (/api/menu-availability*) do not exist on this server.
//
// Plain ES modules, no build step.

import { Spreadsheet } from './components/spreadsheet.mjs';
import { Toolbar } from './components/toolbar.mjs';
import { FormulaBar } from './components/formula-bar.mjs';
import { SheetTabs } from './components/sheet-tabs.mjs';
import { StatusBar } from './components/status-bar.mjs';
import { WorkbookToolbar } from './workbook-toolbar.mjs';
import { SignInManager } from './signin.mjs';
import { mountDashboard } from '../dashboard/index.mjs';
import { createAnalyzePanel } from '../analyze/panel.mjs';

class GridSightApp {
    constructor() {
        this.components = {};
        this.spreadsheet = null;
        this.shareToolbar = null;
        this.currentSheetIndex = 0;
        this.sheets = new Map(); // sheet index -> spreadsheet data
        this.zoom = 1.0;
        this.signInManager = null;
        this.dashboard = null;
        this.analyzePanel = null;
        this.activeView = 'sheets';
        this.init();
    }

    init() {
        this.createSignInManager();
        // Show sign-in form immediately (synchronously) for unauthenticated users
        this.signInManager.show();
        // Check auth asynchronously
        this.checkAuth();
    }

    createSignInManager() {
        this.signInManager = new SignInManager({
            onSignIn: (data) => this.onUserSignedIn(data)
        });
    }

    async checkAuth() {
        const result = await this.signInManager.checkAuth();
        if (!result.signedIn) {
            // Already shown in init(), just ensure it's visible
            this.signInManager.show();
        } else {
            this.createComponents();
            this.wireComponents();
            this.setupKeyboardShortcuts();
            this.loadInitialSheet();
            this.initShareToolbar();
        }
    }

    onUserSignedIn(data) {
        // Hide sign-in card and initialize the app
        this.signInManager.hide();
        this.createComponents();
        this.wireComponents();
        this.setupKeyboardShortcuts();
        this.loadInitialSheet();
        this.initShareToolbar();
    }

    createComponents() {
        // Toolbar
        const toolbarContainer = document.getElementById('toolbar');
        if (toolbarContainer) {
            this.components.toolbar = new Toolbar(toolbarContainer);
        }

        // Formula Bar
        const formulaBarContainer = document.getElementById('formula-bar');
        if (formulaBarContainer) {
            this.components.formulaBar = new FormulaBar(formulaBarContainer);
        }

        // Sheet Tabs
        const sheetTabsContainer = document.getElementById('sheet-tabs');
        if (sheetTabsContainer) {
            this.components.sheetTabs = new SheetTabs(sheetTabsContainer);
        }

        // Status Bar
        const statusBarContainer = document.getElementById('status-bar');
        if (statusBarContainer) {
            this.components.statusBar = new StatusBar(statusBarContainer);
        }

        // Spreadsheet (main grid)
        const spreadsheetContainer = document.getElementById('spreadsheet');
        if (spreadsheetContainer) {
            this.spreadsheet = new Spreadsheet(spreadsheetContainer);
            this.components.spreadsheet = this.spreadsheet;
        }

        // Analyze screen (US0244)
        this.initAnalyzePanel();
    }

    /** Create the Analyze panel and expose workbook helpers to it. */
    initAnalyzePanel() {
        const view = document.getElementById('analyze-view');
        if (!view) return;
        try {
            this.analyzePanel = createAnalyzePanel({ container: view, app: this });
        } catch (error) {
            console.error('Failed to create the Analyze panel:', error);
        }
    }

    /** Names of the sheets in the workbook. */
    getSheetNames() {
        return Array.from(this.sheets.keys()).map((index) => `Sheet${index + 1}`);
    }

    /** The active sheet as a 2D array (first row = headers). */
    getSheetTable() {
        const sheetData = this.sheets.get(this.currentSheetIndex);
        if (!sheetData) return null;
        return sheetData.map((row) => (row || []).map((cell) => (
            cell && typeof cell === 'object' ? cell.value ?? '' : cell ?? ''
        )));
    }

    /** Replace the active sheet with a 2D array of values. */
    setSheetTable(table) {
        if (!Array.isArray(table)) return;
        const rows = table.map((row) => (row || []).map((value) => ({
            value: value === null || value === undefined ? '' : String(value),
            formula: '',
            format: {},
        })));
        this.sheets.set(this.currentSheetIndex, rows);
        if (this.spreadsheet) this.spreadsheet.setData(rows);
    }

    /** Insert a formula into the currently selected cell. */
    insertFormula(formula) {
        if (this.spreadsheet) this.spreadsheet.setActiveCellFormula(formula);
        if (this.components.formulaBar) this.components.formulaBar.setFormula(formula);
    }

    /** Store an evaluated formula result while retaining the formula. */
    applyFormulaResult(formula, display) {
        if (!this.spreadsheet || display === null || display === undefined) return;
        const { start } = this.spreadsheet.selection;
        this.spreadsheet.setCell(start.row, start.col, String(display), formula);
        this.spreadsheet.renderGrid();
        this.spreadsheet.updateSelection();
    }

    /** Select a range (A1 notation) in the grid. */
    selectRange(range) {
        if (!this.spreadsheet || typeof range !== 'string') return;
        const match = /^([A-Z]+)(\d+):([A-Z]+)(\d+)$/i.exec(range.trim());
        if (!match) return;
        const toCol = (label) => {
            let index = 0;
            for (const char of label.toUpperCase()) index = index * 26 + (char.charCodeAt(0) - 64);
            return index - 1;
        };
        const startRow = parseInt(match[2], 10) - 1;
        const startCol = toCol(match[1]);
        const endRow = parseInt(match[4], 10) - 1;
        const endCol = toCol(match[3]);
        this.spreadsheet.selection = {
            start: { row: startRow, col: startCol },
            end: { row: endRow, col: endCol },
        };
        this.spreadsheet.updateSelection();
        this.spreadsheet.emit('cell-select', {
            address: this.spreadsheet.getCellAddress(startRow, startCol),
            row: startRow,
            col: startCol,
        });
    }

    /** Switch the shell back to the grid. */
    showGridTab() {
        this.showView('sheets');
    }

    /** Switch the shell to the dashboard. */
    showDashboardTab() {
        this.showView('dashboard');
    }

    /** Share toolbar (US0092) — owners see the Share button, guests do not. */
    initShareToolbar() {
        const container = document.getElementById('workbook-toolbar');
        if (!container) return;
        this.shareToolbar = new WorkbookToolbar({ container, isOwner: false });
        this.shareToolbar.init();
        this.refreshShareOwnerState();
    }

    // Owners see the Share button; guests and anonymous visitors do not.
    async refreshShareOwnerState() {
        if (!this.shareToolbar) return;
        try {
            const response = await fetch('/api/auth/me');
            const isOwner = Boolean(response && response.ok);
            this.shareToolbar.isOwner = isOwner;
            const button = document.getElementById('share-button');
            if (button) {
                if (isOwner) button.removeAttribute('hidden');
                else button.setAttribute('hidden', '');
            }
        } catch {
            // Not signed in — keep the Share button hidden.
        }
    }

    wireComponents() {
        // Toolbar events
        if (this.components.toolbar) {
            this.components.toolbar.on('new', () => this.newWorkbook());
            this.components.toolbar.on('open', () => this.openWorkbook());
            this.components.toolbar.on('save', () => this.saveWorkbook());
            this.components.toolbar.on('undo', () => this.undo());
            this.components.toolbar.on('redo', () => this.redo());
            // after a toolbar format, keys go back to the grid (Ctrl+B, arrows), as in other spreadsheets
            const backToGrid = () => { const s = this.spreadsheet; if (s?.selection) s.focusCell(s.selection.start); };
            this.components.toolbar.on('format', ({ key, value }) => { this.spreadsheet?.applyFormat(key, value); if (key !== 'fill') backToGrid(); });
            this.components.toolbar.on('toggle-format', (key) => { this.spreadsheet?.toggleFormat(key); backToGrid(); });
            this.components.toolbar.on('insert-chart', () => this.insertChartFromSelection());
        }

        // Formula Bar events
        if (this.components.formulaBar) {
            this.components.formulaBar.on('formula-enter', (formula) => this.onFormulaEnter(formula));
            this.components.formulaBar.on('formula-cancel', () => this.onFormulaCancel());
            this.components.formulaBar.on('formula-change', (formula) => this.onFormulaChange(formula));
        }

        // Sheet Tabs events
        if (this.components.sheetTabs) {
            this.components.sheetTabs.on('sheet-change', (index) => this.switchSheet(index));
            this.components.sheetTabs.on('add-sheet', () => this.addSheet());
            this.components.sheetTabs.on('delete-sheet', (index) => this.deleteSheet(index));
            this.components.sheetTabs.on('rename-sheet', ({ index, name }) => this.renameSheet(index, name));
        }

        // Status Bar events
        if (this.components.statusBar) {
            this.components.statusBar.onZoomChange((delta) => this.changeZoom(delta));
        }

        // Spreadsheet events
        if (this.spreadsheet) {
            this.spreadsheet.on('cell-select', (cell) => this.onCellSelect(cell));
            this.spreadsheet.on('cell-edit', (cell) => this.onCellEdit(cell));
            this.spreadsheet.on('cell-change', (cell) => this.onCellChange(cell));
            this.spreadsheet.on('selection-stats', (stats) => this.components.statusBar?.setStats(stats));
            this.spreadsheet.on('edit-input', (text) => this.components.formulaBar?.setFormula(text));
            this.spreadsheet.on('edit-cancel', () => this.components.statusBar?.setMode('Ready'));
            this.spreadsheet.on('notice', (text) => this.components.statusBar?.setSelectionInfo(text));
        }

        this.wireWorkspaceNavigation();

        // Legacy toolbar:action events (dispatched by the spreadsheet toolbar).
        document.addEventListener('toolbar:action', (e) => {
            this.handleToolbarAction(e.detail);
        });

        // Cell changes reported by the spreadsheet component.
        document.addEventListener('spreadsheet:change', (e) => {
            if (this.components.statusBar) {
                const detail = e.detail ?? {};
                this.components.statusBar.setSelectionInfo(
                    detail.cell ? `${detail.cell}  |  ${detail.value ?? ''}` : ''
                );
            }
        });
    }

    wireWorkspaceNavigation() {
        if (this.navigationWired) return;
        this.navigationWired = true;
        document.querySelectorAll('[data-view], #mobile-tabbar [data-tab]').forEach((control) => {
            control.addEventListener('click', (event) => {
                event.preventDefault();
                this.showView(control.dataset.view || control.dataset.tab);
            });
        });
    }

    showView(view) {
        if (!['sheets', 'dashboard', 'analyze'].includes(view)) return;
        this.activeView = view;
        const spreadsheet = document.getElementById('spreadsheet-container');
        const dashboard = document.getElementById('dashboard-container');
        const analyze = document.getElementById('analyze-view');
        // On a laptop Analyze is a side panel next to the grid (its ML functions insert into the selected cell);
        // on a phone it takes the whole screen.
        const beside = view === 'analyze' && (globalThis.matchMedia?.('(min-width: 1024px)').matches ?? false);
        spreadsheet.hidden = !(view === 'sheets' || beside);
        dashboard.hidden = view !== 'dashboard';
        if (analyze) analyze.hidden = view !== 'analyze';
        const content = spreadsheet.closest('.app-content');
        if (content) content.hidden = spreadsheet.hidden && dashboard.hidden;
        document.querySelectorAll('[data-view], #mobile-tabbar [data-tab]').forEach((control) => {
            const on = (control.dataset.view || control.dataset.tab) === view;
            control.classList.toggle('active', on);
            if (on) control.setAttribute('aria-current', 'page'); else control.removeAttribute('aria-current');
        });
        if (view === 'dashboard') {
            if (!this.dashboard) this.dashboard = mountDashboard(dashboard, this.spreadsheet);
            this.dashboard.resizeCanvas();
            this.dashboard.flushCharts?.();
        }
    }

    /** Handle the spreadsheet toolbar's new/save/load actions. */
    handleToolbarAction(action) {
        if (!action || !action.type) return;
        if (this.shareToolbar) {
            this.shareToolbar.workbookId = this.spreadsheet?.workbook?.id ?? this.shareToolbar.workbookId;
        }
        switch (action.type) {
            case 'new':
                this.newWorkbook();
                break;
            case 'save':
                this.saveWorkbook();
                break;
            case 'load':
                this.openWorkbook();
                break;
        }
    }

    setupKeyboardShortcuts() {
        document.addEventListener('keydown', (e) => {
            // Ctrl/Cmd + S = Save
            if ((e.ctrlKey || e.metaKey) && e.key === 's') {
                e.preventDefault();
                this.saveWorkbook();
            }
            // Ctrl/Cmd + N = New
            if ((e.ctrlKey || e.metaKey) && e.key === 'n') {
                e.preventDefault();
                this.newWorkbook();
            }
            // Ctrl/Cmd + O = Open
            if ((e.ctrlKey || e.metaKey) && e.key === 'o') {
                e.preventDefault();
                this.openWorkbook();
            }
            // Ctrl/Cmd + Z = Undo
            if ((e.ctrlKey || e.metaKey) && e.key === 'z' && !e.shiftKey) {
                e.preventDefault();
                this.undo();
            }
            // Ctrl/Cmd + Y or Ctrl/Cmd + Shift + Z = Redo
            if ((e.ctrlKey || e.metaKey) && (e.key === 'y' || (e.key === 'z' && e.shiftKey))) {
                e.preventDefault();
                this.redo();
            }
            // Escape = Cancel formula edit
            if (e.key === 'Escape') {
                this.onFormulaCancel();
            }
        });
    }

    loadInitialSheet() {
        // Create initial sheet data
        this.sheets.set(0, this.createEmptySheetData());
        this.switchSheet(0);
    }

    createEmptySheetData(rows = 1000, cols = 26) {
        const data = [];
        for (let r = 0; r < rows; r++) {
            const row = [];
            for (let c = 0; c < cols; c++) {
                row.push({ value: '', formula: '', format: {} });
            }
            data.push(row);
        }
        return data;
    }

    switchSheet(index) {
        if (!this.sheets.has(index)) return;

        this.currentSheetIndex = index;
        const sheetData = this.sheets.get(index);

        if (this.spreadsheet) {
            this.spreadsheet.setData(sheetData);
        }

        if (this.components.sheetTabs) {
            this.components.sheetTabs.setActiveSheet(index);
        }

        if (this.components.statusBar) {
            this.components.statusBar.setSelectionInfo(`Sheet ${index + 1}`);
        }
    }

    addSheet() {
        const newIndex = this.sheets.size;
        this.sheets.set(newIndex, this.createEmptySheetData());

        const sheetNames = Array.from(this.sheets.keys()).map((i) => `Sheet${i + 1}`);
        if (this.components.sheetTabs) {
            this.components.sheetTabs.setSheets(sheetNames);
            this.components.sheetTabs.setActiveSheet(newIndex);
        }

        this.switchSheet(newIndex);
    }

    deleteSheet(index) {
        if (this.sheets.size <= 1) return; // Don't delete last sheet

        this.sheets.delete(index);

        // Re-index sheets
        const newSheets = new Map();
        let newIndex = 0;
        for (const [oldIndex, data] of this.sheets) {
            newSheets.set(newIndex, data);
            newIndex++;
        }
        this.sheets = newSheets;

        const sheetNames = Array.from(this.sheets.keys()).map((i) => `Sheet${i + 1}`);
        if (this.components.sheetTabs) {
            this.components.sheetTabs.setSheets(sheetNames);
        }

        // Switch to valid sheet
        const targetIndex = Math.min(index, this.sheets.size - 1);
        this.switchSheet(targetIndex);
    }

    renameSheet(index, name) {
        // Sheet names are managed by SheetTabs component
        // This is just a placeholder for future persistence
        console.log(`Sheet ${index} renamed to ${name}`);
    }

    newWorkbook() {
        this.sheets.clear();
        this.sheets.set(0, this.createEmptySheetData());

        const sheetNames = ['Sheet1'];
        if (this.components.sheetTabs) {
            this.components.sheetTabs.setSheets(sheetNames);
            this.components.sheetTabs.setActiveSheet(0);
        }

        this.switchSheet(0);

        if (this.components.statusBar) {
            this.components.statusBar.setMode('Ready');
        }
    }

    openWorkbook() {
        // Trigger file input for loading
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.json,.csv';
        input.onchange = (e) => {
            const file = e.target.files[0];
            if (file) {
                this.loadWorkbookFile(file);
            }
        };
        input.click();
    }

    async loadWorkbookFile(file) {
        try {
            const text = await file.text();
            const data = JSON.parse(text);

            this.sheets.clear();
            if (data.sheets) {
                data.sheets.forEach((sheetData, index) => {
                    this.sheets.set(index, sheetData);
                });
            } else {
                this.sheets.set(0, data);
            }

            const sheetNames = Array.from(this.sheets.keys()).map((i) => `Sheet${i + 1}`);
            if (this.components.sheetTabs) {
                this.components.sheetTabs.setSheets(sheetNames);
                this.components.sheetTabs.setActiveSheet(0);
            }

            this.switchSheet(0);

            if (this.components.statusBar) {
                this.components.statusBar.setMode('Ready');
            }
        } catch (err) {
            console.error('Failed to load workbook:', err);
            alert('Failed to load workbook: ' + err.message);
        }
    }

    saveWorkbook() {
        const data = {
            sheets: Array.from(this.sheets.entries()).map(([, sheetData]) => sheetData),
            activeSheet: this.currentSheetIndex,
            dashboard: this.dashboard?.snapshot() ?? null
        };

        const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `gridsight-workbook-${Date.now()}.json`;
        a.click();
        URL.revokeObjectURL(url);

        if (this.components.statusBar) {
            this.components.statusBar.setMode('Saved');
            setTimeout(() => this.components.statusBar.setMode('Ready'), 2000);
        }
    }

    undo() {
        if (this.spreadsheet) {
            this.spreadsheet.undo();
        }
    }

    redo() {
        if (this.spreadsheet) {
            this.spreadsheet.redo();
        }
    }

    changeZoom(delta) {
        this.zoom = Math.max(0.5, Math.min(2.0, this.zoom + delta));

        if (this.spreadsheet) {
            this.spreadsheet.setZoom(this.zoom);
        }

        if (this.components.statusBar) {
            this.components.statusBar.setZoom(Math.round(this.zoom * 100));
        }
    }

    /** Toolbar "Insert chart": open the dashboard, which builds chart tiles from a range (US0243). */
    insertChartFromSelection() {
        const range = this.spreadsheet?.rangeAddress?.();
        this.showView('dashboard');
        document.dispatchEvent(new CustomEvent('gridsight:insert-chart', { detail: { range } }));
        this.components.statusBar?.setSelectionInfo(range ? `Chart from ${range}` : 'Chart');
    }

    onCellSelect(cell) {
        this.components.toolbar?.setNumberFormat?.(cell.format?.numFmt);
        if (this.components.formulaBar) {
            this.components.formulaBar.setAddress(cell.address);
            this.components.formulaBar.setFormula(cell.formula || cell.value || '');
        }

        if (this.components.statusBar) {
            this.components.statusBar.setSelectionInfo(`${cell.address}  |  ${cell.value || 'Empty'}`);
        }
    }

    onCellEdit(cell) {
        // Editing happens in the cell itself: the formula bar mirrors the text but must not take focus.
        if (this.components.formulaBar) {
            this.components.formulaBar.setFormula(cell.formula || (cell.value ?? ''));
        }

        if (this.components.statusBar) {
            this.components.statusBar.setMode('Edit');
        }
    }

    onCellChange(cell) {
        // Update the sheet data
        const sheetData = this.sheets.get(this.currentSheetIndex);
        if (sheetData && cell.row < sheetData.length && cell.col < sheetData[0].length) {
            sheetData[cell.row][cell.col] = {
                value: cell.value,
                formula: cell.formula,
                format: cell.format || {}
            };
        }

        if (this.components.statusBar) {
            this.components.statusBar.setMode('Ready');
        }
        // ML.* formulas run on the server: a formula typed into a cell is sent there like one inserted from Analyze.
        const settled = cell.value !== '' && cell.value != null && !String(cell.value).startsWith('#');
        if (/^=\s*ML\./i.test(cell.formula || '') && !settled) this.evaluateMlCell(cell.row, cell.col, cell.formula);
    }

    /** Send an ML.* formula and the sheet's values to the server and show its result in the cell. */
    async evaluateMlCell(row, col, formula) {
        const token = document.cookie.match(/(?:^|;\s*)gridsight_csrf=([^;]+)/)?.[1];
        this.components.statusBar?.setMode('Running ' + formula.match(/ML\.\w+/i)[0].toUpperCase() + '…');
        try {
            const response = await fetch('/api/ml/evaluate', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', ...(token ? { 'x-csrf-token': decodeURIComponent(token) } : {}) },
                body: JSON.stringify({ formula, table: this.getSheetTable() }),
            });
            const payload = await response.json();
            if (payload.status === 'ok' && this.spreadsheet) {
                this.spreadsheet.setCell(row, col, String(payload.display), formula);
                this.spreadsheet.renderGrid();
            }
            this.components.statusBar?.setMode(payload.status === 'ok' ? 'Ready' : `Error: ${payload.message}`);
        } catch (error) {
            this.components.statusBar?.setMode(`Error: ${error.message}`);
        }
    }

    onFormulaEnter(formula) {
        if (this.spreadsheet) {
            this.spreadsheet.setActiveCellFormula(formula);
        }

        if (this.components.statusBar) {
            this.components.statusBar.setMode('Ready');
        }
    }

    onFormulaCancel() {
        if (this.spreadsheet) {
            this.spreadsheet.cancelEdit();
        }

        if (this.components.formulaBar) {
            const cell = this.spreadsheet?.getActiveCell();
            if (cell) {
                this.components.formulaBar.setFormula(cell.formula || cell.value || '');
            }
        }

        if (this.components.statusBar) {
            this.components.statusBar.setMode('Ready');
        }
    }

    onFormulaChange(formula) {
        // Live preview of formula (optional)
        if (this.spreadsheet) {
            this.spreadsheet.previewFormula(formula);
        }
    }
}

// Initialize app when DOM is ready (modules may load after DOMContentLoaded).
function startGridSight() {
    if (!window.gridSightApp) window.gridSightApp = new GridSightApp();
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', startGridSight, { once: true });
else startGridSight();

// Export for testing
export { GridSightApp };