import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

import { Editor } from '../../public/js/editor.mjs';
import {
  render,
  update,
  initStylesToolbar,
  STYLES_DROPDOWN_OPTIONS,
  STYLES_DROPDOWN_ID,
} from '../../public/js/editor/styles-toolbar.mjs';
import {
  applyParagraphStyle,
  getCurrentParagraphStyle,
  getCurrentParagraphStyleSlug,
} from '../../public/js/editor/editor-integration.mjs';

const EXPECTED_OPTIONS = [
  ['normal', 'Normal'],
  ['heading-1', 'Heading 1'],
  ['heading-2', 'Heading 2'],
  ['heading-3', 'Heading 3'],
  ['title', 'Title'],
  ['quote', 'Quote'],
  ['code', 'Code'],
];

function setup() {
  const dom = new JSDOM('<!doctype html><div id="editor-container"></div>');
  const editor = new Editor({ document: dom.window.document }).init();
  editor.surface.firstElementChild.textContent = 'Hello world';
  const dropdown = render(editor);
  return { dom, editor, dropdown };
}

function textNodeOf(block) {
  return block.querySelector('span')?.firstChild ?? block.firstChild;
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

function change(editor, dropdown, value) {
  dropdown.value = value;
  dropdown.dispatchEvent(
    new editor.document.defaultView.Event('change', { bubbles: true }),
  );
}

test('dropdown renders with the seven paragraph styles', () => {
  const { dom, editor, dropdown } = setup();
  assert.equal(dropdown.id, STYLES_DROPDOWN_ID);
  assert.equal(dropdown.getAttribute('aria-label'), 'Paragraph style');
  assert.deepEqual(
    Array.from(dropdown.options).map((option) => [
      option.value,
      option.textContent,
    ]),
    EXPECTED_OPTIONS,
  );
  assert.deepEqual(
    STYLES_DROPDOWN_OPTIONS.map((option) => [option.value, option.label]),
    EXPECTED_OPTIONS,
  );
  // The dropdown lives in the toolbar, after the existing formatting buttons.
  assert.equal(editor.toolbar.contains(dropdown), true);
  const formatButtons = Array.from(
    editor.toolbar.querySelectorAll('[data-format]'),
  );
  assert.ok(formatButtons.length >= 3);
  const NodeCtor = dom.window.Node;
  for (const button of formatButtons) {
    assert.equal(
      button.compareDocumentPosition(dropdown) &
        NodeCtor.DOCUMENT_POSITION_FOLLOWING,
      NodeCtor.DOCUMENT_POSITION_FOLLOWING,
    );
  }
});

test('selecting Heading 1 applies Heading 1 style properties to the paragraph', () => {
  const { editor, dropdown } = setup();
  const block = editor.surface.firstElementChild;
  selectRange(editor, block, 0);

  change(editor, dropdown, 'heading-1');

  const applied = editor.surface.firstElementChild;
  assert.equal(applied.tagName, 'H1');
  assert.equal(applied.dataset.style, 'Heading 1');
  assert.equal(applied.style.fontSize, '28pt');
  assert.equal(applied.style.fontWeight, 'bold');
  assert.equal(applied.style.color, 'rgb(46, 58, 89)');
  assert.equal(applied.textContent, 'Hello world');
  assert.equal(editor.model[0].level, 1);
});

test('cursor in a Heading 2 paragraph shows Heading 2 in the dropdown', () => {
  const { editor, dropdown } = setup();
  const block = editor.surface.firstElementChild;
  selectRange(editor, block, 0);
  change(editor, dropdown, 'heading-2');

  const heading = editor.surface.firstElementChild;
  assert.equal(heading.tagName, 'H2');
  assert.equal(heading.dataset.style, 'Heading 2');

  // Move the cursor into the heading and let the toolbar sync.
  selectRange(editor, heading, 0);
  editor.document.dispatchEvent(
    new editor.document.defaultView.Event('selectionchange'),
  );

  assert.equal(dropdown.value, 'heading-2');
  assert.equal(dropdown.dataset.currentStyle, 'Heading 2');
  assert.equal(getCurrentParagraphStyle(editor), 'Heading 2');
  assert.equal(getCurrentParagraphStyleSlug(editor), 'heading-2');
});

test('a style applies to every paragraph of a multiple paragraph selection', () => {
  const { editor, dropdown } = setup();
  const first = editor.surface.firstElementChild;
  first.textContent = 'First';
  const second = editor.document.createElement('p');
  second.textContent = 'Second';
  editor.surface.appendChild(second);

  selectRange(editor, first, 0, second, 'Second'.length);
  change(editor, dropdown, 'quote');

  const blocks = Array.from(editor.surface.children);
  assert.equal(blocks.length, 2);
  for (const block of blocks) {
    assert.equal(block.tagName, 'P');
    assert.equal(block.classList.contains('quote'), true);
    assert.equal(block.dataset.style, 'Quote');
    assert.equal(block.style.fontStyle, 'italic');
    assert.equal(block.style.fontSize, '12pt');
  }
  assert.equal(editor.model.length, 2);
});

test('applyParagraphStyle accepts registry names and slugs and ignores unknown styles', () => {
  const { editor } = setup();
  const block = editor.surface.firstElementChild;
  selectRange(editor, block, 0);

  applyParagraphStyle(editor, 'Title');
  assert.equal(editor.surface.firstElementChild.dataset.style, 'Title');
  assert.equal(editor.surface.firstElementChild.style.textAlign, 'center');

  applyParagraphStyle(editor, 'code');
  assert.equal(editor.surface.firstElementChild.dataset.style, 'Code');
  assert.equal(editor.surface.firstElementChild.style.fontFamily, 'monospace');

  assert.deepEqual(applyParagraphStyle(editor, 'No Such Style'), []);
});

test('initStylesToolbar keeps the dropdown in sync with the selection', () => {
  const { dom, editor } = setup();
  const dropdown = initStylesToolbar(editor);
  const block = editor.surface.firstElementChild;
  selectRange(editor, block, 0);
  update(editor);
  assert.equal(dropdown.value, 'normal');

  applyParagraphStyle(editor, 'Heading 3');
  selectRange(editor, editor.surface.firstElementChild, 0);
  dom.window.document.dispatchEvent(new dom.window.Event('selectionchange'));
  assert.equal(dropdown.value, 'heading-3');
});
