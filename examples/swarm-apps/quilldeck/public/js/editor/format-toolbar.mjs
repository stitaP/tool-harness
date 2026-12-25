// NO REUSE: module:gridsight/src/io/print.ts generates a standalone print/PDF
// view; it contains no formatting-toolbar logic to import or copy here.
//
// US0393: direct formatting controls for the QuillDeck contenteditable editor.
//
// Character formatting (font family, font size, text colour) is applied to the
// selected runs by wrapping the selected contents in a <span style="...">.
// Paragraph formatting (alignment, line spacing) is applied to every paragraph
// touched by the selection through the block's inline style.
//
// The paragraph helpers (selectedBlocks / blockOf) come from
// public/js/editor/editor-integration.mjs (US0392); the editor itself is
// public/js/editor.mjs, whose applyInlineFormatting only toggles
// bold/italic/underline and therefore cannot express direct formatting.

import {
  attachEditorIntegration,
  getSelectionFormat,
  selectedBlocks,
} from './editor-integration.mjs';

/** Id of the toolbar container created by render(). */
export const FORMAT_TOOLBAR_ID = 'editor-format-toolbar';

/** Id of the font family <select>. */
export const FONT_FAMILY_SELECT_ID = 'editor-font-family';

/** Id of the font size <input type="number">. */
export const FONT_SIZE_INPUT_ID = 'editor-font-size';

/** Id of the text colour <input type="color">. */
export const COLOR_INPUT_ID = 'editor-text-color';

/** Id of the line spacing <select>. */
export const LINE_SPACING_SELECT_ID = 'editor-line-spacing';

/** Id of the custom line spacing <input type="number">. */
export const LINE_SPACING_CUSTOM_ID = 'editor-line-spacing-custom';

/** Alignment button ids, keyed by the text-align value they apply. */
export const ALIGNMENT_BUTTON_IDS = Object.freeze({
  left: 'editor-align-left',
  center: 'editor-align-center',
  right: 'editor-align-right',
  justify: 'editor-align-justify',
});

/**
 * Font families offered by the dropdown.
 * TODO_OWNER: the owner has not supplied the bundled font list yet; these are
 * the web-safe families. Add bundled families here when they are provided.
 */
export const FONT_FAMILY_OPTIONS = Object.freeze([
  { value: 'Arial', label: 'Arial' },
  { value: 'Georgia', label: 'Georgia' },
  { value: 'Times New Roman', label: 'Times New Roman' },
  { value: 'Courier New', label: 'Courier New' },
  { value: 'Verdana', label: 'Verdana' },
  { value: 'Helvetica', label: 'Helvetica' },
]);

/** Smallest font size (pt) the size input accepts. */
export const FONT_SIZE_MIN = 8;

/** Largest font size (pt) the size input accepts. */
export const FONT_SIZE_MAX = 72;

/** Default font size (pt) used when the selection has no explicit size. */
export const FONT_SIZE_DEFAULT = 11;

/**
 * Colour palette used by the colour picker.
 * TODO_OWNER: the owner has not supplied the project colour palette yet; these
 * are the theme colours used by the style registry.
 */
export const COLOR_PALETTE = Object.freeze([
  '#000000',
  '#2e3a59',
  '#444444',
  '#c0392b',
  '#1e8449',
  '#8e44ad',
  '#e67e22',
  '#ffffff',
]);

/** Alignment options, in toolbar order. */
export const ALIGNMENT_OPTIONS = Object.freeze([
  { value: 'left', label: 'Align left' },
  { value: 'center', label: 'Align center' },
  { value: 'right', label: 'Align right' },
  { value: 'justify', label: 'Justify' },
]);

/**
 * Line spacing options.
 * TODO_OWNER: the owner has not confirmed the spacing set; single, 1.15, 1.5,
 * double and custom are offered as described by the card.
 */
export const LINE_SPACING_OPTIONS = Object.freeze([
  { value: '1', label: 'Single' },
  { value: '1.15', label: '1.15' },
  { value: '1.5', label: '1.5' },
  { value: '2', label: 'Double' },
  { value: 'custom', label: 'Custom' },
]);

/** CSS property names used for each character format control. */
const CHARACTER_PROPERTIES = Object.freeze({
  fontFamily: 'font-family',
  fontSize: 'font-size',
  color: 'color',
});

function clampFontSize(value) {
  const number = Number.parseFloat(value);
  if (!Number.isFinite(number)) return null;
  return Math.min(FONT_SIZE_MAX, Math.max(FONT_SIZE_MIN, number));
}

function blockRange(block, range) {
  const result = range.cloneRange();
  if (!block.contains(result.startContainer)) result.setStart(block, 0);
  if (!block.contains(result.endContainer)) {
    result.setEnd(block, block.childNodes.length);
  }
  return result;
}

function directFormatAncestor(node, block) {
  let current = node;
  if (current?.nodeType === 3) current = current.parentNode;
  while (current && current !== block) {
    if (
      current.nodeType === 1 &&
      current.classList?.contains('editor-direct-format')
    ) {
      return current;
    }
    current = current.parentNode;
  }
  return null;
}

/**
 * Wrap the selected contents of every touched paragraph in a span carrying
 * the given inline styles.
 *
 * @param {object} editor - The editor instance (surface, document).
 * @param {object} styles - e.g. { fontFamily: 'Georgia', fontSize: '14pt' }.
 * @returns {HTMLElement[]} The spans that were created or updated.
 */
export function applyInlineFormat(editor, styles) {
  if (!editor?.surface || !styles) return [];
  const doc = editor.document;
  const selection = doc?.getSelection?.();
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed)
    return [];
  const range = selection.getRangeAt(0);
  if (!editor.surface.contains(range.commonAncestorContainer)) return [];

  const declarations = Object.entries(styles).filter(
    ([key, value]) => CHARACTER_PROPERTIES[key] && value,
  );
  if (!declarations.length) return [];

  const blocks = selectedBlocks(editor);
  const spans = [];
  for (const block of blocks) {
    const part = blockRange(block, range);
    if (part.collapsed) continue;
    const ancestor = directFormatAncestor(part.startContainer, block);
    if (ancestor && ancestor.contains(part.endContainer)) {
      // The selection already sits inside a direct-format span: update it
      // instead of nesting another span.
      for (const [key, value] of declarations) {
        ancestor.style[CHARACTER_PROPERTIES[key]] = value;
      }
      spans.push(ancestor);
      continue;
    }
    const span = doc.createElement('span');
    span.className = 'editor-direct-format';
    span.dataset.format = declarations.map(([key]) => key).join(' ');
    for (const [key, value] of declarations) {
      span.style[CHARACTER_PROPERTIES[key]] = value;
    }
    span.appendChild(part.extractContents());
    part.insertNode(span);
    spans.push(span);
  }
  if (!spans.length) return [];

  const first = spans[0];
  const last = spans[spans.length - 1];
  const newRange = doc.createRange();
  newRange.setStart(first, 0);
  newRange.setEnd(last, last.childNodes.length);
  selection.removeAllRanges();
  selection.addRange(newRange);
  if (typeof editor.syncModel === 'function') editor.syncModel();
  return spans;
}

/**
 * Apply paragraph formatting (alignment, line spacing) to every paragraph
 * touched by the selection.
 *
 * @param {object} editor
 * @param {object} styles - e.g. { textAlign: 'center', lineHeight: '1.5' }.
 * @returns {HTMLElement[]} The blocks that were changed.
 */
export function applyParagraphFormat(editor, styles) {
  if (!editor?.surface || !styles) return [];
  const blocks = selectedBlocks(editor);
  if (!blocks.length) return [];
  const changed = [];
  for (const block of blocks) {
    if (styles.textAlign) block.style.textAlign = styles.textAlign;
    if (styles.lineHeight) block.style.lineHeight = styles.lineHeight;
    changed.push(block);
  }
  if (changed.length && typeof editor.syncModel === 'function') {
    editor.syncModel();
  }
  return changed;
}

function control(doc, tag, id, className, action) {
  const element = doc.createElement(tag);
  element.id = id;
  element.className = className;
  element.dataset.action = action;
  return element;
}

function keepFocus(element) {
  element.addEventListener('mousedown', (event) => event.preventDefault());
}

/**
 * Create the direct formatting toolbar for an editor and append it to the
 * editor toolbar.
 *
 * @param {object} editor
 * @returns {HTMLElement} The toolbar container.
 */
export function render(editor) {
  const doc = editor.document;
  attachEditorIntegration(editor);

  const container = doc.createElement('div');
  container.id = FORMAT_TOOLBAR_ID;
  container.className = 'editor-format-toolbar';

  // Font family -------------------------------------------------------
  const fontFamily = control(
    doc,
    'select',
    FONT_FAMILY_SELECT_ID,
    'editor-tool editor-format-font-family',
    'font-family',
  );
  fontFamily.setAttribute('aria-label', 'Font family');
  fontFamily.setAttribute('title', 'Font family');
  for (const option of FONT_FAMILY_OPTIONS) {
    const element = doc.createElement('option');
    element.value = option.value;
    element.textContent = option.label;
    fontFamily.appendChild(element);
  }
  keepFocus(fontFamily);
  fontFamily.addEventListener('change', () => {
    if (!fontFamily.value) return;
    applyInlineFormat(editor, { fontFamily: fontFamily.value });
    update(editor);
  });
  container.appendChild(fontFamily);

  // Font size ---------------------------------------------------------
  const fontSize = control(
    doc,
    'input',
    FONT_SIZE_INPUT_ID,
    'editor-tool editor-format-font-size',
    'font-size',
  );
  fontSize.type = 'number';
  fontSize.min = String(FONT_SIZE_MIN);
  fontSize.max = String(FONT_SIZE_MAX);
  fontSize.step = '1';
  fontSize.value = String(FONT_SIZE_DEFAULT);
  fontSize.setAttribute('aria-label', 'Font size');
  fontSize.setAttribute('title', 'Font size');
  keepFocus(fontSize);
  fontSize.addEventListener('change', () => {
    const size = clampFontSize(fontSize.value);
    if (size === null) {
      fontSize.value = String(FONT_SIZE_DEFAULT);
      return;
    }
    applyInlineFormat(editor, { fontSize: `${size}pt` });
    update(editor);
  });
  container.appendChild(fontSize);

  // Text colour -------------------------------------------------------
  const color = control(
    doc,
    'input',
    COLOR_INPUT_ID,
    'editor-tool editor-format-color',
    'color',
  );
  color.type = 'color';
  color.value = COLOR_PALETTE[0];
  color.setAttribute('aria-label', 'Text colour');
  color.setAttribute('title', 'Text colour');
  keepFocus(color);
  color.addEventListener('change', () => {
    applyInlineFormat(editor, { color: color.value });
    update(editor);
  });
  container.appendChild(color);

  // Alignment ---------------------------------------------------------
  const alignment = doc.createElement('div');
  alignment.className = 'editor-format-alignment';
  alignment.setAttribute('role', 'group');
  alignment.setAttribute('aria-label', 'Text alignment');
  for (const option of ALIGNMENT_OPTIONS) {
    const button = control(
      doc,
      'button',
      ALIGNMENT_BUTTON_IDS[option.value],
      `editor-tool editor-format-align editor-format-align-${option.value}`,
      `align-${option.value}`,
    );
    button.type = 'button';
    button.textContent = option.label;
    button.setAttribute('aria-label', option.label);
    button.setAttribute('aria-pressed', 'false');
    keepFocus(button);
    button.addEventListener('click', () => {
      applyParagraphFormat(editor, { textAlign: option.value });
      update(editor);
    });
    alignment.appendChild(button);
  }
  container.appendChild(alignment);

  // Line spacing ------------------------------------------------------
  const lineSpacing = control(
    doc,
    'select',
    LINE_SPACING_SELECT_ID,
    'editor-tool editor-format-line-spacing',
    'line-spacing',
  );
  lineSpacing.setAttribute('aria-label', 'Line spacing');
  lineSpacing.setAttribute('title', 'Line spacing');
  for (const option of LINE_SPACING_OPTIONS) {
    const element = doc.createElement('option');
    element.value = option.value;
    element.textContent = option.label;
    lineSpacing.appendChild(element);
  }
  keepFocus(lineSpacing);

  const customSpacing = control(
    doc,
    'input',
    LINE_SPACING_CUSTOM_ID,
    'editor-tool editor-format-line-spacing-custom',
    'line-spacing-custom',
  );
  customSpacing.type = 'number';
  customSpacing.min = '0.5';
  customSpacing.step = '0.1';
  customSpacing.value = '1.5';
  customSpacing.setAttribute('aria-label', 'Custom line spacing');
  customSpacing.hidden = true;
  keepFocus(customSpacing);

  lineSpacing.addEventListener('change', () => {
    customSpacing.hidden = lineSpacing.value !== 'custom';
    if (lineSpacing.value === 'custom') {
      const value = Number.parseFloat(customSpacing.value);
      if (Number.isFinite(value) && value > 0) {
        applyParagraphFormat(editor, { lineHeight: String(value) });
      }
    } else {
      applyParagraphFormat(editor, { lineHeight: lineSpacing.value });
    }
    update(editor);
  });
  customSpacing.addEventListener('change', () => {
    const value = Number.parseFloat(customSpacing.value);
    if (!Number.isFinite(value) || value <= 0) return;
    applyParagraphFormat(editor, { lineHeight: String(value) });
    update(editor);
  });
  container.appendChild(lineSpacing);
  container.appendChild(customSpacing);

  editor.toolbar.appendChild(container);
  editor.formatToolbar = container;
  update(editor);
  return container;
}

function setIndeterminate(element, mixed) {
  if (!element) return;
  if (mixed) {
    element.dataset.indeterminate = 'true';
    element.setAttribute('aria-checked', 'mixed');
  } else {
    delete element.dataset.indeterminate;
    element.removeAttribute('aria-checked');
  }
}

/**
 * Update the controls so they show the format of the current selection.
 * @param {object} editor
 * @returns {object} The format that was applied to the controls.
 */
export function update(editor) {
  const container =
    editor?.formatToolbar ??
    editor?.toolbar?.querySelector(`#${FORMAT_TOOLBAR_ID}`);
  if (!container) return null;
  const format = getSelectionFormat(editor);
  if (!format) return null;

  const fontFamily = container.querySelector(`#${FONT_FAMILY_SELECT_ID}`);
  if (fontFamily) {
    const known = FONT_FAMILY_OPTIONS.some(
      (option) => option.value === format.fontFamily,
    );
    fontFamily.value = known ? format.fontFamily : '';
    setIndeterminate(fontFamily, format.mixed.fontFamily);
  }

  const fontSize = container.querySelector(`#${FONT_SIZE_INPUT_ID}`);
  if (fontSize) {
    fontSize.value =
      format.fontSize === null || format.fontSize === ''
        ? ''
        : String(format.fontSize);
    setIndeterminate(fontSize, format.mixed.fontSize);
  }

  const color = container.querySelector(`#${COLOR_INPUT_ID}`);
  if (color) {
    if (format.color) color.value = format.color;
    setIndeterminate(color, format.mixed.color);
  }

  for (const option of ALIGNMENT_OPTIONS) {
    const button = container.querySelector(
      `#${ALIGNMENT_BUTTON_IDS[option.value]}`,
    );
    if (!button) continue;
    const active = !format.mixed.textAlign && format.textAlign === option.value;
    button.setAttribute('aria-pressed', active ? 'true' : 'false');
    button.classList.toggle('is-active', active);
    setIndeterminate(button, format.mixed.textAlign);
  }

  const lineSpacing = container.querySelector(`#${LINE_SPACING_SELECT_ID}`);
  if (lineSpacing) {
    const value = format.lineHeight === null ? '' : String(format.lineHeight);
    const known = LINE_SPACING_OPTIONS.some(
      (option) => option.value === value && option.value !== 'custom',
    );
    const custom = container.querySelector(`#${LINE_SPACING_CUSTOM_ID}`);
    if (lineSpacing.value === 'custom') {
      // The author picked a custom spacing: keep it selected.
      if (value) custom.value = value;
    } else {
      lineSpacing.value = known ? value : 'custom';
      if (!known && value && custom) custom.value = value;
    }
    setIndeterminate(lineSpacing, format.mixed.lineHeight);
    if (custom) custom.hidden = lineSpacing.value !== 'custom';
  }
  return format;
}

/**
 * Wire the toolbar to the editor: create it and keep it in sync with the
 * selection.
 * @param {object} editor
 * @returns {HTMLElement} The toolbar container.
 */
export function initFormatToolbar(editor) {
  const container = render(editor);
  const doc = editor.document;
  const onSelectionChange = () => update(editor);
  doc.addEventListener('selectionchange', onSelectionChange);
  editor.onFormatToolbarDispose = () =>
    doc.removeEventListener('selectionchange', onSelectionChange);
  return container;
}

export default {
  render,
  update,
  initFormatToolbar,
  applyInlineFormat,
  applyParagraphFormat,
  FORMAT_TOOLBAR_ID,
  FONT_FAMILY_SELECT_ID,
  FONT_SIZE_INPUT_ID,
  COLOR_INPUT_ID,
  LINE_SPACING_SELECT_ID,
  LINE_SPACING_CUSTOM_ID,
  ALIGNMENT_BUTTON_IDS,
  FONT_FAMILY_OPTIONS,
  FONT_SIZE_MIN,
  FONT_SIZE_MAX,
  COLOR_PALETTE,
  ALIGNMENT_OPTIONS,
  LINE_SPACING_OPTIONS,
};
