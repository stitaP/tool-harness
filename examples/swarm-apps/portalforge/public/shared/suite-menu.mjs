// US0256: Shared suite navigation and PWA registration.
import { initOfflineIndicator } from './offline-indicator.mjs';

export const SUITE_MENU_ENDPOINT = '/api/suite-menu';
export const DEFAULT_TOOLS = Object.freeze([
  { id: 'portal', name: 'PortalForge', path: '/', icon: '📖' },
  { id: 'vid', name: 'PortalForge Vid', path: '/vid/', icon: '🎬' },
  { id: 'img', name: 'PortalForge Img', path: '/img/', icon: '📸' },
  { id: 'ai', name: 'PortalForge AI', path: '/ai/', icon: '🤖' },
]);

/** Return the tool matching a URL path. */
export function currentTool(pathname) {
  if (pathname.startsWith('/vid/')) return 'vid';
  if (pathname.startsWith('/img/')) return 'img';
  if (pathname.startsWith('/ai/')) return 'ai';
  return 'portal';
}

/** Build the accessible, fixed/sticky suite bar without requiring a framework. */
export function renderSuiteMenu(host, tools = DEFAULT_TOOLS, activeTool = 'portal') {
  const doc = host.ownerDocument;
  host.replaceChildren();
  const header = doc.createElement('header');
  header.className = 'suite-header';

  const brand = doc.createElement('a');
  brand.className = 'suite-brand';
  brand.href = '/';
  brand.textContent = 'PortalForge';
  header.appendChild(brand);

  const toggle = doc.createElement('button');
  toggle.id = 'suite-menu-toggle';
  toggle.className = 'suite-menu-toggle';
  toggle.type = 'button';
  toggle.setAttribute('aria-label', 'Toggle suite menu');
  toggle.setAttribute('aria-controls', 'suite-menu-nav');
  toggle.setAttribute('aria-expanded', 'false');
  toggle.textContent = '☰';
  header.appendChild(toggle);

  const nav = doc.createElement('nav');
  nav.id = 'suite-menu-nav';
  nav.className = 'suite-nav';
  nav.setAttribute('aria-label', 'PortalForge suite');
  for (const tool of tools) {
    const link = doc.createElement('a');
    link.className = 'suite-link';
    link.href = tool.path;
    link.dataset.tool = tool.id;
    link.textContent = `${tool.icon} ${tool.name.replace('PortalForge ', '')}`;
    if (tool.id === activeTool) {
      link.classList.add('is-active');
      link.setAttribute('aria-current', 'page');
    }
    nav.appendChild(link);
  }
  // US0268: administration is visible only after the session confirms ownership.
  if (typeof fetch === 'function') {
    fetch('/api/auth/me').then((response) => response.ok ? response.json() : null).then((data) => {
      if (data?.account?.role !== 'owner') return;
      const settings = doc.createElement('a');
      settings.className = 'suite-link settings-link';
      settings.href = '/settings';
      settings.dataset.tool = 'settings';
      settings.textContent = '⚙ Settings';
      if (activeTool === 'settings') {
        settings.classList.add('is-active');
        settings.setAttribute('aria-current', 'page');
      }
      nav.appendChild(settings);
    }).catch(() => {});
  }
  header.appendChild(nav);
  host.appendChild(header);

  toggle.addEventListener('click', () => {
    const open = nav.classList.toggle('is-open');
    toggle.setAttribute('aria-expanded', String(open));
    toggle.textContent = open ? '×' : '☰';
  });
  return { header, nav, toggle };
}

/** Fetch menu data, retaining a usable local menu if the API is unavailable. */
export async function loadSuiteTools(fetchImpl = globalThis.fetch) {
  try {
    const response = await fetchImpl(SUITE_MENU_ENDPOINT);
    if (!response.ok) return DEFAULT_TOOLS;
    const data = await response.json();
    return Array.isArray(data.tools) && data.tools.length === 4 ? data.tools : DEFAULT_TOOLS;
  } catch {
    return DEFAULT_TOOLS;
  }
}

export function registerServiceWorker(navigatorImpl = globalThis.navigator) {
  if (!navigatorImpl?.serviceWorker) return Promise.resolve(null);
  return navigatorImpl.serviceWorker.register('/sw.js').catch(() => null);
}

async function mountSuiteMenus() {
  const menus = document.querySelectorAll('suite-menu');
  if (menus.length === 0) return;
  const tools = await loadSuiteTools();
  for (const menu of menus) {
    const active = menu.dataset.tool || currentTool(location.pathname);
    renderSuiteMenu(menu, tools, active);
  }
  initOfflineIndicator({ message: 'You are offline — PortalForge is using cached content.' });
  registerServiceWorker();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountSuiteMenus, { once: true });
  else mountSuiteMenus();
}
