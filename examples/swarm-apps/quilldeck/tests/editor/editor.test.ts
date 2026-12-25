import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { Heading, Paragraph, Run } from '../../src/document/model.ts';
import {
  Editor,
  STYLE_OPTIONS,
  applyBlockStyle,
  applyInlineFormatting,
  parseBlock,
  parseDocument,
  renderBlock,
  renderDocument,
  splitAndFormat,
} from '../../public/js/editor.mjs';

function setup(model = [new Paragraph([new Run('Hello world')])]) {
  const dom = new JSDOM('<!doctype html><div id="editor-container"></div>');
  const editor = new Editor({ document: dom.window.document, model }).init();
  return { dom, editor };
}

function selectText(editor, start: number, end: number) {
  const text = editor.surface.firstElementChild.querySelector('span').firstChild;
  const range = editor.document.createRange();
  range.setStart(text, start);
  range.setEnd(text, end);
  const selection = editor.document.getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
}

test('renderer creates semantic blocks, run formatting, and model ids', () => {
  const dom = new JSDOM('<div id="editor-surface"></div>');
  const surface = dom.window.document.getElementById('editor-surface');
  const model = [
    new Heading(2, [new Run('Section', { bold: true, italic: true, underline: true })]),
    new Paragraph([new Run('Body')]),
  ];
  renderDocument(model, surface);
  const heading = surface.children[0];
  assert.equal(heading.tagName, 'H2');
  assert.equal(heading.dataset.level, '2');
  assert.ok(heading.dataset.modelId);
  assert.equal(heading.querySelector('strong em u span, strong u em span, u em strong span, u strong em span, em strong u span, em u strong span')?.textContent, 'Section');
  assert.equal(surface.children[1].tagName, 'P');
  assert.deepEqual(parseDocument(surface).map((block) => block.toJSON()), model.map((block) => block.toJSON()));
});

test('parser reads direct text and nested bold, italic, and underline', () => {
  const dom = new JSDOM('<p>plain <strong>bold <em>both</em></strong><u>under</u></p>');
  const paragraph = parseBlock(dom.window.document.querySelector('p'));
  assert.ok(paragraph instanceof Paragraph);
  assert.deepEqual(paragraph.runs.map((run) => [run.text, run.formatting]), [
    ['plain ', { bold: false, italic: false, underline: false }],
    ['bold ', { bold: true, italic: false, underline: false }],
    ['both', { bold: true, italic: true, underline: false }],
    ['under', { bold: false, italic: false, underline: true }],
  ]);
});

test('toolbar exposes every requested style and format', () => {
  const { editor } = setup();
  assert.deepEqual(STYLE_OPTIONS.map((option) => option.label), ['Normal', 'Heading 1', 'Heading 2', 'Heading 3', 'Title', 'Quote', 'Code']);
  assert.equal(editor.surface.contentEditable, 'true');
  assert.deepEqual(Array.from(editor.toolbar.querySelectorAll('[data-format]')).map((button) => button.dataset.format), ['bold', 'italic', 'underline']);
});

test('selecting Heading 2 updates both DOM and model', () => {
  const { editor } = setup();
  selectText(editor, 0, 5);
  const select = editor.toolbar.querySelector('#editor-style');
  select.value = 'heading-2';
  select.dispatchEvent(new editor.document.defaultView.Event('change', { bubbles: true }));
  assert.equal(editor.surface.firstElementChild.tagName, 'H2');
  assert.ok(editor.model[0] instanceof Heading);
  assert.equal(editor.model[0].level, 2);
  assert.equal(editor.model[0].text, 'Hello world');
});

test('Title, Quote, Code, and Normal styles update paragraph classes', () => {
  for (const style of ['title', 'quote', 'code', 'normal']) {
    const { editor } = setup();
    selectText(editor, 0, 5);
    applyBlockStyle(editor, style);
    const paragraph = editor.surface.firstElementChild;
    assert.equal(paragraph.tagName, 'P');
    assert.equal(paragraph.classList.contains(style), style !== 'normal');
    assert.ok(editor.model[0] instanceof Paragraph);
    assert.equal(editor.model[0].text, 'Hello world');
  }
});

test('bold on a partial selection splits the run and preserves surrounding text', () => {
  const { editor } = setup();
  selectText(editor, 2, 7);
  editor.toolbar.querySelector('[data-format="bold"]').click();
  assert.deepEqual(editor.model[0].runs.map((run) => [run.text, run.formatting.bold]), [
    ['He', false], ['llo w', true], ['orld', false],
  ]);
  assert.equal(editor.surface.querySelector('strong').textContent, 'llo w');
});

test('italic and underline apply through direct DOM manipulation', () => {
  for (const format of ['italic', 'underline']) {
    const { editor } = setup();
    selectText(editor, 0, 5);
    assert.equal(applyInlineFormatting(editor, format), true);
    assert.equal(editor.model[0].runs[0].formatting[format], true);
    assert.equal(editor.surface.querySelector(format === 'italic' ? 'em' : 'u').textContent, 'Hello');
  }
});

test('splitAndFormat toggles only the selected range', () => {
  const runs = splitAndFormat([new Run('abcdef', { bold: true })], 1, 4, 'bold');
  assert.deepEqual(runs.map((run) => [run.text, run.formatting.bold]), [['a', true], ['bcd', false], ['ef', true]]);
});

test('typing input synchronizes DOM text into the model and notifies onChange', () => {
  let changes = 0;
  const dom = new JSDOM('<div id="editor-container"></div>');
  const editor = new Editor({ document: dom.window.document, onChange: () => changes++ }).init();
  editor.surface.firstElementChild.querySelector('span').textContent = 'Typed text';
  editor.surface.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  assert.equal(editor.model[0].text, 'Typed text');
  assert.equal(changes, 1);
});

test('model changes render into the DOM', () => {
  const { editor } = setup();
  editor.model = [new Heading(3, [new Run('Changed')])];
  editor.renderModel();
  assert.equal(editor.surface.innerHTML.includes('<h3'), true);
  assert.equal(editor.surface.textContent, 'Changed');
});
