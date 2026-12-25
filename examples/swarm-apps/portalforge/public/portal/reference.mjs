// US0277: Portal reference page front-end.
// Loads a catalog version model from /api/portal/catalogs/:id/versions/:ver and
// renders the matching reference generator output into #reference-root.

import { renderReference } from '../../src/portal/reference/index.mjs';

const API_PREFIX = '/api/portal/catalogs';

/**
 * Read the catalog id and version from the page URL or the data attributes of
 * the root element.
 * @param {Document} doc
 * @param {Location} loc
 * @returns {{catalogId:string, version:string}}
 */
export function readReferenceTarget(doc, loc) {
  const root = doc?.getElementById('reference-root');
  const params = new URLSearchParams(loc?.search || '');
  const catalogId = params.get('catalog')
    || params.get('id')
    || root?.dataset?.catalogId
    || '';
  const version = params.get('version')
    || params.get('ver')
    || root?.dataset?.version
    || 'latest';
  return { catalogId, version };
}

/**
 * Fetch the normalized API model for a catalog version.
 * @param {string} catalogId
 * @param {string} version
 * @param {typeof fetch} [fetchImpl]
 * @returns {Promise<Object>}
 */
export async function fetchApiModel(catalogId, version, fetchImpl = fetch) {
  const url = `${API_PREFIX}/${encodeURIComponent(catalogId)}/versions/${encodeURIComponent(version)}`;
  const response = await fetchImpl(url, { headers: { accept: 'application/json' } });
  if (!response.ok) {
    throw new Error(`Failed to load API model (${response.status})`);
  }
  return response.json();
}

/**
 * Render the reference page into the given root element.
 * @param {Document} doc
 * @param {Location} loc
 * @param {{fetchImpl?:typeof fetch}} [options]
 * @returns {Promise<string>} the rendered HTML
 */
export async function renderReferencePage(doc, loc, options = {}) {
  const root = doc?.getElementById('reference-root');
  if (!root) throw new Error('Missing #reference-root element');
  const { catalogId, version } = readReferenceTarget(doc, loc);
  if (!catalogId) {
    root.innerHTML = '<p class="reference-empty">No API selected. Choose an API from the catalog.</p>';
    return '';
  }
  const model = await fetchApiModel(catalogId, version, options.fetchImpl);
  const html = renderReference(model);
  root.innerHTML = html;
  return html;
}

/**
 * Wire up the reference page when loaded in a browser.
 * @param {Document} [doc]
 * @param {Location} [loc]
 */
export function initReferencePage(doc = globalThis.document, loc = globalThis.location) {
  if (!doc) return;
  const root = doc.getElementById('reference-root');
  if (!root) return;
  renderReferencePage(doc, loc).catch((error) => {
    root.innerHTML = `<p class="reference-error">${error.message}</p>`;
  });
}

if (typeof document !== 'undefined' && document.getElementById('reference-root')) {
  initReferencePage();
}
