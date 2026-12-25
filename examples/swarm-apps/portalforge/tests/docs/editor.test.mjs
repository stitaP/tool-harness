// US0282: Markdown editor with live preview — JSDOM unit tests.
import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM, VirtualConsole } from 'jsdom';

import {
  MarkdownEditor,
  createEditor,
  mountEditors,
  extractMarkdown,
  EDITOR_DEBOUNCE_MS,
  EDITOR_TOOLBAR_ACTIONS,
} from '../../public/js/editor.mjs';

const MARKDOWN = '# Hello\n:::note\nWorld\n:::';

function setupDom(markdown = MARKDOWN, options = {}) {
  const virtualConsole = new VirtualConsole();
  const errors = [];
  virtualConsole.on('jsdomError', (err) => errors.push(err));
  virtualConsole.on('error', (...args) => errors.push(args.join(' ')));

  const dom = new JSDOM(
    `<!doctype html><html><body><div data-editor></div></body></html>`,
    { pretendToBeVisual: true, virtualConsole },
  );
  const { document } = dom.window;
  const container = document.querySelector('[data-editor]');
  const editor = new MarkdownEditor(container, {
    ...(markdown === null ? {} : { markdown }),
    ...options,
  });
  return { dom, document, container, editor, errors };
}

function type(editor, value) {
  editor.textarea.value = value;
  editor.textarea.dispatchEvent(new editor.container.ownerDocument.defaultView.Event('input'));
}

test('loads Markdown into the textarea and renders a side-by-side preview', async () => {
  const { editor, container } = setupDom();
  await editor.load();

  assert.equal(editor.textarea.value, MARKDOWN);
  assert.equal(editor.getMarkdown(), MARKDOWN);

  const preview = container.querySelector('.editor-preview');
  const source = container.querySelector('textarea');
  assert.ok(preview, 'preview pane exists');
  assert.ok(source, 'textarea source pane exists');
  assert.equal(preview.getAttribute('aria-label'), 'Markdown preview');
  assert.equal(source.readOnly, false);

  const html = preview.innerHTML;
  assert.match(html, /<h1>Hello<\/h1>/);
  assert.match(html, /<aside class="admonition note" role="note">/);
  assert.match(html, /World/);
});

test('fetches the page Markdown through the API when no initial markdown is given', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    return {
      ok: true,
      status: 200,
      headers: { get: () => 'application/json' },
      json: async () => ({ entry: { id: 'intro', markdown: MARKDOWN } }),
    };
  };
  const { editor } = setupDom(null, { fetchImpl, endpoint: '/api/docs', pageId: 'intro' });
  await editor.load();

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/api/docs/intro');
  assert.equal(calls[0].init.method, 'GET');
  assert.equal(editor.textarea.value, MARKDOWN);
  assert.match(editor.preview.innerHTML, /<h1>Hello<\/h1>/);
});

test('typing updates the preview within 200ms and keeps Markdown as the source of truth', async () => {
  const { editor } = setupDom();
  await editor.load();

  const started = Date.now();
  type(editor, `${MARKDOWN}\n\nnew text`);
  await new Promise((resolve) => setTimeout(resolve, 190));
  const elapsed = Date.now() - started;

  assert.ok(elapsed < 200, `preview updated in ${elapsed}ms (< 200ms)`);
  assert.match(editor.preview.innerHTML, /new text/);
  assert.equal(editor.getMarkdown(), `${MARKDOWN}\n\nnew text`);
  assert.equal(editor.textarea.value, editor.getMarkdown());
});

test('the saved Markdown contains the typed text', async () => {
  const saved = [];
  const fetchImpl = async (url, init) => {
    if (init?.method === 'PUT') {
      saved.push(JSON.parse(init.body));
      return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ({ entry: {} }) };
    }
    return {
      ok: true,
      status: 200,
      headers: { get: () => 'application/json' },
      json: async () => ({ entry: { markdown: MARKDOWN } }),
    };
  };
  const { editor } = setupDom(null, { fetchImpl, endpoint: '/api/docs', pageId: 'intro' });
  await editor.load();
  type(editor, `${MARKDOWN}\n\nnew text`);
  await new Promise((resolve) => setTimeout(resolve, EDITOR_DEBOUNCE_MS + 60));
  await editor.save();

  assert.equal(saved.length, 1);
  assert.match(saved[0].markdown, /new text/);
  assert.equal(saved[0].markdown, editor.getMarkdown());
});

test('toolbar buttons insert the correct Markdown syntax at the cursor position', async () => {
  const { editor, container } = setupDom();
  await editor.load();

  const bold = container.querySelector('[data-action="bold"]');
  assert.ok(bold, 'Bold toolbar button exists');
  assert.equal(bold.textContent, 'Bold');

  editor.textarea.value = 'make this ';
  editor.textarea.setSelectionRange(10, 10);
  bold.dispatchEvent(new editor.container.ownerDocument.defaultView.Event('click'));

  assert.equal(editor.textarea.value, 'make this **bold**');
  assert.equal(editor.textarea.selectionStart, 18);

  await new Promise((resolve) => setTimeout(resolve, EDITOR_DEBOUNCE_MS + 60));
  assert.match(editor.preview.innerHTML, /<strong>bold<\/strong>/);
});

test('every toolbar action inserts its documented syntax', async () => {
  const { editor } = setupDom();
  await editor.load();
  for (const action of EDITOR_TOOLBAR_ACTIONS) {
    editor.textarea.value = '';
    editor.textarea.setSelectionRange(0, 0);
    editor.insertSyntax(action.syntax);
    assert.equal(editor.textarea.value, action.syntax);
  }
});

test('textarea scroll is synced proportionally to the preview', async () => {
  const { editor } = setupDom();
  await editor.load();

  Object.defineProperty(editor.textarea, 'scrollHeight', { value: 1000, configurable: true });
  Object.defineProperty(editor.textarea, 'clientHeight', { value: 200, configurable: true });
  Object.defineProperty(editor.preview, 'scrollHeight', { value: 2000, configurable: true });
  Object.defineProperty(editor.preview, 'clientHeight', { value: 400, configurable: true });

  editor.textarea.scrollTop = 400; // 400 / 800 = 50%
  editor.textarea.dispatchEvent(new editor.container.ownerDocument.defaultView.Event('scroll'));
  assert.equal(editor.preview.scrollTop, 800); // 50% of 1600
});

test('mountEditors mounts every [data-editor] container', async () => {
  const dom = new JSDOM(
    `<!doctype html><html><body><div data-editor></div><div data-editor></div></body></html>`,
  );
  const editors = await mountEditors(dom.window.document, { markdown: MARKDOWN });
  assert.equal(editors.length, 2);
  for (const editor of editors) {
    assert.match(editor.preview.innerHTML, /<h1>Hello<\/h1>/);
  }
});

test('extractMarkdown reads the markdown field from API payloads', () => {
  assert.equal(extractMarkdown({ entry: { markdown: 'a' } }), 'a');
  assert.equal(extractMarkdown({ entry: { content: 'b' } }), 'b');
  assert.equal(extractMarkdown({ markdown: 'c' }), 'c');
  assert.equal(extractMarkdown('d'), 'd');
  assert.equal(extractMarkdown(null), '');
});

test('createEditor returns a MarkdownEditor instance', () => {
  const dom = new JSDOM(`<!doctype html><html><body><div data-editor></div></body></html>`);
  const editor = createEditor(dom.window.document.querySelector('[data-editor]'), { markdown: MARKDOWN });
  assert.ok(editor instanceof MarkdownEditor);
});

test('no console errors are produced in JSDOM', async () => {
  const { editor, errors } = setupDom();
  await editor.load();
  type(editor, `${MARKDOWN}\n\nnew text`);
  await new Promise((resolve) => setTimeout(resolve, EDITOR_DEBOUNCE_MS + 60));
  editor.insertSyntax('**bold**');
  await new Promise((resolve) => setTimeout(resolve, EDITOR_DEBOUNCE_MS + 60));
  assert.deepEqual(errors, []);
});
