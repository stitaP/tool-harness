// US0256: Adapted from GridSight public/js/offline-indicator.mjs (US0086).
// Retains its offline banner and deferred native PWA install prompt behavior.
export const OFFLINE_MESSAGE = 'You are offline — PortalForge is using cached content.';
export const INSTALL_PROMPT_DELAY_MS = 0;
export const OFFLINE_BANNER_ID = 'offline-banner';
export const INSTALL_BUTTON_ID = 'install-button';

export class OfflineIndicator {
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
    doc.getElementById(OFFLINE_BANNER_ID)?.remove();
    doc.getElementById(INSTALL_BUTTON_ID)?.remove();
    const banner = doc.createElement('div');
    banner.id = OFFLINE_BANNER_ID;
    banner.className = 'offline-banner';
    banner.setAttribute('role', 'status');
    banner.setAttribute('aria-live', 'polite');
    banner.textContent = this.message;
    banner.hidden = true;
    const installButton = doc.createElement('button');
    installButton.id = INSTALL_BUTTON_ID;
    installButton.className = 'offline-install-button';
    installButton.type = 'button';
    installButton.textContent = 'Install PortalForge';
    installButton.hidden = true;
    const host = doc.body ?? doc.documentElement;
    host?.appendChild(banner);
    host?.appendChild(installButton);
    this.banner = banner;
    this.installButton = installButton;
  }

  setupEventListeners() {
    this.window?.addEventListener?.('offline', () => this.showBanner());
    this.window?.addEventListener?.('online', () => this.hideBanner());
    this.window?.addEventListener?.('beforeinstallprompt', (event) => this.onBeforeInstallPrompt(event));
    this.installButton?.addEventListener('click', () => this.promptInstall());
  }

  showBanner() { if (this.banner) this.banner.hidden = false; return this.banner; }
  hideBanner() { if (this.banner) this.banner.hidden = true; return this.banner; }
  isBannerVisible() { return Boolean(this.banner && !this.banner.hidden); }
  isInstallButtonVisible() { return Boolean(this.installButton && !this.installButton.hidden); }
  showInstallButton() { if (this.installButton) this.installButton.hidden = false; return this.installButton; }
  hideInstallButton() { if (this.installButton) this.installButton.hidden = true; return this.installButton; }

  updateOnlineState() {
    const nav = this.window?.navigator ?? globalThis.navigator;
    if (nav?.onLine === false) this.showBanner(); else this.hideBanner();
    return this.isBannerVisible();
  }

  onBeforeInstallPrompt(event) {
    event?.preventDefault?.();
    this.deferredPrompt = event ?? null;
    if (this.installTimer) clearTimeout(this.installTimer);
    this.installTimer = setTimeout(() => {
      this.installTimer = null;
      this.showInstallButton();
    }, Math.max(0, this.installDelay));
    return this.installButton;
  }

  async promptInstall() {
    const deferred = this.deferredPrompt;
    if (!deferred || typeof deferred.prompt !== 'function') {
      this.hideInstallButton();
      return false;
    }
    try { await deferred.prompt(); } catch { /* Browser refused the prompt. */ }
    this.deferredPrompt = null;
    this.hideInstallButton();
    return true;
  }

  destroy() {
    if (this.installTimer) clearTimeout(this.installTimer);
    this.installTimer = null;
    this.banner?.remove();
    this.installButton?.remove();
    this.banner = null;
    this.installButton = null;
    this.deferredPrompt = null;
  }
}

export function initOfflineIndicator(options = {}) {
  return new OfflineIndicator(options).init();
}
