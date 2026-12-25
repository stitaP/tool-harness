// GridSight PWA offline indicator and install prompt (US0086).
//
// Plain DOM, no framework. The indicator renders a fixed banner that is shown
// while the browser reports that the network is offline, and an "Install"
// button that appears once the browser fires `beforeinstallprompt` (Chrome /
// Edge). Clicking the button calls the native `prompt()` and hides itself.
//
// TODO_OWNER: the owner did not supply the offline indicator text.
export const OFFLINE_MESSAGE = 'You are offline — GridSight is working locally.';

// TODO_OWNER: the owner did not supply the install prompt delay (ms).
export const INSTALL_PROMPT_DELAY_MS = 3000;

/** Element id of the offline banner. */
export const OFFLINE_BANNER_ID = 'offline-banner';

/** Element id of the install button. */
export const INSTALL_BUTTON_ID = 'install-button';

/**
 * Offline status banner + PWA install prompt.
 */
export class OfflineIndicator {
  /**
   * @param {object} [options]
   * @param {Document} [options.document] - document used to render the UI
   * @param {Window} [options.window] - window the events are listened on
   * @param {number} [options.installDelay] - delay (ms) before the install button appears
   * @param {string} [options.message] - offline banner text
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

  /** Render the banner and install button, then attach the listeners. */
  init() {
    if (!this.document) return this;
    this.render();
    this.setupEventListeners();
    this.updateOnlineState();
    return this;
  }

  /** Create the banner and install button elements. */
  render() {
    const doc = this.document;
    if (!doc) return;

    const existingBanner = doc.getElementById(OFFLINE_BANNER_ID);
    if (existingBanner) existingBanner.remove();
    const existingButton = doc.getElementById(INSTALL_BUTTON_ID);
    if (existingButton) existingButton.remove();

    const banner = doc.createElement('div');
    banner.id = OFFLINE_BANNER_ID;
    banner.className = 'offline-banner';
    banner.setAttribute('role', 'status');
    banner.setAttribute('aria-live', 'polite');
    banner.textContent = this.message;
    banner.setAttribute('hidden', '');

    const installButton = doc.createElement('button');
    installButton.id = INSTALL_BUTTON_ID;
    installButton.className = 'offline-install-button';
    installButton.type = 'button';
    installButton.textContent = 'Install';
    installButton.setAttribute('hidden', '');

    const host = doc.body ?? doc.documentElement;
    if (host) {
      host.appendChild(banner);
      host.appendChild(installButton);
    }

    this.banner = banner;
    this.installButton = installButton;
  }

  /** Attach online/offline/beforeinstallprompt listeners and the click handler. */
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

  /** Show the offline banner. */
  showBanner() {
    if (this.banner) this.banner.removeAttribute('hidden');
    return this.banner;
  }

  /** Hide the offline banner. */
  hideBanner() {
    if (this.banner) this.banner.setAttribute('hidden', '');
    return this.banner;
  }

  /** True when the banner is currently visible. */
  isBannerVisible() {
    if (!this.banner) return false;
    return !this.banner.hasAttribute('hidden');
  }

  /** True when the install button is currently visible. */
  isInstallButtonVisible() {
    if (!this.installButton) return false;
    return !this.installButton.hasAttribute('hidden');
  }

  /** Show the install button. */
  showInstallButton() {
    if (this.installButton) this.installButton.removeAttribute('hidden');
    return this.installButton;
  }

  /** Hide the install button. */
  hideInstallButton() {
    if (this.installButton) this.installButton.setAttribute('hidden', '');
    return this.installButton;
  }

  /** Reflect the current navigator.onLine state in the banner. */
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

  /** Remove the listeners and the rendered elements. */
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
 * Convenience helper: create and initialise an OfflineIndicator.
 * @param {object} [options] - same options as the OfflineIndicator constructor
 * @returns {OfflineIndicator}
 */
export function initOfflineIndicator(options = {}) {
  return new OfflineIndicator(options).init();
}
