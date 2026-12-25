// QuillDeck PWA install prompt + offline indicator (US0442).
//
// Vendored and adapted from GridSight's offline-indicator (gridsight/public/js/offline-indicator.mjs, US0086):
// the event-listener logic (offline/online/beforeinstallprompt), deferred prompt
// handling, hidden-attribute toggling and destroy() cleanup are kept; the strings,
// element ids and class names are QuillDeck's.

export const OFFLINE_MESSAGE = 'You are offline — QuillDeck is working locally.';
export const INSTALL_PROMPT_DELAY_MS = 3000;
export const OFFLINE_BANNER_ID = 'quilldeck-offline-banner';
export const INSTALL_BUTTON_ID = 'quilldeck-install-button';

/**
 * Offline status banner + PWA install prompt for QuillDeck.
 */
export class PwaInstallPrompt {
  /**
   * @param {object} [options]
   * @param {Document} [options.document]
   * @param {Window} [options.window]
   * @param {number} [options.installDelay]
   * @param {string} [options.message]
   */
  constructor(options = {}) {
    this.document = options.document ?? globalThis.document;
    this.window = options.window ?? globalThis.window;
    this.installDelay = options.installDelay ?? INSTALL_PROMPT_DELAY_MS;
    this.message = options.message ?? OFFLINE_MESSAGE;
    this.deferredPrompt = null;
    this.installTimer = null;
    this.banner = null;
    this.installButton = null;
  }

  init() {
    if (!this.document) return this;
    this.render();
    this.setupEventListeners();
    this.updateOnlineState();
    return this;
  }

  render() {
    const doc = this.document;
    if (!doc) return;

    const existingBanner = doc.getElementById(OFFLINE_BANNER_ID);
    if (existingBanner) existingBanner.remove();
    const existingButton = doc.getElementById(INSTALL_BUTTON_ID);
    if (existingButton) existingButton.remove();

    const banner = doc.createElement('div');
    banner.id = OFFLINE_BANNER_ID;
    banner.className = 'quilldeck-offline-banner';
    banner.setAttribute('role', 'status');
    banner.setAttribute('aria-live', 'polite');
    banner.textContent = this.message;
    banner.setAttribute('hidden', '');

    const installButton = doc.createElement('button');
    installButton.id = INSTALL_BUTTON_ID;
    installButton.className = 'quilldeck-install-button';
    installButton.type = 'button';
    installButton.textContent = 'Install QuillDeck';
    installButton.setAttribute('hidden', '');

    const host = doc.body ?? doc.documentElement;
    if (host) {
      host.appendChild(banner);
      host.appendChild(installButton);
    }

    this.banner = banner;
    this.installButton = installButton;
  }

  setupEventListeners() {
    const win = this.window;
    if (win && typeof win.addEventListener === 'function') {
      win.addEventListener('offline', () => this.showBanner());
      win.addEventListener('online', () => this.hideBanner());
      win.addEventListener('beforeinstallprompt', (event) => this.onBeforeInstallPrompt(event));
    }

    if (this.installButton) {
      this.installButton.addEventListener('click', () => {
        this.promptInstall();
      });
    }
  }

  showBanner() {
    if (this.banner) this.banner.removeAttribute('hidden');
    return this.banner;
  }

  hideBanner() {
    if (this.banner) this.banner.setAttribute('hidden', '');
    return this.banner;
  }

  isBannerVisible() {
    if (!this.banner) return false;
    return !this.banner.hasAttribute('hidden');
  }

  isInstallButtonVisible() {
    if (!this.installButton) return false;
    return !this.installButton.hasAttribute('hidden');
  }

  showInstallButton() {
    if (this.installButton) this.installButton.removeAttribute('hidden');
    return this.installButton;
  }

  hideInstallButton() {
    if (this.installButton) this.installButton.setAttribute('hidden', '');
    return this.installButton;
  }

  updateOnlineState() {
    const nav = this.window?.navigator ?? globalThis.navigator;
    if (nav && nav.onLine === false) {
      this.showBanner();
    } else {
      this.hideBanner();
    }
    return this.isBannerVisible();
  }

  /**
   * Store the deferred install prompt and show the install button after the
   * configured delay.
   * @param {Event} event - the `beforeinstallprompt` event
   */
  onBeforeInstallPrompt(event) {
    if (event && typeof event.preventDefault === 'function') event.preventDefault();
    this.deferredPrompt = event ?? null;

    if (this.installTimer) {
      clearTimeout(this.installTimer);
      this.installTimer = null;
    }

    const delay = Number(this.installDelay);
    if (!Number.isFinite(delay) || delay <= 0) {
      this.showInstallButton();
      return this.installButton;
    }

    this.installTimer = setTimeout(() => {
      this.installTimer = null;
      this.showInstallButton();
    }, delay);

    return this.installButton;
  }

  /**
   * Trigger the native install prompt and hide the install button.
   * @returns {Promise<boolean>} true when the native prompt was shown
   */
  async promptInstall() {
    const deferred = this.deferredPrompt;
    if (!deferred || typeof deferred.prompt !== 'function') {
      this.hideInstallButton();
      return false;
    }

    try {
      await deferred.prompt();
    } catch {
      // The browser refused the prompt — hide the button anyway.
    }

    this.deferredPrompt = null;
    this.hideInstallButton();
    return true;
  }

  destroy() {
    if (this.installTimer) {
      clearTimeout(this.installTimer);
      this.installTimer = null;
    }
    this.banner?.remove();
    this.installButton?.remove();
    this.banner = null;
    this.installButton = null;
    this.deferredPrompt = null;
  }
}

/**
 * Convenience helper: create and initialise a PwaInstallPrompt.
 * @param {object} [options]
 * @returns {PwaInstallPrompt}
 */
export function initPwaInstallPrompt(options = {}) {
  return new PwaInstallPrompt(options).init();
}
