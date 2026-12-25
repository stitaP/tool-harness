// US0283: Media picker modal for inserting Img images and Vid videos into the
// Markdown editor.
//
// The picker lists the shared media library (GET /api/media/library?type=img|vid)
// in a modal with Img/Vid tabs, a search box and infinite scroll. Clicking an
// item inserts a Markdown reference at the editor cursor position:
//
//   ![Image](media:img:abc123)
//   ![Video](media:vid:xyz789)
//
// The reference is resolved to a real URL by src/docs/media-ref.mjs when the
// page is rendered (server-side render and static export), so the page always
// points at the current media file.
//
// Drag-and-drop from the modal to the editor is deliberately deferred to a
// later story (it needs precise cursor mapping).

/** Default endpoint of the media library API. */
export const MEDIA_LIBRARY_ENDPOINT = '/api/media/library';

/** Default endpoint of the "Used in" back-reference API. */
export const MEDIA_USED_IN_ENDPOINT = '/api/media/used-in';

/** Number of items fetched per page (infinite scroll). */
export const MEDIA_PAGE_SIZE = 24;

/** The two library tabs shown in the picker. */
export const MEDIA_PICKER_TABS = [
  { id: 'img', label: 'Img', type: 'image' },
  { id: 'vid', label: 'Vid', type: 'video' },
];

/**
 * The alt text inserted for a media reference.
 * @param {'img'|'vid'} kind
 * @param {{title?:string}} [item]
 * @returns {string}
 */
export function mediaAltText(kind, item) {
  if (item && typeof item.title === 'string' && item.title.trim() !== '') {
    return item.title.trim();
  }
  return kind === 'vid' ? 'Video' : 'Image';
}

/**
 * Build the Markdown reference for a media item.
 * @param {'img'|'vid'} kind
 * @param {{id:string,title?:string}} item
 * @returns {string}
 */
export function mediaMarkdown(kind, item) {
  return `![${mediaAltText(kind, item)}](media:${kind}:${item.id})`;
}

/**
 * Media picker modal.
 */
export class MediaPicker {
  /**
   * @param {object} options
   * @param {HTMLElement} [options.container] where the modal is mounted
   * @param {object} [options.editor] editor with an `insertTextAtCursor(text)` method
   * @param {Function} [options.fetchImpl] fetch implementation (injectable for tests)
   * @param {string} [options.libraryEndpoint]
   * @param {string} [options.usedInEndpoint]
   * @param {number} [options.pageSize]
   * @param {boolean} [options.altFromTitle] use the media title as alt text
   */
  constructor(options = {}) {
    this.options = options;
    this.editor = options.editor ?? null;
    this.fetchImpl = options.fetchImpl || ((...args) => globalThis.fetch(...args));
    this.libraryEndpoint = options.libraryEndpoint || MEDIA_LIBRARY_ENDPOINT;
    this.usedInEndpoint = options.usedInEndpoint || MEDIA_USED_IN_ENDPOINT;
    this.pageSize = Number.isFinite(options.pageSize) ? options.pageSize : MEDIA_PAGE_SIZE;
    this.altFromTitle = options.altFromTitle === true;
    this.activeTab = 'img';
    this.query = '';
    this.offset = 0;
    this.items = [];
    this.loading = false;
    this.exhausted = false;
    this.open = false;
    this.lastError = null;

    this.buildDom(options.container);
    this.bindEvents();
  }

  /** Build the modal DOM. */
  buildDom(container) {
    const doc = container?.ownerDocument ?? globalThis.document;
    this.document = doc;
    this.root = doc.createElement('div');
    this.root.className = 'media-picker-modal';
    this.root.id = 'media-picker-modal';
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-modal', 'true');
    this.root.setAttribute('aria-label', 'Insert media');
    this.root.hidden = true;

    const header = doc.createElement('div');
    header.className = 'media-picker-header';

    const title = doc.createElement('h2');
    title.className = 'media-picker-title';
    title.textContent = 'Insert Media';
    header.appendChild(title);

    this.closeButton = doc.createElement('button');
    this.closeButton.type = 'button';
    this.closeButton.className = 'media-picker-close';
    this.closeButton.setAttribute('aria-label', 'Close media picker');
    this.closeButton.textContent = '×';
    header.appendChild(this.closeButton);
    this.root.appendChild(header);

    this.tabs = doc.createElement('div');
    this.tabs.className = 'media-picker-tabs';
    this.tabs.setAttribute('role', 'tablist');
    this.tabButtons = new Map();
    for (const tab of MEDIA_PICKER_TABS) {
      const button = doc.createElement('button');
      button.type = 'button';
      button.className = 'media-picker-tab';
      button.dataset.tab = tab.id;
      button.setAttribute('role', 'tab');
      button.textContent = tab.label;
      this.tabs.appendChild(button);
      this.tabButtons.set(tab.id, button);
    }
    this.root.appendChild(this.tabs);

    this.search = doc.createElement('input');
    this.search.type = 'search';
    this.search.className = 'media-picker-search';
    this.search.id = 'media-picker-search';
    this.search.placeholder = 'Search media…';
    this.search.setAttribute('aria-label', 'Search media');
    this.root.appendChild(this.search);

    this.grid = doc.createElement('div');
    this.grid.className = 'media-picker-grid';
    this.grid.id = 'media-picker-grid';
    this.root.appendChild(this.grid);

    this.status = doc.createElement('div');
    this.status.className = 'media-picker-status';
    this.status.setAttribute('aria-live', 'polite');
    this.root.appendChild(this.status);

    (container ?? doc.body).appendChild(this.root);
  }

  /** Attach DOM listeners. */
  bindEvents() {
    this.onClose = () => this.close();
    this.closeButton.addEventListener('click', this.onClose);

    this.onTabClick = (event) => {
      const button = event.target?.closest?.('[data-tab]');
      if (!button) return;
      this.setTab(button.dataset.tab);
    };
    this.tabs.addEventListener('click', this.onTabClick);

    this.onSearch = () => {
      this.query = this.search.value ?? '';
      void this.reload();
    };
    this.search.addEventListener('input', this.onSearch);

    this.onItemClick = (event) => {
      const item = event.target?.closest?.('[data-media-id]');
      if (!item) return;
      this.insert(item.dataset.mediaId, item.dataset.mediaKind);
    };
    this.grid.addEventListener('click', this.onItemClick);

    this.onScroll = () => {
      const el = this.grid;
      if (el.scrollHeight - el.scrollTop - el.clientHeight < 40) {
        void this.loadMore();
      }
    };
    this.grid.addEventListener('scroll', this.onScroll);
  }

  /** Switch to the Img ('img') or Vid ('vid') tab. */
  setTab(tabId) {
    const tab = MEDIA_PICKER_TABS.find((t) => t.id === tabId) ? tabId : 'img';
    this.activeTab = tab;
    for (const [id, button] of this.tabButtons) {
      button.setAttribute('aria-selected', id === tab ? 'true' : 'false');
      button.classList.toggle('is-active', id === tab);
    }
    void this.reload();
  }

  /** Show the modal and load the first page of the active tab. */
  async show() {
    this.open = true;
    this.root.hidden = false;
    this.root.classList.add('is-open');
    await this.reload();
    return this;
  }

  /** Hide the modal. */
  close() {
    this.open = false;
    this.root.hidden = true;
    this.root.classList.remove('is-open');
  }

  /** Reset the list and load the first page. */
  async reload() {
    this.offset = 0;
    this.items = [];
    this.exhausted = false;
    this.grid.innerHTML = '';
    await this.loadMore();
  }

  /** Fetch the next page of media items (infinite scroll). */
  async loadMore() {
    if (this.loading || this.exhausted) return this.items;
    this.loading = true;
    this.setStatus('Loading…');
    const tab = MEDIA_PICKER_TABS.find((t) => t.id === this.activeTab);
    const params = new URLSearchParams();
    params.set('type', this.activeTab);
    params.set('limit', String(this.pageSize));
    params.set('offset', String(this.offset));
    if (this.query) params.set('q', this.query);
    const url = `${this.libraryEndpoint}?${params.toString()}`;
    try {
      const response = await this.fetchImpl(url, {
        method: 'GET',
        credentials: 'include',
        headers: { accept: 'application/json' },
      });
      if (!response || !response.ok) {
        throw new Error(`Failed to load media (${response ? response.status : 'network error'})`);
      }
      const payload = await response.json();
      const items = Array.isArray(payload) ? payload : (payload?.media ?? payload?.items ?? []);
      this.offset += items.length;
      if (items.length < this.pageSize) this.exhausted = true;
      this.items = this.items.concat(items);
      this.renderItems();
      this.lastError = null;
      this.setStatus(this.items.length ? '' : 'No media found');
    } catch (error) {
      this.lastError = error;
      this.setStatus(error?.message || 'Failed to load media');
    } finally {
      this.loading = false;
    }
    return this.items;
  }

  /** Render the loaded items as a thumbnail grid. */
  renderItems() {
    const doc = this.document;
    this.grid.innerHTML = '';
    for (const item of this.items) {
      const kind = item.kind ?? (this.activeTab === 'vid' ? 'vid' : 'img');
      const button = doc.createElement('button');
      button.type = 'button';
      button.className = 'media-picker-item';
      button.dataset.mediaId = item.id;
      button.dataset.mediaKind = kind;
      button.title = item.title || item.id;

      const thumb = doc.createElement('img');
      thumb.className = 'media-picker-thumb';
      thumb.src = item.thumbUrl || item.url || '';
      thumb.alt = item.title || '';
      thumb.loading = 'lazy';
      button.appendChild(thumb);

      const label = doc.createElement('span');
      label.className = 'media-picker-item-title';
      label.textContent = item.title || item.id;
      button.appendChild(label);

      this.grid.appendChild(button);
    }
  }

  /** Set the status line text. */
  setStatus(text) {
    this.status.textContent = text ?? '';
  }

  /**
   * Insert the Markdown reference for a media item at the editor cursor.
   * @param {string} id
   * @param {'img'|'vid'} [kind]
   * @returns {string} the inserted Markdown
   */
  insert(id, kind) {
    const mediaKind = kind ?? this.activeTab;
    const item = this.items.find((i) => String(i.id) === String(id)) ?? { id };
    const alt = this.altFromTitle ? mediaAltText(mediaKind, item) : (mediaKind === 'vid' ? 'Video' : 'Image');
    const markdown = `![${alt}](media:${mediaKind}:${id})`;
    if (this.editor && typeof this.editor.insertTextAtCursor === 'function') {
      this.editor.insertTextAtCursor(markdown);
    }
    this.close();
    return markdown;
  }

  /**
   * Fetch the "Used in" back-references of a media item.
   * @param {string} id
   * @param {'img'|'vid'} [kind]
   * @returns {Promise<Array<{docPath:string,version:string}>>}
   */
  async usedIn(id, kind = this.activeTab) {
    const params = new URLSearchParams();
    params.set('id', String(id));
    params.set('type', kind);
    const response = await this.fetchImpl(`${this.usedInEndpoint}?${params.toString()}`, {
      method: 'GET',
      credentials: 'include',
      headers: { accept: 'application/json' },
    });
    if (!response || !response.ok) return [];
    const payload = await response.json();
    return Array.isArray(payload) ? payload : [];
  }
}

/**
 * Create a media picker.
 * @param {object} options see {@link MediaPicker}
 * @returns {MediaPicker}
 */
export function createMediaPicker(options = {}) {
  return new MediaPicker(options);
}

/**
 * Mount a media picker for an editor and wire the editor's "Insert Media"
 * toolbar button to it.
 * @param {object} editor a MarkdownEditor instance
 * @param {object} [options]
 * @returns {MediaPicker}
 */
export function mountMediaPicker(editor, options = {}) {
  const picker = createMediaPicker({ ...options, editor });
  editor.mediaPicker = picker;
  if (typeof editor.openMediaPicker === 'function') {
    editor.openMediaPicker = () => picker.show();
  }
  return picker;
}

export default MediaPicker;
