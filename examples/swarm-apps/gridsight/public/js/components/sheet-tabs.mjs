// GridSight - Sheet Tabs Component
// Handles sheet navigation and management

export class SheetTabs {
    constructor(container) {
        this.container = container;
        this.sheets = ['Sheet1'];
        this.activeIndex = 0;
        this.listeners = new Map();
        this.render();
        this.attachListeners();
    }

    render() {
        this.container.innerHTML = `
            <div class="sheet-tabs">
                <div class="sheet-tabs-scroll">
                    <div class="sheet-tabs-list" id="sheet-tabs-list"></div>
                </div>
                <button class="sheet-tab-add" id="add-sheet" title="Add Sheet (Shift+F11)">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>
                </button>
            </div>
        `;
        this.listEl = this.container.querySelector('#sheet-tabs-list');
        this.addBtn = this.container.querySelector('#add-sheet');
        this.renderTabs();
    }

    renderTabs() {
        this.listEl.innerHTML = this.sheets.map((name, index) => `
            <button class="sheet-tab ${index === this.activeIndex ? 'active' : ''}" data-index="${index}">
                <span class="sheet-tab-name">${name}</span>
                <button class="sheet-tab-close" data-index="${index}" title="Delete Sheet">×</button>
            </button>
        `).join('');
    }

    attachListeners() {
        this.listEl.addEventListener('click', (e) => {
            const tab = e.target.closest('.sheet-tab');
            const closeBtn = e.target.closest('.sheet-tab-close');
            
            if (closeBtn) {
                e.stopPropagation();
                const index = parseInt(closeBtn.dataset.index);
                this.emit('delete-sheet', index);
            } else if (tab) {
                const index = parseInt(tab.dataset.index);
                this.setActiveSheet(index);
            }
        });

        this.addBtn.addEventListener('click', () => {
            this.emit('add-sheet');
        });

        // Double-click to rename
        this.listEl.addEventListener('dblclick', (e) => {
            const nameEl = e.target.closest('.sheet-tab-name');
            if (nameEl) {
                const tab = nameEl.closest('.sheet-tab');
                const index = parseInt(tab.dataset.index);
                this.startRename(index, nameEl);
            }
        });
    }

    startRename(index, nameEl) {
        const currentName = this.sheets[index];
        const input = document.createElement('input');
        input.type = 'text';
        input.value = currentName;
        input.className = 'sheet-tab-rename-input';
        nameEl.replaceWith(input);
        input.focus();
        input.select();

        const finish = () => {
            const newName = input.value.trim() || currentName;
            this.sheets[index] = newName;
            this.renderTabs();
            this.emit('rename-sheet', { index, name: newName });
        };

        input.addEventListener('blur', finish);
        input.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') finish();
            else if (e.key === 'Escape') this.renderTabs();
        });
    }

    setSheets(sheets) {
        this.sheets = sheets;
        if (this.activeIndex >= sheets.length) {
            this.activeIndex = sheets.length - 1;
        }
        this.renderTabs();
    }

    setActiveSheet(index) {
        if (index >= 0 && index < this.sheets.length && index !== this.activeIndex) {
            this.activeIndex = index;
            this.renderTabs();
            this.emit('sheet-change', index);
        }
    }

    on(event, callback) {
        if (!this.listeners.has(event)) {
            this.listeners.set(event, []);
        }
        this.listeners.get(event).push(callback);
    }

    emit(event, data) {
        if (this.listeners.has(event)) {
            this.listeners.get(event).forEach(cb => cb(data));
        }
    }
}