/**
 * Status Bar Component
 * Shows row/column counts, selection info, and status messages
 */

export function createStatusBar(container, options = {}) {
  const {
    initialRows = 0,
    initialCols = 0,
    initialSelection = null
  } = options;

  let rows = initialRows;
  let cols = initialCols;
  let selection = initialSelection;

  // Create status bar HTML
  container.innerHTML = `
    <div class="statusbar" role="status" aria-live="polite">
      <div class="statusbar-section">
        <span class="statusbar-item" id="status-dimensions">Rows: ${rows}, Cols: ${cols}</span>
      </div>
      <div class="statusbar-section">
        <span class="statusbar-item" id="status-selection">${selection ? `Selection: ${selection}` : 'No selection'}</span>
      </div>
      <div class="statusbar-section statusbar-message" id="status-message"></div>
    </div>
  `;

  const dimensionsEl = container.querySelector('#status-dimensions');
  const selectionEl = container.querySelector('#status-selection');
  const messageEl = container.querySelector('#status-message');

  // Return API
  return {
    setDimensions: (r, c) => {
      rows = r;
      cols = c;
      if (dimensionsEl) dimensionsEl.textContent = `Rows: ${rows}, Cols: ${cols}`;
    },
    setSelection: (sel) => {
      selection = sel;
      if (selectionEl) selectionEl.textContent = sel ? `Selection: ${sel}` : 'No selection';
    },
    showMessage: (msg, timeout = 3000) => {
      if (messageEl) {
        messageEl.textContent = msg;
        if (timeout > 0) {
          setTimeout(() => { messageEl.textContent = ''; }, timeout);
        }
      }
    },
    destroy: () => {
      container.innerHTML = '';
    }
  };
}