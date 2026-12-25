// US0392: styles toolbar dropdown (Normal, Heading 1-3, Title, Quote, Code).
//
// Adapted from module:portalforge/public/js/guide-step-editor.mjs (US0284):
// the toolbar control is created directly, carries a `data-action`, wires its
// own listener and is inserted into the editor toolbar.
//
// The style definitions come from the style registry built by US0391
// (src/editor/styles/registry.mjs).

import {
  STYLE_SLUGS,
  attachEditorIntegration,
  getCurrentParagraphStyle,
  getCurrentParagraphStyleSlug,
  styleName,
} from './editor-integration.mjs';

/** The seven paragraph styles offered by the dropdown, in order. */
export const STYLES_DROPDOWN_OPTIONS = Object.freeze([
  { value: 'normal', label: 'Normal', name: 'Normal' },
  { value: 'heading-1', label: 'Heading 1', name: 'Heading 1' },
  { value: 'heading-2', label: 'Heading 2', name: 'Heading 2' },
  { value: 'heading-3', label: 'Heading 3', name: 'Heading 3' },
  { value: 'title', label: 'Title', name: 'Title' },
  { value: 'quote', label: 'Quote', name: 'Quote' },
  { value: 'code', label: 'Code', name: 'Code' },
]);

/** Id of the dropdown element created by render(). */
export const STYLES_DROPDOWN_ID = 'editor-styles-dropdown';

/**
 * Create the styles dropdown for an editor.
 *
 * The dropdown is appended to the end of the toolbar, i.e. after the existing
 * formatting buttons (bold / italic / underline).
 *
 * @param {object} editor - The editor instance (document, toolbar, surface).
 * @returns {HTMLSelectElement} The dropdown element.
 */
export function render(editor) {
  const doc = editor.document;
  attachEditorIntegration(editor);

  const select = doc.createElement('select');
  select.id = STYLES_DROPDOWN_ID;
  select.className = 'editor-tool editor-styles-dropdown';
  select.dataset.action = 'paragraph-style';
  select.setAttribute('aria-label', 'Paragraph style');
  select.setAttribute('title', 'Paragraph style');

  for (const option of STYLES_DROPDOWN_OPTIONS) {
    const element = doc.createElement('option');
    element.value = option.value;
    element.textContent = option.label;
    element.dataset.styleName = option.name;
    select.appendChild(element);
  }

  // Keep the caret in the document when the dropdown is clicked.
  select.addEventListener('mousedown', (event) => event.preventDefault());

  select.addEventListener('change', (event) => {
    const target = event.target;
    const name = styleName(target.value) ?? target.value;
    if (typeof editor.applyParagraphStyle === 'function') {
      editor.applyParagraphStyle(name);
    }
    update(editor);
  });

  editor.toolbar.appendChild(select);
  editor.stylesDropdown = select;
  update(editor);
  return select;
}

/**
 * Update the dropdown so it shows the style of the paragraph at the cursor.
 * @param {object} editor
 * @returns {string|null} The style name now shown.
 */
export function update(editor) {
  const select = editor?.stylesDropdown ?? editor?.toolbar?.querySelector(`#${STYLES_DROPDOWN_ID}`);
  if (!select) return null;
  const slug = getCurrentParagraphStyleSlug(editor);
  if (slug && [...select.options].some((option) => option.value === slug)) {
    select.value = slug;
  }
  const name = getCurrentParagraphStyle(editor);
  if (name) select.dataset.currentStyle = name;
  return name;
}

/**
 * Wire the dropdown to the editor: create it and keep it in sync with the
 * selection.
 * @param {object} editor
 * @returns {HTMLSelectElement}
 */
export function initStylesToolbar(editor) {
  const select = render(editor);
  const doc = editor.document;
  const onSelectionChange = () => update(editor);
  doc.addEventListener('selectionchange', onSelectionChange);
  editor.onStylesToolbarDispose = () => doc.removeEventListener('selectionchange', onSelectionChange);
  return select;
}

export { STYLE_SLUGS };
export default { render, update, initStylesToolbar, STYLES_DROPDOWN_OPTIONS, STYLES_DROPDOWN_ID };
