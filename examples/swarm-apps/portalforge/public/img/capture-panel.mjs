// US0291: Capture panel for Img tool - full-screen capture with delay timer.
// Renders a panel with delay spinner (0-10s) and capture button.
// Mode radios (screen/region/window) present but region/window disabled.
// NO REUSE: The capture-panel's showToast() renders into its own #capture-toast element
// rather than the workbook-toolbar's #toast-container on document.body, making a direct
// import incompatible. The pattern is adapted from workbook-toolbar.mjs (US0092).

export const CAPTURE_PANEL_ID = 'img-capture-panel';
export const CAPTURE_DELAY_ID = 'capture-delay';
export const CAPTURE_MODE_SCREEN_ID = 'capture-mode-screen';
export const CAPTURE_MODE_REGION_ID = 'capture-mode-region';
export const CAPTURE_MODE_WINDOW_ID = 'capture-mode-window';
export const CAPTURE_BUTTON_ID = 'capture-button';
export const CAPTURE_SPINNER_ID = 'capture-spinner';
export const CAPTURE_TOAST_ID = 'capture-toast';

const TOAST_DURATION_MS = 3000;

const PANEL_HTML = `
  <div id="${CAPTURE_PANEL_ID}" class="capture-panel" role="region" aria-label="Screen capture">
    <fieldset class="capture-modes">
      <legend>Capture mode</legend>
      <label class="mode-option">
        <input type="radio" name="capture-mode" id="${CAPTURE_MODE_SCREEN_ID}" value="screen" checked>
        <span class="mode-label">Full screen</span>
      </label>
      <label class="mode-option disabled" title="Coming soon">
        <input type="radio" name="capture-mode" id="${CAPTURE_MODE_REGION_ID}" value="region" disabled>
        <span class="mode-label">Region</span>
        <span class="mode-badge">Soon</span>
      </label>
      <label class="mode-option disabled" title="Coming soon">
        <input type="radio" name="capture-mode" id="${CAPTURE_MODE_WINDOW_ID}" value="window" disabled>
        <span class="mode-label">Window</span>
        <span class="mode-badge">Soon</span>
      </label>
    </fieldset>
    
    <div class="capture-delay-row">
      <label for="${CAPTURE_DELAY_ID}">Delay (seconds)</label>
      <div class="delay-control">
        <button type="button" class="delay-btn" data-action="decrement" aria-label="Decrease delay">−</button>
        <input type="number" id="${CAPTURE_DELAY_ID}" name="delay" min="0" max="10" value="0" step="1" aria-label="Capture delay in seconds">
        <button type="button" class="delay-btn" data-action="increment" aria-label="Increase delay">+</button>
      </div>
    </div>
    
    <button type="button" id="${CAPTURE_BUTTON_ID}" class="capture-btn primary" disabled>
      <span id="${CAPTURE_SPINNER_ID}" class="spinner" hidden></span>
      <span class="btn-text">Capture</span>
    </button>
    
    <div id="${CAPTURE_TOAST_ID}" class="capture-toast" role="status" aria-live="polite" hidden></div>
  </div>
`;

const STYLES = `
  .capture-panel {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 16px;
    background: var(--surface, #fff);
    border: 1px solid var(--border, #e5e7eb);
    border-radius: 8px;
    font-family: inherit;
  }
  
  .capture-modes {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  
  .capture-modes legend {
    font-weight: 600;
    font-size: 0.875rem;
    color: var(--text-secondary, #6b7280);
  }
  
  .mode-option {
    display: flex;
    align-items: center;
    gap: 8px;
    cursor: pointer;
    padding: 8px 12px;
    border: 1px solid var(--border, #e5e7eb);
    border-radius: 6px;
    transition: background 0.15s, border-color 0.15s;
  }
  
  .mode-option:not(.disabled):hover {
    background: var(--hover, #f3f4f6);
    border-color: var(--primary, #2563eb);
  }
  
  .mode-option.disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  
  .mode-option input[type="radio"] {
    accent-color: var(--primary, #2563eb);
  }
  
  .mode-label {
    flex: 1;
    font-size: 0.875rem;
  }
  
  .mode-badge {
    font-size: 0.625rem;
    font-weight: 600;
    padding: 2px 6px;
    background: var(--warning-bg, #fef3c7);
    color: var(--warning-text, #92400e);
    border-radius: 4px;
    text-transform: uppercase;
  }
  
  .capture-delay-row {
    display: flex;
    align-items: center;
    gap: 12px;
  }
  
  .capture-delay-row label {
    font-size: 0.875rem;
    font-weight: 500;
    min-width: 100px;
  }
  
  .delay-control {
    display: flex;
    align-items: center;
    gap: 8px;
    flex: 1;
    max-width: 200px;
  }
  
  .delay-btn {
    width: 32px;
    height: 32px;
    display: flex;
    align-items: center;
    justify-content: center;
    border: 1px solid var(--border, #e5e7eb);
    background: var(--surface, #fff);
    border-radius: 6px;
    font-size: 1.25rem;
    line-height: 1;
    cursor: pointer;
    transition: background 0.15s, border-color 0.15s;
  }
  
  .delay-btn:hover:not(:disabled) {
    background: var(--hover, #f3f4f6);
    border-color: var(--primary, #2563eb);
  }
  
  .delay-btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  
  .delay-control input[type="number"] {
    flex: 1;
    height: 32px;
    text-align: center;
    border: 1px solid var(--border, #e5e7eb);
    border-radius: 6px;
    font-size: 0.875rem;
    font-family: inherit;
    -moz-appearance: textfield;
  }
  
  .delay-control input[type="number"]::-webkit-outer-spin-button,
  .delay-control input[type="number"]::-webkit-inner-spin-button {
    -webkit-appearance: none;
    margin: 0;
  }
  
  .capture-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    padding: 10px 20px;
    border: none;
    border-radius: 6px;
    font-size: 0.875rem;
    font-weight: 600;
    font-family: inherit;
    cursor: pointer;
    transition: opacity 0.15s, transform 0.1s;
  }
  
  .capture-btn.primary {
    background: var(--primary, #2563eb);
    color: #fff;
  }
  
  .capture-btn.primary:hover:not(:disabled) {
    opacity: 0.9;
  }
  
  .capture-btn:active:not(:disabled) {
    transform: scale(0.98);
  }
  
  .capture-btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  
  .spinner {
    width: 16px;
    height: 16px;
    border: 2px solid rgba(255,255,255,0.3);
    border-top-color: #fff;
    border-radius: 50%;
    animation: spin 0.8s linear infinite;
  }
  
  @keyframes spin {
    to { transform: rotate(360deg); }
  }
  
  .capture-toast {
    padding: 10px 12px;
    border-radius: 6px;
    font-size: 0.8125rem;
    animation: slideIn 0.2s ease-out;
  }
  
  .capture-toast.success {
    background: var(--success-bg, #dcfce7);
    color: var(--success-text, #166534);
    border: 1px solid var(--success-border, #86efac);
  }
  
  .capture-toast.error {
    background: var(--error-bg, #fee2e2);
    color: var(--error-text, #991b1b);
    border: 1px solid var(--error-border, #fca5a5);
  }
  
  @keyframes slideIn {
    from { opacity: 0; transform: translateY(-8px); }
    to { opacity: 1; transform: translateY(0); }
  }
`;

let styleInjected = false;

function injectStyles() {
  if (styleInjected) return;
  const style = document.createElement('style');
  style.textContent = STYLES;
  document.head.appendChild(style);
  styleInjected = true;
}

// Vendored from gridsight/public/js/workbook-toolbar.mjs (US0092) showToast():
// creates a #toast-container on document.body when missing, appends a
// role="status" toast, and auto-dismisses it after TOAST_DURATION_MS.
// Adapted here to render into the panel's own #capture-toast element.
function showToast(container, message, type = 'success') {
  const toast = container.querySelector(`#${CAPTURE_TOAST_ID}`);
  toast.textContent = message;
  toast.className = `capture-toast ${type}`;
  toast.setAttribute('role', 'status');
  toast.hidden = false;
  if (showToast.timer) clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => {
    toast.hidden = true;
    showToast.timer = null;
  }, TOAST_DURATION_MS);
  return toast;
}

export class CapturePanel {
  constructor(options = {}) {
    this.container = options.container;
    this.onCapture = options.onCapture ?? (async () => {});
    this.delay = 0;
    this.capturing = false;
    this.element = null;
  }

  init() {
    injectStyles();
    if (!this.container) {
      throw new Error('CapturePanel requires a container element');
    }
    this.container.innerHTML = PANEL_HTML;
    this.element = this.container.querySelector(`#${CAPTURE_PANEL_ID}`);
    this.bindEvents();
    this.updateCaptureButton();
  }

  bindEvents() {
    const delayInput = this.element.querySelector(`#${CAPTURE_DELAY_ID}`);
    const decrementBtn = this.element.querySelector('[data-action="decrement"]');
    const incrementBtn = this.element.querySelector('[data-action="increment"]');
    const captureBtn = this.element.querySelector(`#${CAPTURE_BUTTON_ID}`);

    delayInput.addEventListener('change', () => {
      this.delay = Math.max(0, Math.min(10, Math.floor(Number(delayInput.value) || 0)));
      delayInput.value = this.delay;
      this.updateDelayButtons();
    });

    decrementBtn.addEventListener('click', () => {
      this.delay = Math.max(0, this.delay - 1);
      delayInput.value = this.delay;
      this.updateDelayButtons();
    });

    incrementBtn.addEventListener('click', () => {
      this.delay = Math.min(10, this.delay + 1);
      delayInput.value = this.delay;
      this.updateDelayButtons();
    });

    captureBtn.addEventListener('click', () => this.handleCapture());
  }

  updateDelayButtons() {
    const decrementBtn = this.element.querySelector('[data-action="decrement"]');
    const incrementBtn = this.element.querySelector('[data-action="increment"]');
    decrementBtn.disabled = this.delay <= 0;
    incrementBtn.disabled = this.delay >= 10;
  }

  updateCaptureButton() {
    const captureBtn = this.element.querySelector(`#${CAPTURE_BUTTON_ID}`);
    const spinner = this.element.querySelector(`#${CAPTURE_SPINNER_ID}`);
    const btnText = captureBtn.querySelector('.btn-text');
    
    if (this.capturing) {
      captureBtn.disabled = true;
      spinner.hidden = false;
      btnText.textContent = 'Capturing...';
    } else {
      captureBtn.disabled = false;
      spinner.hidden = true;
      btnText.textContent = 'Capture';
    }
  }

  async handleCapture() {
    if (this.capturing) return;
    
    this.capturing = true;
    this.updateCaptureButton();
    
    try {
      const mediaId = await this.onCapture(this.delay);
      showToast(this.element, 'Capture saved! Opening editor...', 'success');
      
      // Navigate to editor with the mediaId
      setTimeout(() => {
        window.location.href = `/img/editor.html?mediaId=${encodeURIComponent(mediaId)}`;
      }, 500);
    } catch (err) {
      showToast(this.element, err.message || 'Capture failed', 'error');
      this.capturing = false;
      this.updateCaptureButton();
    }
  }

  destroy() {
    if (this.element) {
      this.element.innerHTML = '';
      this.element = null;
    }
  }
}

export function createCapturePanel(container, onCapture) {
  const panel = new CapturePanel({ container, onCapture });
  panel.init();
  return panel;
}

export default { CapturePanel, createCapturePanel };