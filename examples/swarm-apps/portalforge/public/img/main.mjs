// Img tool entry point: shows the recent captures of the media library so a
// user can pick up where they left off (US0356).
//
// The capture and editing modules live on the editor page
// (public/img/editor.html); this page is the entry point of the tool.

export const TOOL_ID = 'img';
export const IMG_LIBRARY_ENDPOINT = '/api/media?type=image';

/** Public URL of a stored media row (the Img tool stores files under uploads/). */
export function mediaUrl(row) {
  const path = String(row?.path ?? '');
  if (!path) return '';
  if (path.startsWith('/')) return path;
  return `/uploads/${path}`;
}

/**
 * Load the recent image captures and render them into the library list.
 * @param {HTMLElement} list
 * @param {typeof fetch} [fetchImpl]
 * @returns {Promise<Array>} the loaded media rows
 */
export async function loadImageLibrary(list, fetchImpl = globalThis.fetch) {
  if (!list) return [];
  try {
    const response = await fetchImpl(IMG_LIBRARY_ENDPOINT, { credentials: 'include' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const rows = await response.json();
    const captures = (Array.isArray(rows) ? rows : []).filter((row) => String(row?.path ?? '').startsWith('img/'));
    renderLibrary(list, captures);
    return captures;
  } catch {
    list.replaceChildren();
    const empty = list.ownerDocument.createElement('li');
    empty.className = 'img-library-empty';
    empty.textContent = 'No captures yet. Open the editor to take your first screenshot.';
    list.append(empty);
    return [];
  }
}

/**
 * Render the media rows as a list of thumbnails.
 * @param {HTMLElement} list
 * @param {Array<{id:string,title?:string,url?:string,tags?:string[]}>} rows
 */
export function renderLibrary(list, rows) {
  const doc = list.ownerDocument;
  list.replaceChildren();
  if (!Array.isArray(rows) || rows.length === 0) {
    const empty = doc.createElement('li');
    empty.className = 'img-library-empty';
    empty.textContent = 'No captures yet. Open the editor to take your first screenshot.';
    list.append(empty);
    return;
  }
  for (const row of rows) {
    const item = doc.createElement('li');
    item.className = 'img-library-item';
    item.dataset.mediaId = row.id ?? '';

    const figure = doc.createElement('figure');
    figure.style.margin = '0';
    const image = doc.createElement('img');
    image.src = row.url ?? mediaUrl(row);
    image.alt = row.title || 'Screenshot capture';
    image.loading = 'lazy';
    const caption = doc.createElement('figcaption');
    caption.textContent = row.title || 'Screenshot capture';
    const tags = doc.createElement('div');
    tags.className = 'img-tags';
    tags.textContent = (row.tags ?? []).join(', ');
    figure.append(image, caption, tags);
    item.append(figure);
    list.append(item);
  }
}

if (typeof document !== 'undefined') {
  const start = () => loadImageLibrary(document.getElementById('img-library-list'));
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
}

export default { TOOL_ID, IMG_LIBRARY_ENDPOINT, mediaUrl, loadImageLibrary, renderLibrary };
