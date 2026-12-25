// US0285: JSDOM tests for the docs sidebar (folder tree + search dropdown).
// Check: node --test tests/docs/sidebar.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM, VirtualConsole } from 'jsdom';

import {
  Sidebar,
  createSidebar,
  SIDEBAR_ID,
  SEARCH_INPUT_ID,
  SEARCH_RESULTS_ID,
  SEARCH_DEBOUNCE_MS,
} from '../../public/js/sidebar.mjs';

const TREE = [
  {
    name: 'guides',
    path: null,
    children: [
      { name: 'intro.md', path: 'guides/intro.md', children: [] },
      { name: 'advanced.md', path: 'guides/advanced.md', children: [] },
    ],
  },
  { name: 'api', path: null, children: [{ name: 'ref.md', path: 'api/ref.md', children: [] }] },
];

const SEARCH_RESULTS = [
  {
    path: 'guides/advanced.md',
    version: '1.0',
    title: 'Advanced',
    snippet: 'Advanced <mark>authentication</mark> and tokens.',
    rank: -1.2,
  },
  {
    path: 'api/ref.md',
    version: '1.0',
    title: 'API Reference',
    snippet: 'Every endpoint, including <mark>authentication</mark> headers.',
    rank: -0.8,
  },
];

function setupDom(options = {}) {
  const virtualConsole = new VirtualConsole();
  const errors = [];
  virtualConsole.on('jsdomError', (err) => errors.push(err));
  const dom = new JSDOM('<!doctype html><html><body><aside id="host"></aside></body></html>', {
    pretendToBeVisual: true,
    virtualConsole,
  });
  const container = dom.window.document.getElementById('host');
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    if (String(url).startsWith('/api/docs/tree')) {
      return { ok: true, status: 200, json: async () => ({ tree: TREE }) };
    }
    if (String(url).startsWith('/api/docs/search')) {
      return { ok: true, status: 200, json: async () => ({ results: SEARCH_RESULTS }) };
    }
    return { ok: false, status: 404, json: async () => ({ error: 'Not Found' }) };
  };
  const sidebar = createSidebar(container, { fetchImpl, ...options });
  return { dom, container, sidebar, calls, errors };
}

test('renders a <nav> sidebar with a search input in the header', () => {
  const { container } = setupDom();
  const nav = container.querySelector(`nav#${SIDEBAR_ID}`);
  assert.ok(nav, 'nav#docs-sidebar exists');
  const input = nav.querySelector(`input#${SEARCH_INPUT_ID}`);
  assert.ok(input, 'search input exists');
  assert.equal(input.type, 'search');
  assert.ok(nav.querySelector(`#${SEARCH_RESULTS_ID}`), 'results dropdown exists');
});

test('loadTree fetches /api/docs/tree and renders folders as <details>, pages as <a data-path>', async () => {
  const { sidebar, calls } = setupDom({ version: '1.0' });
  const tree = await sidebar.loadTree();
  assert.equal(tree.length, 2);
  assert.ok(calls.some((u) => u.startsWith('/api/docs/tree?') && u.includes('version=1.0')));

  const folders = sidebar.treeHost.querySelectorAll('details.docs-folder');
  assert.equal(folders.length, 2, 'guides and api folders');
  const summaries = [...sidebar.treeHost.querySelectorAll('summary')].map((s) => s.textContent);
  assert.deepEqual(summaries.sort(), ['api', 'guides']);

  const links = [...sidebar.treeHost.querySelectorAll('a.docs-page')];
  assert.deepEqual(
    links.map((a) => a.dataset.path).sort(),
    ['api/ref.md', 'guides/advanced.md', 'guides/intro.md'],
  );
});

test('clicking a page link sets the active highlight and calls onNavigate', async () => {
  const navigated = [];
  const { sidebar } = setupDom({ onNavigate: (path) => navigated.push(path) });
  await sidebar.loadTree();
  const link = sidebar.treeHost.querySelector('a.docs-page[data-path="guides/intro.md"]');
  link.dispatchEvent(new sidebar.container.ownerDocument.defaultView.MouseEvent('click', { bubbles: true, cancelable: true }));
  assert.deepEqual(navigated, ['guides/intro.md']);
  assert.ok(link.classList.contains('is-active'), 'active page highlighted');
  const other = sidebar.treeHost.querySelector('a.docs-page[data-path="api/ref.md"]');
  assert.ok(!other.classList.contains('is-active'));
});

test('setActivePath highlights the matching page via data-path', async () => {
  const { sidebar } = setupDom();
  await sidebar.loadTree();
  sidebar.setActivePath('api/ref.md');
  const link = sidebar.treeHost.querySelector('a.docs-page[data-path="api/ref.md"]');
  assert.ok(link.classList.contains('is-active'));
});

test('search fetches /api/docs/search?q= and shows a results dropdown with highlighted snippets', async () => {
  const { sidebar, calls } = setupDom({ version: '1.0' });
  const results = await sidebar.search('authentication');
  assert.equal(results.length, 2);
  assert.ok(calls.some((u) => u.startsWith('/api/docs/search?') && u.includes('q=authentication')));

  const dropdown = sidebar.nav.querySelector(`#${SEARCH_RESULTS_ID}`);
  assert.equal(dropdown.hidden, false, 'dropdown visible');
  const items = [...dropdown.querySelectorAll('.docs-search-result')];
  assert.equal(items.length, 2);
  assert.equal(items[0].dataset.path, 'guides/advanced.md');
  assert.match(items[0].querySelector('.docs-search-snippet').innerHTML, /<mark>authentication<\/mark>/);
  assert.equal(items[1].querySelector('.docs-search-title').textContent, 'API Reference');
});

test('typing in the search input triggers a debounced search', async () => {
  const { sidebar, calls, dom } = setupDom();
  sidebar.searchInput.value = 'authentication';
  sidebar.searchInput.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  // Not yet: debounce pending.
  assert.ok(!calls.some((u) => u.startsWith('/api/docs/search')));
  await new Promise((resolve) => setTimeout(resolve, SEARCH_DEBOUNCE_MS + 60));
  assert.ok(calls.some((u) => u.startsWith('/api/docs/search') && u.includes('q=authentication')));
});

test('empty search query hides the dropdown and fetches nothing', async () => {
  const { sidebar, calls } = setupDom();
  const results = await sidebar.search('   ');
  assert.deepEqual(results, []);
  assert.equal(sidebar.searchResults.hidden, true);
  assert.ok(!calls.some((u) => u.startsWith('/api/docs/search')));
});

test('Sidebar is exported as a class and createSidebar returns an instance', () => {
  const { sidebar } = setupDom();
  assert.ok(sidebar instanceof Sidebar);
});
