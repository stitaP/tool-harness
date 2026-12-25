// GridSight workbook toolbar — share link UI (US0092).
//
// Plain DOM, no framework. The toolbar renders a "Share" button for workbook
// owners. Clicking it creates a read-only share link through
// POST /api/workbooks/:id/share, shows the link in a modal and offers
// copy-to-clipboard (with a document.execCommand fallback) and revoke
// (DELETE /api/workbooks/:id/share/:shareId).

/** Default toast lifetime in milliseconds. */
export const TOAST_DURATION_MS = 3000; // TODO_OWNER: toast duration (ms) not specified by the owner.

/** Share button icon. TODO_OWNER: owner did not supply an icon SVG. */
export const SHARE_ICON_SVG = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false"><path fill="currentColor" d="M18 16.08c-.76 0-1.44.3-1.96.77L8.91 12.7c.05-.23.09-.46.09-.7s-.04-.47-.09-.7l7.05-4.11A2.99 2.99 0 1 0 15 5c0 .24.04.47.09.7L8.04 9.81A3 3 0 1 0 8.04 14.19l7.12 4.16c-.05.21-.08.43-.08.65a2.92 2.92 0 1 0 2.92-2.92z"/></svg>';

/**
 * Copy text to the clipboard.
 * Uses navigator.clipboard.writeText() when available and falls back to
 * document.execCommand('copy') (non-secure contexts / older browsers).
 *
 * @param {string} text
 * @param {object} [options]
 * @param {Document} [options.document] - document used for the fallback
 * @param {Navigator} [options.navigator] - navigator used for the Clipboard API
 * @returns {Promise<boolean>} true when the text was copied
 */
export async function copyToClipboard(text, options = {}) {
  const doc = options.document ?? globalThis.document;
  const nav = options.navigator ?? globalThis.navigator;
  const value = String(text ?? '');

  if (nav?.clipboard?.writeText) {
    try {
      await nav.clipboard.writeText(value);
      return true;
    } catch {
      // Fall through to the execCommand fallback (e.g. non-secure context).
    }
  }

  if (!doc || typeof doc.execCommand !== 'function') return false;

  try {
    const area = doc.createElement('textarea');
    area.value = value;
    area.setAttribute('readonly', 'readonly');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    doc.body.appendChild(area);
    area.select();
    const ok = doc.execCommand('copy');
    doc.body.removeChild(area);
    return Boolean(ok);
  } catch {
    return false;
  }
}

/**
 * Build the public URL of a share link.
 * @param {string} token
 * @param {string} [baseUrl] - origin to use; defaults to location.origin
 * @returns {string}
 */
export function buildShareUrl(token, baseUrl) {
  const origin = baseUrl ?? globalThis.location?.origin ?? '';
  return `${origin}/share/${token}`;
}

/**
 * Workbook toolbar with the share-link UI.
 */
export class WorkbookToolbar {
  /**
   * @param {object} [options]
   * @param {Element} [options.container] - element that receives the toolbar
   * @param {string} [options.workbookId] - id used in the share API routes
   * @param {boolean} [options.isOwner] - owners see the Share button
   * @param {Function} [options.fetch] - fetch implementation
   * @param {Document} [options.document]
   * @param {Navigator} [options.navigator]
   * @param {number} [options.toastDuration] - toast auto-dismiss delay (ms)
   */
  constructor(options = {}) {
    this.document = options.document ?? globalThis.document;
    this.navigator = options.navigator ?? globalThis.navigator;
    this.container = options.container ?? this.document?.getElementById('workbook-toolbar') ?? null;
    this.workbookId = options.workbookId ?? null;
    this.isOwner = options.isOwner ?? false;
    this.fetch = options.fetch ?? globalThis.fetch?.bind(globalThis);
    this.toastDuration = options.toastDuration ?? TOAST_DURATION_MS;
    this.share = null;
    this.toastTimer = null;
  }

  /** Render the toolbar markup and wire up the listeners. */
  init() {
    if (!this.container) return this;
    this.render();
    this.setupEventListeners();
    return this;
  }

  /** Render the toolbar HTML into the container. */
  render() {
    this.container.innerHTML = `
      <div class="workbook-toolbar" role="toolbar" aria-label="Workbook toolbar">
        <div class="workbook-toolbar-group">
          <button
            id="share-button"
            class="workbook-toolbar-button workbook-toolbar-share"
            type="button"
            data-action="share"
            title="Share workbook"
            aria-haspopup="dialog"
            ${this.isOwner ? '' : 'hidden'}
          >${SHARE_ICON_SVG}<span class="workbook-toolbar-button-label">Share</span></button>
        </div>
      </div>
      <div id="share-modal" class="share-modal" role="dialog" aria-modal="true" aria-labelledby="share-modal-title" hidden>
        <div class="share-modal-content">
          <h2 id="share-modal-title">Share workbook</h2>
          <p class="share-modal-hint">Anyone with this link can view this workbook read-only.</p>
          <div class="share-modal-row">
            <input id="share-link-input" class="share-link-input" type="text" readonly aria-label="Share link" />
            <button id="share-copy-button" class="share-copy-button" type="button">Copy</button>
          </div>
          <div class="share-modal-actions">
            <button id="share-revoke-button" class="share-revoke-button" type="button">Revoke link</button>
            <button id="share-close-button" class="share-close-button" type="button">Close</button>
          </div>
        </div>
      </div>
      <div id="toast-container" class="toast-container" aria-live="polite"></div>
    `;
  }

  /** Attach click handlers for share / copy / revoke / close. */
  setupEventListeners() {
    const doc = this.document;
    const shareButton = doc.getElementById('share-button');
    if (shareButton) {
      shareButton.addEventListener('click', () => {
        this.openShareModal();
      });
    }

    const copyButton = doc.getElementById('share-copy-button');
    if (copyButton) {
      copyButton.addEventListener('click', () => {
        this.copyShareLink();
      });
    }

    const revokeButton = doc.getElementById('share-revoke-button');
    if (revokeButton) {
      revokeButton.addEventListener('click', () => {
        this.revokeShareLink();
      });
    }

    const closeButton = doc.getElementById('share-close-button');
    if (closeButton) {
      closeButton.addEventListener('click', () => {
        this.closeShareModal();
      });
    }
  }

  /** True when the Share button is visible (owner only). */
  isShareButtonVisible() {
    const button = this.document.getElementById('share-button');
    if (!button) return false;
    return !button.hasAttribute('hidden');
  }

  /** Open the modal and create a share link. */
  async openShareModal() {
    const modal = this.document.getElementById('share-modal');
    if (modal) modal.removeAttribute('hidden');
    await this.createShareLink();
    return this.share;
  }

  /** Hide the modal. */
  closeShareModal() {
    const modal = this.document.getElementById('share-modal');
    if (modal) modal.setAttribute('hidden', '');
  }

  /** POST /api/workbooks/:id/share — create the share link. */
  async createShareLink() {
    if (!this.workbookId) {
      this.showToast('No workbook selected', 'error');
      return null;
    }
    if (typeof this.fetch !== 'function') {
      this.showToast('Sharing is unavailable', 'error');
      return null;
    }

    let response;
    try {
      response = await this.fetch(`/api/workbooks/${encodeURIComponent(this.workbookId)}/share`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
      });
    } catch (err) {
      this.showToast('Could not create share link', 'error');
      return null;
    }

    if (!response || response.ok === false) {
      this.showToast('Could not create share link', 'error');
      return null;
    }

    let data = {};
    try {
      data = (await response.json()) ?? {};
    } catch {
      data = {};
    }

    const token = data.token ?? data.shareToken ?? '';
    const url = data.url ?? buildShareUrl(token, data.origin);
    this.share = { id: data.id ?? data.shareId ?? null, token, url };

    const input = this.document.getElementById('share-link-input');
    if (input) {
      input.value = url;
      input.removeAttribute('disabled');
    }
    const revokeButton = this.document.getElementById('share-revoke-button');
    if (revokeButton) revokeButton.removeAttribute('disabled');

    this.showToast('Share link created', 'success');
    return this.share;
  }

  /** Copy the share URL to the clipboard. */
  async copyShareLink() {
    const input = this.document.getElementById('share-link-input');
    const url = input?.value ?? this.share?.url ?? '';
    if (!url) {
      this.showToast('No share link to copy', 'error');
      return false;
    }
    const copied = await copyToClipboard(url, {
      document: this.document,
      navigator: this.navigator,
    });
    this.showToast(copied ? 'Link copied to clipboard' : 'Could not copy link', copied ? 'success' : 'error');
    return copied;
  }

  /** DELETE /api/workbooks/:id/share/:shareId — revoke the share link. */
  async revokeShareLink() {
    if (!this.share?.id) {
      this.showToast('No share link to revoke', 'error');
      return false;
    }
    if (typeof this.fetch !== 'function') {
      this.showToast('Revoking is unavailable', 'error');
      return false;
    }

    let response;
    try {
      response = await this.fetch(
        `/api/workbooks/${encodeURIComponent(this.workbookId)}/share/${encodeURIComponent(this.share.id)}`,
        { method: 'DELETE' },
      );
    } catch {
      this.showToast('Could not revoke share link', 'error');
      return false;
    }

    if (!response || response.ok === false) {
      this.showToast('Could not revoke share link', 'error');
      return false;
    }

    const input = this.document.getElementById('share-link-input');
    if (input) {
      input.setAttribute('disabled', 'disabled');
      input.value = '';
    }
    const revokeButton = this.document.getElementById('share-revoke-button');
    if (revokeButton) revokeButton.setAttribute('disabled', 'disabled');
    this.share = null;

    this.showToast('Share link revoked', 'success');
    return true;
  }

  /**
   * Show a toast notification; it auto-dismisses after toastDuration ms.
   * @param {string} message
   * @param {'success'|'error'} [type]
   */
  showToast(message, type = 'success') {
    const doc = this.document;
    let container = doc.getElementById('toast-container');
    if (!container) {
      container = doc.createElement('div');
      container.id = 'toast-container';
      container.className = 'toast-container';
      doc.body.appendChild(container);
    }

    const toast = doc.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.setAttribute('role', 'status');
    toast.textContent = message;
    container.appendChild(toast);

    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => {
      if (toast.parentNode) toast.parentNode.removeChild(toast);
      this.toastTimer = null;
    }, this.toastDuration);

    return toast;
  }
}

export default WorkbookToolbar;
