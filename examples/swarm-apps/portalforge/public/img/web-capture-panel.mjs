// US0292: Web capture panel for the Img editor toolbar.
// Captures a web page at a given URL and viewport preset via
// POST /api/img/web-capture and opens the editor with the returned mediaId.
//
// Reuses the element id / class conventions of public/img/capture-panel.mjs
// (US0291): the toast and spinner ids are derived from CAPTURE_TOAST_ID and
// CAPTURE_SPINNER_ID so both panels can live in the same toolbar without
// duplicate element ids.

import { CAPTURE_SPINNER_ID, CAPTURE_TOAST_ID } from './capture-panel.mjs';

export const WEB_CAPTURE_PANEL_ID = 'img-web-capture-panel';
export const WEB_CAPTURE_URL_ID = 'web-capture-url';
export const WEB_CAPTURE_VIEWPORT_ID = 'web-capture-viewport';
export const WEB_CAPTURE_BUTTON_ID = 'web-capture-button';
export const WEB_CAPTURE_SPINNER_ID = `${CAPTURE_SPINNER_ID}-web`;
export const WEB_CAPTURE_TOAST_ID = `${CAPTURE_TOAST_ID}-web`;
export const WEB_CAPTURE_ENDPOINT = '/api/img/web-capture';
export const WEB_CAPTURE_EDITOR_URL = '/img/editor.html?mediaId=';

/** Viewport presets offered by the dropdown (owner input from the card). */
export const WEB_CAPTURE_VIEWPORTS = Object.freeze([
  { value: 'desktop', label: 'Desktop (1280x720)' },
  { value: 'tablet', label: 'Tablet (768x1024)' },
  { value: 'mobile', label: 'Mobile (375x667)' },
]);

const PANEL_HTML = `
  <div id="${WEB_CAPTURE_PANEL_ID}" class="capture-panel web-capture-panel" role="region" aria-label="Web capture">
    <div class="capture-delay-row">
      <label for="${WEB_CAPTURE_URL_ID}">Page URL</label>
      <input type="url" id="${WEB_CAPTURE_URL_ID}" name="web-capture-url" placeholder="https://example.com" aria-label="Page URL">
    </div>
    <div class="capture-delay-row">
      <label for="${WEB_CAPTURE_VIEWPORT_ID}">Viewport</label>
      <select id="${WEB_CAPTURE_VIEWPORT_ID}" name="web-capture-viewport" aria-label="Viewport preset">
        ${WEB_CAPTURE_VIEWPORTS.map((v) => `<option value="${v.value}">${v.label}</option>`).join('\n        ')}
      </select>
    </div>
    <button type="button" id="${WEB_CAPTURE_BUTTON_ID}" class="capture-btn primary">
      <span id="${WEB_CAPTURE_SPINNER_ID}" class="spinner" hidden></span>
      <span class="btn-text">Capture web page</span>
    </button>
    <div id="${WEB_CAPTURE_TOAST_ID}" class="capture-toast" role="status" aria-live="polite" hidden></div>
  </div>
`;

const STYLES = `
  .web-capture-panel input[type="url"],
  .web-capture-panel select {
    flex: 1;
    height: 32px;
    padding: 0 8px;
    border: 1px solid var(--border, #e5e7eb);
    border-radius: 6px;
    font-size: 0.875rem;
    font-family: inherit;
    background: var(--surface, #fff);
    color: inherit;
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

function showToast(container, message, type = 'success') {
  const toast = container.querySelector(`#${WEB_CAPTURE_TOAST_ID}`);
  toast.textContent = message;
  toast.className = `capture-toast ${type}`;
  toast.setAttribute('role', 'status');
  toast.hidden = false;
  if (showToast.timer) clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => {
    toast.hidden = true;
    showToast.timer = null;
  }, 3000);
  return toast;
}

export class WebCapturePanel {
  /**
   * @param {{container:HTMLElement, onCapture?:Function, endpoint?:string,
   *          navigate?:Function}} [options]
   */
  constructor(options = {}) {
    this.container = options.container;
    this.onCapture = options.onCapture ?? defaultCapture;
    this.endpoint = options.endpoint ?? WEB_CAPTURE_ENDPOINT;
    this.navigate = options.navigate ?? ((url) => { window.location.href = url; });
    this.capturing = false;
    this.element = null;
  }

  init() {
    injectStyles();
    if (!this.container) {
      throw new Error('WebCapturePanel requires a container element');
    }
    this.container.innerHTML = PANEL_HTML;
    this.element = this.container.querySelector(`#${WEB_CAPTURE_PANEL_ID}`);
    this.bindEvents();
    return this;
  }

  bindEvents() {
    const button = this.element.querySelector(`#${WEB_CAPTURE_BUTTON_ID}`);
    button.addEventListener('click', () => this.handleCapture());
  }

  /** Current URL and viewport preset values. */
  getValues() {
    const url = this.element.querySelector(`#${WEB_CAPTURE_URL_ID}`).value.trim();
    const viewport = this.element.querySelector(`#${WEB_CAPTURE_VIEWPORT_ID}`).value;
    return { url, viewport };
  }

  updateButton() {
    const button = this.element.querySelector(`#${WEB_CAPTURE_BUTTON_ID}`);
    const spinner = this.element.querySelector(`#${WEB_CAPTURE_SPINNER_ID}`);
    const text = button.querySelector('.btn-text');
    if (this.capturing) {
      button.disabled = true;
      spinner.hidden = false;
      text.textContent = 'Capturing...';
    } else {
      button.disabled = false;
      spinner.hidden = true;
      text.textContent = 'Capture web page';
    }
  }

  async handleCapture() {
    if (this.capturing) return;
    const { url, viewport } = this.getValues();
    if (!url) {
      showToast(this.element, 'Enter a page URL first', 'error');
      return;
    }
    this.capturing = true;
    this.updateButton();
    try {
      const mediaId = await this.onCapture({ url, viewport }, { endpoint: this.endpoint });
      showToast(this.element, 'Web capture saved! Opening editor...', 'success');
      this.navigate(`${WEB_CAPTURE_EDITOR_URL}${encodeURIComponent(mediaId)}`);
    } catch (error) {
      showToast(this.element, error?.message || 'Web capture failed', 'error');
      this.capturing = false;
      this.updateButton();
    }
  }

  destroy() {
    if (this.element) {
      this.element.innerHTML = '';
      this.element = null;
    }
  }
}

/**
 * Default capture call: POST /api/img/web-capture.
 * @param {{url:string, viewport:string}} values
 * @param {{endpoint?:string, fetch?:Function}} [options]
 * @returns {Promise<string>} the mediaId
 */
export async function defaultCapture(values, options = {}) {
  const endpoint = options.endpoint ?? WEB_CAPTURE_ENDPOINT;
  const doFetch = options.fetch ?? ((...args) => fetch(...args));
  const response = await doFetch(endpoint, {
    method: 'POST',
    credentials: 'include',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(values),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({ error: 'Web capture failed' }));
    throw new Error(error.error || `HTTP ${response.status}`);
  }
  const data = await response.json();
  return data.mediaId;
}

/**
 * Create and mount the web capture panel.
 * @param {HTMLElement} container
 * @param {object} [options] passed to the WebCapturePanel constructor
 * @returns {WebCapturePanel}
 */
export function createWebCapturePanel(container, options = {}) {
  const panel = new WebCapturePanel({ container, ...options });
  panel.init();
  return panel;
}

/** Auto-mount when the editor page provides a container. */
export function initWebCapturePanel() {
  const container = document.getElementById('web-capture-panel-container');
  if (!container) return null;
  return createWebCapturePanel(container);
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initWebCapturePanel);
  } else {
    initWebCapturePanel();
  }
}

export default { WebCapturePanel, createWebCapturePanel, defaultCapture };
