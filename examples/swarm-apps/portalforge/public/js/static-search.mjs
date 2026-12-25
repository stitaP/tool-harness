// US0287: Client-side search for exported sites; no server endpoints required.

export const STATIC_SEARCH_INDEX = 'search-index.json';

export function searchStaticIndex(index, query) {
  const terms = String(query ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  return (Array.isArray(index) ? index : []).filter((entry) => {
    const haystack = `${entry.title ?? ''}\n${entry.content ?? ''}`.toLowerCase();
    return terms.every((term) => haystack.includes(term));
  }).map((entry) => ({ ...entry }));
}

export class StaticSearch {
  constructor(container, options = {}) {
    if (!container) throw new Error('StaticSearch needs a container element');
    this.container = container;
    this.document = container.ownerDocument;
    this.window = options.window ?? this.document.defaultView ?? globalThis.window;
    this.fetchImpl = options.fetchImpl ?? ((...args) => this.window.fetch(...args));
    this.indexUrl = options.indexUrl ?? STATIC_SEARCH_INDEX;
    this.input = options.input ?? this.document.getElementById('docs-search-input');
    this.results = options.results ?? this.document.getElementById('docs-search-results');
    this.index = [];
    this.ready = null;
    this._onInput = () => { this.search(this.input.value).catch(() => {}); };
    this.input?.addEventListener('input', this._onInput);
  }

  async load() {
    if (!this.ready) {
      this.ready = this.fetchImpl(this.indexUrl).then((response) => {
        if (!response.ok) throw new Error(`search index request failed (${response.status})`);
        return response.json();
      }).then((index) => { this.index = index; return index; });
    }
    return this.ready;
  }

  async search(query) {
    await this.load();
    const matches = searchStaticIndex(this.index, query);
    this.renderResults(matches);
    return matches;
  }

  renderResults(matches) {
    if (!this.results) return;
    this.results.replaceChildren();
    for (const match of matches) {
      const link = this.document.createElement('a');
      link.className = 'docs-search-result';
      link.dataset.path = match.path;
      link.href = match.path;
      link.textContent = match.title || match.path;
      this.results.append(link);
    }
    this.results.hidden = false;
  }

  destroy() { this.input?.removeEventListener('input', this._onInput); }
}

export function isStaticMode(locationLike) {
  const search = typeof locationLike === 'string' ? locationLike : locationLike?.search;
  return new URLSearchParams(search ?? '').get('static') === '1';
}

export function activateStaticSearch(options = {}) {
  const windowObject = options.window ?? globalThis.window;
  const documentObject = options.document ?? windowObject?.document;
  if (!isStaticMode(windowObject?.location)) return null;
  const container = documentObject?.getElementById('docs-sidebar');
  if (!container) return null;
  const search = new StaticSearch(container, { ...options, window: windowObject });
  search.load().catch(() => {});
  return search;
}

// Exported pages include ?static=1 on their URL to opt into browser search.
if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  activateStaticSearch();
}

export default StaticSearch;
