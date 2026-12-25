// NO REUSE: gridsight/public/js/grid-comments.mjs is a spreadsheet cell-comments
// popup UI (positioning comment threads on grid cells), not a docs navigation
// sidebar, so it does not fit this card's tree + search component.
// US0285: Documentation sidebar — collapsible folder tree from /api/docs/tree
// plus a debounced full-text search box hitting /api/docs/search.
// Renders <nav id="docs-sidebar"> with <details>/<summary> folders and
// <a data-path> page links; the active page is highlighted via data-path.

export const SIDEBAR_ID = 'docs-sidebar';
export const SEARCH_INPUT_ID = 'docs-search-input';
export const SEARCH_RESULTS_ID = 'docs-search-results';
export const SEARCH_DEBOUNCE_MS = 200;

/** Read the docs version without discarding other hash parameters. */
export function versionFromHash(hash) {
  const match = String(hash ?? '').replace(/^#/, '').match(/(?:^|&)version=([^&]*)/);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return null;
  }
}

const TREE_ENDPOINT = '/api/docs/tree';
const SEARCH_ENDPOINT = '/api/docs/search';

function element(doc, tag, className, text) {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export class Sidebar {
  /**
   * @param {HTMLElement} container element the sidebar is rendered into
   * @param {{fetchImpl?:Function, version?:string, onNavigate?:(path:string)=>void}} [options]
   */
  constructor(container, options = {}) {
    if (!container) throw new Error('Sidebar needs a container element');
    this.container = container;
    this.fetchImpl = options.fetchImpl ?? ((...args) => fetch(...args));
    this.version = options.version ?? null;
    this.onNavigate = options.onNavigate ?? null;
    this.onVersionChange = options.onVersionChange ?? null;
    this.onPageLoad = options.onPageLoad ?? null;
    this.window = options.window ?? container.ownerDocument?.defaultView ?? globalThis.window;
    this.activePath = null;
    this._debounceTimer = null;
    this._loadSequence = 0;
    this._reloadPromise = null;
    this._hashListener = () => {
      this._reloadPromise = this.reloadVersion().catch(() => {});
      return this._reloadPromise;
    };

    const doc = container.ownerDocument;
    this.nav = element(doc, 'nav', 'docs-sidebar');
    this.nav.id = SIDEBAR_ID;

    const header = element(doc, 'div', 'docs-sidebar-header');
    this.searchInput = element(doc, 'input', 'docs-search-input');
    this.searchInput.id = SEARCH_INPUT_ID;
    this.searchInput.type = 'search';
    this.searchInput.placeholder = 'Search docs…';
    this.searchInput.setAttribute('aria-label', 'Search documentation');
    this.searchResults = element(doc, 'div', 'docs-search-results');
    this.searchResults.id = SEARCH_RESULTS_ID;
    this.searchResults.hidden = true;
    header.append(this.searchInput, this.searchResults);

    this.treeHost = element(doc, 'div', 'docs-sidebar-tree');
    this.nav.append(header, this.treeHost);
    container.replaceChildren(this.nav);

    this.searchInput.addEventListener('input', () => this._onSearchInput());
    this.window?.addEventListener?.('hashchange', this._hashListener);
  }

  /** Switch versions, reload tree/search, and reload the active page. */
  async reloadVersion() {
    const version = versionFromHash(this.window?.location?.hash);
    if (!version || version === this.version) return [];
    this.version = version;
    const sequence = ++this._loadSequence;
    const tree = await this.loadTree();
    if (sequence !== this._loadSequence) return tree;
    if (this.searchInput.value.trim()) await this.search(this.searchInput.value);
    if (this.activePath && this.onPageLoad) await this.onPageLoad(this.activePath, version);
    if (this.onVersionChange) this.onVersionChange(version);
    return tree;
  }

  destroy() {
    clearTimeout(this._debounceTimer);
    this.window?.removeEventListener?.('hashchange', this._hashListener);
  }

  /** Fetch and render the folder tree for the active version. */
  async loadTree() {
    const params = new URLSearchParams();
    if (this.version) params.set('version', this.version);
    const res = await this.fetchImpl(`${TREE_ENDPOINT}?${params}`);
    if (!res.ok) throw new Error(`tree request failed (${res.status})`);
    const data = await res.json();
    this.renderTree(data.tree ?? []);
    return data.tree ?? [];
  }

  /**
   * Render the nested tree: folders become <details>/<summary>, pages <a>.
   * @param {Array<{name:string, path:string|null, children:Array}>} nodes
   */
  renderTree(nodes) {
    const doc = this.container.ownerDocument;
    this.treeHost.replaceChildren(this._renderNodes(doc, nodes));
    this._highlightActive();
  }

  _renderNodes(doc, nodes) {
    const fragment = doc.createDocumentFragment();
    for (const node of nodes) {
      if (node.children && node.children.length > 0) {
        const details = element(doc, 'details', 'docs-folder');
        const summary = element(doc, 'summary', 'docs-folder-name', node.name);
        details.append(summary, this._renderNodes(doc, node.children));
        fragment.append(details);
      } else {
        const link = element(doc, 'a', 'docs-page', node.name || node.path);
        link.href = `#${node.path}`;
        link.dataset.path = node.path;
        link.addEventListener('click', (event) => {
          event.preventDefault();
          this.setActivePath(node.path);
          if (this.onNavigate) this.onNavigate(node.path);
        });
        fragment.append(link);
      }
    }
    return fragment;
  }

  /** Mark the page link matching `path` as active (data-path highlight). */
  setActivePath(path) {
    this.activePath = path;
    this._highlightActive();
  }

  _highlightActive() {
    if (!this.activePath) return;
    for (const link of this.treeHost.querySelectorAll('a.docs-page')) {
      link.classList.toggle('is-active', link.dataset.path === this.activePath);
    }
  }

  _onSearchInput() {
    clearTimeout(this._debounceTimer);
    this._debounceTimer = setTimeout(() => {
      this.search(this.searchInput.value).catch(() => {
        this.searchResults.hidden = true;
      });
    }, SEARCH_DEBOUNCE_MS);
  }

  /**
   * Run a full-text search and render the results dropdown with snippets.
   * @param {string} query
   * @returns {Promise<Array>} the results
   */
  async search(query) {
    const q = String(query ?? '').trim();
    if (!q) {
      this.searchResults.hidden = true;
      this.searchResults.replaceChildren();
      return [];
    }
    const params = new URLSearchParams({ q });
    if (this.version) params.set('version', this.version);
    const res = await this.fetchImpl(`${SEARCH_ENDPOINT}?${params}`);
    if (!res.ok) throw new Error(`search request failed (${res.status})`);
    const data = await res.json();
    const results = data.results ?? [];
    this._renderResults(results);
    return results;
  }

  _renderResults(results) {
    const doc = this.container.ownerDocument;
    this.searchResults.replaceChildren();
    if (results.length === 0) {
      this.searchResults.append(element(doc, 'div', 'docs-search-empty', 'No results'));
    } else {
      for (const result of results) {
        const item = element(doc, 'a', 'docs-search-result');
        item.href = `#${result.path}`;
        item.dataset.path = result.path;
        const title = element(doc, 'span', 'docs-search-title', result.title || result.path);
        // Snippet comes from FTS5 snippet() with <mark> highlights; insert as HTML.
        const snippet = element(doc, 'span', 'docs-search-snippet');
        snippet.innerHTML = result.snippet ?? '';
        item.append(title, snippet);
        item.addEventListener('click', (event) => {
          event.preventDefault();
          this.setActivePath(result.path);
          if (this.onNavigate) this.onNavigate(result.path);
        });
        this.searchResults.append(item);
      }
    }
    this.searchResults.hidden = false;
  }
}

/**
 * Create and mount a Sidebar in `container`.
 * @param {HTMLElement} container
 * @param {{fetchImpl?:Function, version?:string, onNavigate?:(path:string)=>void}} [options]
 * @returns {Sidebar}
 */
export function createSidebar(container, options = {}) {
  return new Sidebar(container, options);
}

export default Sidebar;
