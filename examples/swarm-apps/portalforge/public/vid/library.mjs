// US0308: Vid project library page (client module).
//
// Renders a grid of project cards at /vid/library. Every card shows a
// placeholder thumbnail, the project name, its duration, its tags and when
// it was last edited. Clicking a card navigates to the editor route
// /vid/edit/:id.
//
// The data comes from the Vid library API:
//   GET /vid/library        -> { projects: [...] }
//   GET /vid/library/:id    -> { project: {...} }
//
// Deferred to later stories (E6-S8b / E6-S8c): real thumbnails from the
// first frame, render management, the Portal media picker.

/** Endpoint that lists the library projects. */
export const VID_LIBRARY_ENDPOINT = '/vid/library';

/** Route the editor lives at; project cards navigate here. */
export const VID_EDITOR_ROUTE = '/vid/edit';

/** Placeholder thumbnail (no first-frame render yet). */
export const PLACEHOLDER_THUMBNAIL =
  'data:image/svg+xml;utf8,'
  + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180" viewBox="0 0 320 180">'
    + '<rect width="320" height="180" fill="#1e293b"/>'
    + '<polygon points="140,66 140,114 186,90" fill="#64748b"/>'
    + '<text x="160" y="146" text-anchor="middle" font-family="sans-serif" font-size="14" fill="#94a3b8">'
    + 'No preview yet</text></svg>',
  );

/**
 * Format a duration in seconds as m:ss (or h:mm:ss for long videos).
 * @param {number} seconds
 * @returns {string}
 */
export function formatDuration(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

/**
 * Format an ISO timestamp as a short "last edited" label.
 * @param {string} iso
 * @returns {string}
 */
export function formatLastEdited(iso) {
  if (!iso) return 'Unknown';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return String(iso);
  return date.toLocaleString();
}

/**
 * Build one project card element.
 * @param {object} project
 * @param {Document} [doc]
 * @returns {HTMLElement}
 */
export function createProjectCard(project, doc = document) {
  const card = doc.createElement('article');
  card.className = 'vid-library-card';
  card.dataset.projectId = String(project?.id ?? '');
  card.dataset.testid = 'vid-project-card';

  const thumb = doc.createElement('div');
  thumb.className = 'vid-library-card__thumb';
  const img = doc.createElement('img');
  img.src = project?.thumbnail || PLACEHOLDER_THUMBNAIL;
  img.alt = `${project?.name ?? 'Project'} preview`;
  img.loading = 'lazy';
  thumb.appendChild(img);
  card.appendChild(thumb);

  const body = doc.createElement('div');
  body.className = 'vid-library-card__body';

  const name = doc.createElement('h3');
  name.className = 'vid-library-card__name';
  name.textContent = project?.name ?? 'Untitled project';
  body.appendChild(name);

  const meta = doc.createElement('p');
  meta.className = 'vid-library-card__meta';
  meta.dataset.testid = 'vid-project-duration';
  meta.textContent = formatDuration(project?.duration);
  body.appendChild(meta);

  const edited = doc.createElement('p');
  edited.className = 'vid-library-card__edited';
  edited.dataset.testid = 'vid-project-last-edited';
  edited.textContent = `Last edited ${formatLastEdited(project?.lastEdited)}`;
  body.appendChild(edited);

  const tags = doc.createElement('ul');
  tags.className = 'vid-library-card__tags';
  tags.dataset.testid = 'vid-project-tags';
  for (const tag of project?.tags ?? []) {
    const li = doc.createElement('li');
    li.className = 'vid-library-card__tag';
    li.textContent = String(tag);
    tags.appendChild(li);
  }
  body.appendChild(tags);

  card.appendChild(body);

  const link = doc.createElement('a');
  link.className = 'vid-library-card__link';
  link.href = project?.editorUrl ?? `${VID_EDITOR_ROUTE}/${encodeURIComponent(project?.id ?? '')}`;
  link.dataset.testid = 'vid-project-open';
  link.textContent = 'Open in editor';
  card.appendChild(link);

  return card;
}

/**
 * Render the library grid into a container.
 * @param {HTMLElement} container
 * @param {Array<object>} projects
 * @param {Document} [doc]
 * @returns {HTMLElement} the container
 */
export function renderLibrary(container, projects, doc = document) {
  container.innerHTML = '';
  container.classList.add('vid-library');
  if (!projects.length) {
    const empty = doc.createElement('p');
    empty.className = 'vid-library__empty';
    empty.dataset.testid = 'vid-library-empty';
    empty.textContent = 'No video projects yet. Record one to see it here.';
    container.appendChild(empty);
    return container;
  }
  for (const project of projects) {
    container.appendChild(createProjectCard(project, doc));
  }
  return container;
}

/**
 * Load the library projects from the API.
 * @param {{fetch?:Function, endpoint?:string}} [options]
 * @returns {Promise<Array<object>>}
 */
export async function loadProjects(options = {}) {
  const doFetch = options.fetch ?? globalThis.fetch;
  const endpoint = options.endpoint ?? VID_LIBRARY_ENDPOINT;
  const response = await doFetch(endpoint, { headers: { accept: 'application/json' } });
  if (!response.ok) throw new Error(`failed to load projects: ${response.status}`);
  const payload = await response.json();
  return payload?.projects ?? [];
}

/**
 * Mount the library page: load the projects and render the grid.
 * @param {HTMLElement} container
 * @param {{fetch?:Function, endpoint?:string}} [options]
 * @returns {Promise<HTMLElement>}
 */
export async function mountLibrary(container, options = {}) {
  const projects = await loadProjects(options);
  renderLibrary(container, projects);
  return container;
}

// Auto-mount when the page includes the library container.
if (typeof document !== 'undefined') {
  const start = () => {
    const container = document.querySelector('[data-vid-library]');
    if (container) mountLibrary(container).catch(() => {});
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
}

export default mountLibrary;
