// US0282: Markdown editor with live preview (textarea-based).
//
// NO REUSE: the ready tools for this card are gridsight/public/js/workbook-toolbar.mjs
// (a spreadsheet share-link toolbar) and public/img/editor.mjs (initImgEditor, which
// wires the Img capture panel into a toolbar). Neither renders Markdown or provides a
// live preview pane, so this module is written against src/docs/markdown.mjs (US0281),
// which is imported dynamically as the card requires.
//
// Markdown is the single source of truth: the textarea holds the source, the preview
// is derived from it via markdown.parse(markdown).html, and there is no HTML->Markdown
// serializer anywhere in this file.

/** Debounce delay (ms) for re-rendering the preview while typing. */
export const EDITOR_DEBOUNCE_MS = 150;

/** Default API prefix used to load/save a documentation page. */
export const EDITOR_DEFAULT_ENDPOINT = '/api/docs';

/**
 * Toolbar actions. `prefix`/`suffix` wrap the current selection; when nothing is
 * selected the `placeholder` text is inserted between them.
 */
export const EDITOR_TOOLBAR_ACTIONS = [
  { id: 'heading', label: 'Heading', prefix: '## ', suffix: '', placeholder: 'Heading', syntax: '## Heading' },
  { id: 'bold', label: 'Bold', prefix: '**', suffix: '**', placeholder: 'bold', syntax: '**bold**' },
  { id: 'italic', label: 'Italic', prefix: '*', suffix: '*', placeholder: 'italic', syntax: '*italic*' },
  { id: 'code', label: 'Code', prefix: '`', suffix: '`', placeholder: 'code', syntax: '`code`' },
];

const MARKDOWN_MODULE_URL = new URL('../../src/docs/markdown.mjs', import.meta.url).href;

/** Default endpoint of the media library API used to resolve `media:` refs. */
export const EDITOR_MEDIA_LIBRARY_ENDPOINT = '/api/media/library';

/** Matches a `media:img:<id>` / `media:vid:<id>` reference in Markdown. */
const MEDIA_REF_IN_MARKDOWN_RE = /media:(?:img|vid):[A-Za-z0-9._-]+/;

/**
 * Load the Markdown parser module (src/docs/markdown.mjs) via dynamic import.
 * @returns {Promise<{parse:(markdown:string)=>{html:string}}>}
 */
export async function loadMarkdownModule() {
  const mod = await import(MARKDOWN_MODULE_URL);
  return mod;
}

/**
 * Extract Markdown text from an API payload.
 * @param {any} payload
 * @returns {string}
 */
export function extractMarkdown(payload) {
  if (payload == null) return '';
  if (typeof payload === 'string') return payload;
  const entry = payload.entry ?? payload.page ?? payload.doc ?? payload;
  if (typeof entry === 'string') return entry;
  if (entry && typeof entry === 'object') {
    for (const key of ['markdown', 'content', 'body', 'source', 'text']) {
      if (typeof entry[key] === 'string') return entry[key];
    }
  }
  if (typeof payload.markdown === 'string') return payload.markdown;
  return '';
}

/**
 * Markdown editor with a textarea source pane and a read-only live preview pane.
 */
export class MarkdownEditor {
  /**
   * @param {HTMLElement} container element carrying the `data-editor` attribute
   * @param {object} [options]
   * @param {string} [options.endpoint] API prefix/path used to load and save the page
   * @param {string} [options.pageId] id appended to the endpoint when present
   * @param {string} [options.markdown] initial Markdown (skips the initial fetch)
   * @param {Function} [options.fetchImpl] fetch implementation (injectable for tests)
   * @param {number} [options.debounceMs]
   * @param {Function} [options.parse] Markdown parser override (defaults to src/docs/markdown.mjs)
   */
  constructor(container, options = {}) {
    if (!container) throw new Error('MarkdownEditor needs a container element');
    this.container = container;
    this.options = options;
    this.endpoint = options.endpoint || container.getAttribute('data-endpoint') || EDITOR_DEFAULT_ENDPOINT;
    this.pageId = options.pageId ?? container.getAttribute('data-page-id') ?? null;
    this.debounceMs = Number.isFinite(options.debounceMs) ? options.debounceMs : EDITOR_DEBOUNCE_MS;
    this.fetchImpl = options.fetchImpl || ((...args) => globalThis.fetch(...args));
    this.parseFn = options.parse || null;
    this.mediaLibraryEndpoint = options.mediaLibraryEndpoint || EDITOR_MEDIA_LIBRARY_ENDPOINT;
    this.mediaLibrary = options.mediaLibrary || null;
    this.mediaLibraryPromise = null;
    this.mediaPicker = null;
    this.timer = null;
    this.destroyed = false;
    this.lastError = null;

    this.buildDom();
    this.bindEvents();
  }

  /** Build the toolbar + two panes inside the container. */
  buildDom() {
    const doc = this.container.ownerDocument;
    this.container.classList.add('editor-shell');
    this.container.innerHTML = '';

    this.toolbar = doc.createElement('div');
    this.toolbar.className = 'editor-toolbar';
    this.toolbar.setAttribute('role', 'toolbar');
    this.toolbar.setAttribute('aria-label', 'Markdown formatting');

    this.buttons = new Map();
    for (const action of EDITOR_TOOLBAR_ACTIONS) {
      const button = doc.createElement('button');
      button.type = 'button';
      button.className = 'editor-tool';
      button.dataset.action = action.id;
      button.textContent = action.label;
      button.addEventListener('click', () => this.insertSyntax(action));
      this.toolbar.appendChild(button);
      this.buttons.set(action.id, button);
    }
    this.container.appendChild(this.toolbar);

    // "Insert Media" opens the media picker (US0283). It is not part of
    // EDITOR_TOOLBAR_ACTIONS because it does not insert Markdown syntax.
    this.mediaButton = doc.createElement('button');
    this.mediaButton.type = 'button';
    this.mediaButton.className = 'editor-tool editor-tool-media';
    this.mediaButton.dataset.action = 'media';
    this.mediaButton.textContent = 'Insert Media';
    this.mediaButton.addEventListener('click', () => this.openMediaPicker());
    this.toolbar.appendChild(this.mediaButton);

    this.panes = doc.createElement('div');
    this.panes.className = 'editor-panes';

    this.textarea = doc.createElement('textarea');
    this.textarea.className = 'editor-source';
    this.textarea.setAttribute('aria-label', 'Markdown source');
    this.textarea.readOnly = false;

    this.preview = doc.createElement('div');
    this.preview.className = 'editor-preview';
    this.preview.setAttribute('aria-live', 'polite');
    this.preview.setAttribute('aria-label', 'Markdown preview');

    this.panes.appendChild(this.textarea);
    this.panes.appendChild(this.preview);
    this.container.appendChild(this.panes);
  }

  /** Attach DOM listeners. */
  bindEvents() {
    this.onInput = () => this.scheduleRender();
    this.onScroll = () => this.syncScroll();
    this.textarea.addEventListener('input', this.onInput);
    this.textarea.addEventListener('scroll', this.onScroll);
  }

  /** Remove listeners and pending timers. */
  destroy() {
    this.destroyed = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.textarea.removeEventListener('input', this.onInput);
    this.textarea.removeEventListener('scroll', this.onScroll);
  }

  /** The URL used for load/save requests. */
  get url() {
    if (!this.pageId) return this.endpoint;
    return `${this.endpoint.replace(/\/$/, '')}/${encodeURIComponent(this.pageId)}`;
  }

  /**
   * Load the Markdown source: from `options.markdown` when given, otherwise from the API.
   * @returns {Promise<string>} the loaded Markdown
   */
  async load() {
    if (typeof this.options.markdown === 'string') {
      this.setMarkdown(this.options.markdown);
      await this.renderNow();
      return this.getMarkdown();
    }
    const response = await this.fetchImpl(this.url, {
      method: 'GET',
      credentials: 'include',
      headers: { accept: 'application/json' },
    });
    if (!response || !response.ok) {
      const status = response ? response.status : 'network error';
      throw new Error(`Failed to load Markdown (${status})`);
    }
    const contentType = response.headers?.get?.('content-type') || '';
    let markdown;
    if (contentType.includes('application/json')) {
      markdown = extractMarkdown(await response.json());
    } else {
      markdown = await response.text();
    }
    this.setMarkdown(markdown);
    await this.renderNow();
    return this.getMarkdown();
  }

  /**
   * Save the current Markdown source through the API.
   * @returns {Promise<any>} the parsed JSON response (or null when there is no API)
   */
  async save() {
    if (this.options.save === false) return null;
    const response = await this.fetchImpl(this.url, {
      method: 'PUT',
      credentials: 'include',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ markdown: this.getMarkdown() }),
    });
    if (!response || !response.ok) {
      const status = response ? response.status : 'network error';
      throw new Error(`Failed to save Markdown (${status})`);
    }
    if (typeof response.json === 'function') {
      try {
        return await response.json();
      } catch {
        return null;
      }
    }
    return null;
  }

  /** Current Markdown source (the textarea is the single source of truth). */
  getMarkdown() {
    return this.textarea.value;
  }

  /**
   * Replace the Markdown source.
   * @param {string} markdown
   */
  setMarkdown(markdown) {
    this.textarea.value = String(markdown ?? '');
  }

  /** Schedule a debounced preview re-render. */
  scheduleRender() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.renderNow();
    }, this.debounceMs);
  }

  /**
   * Render the preview from the current Markdown source.
   * @returns {Promise<string>} the rendered HTML
   */
  async renderNow() {
    if (this.destroyed) return '';
    const parse = this.parseFn || (await loadMarkdownModule()).parse;
    const markdown = this.getMarkdown();
    try {
      const mediaLibrary = await this.mediaLibraryFor(markdown);
      const result = parse(markdown, { mediaLibrary });
      const html = typeof result === 'string' ? result : result.html;
      this.preview.innerHTML = html;
      this.lastError = null;
      this.container.removeAttribute('data-editor-error');
      return html;
    } catch (error) {
      this.lastError = error;
      this.preview.innerHTML = '';
      const message = doc_createError(this.container.ownerDocument, error);
      this.preview.appendChild(message);
      this.container.setAttribute('data-editor-error', 'true');
      return '';
    }
  }

  /**
   * Insert Markdown syntax at the current cursor position of the textarea.
   * When text is selected it is wrapped in the syntax; otherwise the syntax
   * (with its placeholder text) is inserted at the caret.
   * @param {string|{prefix?:string,suffix?:string,placeholder?:string,syntax?:string}} syntax
   * @returns {string} the new textarea value
   */
  insertSyntax(syntax) {
    const action = typeof syntax === 'string'
      ? { prefix: '', suffix: '', placeholder: syntax, syntax }
      : (syntax || {});
    const prefix = action.prefix ?? '';
    const suffix = action.suffix ?? '';
    const start = this.textarea.selectionStart ?? this.textarea.value.length;
    const end = this.textarea.selectionEnd ?? start;
    const value = this.textarea.value;
    const selected = value.slice(start, end);
    const inner = selected || (action.placeholder ?? '');
    const text = `${prefix}${inner}${suffix}`;
    this.textarea.value = value.slice(0, start) + text + value.slice(end);
    const caret = start + text.length;
    this.textarea.setSelectionRange(caret, caret);
    this.textarea.focus();
    this.scheduleRender();
    return this.textarea.value;
  }

  /**
   * Insert plain text at the current cursor position of the textarea,
   * replacing the current selection.
   * @param {string} text
   * @returns {string} the new textarea value
   */
  insertTextAtCursor(text) {
    const value = this.textarea.value;
    const start = this.textarea.selectionStart ?? value.length;
    const end = this.textarea.selectionEnd ?? start;
    const inserted = String(text ?? '');
    this.textarea.value = value.slice(0, start) + inserted + value.slice(end);
    const caret = start + inserted.length;
    this.textarea.setSelectionRange(caret, caret);
    this.textarea.focus();
    this.scheduleRender();
    return this.textarea.value;
  }

  /**
   * Open the media picker (US0283). The picker is created on first use.
   * @returns {Promise<object>} the media picker instance
   */
  async openMediaPicker() {
    if (!this.mediaPicker) {
      const { mountMediaPicker } = await import('./media-picker.mjs');
      mountMediaPicker(this, {
        container: this.container.ownerDocument.body,
        fetchImpl: this.fetchImpl,
      });
    }
    await this.mediaPicker.show();
    return this.mediaPicker;
  }

  /**
   * The media library used to resolve `media:` references.
   * The library is only fetched when the Markdown actually contains a
   * `media:` reference.
   * @param {string} markdown
   * @returns {Promise<Array>}
   */
  async mediaLibraryFor(markdown) {
    if (!MEDIA_REF_IN_MARKDOWN_RE.test(String(markdown ?? ''))) {
      return this.mediaLibrary ?? [];
    }
    if (this.mediaLibrary) return this.mediaLibrary;
    if (!this.mediaLibraryPromise) {
      this.mediaLibraryPromise = this.fetchMediaLibrary();
    }
    return this.mediaLibraryPromise;
  }

  /** Fetch the media library from the API (cached). */
  async fetchMediaLibrary() {
    try {
      const response = await this.fetchImpl(this.mediaLibraryEndpoint, {
        method: 'GET',
        credentials: 'include',
        headers: { accept: 'application/json' },
      });
      if (!response || !response.ok) return [];
      const payload = await response.json();
      if (Array.isArray(payload)) return payload;
      return payload?.media ?? payload?.items ?? [];
    } catch {
      return [];
    }
  }

  /** Proportionally sync the preview scroll position with the textarea scroll position. */
  syncScroll() {
    const source = this.textarea;
    const sourceRange = source.scrollHeight - source.clientHeight;
    const targetRange = this.preview.scrollHeight - this.preview.clientHeight;
    if (sourceRange <= 0 || targetRange <= 0) return;
    this.preview.scrollTop = (source.scrollTop / sourceRange) * targetRange;
  }
}

function doc_createError(doc, error) {
  const node = doc.createElement('pre');
  node.className = 'editor-error';
  node.textContent = error?.message ? String(error.message) : String(error);
  return node;
}

/**
 * Create and mount an editor on a container.
 * @param {HTMLElement} container
 * @param {object} [options]
 * @returns {MarkdownEditor}
 */
export function createEditor(container, options = {}) {
  return new MarkdownEditor(container, options);
}

/**
 * Mount editors on every `[data-editor]` element inside `root`.
 * @param {ParentNode} [root]
 * @param {object} [options]
 * @returns {Promise<MarkdownEditor[]>}
 */
export async function mountEditors(root = globalThis.document, options = {}) {
  if (!root || typeof root.querySelectorAll !== 'function') return [];
  const editors = [];
  for (const container of root.querySelectorAll('[data-editor]')) {
    const editor = createEditor(container, options);
    editors.push(editor);
    try {
      await editor.load();
    } catch (error) {
      editor.lastError = error;
    }
  }
  return editors;
}

if (typeof globalThis.document !== 'undefined') {
  if (globalThis.document.readyState === 'loading') {
    globalThis.document.addEventListener('DOMContentLoaded', () => {
      void mountEditors(globalThis.document);
    });
  } else {
    void mountEditors(globalThis.document);
  }
}

export default MarkdownEditor;
