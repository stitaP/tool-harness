import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

import { Editor } from '../../public/js/editor.mjs';
import {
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
  ALIGNMENT_BUTTON_IDS,
  FONT_FAMILY_OPTIONS,
  FONT_SIZE_MIN,
  FONT_SIZE_MAX,
  COLOR_PALETTE,
  ALIGNMENT_OPTIONS,
  LINE_SPACING_OPTIONS,
} from '../../public/js/editor/format-toolbar.mjs';

function setup() {
  const dom = new JSDOM('<!doctype html><div id="editor-container"></div>');
  const editor = new Editor({ document: dom.window.document }).init();
  editor.surface.firstElementChild.textContent = 'Hello world';
  const toolbar = render(editor);
  return { dom, editor, toolbar };
}

function textNodeOf(block) {
  const walker = block.ownerDocument.createTreeWalker(
    block,
    4 /* NodeFilter.SHOW_TEXT */,
  );
  let node = walker.nextNode();
  while (node && !node.nodeValue.length) node = walker.nextNode();
  return node ?? block.firstChild;
}

function selectRange(
  editor,
  startBlock,
  startOffset,
  endBlock = startBlock,
  endOffset = startOffset,
) {
  const range = editor.document.createRange();
  range.setStart(textNodeOf(startBlock), startOffset);
  range.setEnd(textNodeOf(endBlock), endOffset);
  const selection = editor.document.getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
  return selection;
}

function fire(editor, element, type) {
  element.dispatchEvent(
    new editor.document.defaultView.Event(type, { bubbles: true }),
  );
}

test('toolbar renders all direct formatting controls', () => {
  const { editor, toolbar } = setup();
  assert.equal(toolbar.id, FORMAT_TOOLBAR_ID);
  assert.equal(editor.toolbar.contains(toolbar), true);

  const fontFamily = toolbar.querySelector(`#${FONT_FAMILY_SELECT_ID}`);
  assert.ok(fontFamily);
  assert.equal(fontFamily.tagName, 'SELECT');
  assert.deepEqual(
    Array.from(fontFamily.options).map((option) => option.value),
    FONT_FAMILY_OPTIONS.map((option) => option.value),
  );
  assert.ok(FONT_FAMILY_OPTIONS.some((option) => option.value === 'Georgia'));

  const fontSize = toolbar.querySelector(`#${FONT_SIZE_INPUT_ID}`);
  assert.equal(fontSize.type, 'number');
  assert.equal(fontSize.min, String(FONT_SIZE_MIN));
  assert.equal(fontSize.max, String(FONT_SIZE_MAX));

  const color = toolbar.querySelector(`#${COLOR_INPUT_ID}`);
  assert.equal(color.type, 'color');
  assert.ok(COLOR_PALETTE.length > 0);

  for (const option of ALIGNMENT_OPTIONS) {
    const button = toolbar.querySelector(
      `#${ALIGNMENT_BUTTON_IDS[option.value]}`,
    );
    assert.ok(button, `missing alignment button ${option.value}`);
    assert.equal(button.tagName, 'BUTTON');
  }

  const lineSpacing = toolbar.querySelector(`#${LINE_SPACING_SELECT_ID}`);
  assert.deepEqual(
    Array.from(lineSpacing.options).map((option) => option.value),
    LINE_SPACING_OPTIONS.map((option) => option.value),
  );
});

test('choosing Georgia applies font-family to the selected word', () => {
  const { editor, toolbar } = setup();
  const block = editor.surface.firstElementChild;
  selectRange(editor, block, 0, block, 5);

  const fontFamily = toolbar.querySelector(`#${FONT_FAMILY_SELECT_ID}`);
  fontFamily.value = 'Georgia';
  fire(editor, fontFamily, 'change');

  const span = block.querySelector('span.editor-direct-format');
  assert.ok(span);
  assert.equal(span.style.fontFamily, 'Georgia');
  assert.equal(span.textContent, 'Hello');
  assert.equal(block.textContent, 'Hello world');
});

test('font size input applies font-size to the selection', () => {
  const { editor, toolbar } = setup();
  const block = editor.surface.firstElementChild;
  selectRange(editor, block, 0, block, 5);

  const fontSize = toolbar.querySelector(`#${FONT_SIZE_INPUT_ID}`);
  fontSize.value = '18';
  fire(editor, fontSize, 'change');

  const span = block.querySelector('span.editor-direct-format');
  assert.equal(span.style.fontSize, '18pt');
});

test('font size input clamps values to the allowed range', () => {
  const { editor, toolbar } = setup();
  const block = editor.surface.firstElementChild;
  selectRange(editor, block, 0, block, 5);

  const fontSize = toolbar.querySelector(`#${FONT_SIZE_INPUT_ID}`);
  fontSize.value = '500';
  fire(editor, fontSize, 'change');
  assert.equal(
    block.querySelector('span.editor-direct-format').style.fontSize,
    `${FONT_SIZE_MAX}pt`,
  );

  selectRange(editor, block, 0, block, 5);
  fontSize.value = '2';
  fire(editor, fontSize, 'change');
  assert.equal(
    block.querySelector('span.editor-direct-format').style.fontSize,
    `${FONT_SIZE_MIN}pt`,
  );
});

test('colour picker applies color to the selection', () => {
  const { editor, toolbar } = setup();
  const block = editor.surface.firstElementChild;
  selectRange(editor, block, 0, block, 5);

  const color = toolbar.querySelector(`#${COLOR_INPUT_ID}`);
  color.value = '#c0392b';
  fire(editor, color, 'change');

  const span = block.querySelector('span.editor-direct-format');
  assert.equal(span.style.color, 'rgb(192, 57, 43)');
});

test('center alignment applies text-align to the containing paragraph', () => {
  const { editor, toolbar } = setup();
  const block = editor.surface.firstElementChild;
  selectRange(editor, block, 0);

  const button = toolbar.querySelector(`#${ALIGNMENT_BUTTON_IDS.center}`);
  button.dispatchEvent(
    new editor.document.defaultView.Event('click', { bubbles: true }),
  );

  assert.equal(block.style.textAlign, 'center');
  assert.equal(button.getAttribute('aria-pressed'), 'true');
});

test('alignment applies to every paragraph of a multi paragraph selection', () => {
  const { editor, toolbar } = setup();
  const first = editor.surface.firstElementChild;
  first.textContent = 'First';
  const second = editor.document.createElement('p');
  second.textContent = 'Second';
  editor.surface.appendChild(second);

  selectRange(editor, first, 0, second, 'Second'.length);
  const button = toolbar.querySelector(`#${ALIGNMENT_BUTTON_IDS.justify}`);
  button.dispatchEvent(
    new editor.document.defaultView.Event('click', { bubbles: true }),
  );

  for (const block of editor.surface.children) {
    assert.equal(block.style.textAlign, 'justify');
  }
});

test('line spacing select applies line-height to the selection paragraphs', () => {
  const { editor, toolbar } = setup();
  const block = editor.surface.firstElementChild;
  selectRange(editor, block, 0);

  const lineSpacing = toolbar.querySelector(`#${LINE_SPACING_SELECT_ID}`);
  lineSpacing.value = '1.5';
  fire(editor, lineSpacing, 'change');

  assert.equal(block.style.lineHeight, '1.5');
});

test('custom line spacing uses the custom input value', () => {
  const { editor, toolbar } = setup();
  const block = editor.surface.firstElementChild;
  selectRange(editor, block, 0);

  const lineSpacing = toolbar.querySelector(`#${LINE_SPACING_SELECT_ID}`);
  const custom = toolbar.querySelector('#editor-line-spacing-custom');
  lineSpacing.value = 'custom';
  fire(editor, lineSpacing, 'change');
  assert.equal(custom.hidden, false);

  custom.value = '2.25';
  fire(editor, custom, 'change');
  assert.equal(block.style.lineHeight, '2.25');
});

test('controls reflect the current selection format on cursor move', () => {
  const { editor, toolbar } = setup();
  const block = editor.surface.firstElementChild;
  selectRange(editor, block, 0, block, 5);

  const fontFamily = toolbar.querySelector(`#${FONT_FAMILY_SELECT_ID}`);
  fontFamily.value = 'Georgia';
  fire(editor, fontFamily, 'change');

  const fontSize = toolbar.querySelector(`#${FONT_SIZE_INPUT_ID}`);
  fontSize.value = '18';
  fire(editor, fontSize, 'change');

  const color = toolbar.querySelector(`#${COLOR_INPUT_ID}`);
  color.value = '#c0392b';
  fire(editor, color, 'change');

  const center = toolbar.querySelector(`#${ALIGNMENT_BUTTON_IDS.center}`);
  center.dispatchEvent(
    new editor.document.defaultView.Event('click', { bubbles: true }),
  );

  const spacing = toolbar.querySelector(`#${LINE_SPACING_SELECT_ID}`);
  spacing.value = '1.5';
  fire(editor, spacing, 'change');

  // Move the cursor into the formatted text and let the toolbar sync.
  const span = block.querySelector('span.editor-direct-format');
  const range = editor.document.createRange();
  range.setStart(span.firstChild, 1);
  range.collapse(true);
  const selection = editor.document.getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
  editor.document.dispatchEvent(
    new editor.document.defaultView.Event('selectionchange'),
  );

  assert.equal(fontFamily.value, 'Georgia');
  assert.equal(fontSize.value, '18');
  assert.equal(color.value, '#c0392b');
  assert.equal(center.getAttribute('aria-pressed'), 'true');
  assert.equal(spacing.value, '1.5');
});

test('mixed selection shows an indeterminate state on the controls', () => {
  const { editor, toolbar } = setup();
  const first = editor.surface.firstElementChild;
  first.textContent = 'First';
  const second = editor.document.createElement('p');
  second.textContent = 'Second';
  editor.surface.appendChild(second);

  const fontFamily = toolbar.querySelector(`#${FONT_FAMILY_SELECT_ID}`);
  const fontSize = toolbar.querySelector(`#${FONT_SIZE_INPUT_ID}`);

  selectRange(editor, first, 0, first, 5);
  fontFamily.value = 'Georgia';
  fire(editor, fontFamily, 'change');
  fontSize.value = '18';
  fire(editor, fontSize, 'change');

  selectRange(editor, second, 0, second, 6);
  fontFamily.value = 'Verdana';
  fire(editor, fontFamily, 'change');
  fontSize.value = '12';
  fire(editor, fontSize, 'change');

  // Select across both paragraphs: the formats differ.
  selectRange(editor, first, 0, second, 6);
  update(editor);

  assert.equal(fontFamily.dataset.indeterminate, 'true');
  assert.equal(fontSize.dataset.indeterminate, 'true');
});

test('applyInlineFormat and applyParagraphFormat are usable directly', () => {
  const { editor } = setup();
  const block = editor.surface.firstElementChild;
  selectRange(editor, block, 0, block, 5);

  const spans = applyInlineFormat(editor, { fontFamily: 'Georgia' });
  assert.equal(spans.length, 1);
  assert.equal(spans[0].style.fontFamily, 'Georgia');

  const blocks = applyParagraphFormat(editor, {
    textAlign: 'right',
    lineHeight: '2',
  });
  assert.equal(blocks.length, 1);
  assert.equal(block.style.textAlign, 'right');
  assert.equal(block.style.lineHeight, '2');
});

test('initFormatToolbar keeps the controls in sync with the selection', () => {
  const { editor } = setup();
  const toolbar = initFormatToolbar(editor);
  const block = editor.surface.firstElementChild;
  selectRange(editor, block, 0);
  update(editor);
  assert.equal(toolbar.querySelector(`#${FONT_FAMILY_SELECT_ID}`).value, '');
  assert.equal(toolbar.querySelector(`#${FONT_SIZE_INPUT_ID}`).value, '');
});
