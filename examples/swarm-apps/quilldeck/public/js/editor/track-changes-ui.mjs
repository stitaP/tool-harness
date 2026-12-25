// NO REUSE: module:portalforge/public/js/media-picker.mjs is a Markdown media-library modal, unrelated to revision marks.
// QuillDeck track changes UI (US0395).
// Renders recorded revisions (insert/delete) as coloured marks with author
// tooltips and floating Accept / Reject buttons, and wires those buttons to
// the track-changes session.
//
// Reuses the revision data structure from src/document/track-changes.ts
// (ChangeRecord: changeId, type, text, timestamp, position) and its
// markAttributes()/renderChangeMark() helpers via the shared constants below.
// The session module (US0386) records changes only; accept/reject live here
// and are delegated to the session when it exposes acceptRevision/rejectRevision.

import {
  markAttributes,
  CHANGE_ID_ATTRIBUTE as SESSION_CHANGE_ID_ATTRIBUTE,
  CHANGE_TYPE_ATTRIBUTE as SESSION_CHANGE_TYPE_ATTRIBUTE,
} from '../../../src/document/track-changes.ts';

/** CSS class for insertion marks. */
export const INSERT_CLASS = 'qdc-insert';
/** CSS class for deletion marks. */
export const DELETE_CLASS = 'qdc-delete';
/** CSS class for the wrapper holding a mark plus its action buttons. */
export const REVISION_CLASS = 'qdc-revision';
/** CSS class for the floating accept/reject button group. */
export const ACTIONS_CLASS = 'qdc-revision-actions';
/** Attribute carrying the change id on marks and buttons. */
export const CHANGE_ID_ATTRIBUTE = SESSION_CHANGE_ID_ATTRIBUTE;
/** Attribute carrying the change type on marks. */
export const CHANGE_TYPE_ATTRIBUTE = SESSION_CHANGE_TYPE_ATTRIBUTE;
/** Attribute carrying the author name on marks. */
export const AUTHOR_ATTRIBUTE = 'data-author';
/** Attribute carrying the action (accept/reject) on buttons. */
export const ACTION_ATTRIBUTE = 'data-qdc-action';

/**
 * Default author colour palette.
 * TODO_OWNER: confirm the author colour palette with the owner.
 */
export const AUTHOR_COLORS = Object.freeze([
  '#c0392b',
  '#1f6feb',
  '#8250df',
  '#1a7f37',
  '#bf8700',
  '#0b7285',
]);

/** Fallback author name when a change carries none. */
export const UNKNOWN_AUTHOR = 'Unknown';

/**
 * Stable colour for an author name.
 * @param {string} author
 * @param {string[]} [palette]
 * @returns {string} hex colour
 */
export function authorColor(author, palette = AUTHOR_COLORS) {
  const name = String(author ?? UNKNOWN_AUTHOR);
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  }
  const colors = palette.length ? palette : AUTHOR_COLORS;
  return colors[hash % colors.length];
}

/** Escape HTML special characters in text content. */
export function escapeHtml(text) {
  const AMP = String.fromCharCode(38);
  const LT = String.fromCharCode(60);
  const GT = String.fromCharCode(62);
  const QUOT = String.fromCharCode(34);
  const APOS = String.fromCharCode(39);
  return String(text ?? '')
    .replace(/&/g, AMP + 'amp;')
    .replace(/</g, LT + 'lt;')
    .replace(/>/g, GT + 'gt;')
    .replace(/"/g, QUOT + 'quot;')
    .replace(/'/g, APOS + '#39;');
}

/**
 * Attributes for one rendered revision mark.
 * @param {{changeId: string, type: 'insert'|'delete', author?: string}} change
 * @param {{palette?: string[]}} [options]
 */
export function revisionMarkAttributes(change, options = {}) {
  const author = change.author ?? UNKNOWN_AUTHOR;
  const base = markAttributes(change, {
    insertClass: INSERT_CLASS,
    deleteClass: DELETE_CLASS,
  });
  return {
    class: base.class,
    [CHANGE_ID_ATTRIBUTE]: base[CHANGE_ID_ATTRIBUTE],
    [CHANGE_TYPE_ATTRIBUTE]: base[CHANGE_TYPE_ATTRIBUTE],
    [AUTHOR_ATTRIBUTE]: author,
    title: `${change.type === 'delete' ? 'Deleted' : 'Inserted'} by ${author}`,
    style: `color: ${authorColor(author, options.palette)};`,
  };
}

/**
 * Render the accept/reject button group for one revision.
 * @param {{changeId: string}} change
 */
export function renderRevisionActions(change) {
  return (
    `<span class="${ACTIONS_CLASS}" ${CHANGE_ID_ATTRIBUTE}="${escapeHtml(change.changeId)}">` +
    `<button type="button" class="qdc-accept" ${ACTION_ATTRIBUTE}="accept" ${CHANGE_ID_ATTRIBUTE}="${escapeHtml(change.changeId)}" aria-label="Accept change">Accept</button>` +
    `<button type="button" class="qdc-reject" ${ACTION_ATTRIBUTE}="reject" ${CHANGE_ID_ATTRIBUTE}="${escapeHtml(change.changeId)}" aria-label="Reject change">Reject</button>` +
    '</span>'
  );
}

/**
 * Render revision marks as an HTML string.
 * @param {Array<{changeId: string, type: 'insert'|'delete', text: string, author?: string}>} changes
 * @param {{palette?: string[]}} [options]
 * @returns {string} HTML string
 */
export function renderRevisionMarks(changes, options = {}) {
  if (!Array.isArray(changes)) return '';
  return changes
    .map((change) => {
      const attrs = revisionMarkAttributes(change, options);
      const attrString = Object.entries(attrs)
        .map(([key, value]) => `${key}="${escapeHtml(value)}"`)
        .join(' ');
      return (
        `<span class="${REVISION_CLASS}">` +
        `<span ${attrString}>${escapeHtml(change.text)}</span>` +
        renderRevisionActions(change) +
        '</span>'
      );
    })
    .join('');
}

/**
 * Wrap the text of each change inside `surface` with a revision mark.
 * Existing marks are removed first so rendering is idempotent.
 *
 * @param {HTMLElement} surface editing surface
 * @param {Array<{changeId: string, type: 'insert'|'delete', text: string, author?: string}>} changes
 * @param {{palette?: string[], doc?: Document}} [options]
 * @returns {Map<string, HTMLElement>} map of changeId -> mark element
 */
export function applyRevisionMarks(surface, changes, options = {}) {
  const doc = options.doc ?? surface.ownerDocument;
  const marks = new Map();
  if (!surface || !doc) return marks;
  clearRevisionMarks(surface);
  for (const change of Array.isArray(changes) ? changes : []) {
    const element = wrapText(surface, change, doc, options);
    if (element) marks.set(change.changeId, element);
  }
  return marks;
}

/** Remove every revision mark (and its action buttons) from the surface. */
export function clearRevisionMarks(surface) {
  if (!surface) return;
  for (const wrapper of Array.from(
    surface.querySelectorAll(`.${REVISION_CLASS}`),
  )) {
    const mark = wrapper.querySelector(`[${CHANGE_ID_ATTRIBUTE}]`);
    const text = mark ? mark.textContent : '';
    wrapper.replaceWith(doc_createTextNode(surface, text));
  }
}

function doc_createTextNode(surface, text) {
  return surface.ownerDocument.createTextNode(text);
}

/**
 * Find the first text node containing `text` and wrap it in a mark element.
 */
function wrapText(surface, change, doc, options) {
  const needle = change.text ?? '';
  if (!needle) return null;
  const walker = doc.createTreeWalker(surface, 4 /* NodeFilter.SHOW_TEXT */);
  let node = walker.nextNode();
  while (node) {
    if (!node.parentElement?.closest(`.${REVISION_CLASS}`)) {
      const index = node.nodeValue.indexOf(needle);
      if (index !== -1) {
        const before = node.nodeValue.slice(0, index);
        const after = node.nodeValue.slice(index + needle.length);
        const attrs = revisionMarkAttributes(change, options);
        const mark = doc.createElement('span');
        for (const [key, value] of Object.entries(attrs))
          mark.setAttribute(key, value);
        mark.textContent = needle;
        const wrapper = doc.createElement('span');
        wrapper.className = REVISION_CLASS;
        wrapper.setAttribute(CHANGE_ID_ATTRIBUTE, change.changeId);
        wrapper.appendChild(mark);
        wrapper.insertAdjacentHTML('beforeend', renderRevisionActions(change));
        const parent = node.parentNode;
        if (before) parent.insertBefore(doc.createTextNode(before), node);
        parent.insertBefore(wrapper, node);
        if (after) parent.insertBefore(doc.createTextNode(after), node);
        parent.removeChild(node);
        return mark;
      }
    }
    node = walker.nextNode();
  }
  return null;
}

/**
 * Track changes UI controller.
 *
 * Subscribes to a track-changes session (any object exposing getChanges() and
 * optionally subscribe(cb) / onChange(cb) / acceptRevision(id) /
 * rejectRevision(id)) and renders the revisions into a surface.
 */
export class TrackChangesUI {
  /**
   * @param {{session?: object, surface: HTMLElement, doc?: Document, palette?: string[]}} options
   */
  constructor(options = {}) {
    this.session = options.session ?? null;
    this.surface = options.surface ?? null;
    this.doc = options.doc ?? this.surface?.ownerDocument ?? null;
    this.palette = options.palette ?? AUTHOR_COLORS;
    this.marks = new Map();
    this.listeners = new Set();
    this.onClick = (event) => this.handleClick(event);
    if (this.surface) this.surface.addEventListener('click', this.onClick);
    this.subscribe();
  }

  /** Subscribe to session change notifications when the session supports it. */
  subscribe() {
    const session = this.session;
    if (!session) return;
    if (typeof session.subscribe === 'function') {
      session.subscribe(() => this.render());
    } else if (typeof session.onChange === 'function') {
      session.onChange(() => this.render());
    }
  }

  /** Current revisions from the session (empty when no session). */
  getChanges() {
    if (!this.session || typeof this.session.getChanges !== 'function')
      return [];
    return this.session.getChanges() ?? [];
  }

  /** Render all current revisions into the surface. */
  render() {
    if (!this.surface) return this.marks;
    this.marks = applyRevisionMarks(this.surface, this.getChanges(), {
      palette: this.palette,
      doc: this.doc,
    });
    this.emit();
    return this.marks;
  }

  /** Register a listener called after every render/accept/reject. */
  onUpdate(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  emit() {
    for (const listener of this.listeners) listener(this);
  }

  /** Handle a click on an accept/reject button. */
  handleClick(event) {
    const target = event.target?.closest?.(`[${ACTION_ATTRIBUTE}]`);
    if (!target) return;
    const action = target.getAttribute(ACTION_ATTRIBUTE);
    const changeId = target.getAttribute(CHANGE_ID_ATTRIBUTE);
    if (!changeId) return;
    if (action === 'accept') this.acceptRevision(changeId);
    else if (action === 'reject') this.rejectRevision(changeId);
  }

  /**
   * Accept a revision: insertions stay as plain text, deletions are removed.
   * @param {string} changeId
   */
  acceptRevision(changeId) {
    const change = this.findChange(changeId);
    if (!change) return false;
    const mark = this.marks.get(changeId);
    if (mark) {
      const wrapper = mark.closest(`.${REVISION_CLASS}`) ?? mark;
      if (change.type === 'delete') wrapper.remove();
      else replaceWithText(wrapper, mark.textContent);
    }
    this.marks.delete(changeId);
    if (typeof this.session?.acceptRevision === 'function') {
      this.session.acceptRevision(changeId);
    }
    this.emit();
    return true;
  }

  /**
   * Reject a revision: insertions are removed, deletions are restored as text.
   * @param {string} changeId
   */
  rejectRevision(changeId) {
    const change = this.findChange(changeId);
    if (!change) return false;
    const mark = this.marks.get(changeId);
    if (mark) {
      const wrapper = mark.closest(`.${REVISION_CLASS}`) ?? mark;
      if (change.type === 'insert') wrapper.remove();
      else replaceWithText(wrapper, mark.textContent);
    }
    this.marks.delete(changeId);
    if (typeof this.session?.rejectRevision === 'function') {
      this.session.rejectRevision(changeId);
    }
    this.emit();
    return true;
  }

  findChange(changeId) {
    return this.getChanges().find((change) => change.changeId === changeId);
  }

  /** Detach listeners. */
  destroy() {
    if (this.surface) this.surface.removeEventListener('click', this.onClick);
    this.listeners.clear();
  }
}

/** Replace a revision wrapper with its plain text content (mark kept as text). */
function replaceWithText(wrapper, text) {
  const parent = wrapper.parentNode;
  if (!parent) return;
  parent.replaceChild(wrapper.ownerDocument.createTextNode(text), wrapper);
}

/**
 * Create and mount a track changes UI.
 * @param {{session?: object, surface: HTMLElement, doc?: Document, palette?: string[]}} options
 */
export function createTrackChangesUI(options = {}) {
  const ui = new TrackChangesUI(options);
  ui.render();
  return ui;
}

export default TrackChangesUI;
