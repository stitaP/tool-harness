/* GridSight app shell (adapted from DineFlow ui.js, 2026-12-07).
 * Provides: app bar, left rail, grid layout, and mobile tab bar.
 * 
 * Desktop layout: left rail (Sheets/Dashboard/Analyze), main area, bottom status bar.
 * Mobile layout: bottom tab bar replaces left rail.
 */

const GS_ICONS = {
  sheets: '<path d="M3 3v18h18"/><path d="M7 15l4-4 3 3 5-6"/>',
  dashboard: '<path d="M4 4h16v16H4z"/><path d="M8 8h8v8H8z"/>',
  analyze: '<path d="M3 3v18h18"/><path d="M12 8v8"/><path d="M8 12h8"/>',
  account: '<circle cx="12" cy="8" r="3"/><path d="M6 20v-2a6 6 0 0 1 12 0v2"/>',
  share: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>',
  search: '<path d="M21 21l-4.35-4.35"/><circle cx="9" cy="9" r="4"/>',
  close: '<path d="M18 6L6 18M6 6l12 12"/>'
};

function gsSvg(name) {
  return '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">' + (GS_ICONS[name] || GS_ICONS.close) + '</svg>';
}

function esc(s) {
  return String(s).replace(/[&<"]>/g, function(c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
  });
}

class GridSightShell {
  constructor(options = {}) {
    this.railItems = options.railItems || [];
    this.onRailClick = options.onRailClick || (() => {});
    this.workbookName = options.workbookName || 'Untitled';
    this.isSignedIn = options.isSignedIn || false;
  }

  init() {
    this.createAppBar();
    this.createLeftRail();
    this.createBottomTabBar();
  }

  createAppBar() {
    const header = document.querySelector('header.app-header');
    if (!header) return;

    // Logo
    const logo = document.createElement('div');
    logo.className = 'gs-logo';
    logo.innerHTML = '<span class="gs-logo-text">GridSight</span>';
    logo.style.cssText = 'display: flex; align-items: center; gap: 8px; font-size: 18px; font-weight: 600; color: #fff;';
    header.insertBefore(logo, header.firstChild);

    // Workbook name
    this.workbookNameEl = document.createElement('span');
    this.workbookNameEl.className = 'gs-workbook-name';
    this.workbookNameEl.textContent = this.workbookName;
    this.workbookNameEl.style.cssText = 'font-size: 14px; opacity: 0.9;';
    header.appendChild(this.workbookNameEl);

    // Spacer
    const spacer = document.createElement('div');
    spacer.style.flex = '1';
    header.appendChild(spacer);

    // Share button
    this.shareBtn = document.createElement('button');
    this.shareBtn.id = 'share-button';
    this.shareBtn.className = 'gs-btn';
    this.shareBtn.innerHTML = gsSvg('share') + '<span class="gs-btn-label">Share</span>';
    this.shareBtn.style.cssText = 'min-height: 32px; padding: 4px 10px; font-size: 13px;';
    header.appendChild(this.shareBtn);
    if (!this.isSignedIn) this.shareBtn.setAttribute('hidden', '');

    // Account menu
    this.accountBtn = document.createElement('button');
    this.accountBtn.id = 'account-button';
    this.accountBtn.className = 'gs-btn';
    this.accountBtn.innerHTML = gsSvg('account');
    this.accountBtn.title = 'Account';
    header.appendChild(this.accountBtn);
  }

  createLeftRail() {
    const rail = document.querySelector('.app-left-rail');
    if (!rail) return;

    const nav = document.createElement('div');
    nav.className = 'rail-nav';

    this.railItems.forEach((item, index) => {
      const a = document.createElement('a');
      a.href = '#';
      a.dataset.tab = item.label.toLowerCase();
      a.dataset.icon = item.icon || 'sheets';
      a.innerHTML = '<span class="gs-ico">' + gsSvg(a.dataset.icon) + '</span>';
      a.title = item.label;
      if (index === 0) a.classList.add('active');
      a.addEventListener('click', (e) => {
        e.preventDefault();
        this.onRailClick(item, index);
      });
      nav.appendChild(a);
    });

    rail.appendChild(nav);
  }

  createBottomTabBar() {
    // Create tab bar for mobile
    const tabBar = document.createElement('nav');
    tabBar.className = 'df-tabbar';
    tabBar.setAttribute('role', 'tablist');
    tabBar.setAttribute('aria-label', 'Sections');

    this.railItems.forEach((item, index) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'df-tab';
      b.setAttribute('role', 'tab');
      b.innerHTML = '<span class="df-ico">' + gsSvg(item.icon || 'sheets') + '</span><span class="df-lbl">' + esc(item.label) + '</span>';
      b.addEventListener('click', () => {
        this.onRailClick(item, index);
      });
      tabBar.appendChild(b);
    });

    // Insert before footer
    const footer = document.querySelector('.app-footer');
    if (footer) {
      footer.parentNode.insertBefore(tabBar, footer);
    }
  }

  setWorkbookName(name) {
    if (this.workbookNameEl) {
      this.workbookNameEl.textContent = name;
    }
  }

  setSignedIn(signedIn) {
    this.isSignedIn = signedIn;
    if (this.shareBtn) {
      if (signedIn) this.shareBtn.removeAttribute('hidden');
      else this.shareBtn.setAttribute('hidden', '');
    }
  }
}

// Initialize when DOM is ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    const shell = new GridSightShell({
      railItems: [
        { label: 'Sheets', icon: 'sheets' },
        { label: 'Dashboard', icon: 'dashboard' },
        { label: 'Analyze', icon: 'analyze' }
      ]
    });
    shell.init();
  });
}

export { GridSightShell, gsSvg, esc };