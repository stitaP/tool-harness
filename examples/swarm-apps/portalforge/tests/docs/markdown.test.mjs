// US0281: Markdown parser tests — front matter, admonitions, tabs, code blocks, nesting.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import { parse, render, toMarkdown, extractFrontMatter } from '../../src/docs/markdown.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const schema = JSON.parse(
  readFileSync(path.join(here, '../../src/docs/ast-schema.json'), 'utf8')
);

function collectTypes(node, out = []) {
  if (!node || typeof node !== 'object') return out;
  if (Array.isArray(node)) {
    node.forEach((n) => collectTypes(n, out));
    return out;
  }
  if (typeof node.type === 'string') out.push(node.type);
  if (node.children) collectTypes(node.children, out);
  if (node.tabs) collectTypes(node.tabs, out);
  return out;
}

test('front matter is extracted and parsed as YAML', () => {
  const { frontMatter, ast, html } = parse('---\ntitle: Test\n---\n:::note\nHello\n:::');
  assert.equal(frontMatter.title, 'Test');
  assert.equal(ast.type, 'document');
  assert.ok(html.includes('<aside class="admonition note"'));
});

test('front matter supports +++ boundaries and nested YAML values', () => {
  const { frontMatter, body } = extractFrontMatter('+++\ntitle: Plus\ntags:\n  - a\n  - b\n+++\n# Heading\n');
  assert.equal(frontMatter.title, 'Plus');
  assert.deepEqual(frontMatter.tags, ['a', 'b']);
  assert.equal(body.trim(), '# Heading');
});

test('front matter is empty when absent', () => {
  const { frontMatter } = parse('# Just a heading\n');
  assert.deepEqual(frontMatter, {});
});

test('unterminated front matter raises a parse error', () => {
  assert.throws(() => parse('---\ntitle: Test\n'), /Unterminated front matter/);
});

test('admonition renders with correct CSS class and accessible markup', () => {
  const { ast, html } = parse(':::note\nHello\n:::');
  const admonition = ast.children[0];
  assert.equal(admonition.type, 'admonition');
  assert.equal(admonition.kind, 'note');
  assert.equal(admonition.title, 'note');
  assert.ok(Array.isArray(admonition.children));
  assert.ok(html.includes('<aside class="admonition note" role="note">'));
  assert.ok(html.includes('Hello'));
});

test('admonition kinds note, tip and warning are supported with titles', () => {
  for (const kind of ['note', 'tip', 'warning']) {
    const { ast, html } = parse(`:::${kind} Heads up\nBody text\n:::`);
    assert.equal(ast.children[0].kind, kind);
    assert.equal(ast.children[0].title, 'Heads up');
    assert.ok(html.includes(`<aside class="admonition ${kind}" role="${kind}">`));
    assert.ok(html.includes('Heads up'));
  }
});

test('tabs render as a CSS-only radio/label interface with two panels', () => {
  const { ast, html } = parse(':::tabs\n:::tab A\nContent A\n:::tab B\nContent B\n:::');
  assert.equal(ast.children[0].type, 'tabs');
  assert.equal(ast.children[0].tabs.length, 2);
  assert.equal(ast.children[0].tabs[0].label, 'A');
  assert.equal(ast.children[0].tabs[1].label, 'B');
  const radioCount = (html.match(/<input type="radio"/g) || []).length;
  const labelCount = (html.match(/<label for="/g) || []).length;
  const panelCount = (html.match(/class="tab-panel"/g) || []).length;
  assert.equal(radioCount, 2);
  assert.equal(labelCount, 2);
  assert.equal(panelCount, 2);
  assert.ok(html.includes('Content A'));
  assert.ok(html.includes('Content B'));
  assert.ok(html.includes('role="tabpanel"'));
});

test('fenced code blocks get a language class and highlight.js spans', () => {
  const { ast, html } = parse('```js\nconst x=1\n```');
  const code = ast.children[0];
  assert.equal(code.type, 'code');
  assert.equal(code.lang, 'js');
  assert.equal(code.content, 'const x=1');
  assert.ok(code.highlightedHtml.includes('hljs-'));
  assert.ok(html.includes('<pre><code class="language-js">'));
  assert.ok(html.includes('<span class="hljs-keyword">const</span>'));
});

test('code blocks without a language are still rendered safely', () => {
  const { ast, html } = parse('```\nplain <text>\n```');
  assert.equal(ast.children[0].lang, '');
  assert.ok(html.includes('<pre><code>'));
  const amp = String.fromCharCode(38);
  assert.ok(html.includes(amp + 'lt;text' + amp + 'gt;'));
});

test('nested extensions parse correctly: admonition inside a tab', () => {
  const { ast } = parse(':::tabs\n:::tab A\n:::note\nInside\n:::\n:::');
  const tabs = ast.children[0];
  assert.equal(tabs.type, 'tabs');
  assert.equal(tabs.tabs[0].children[0].type, 'admonition');
  assert.equal(tabs.tabs[0].children[0].kind, 'note');
});

test('nested extensions parse correctly: code block inside an admonition', () => {
  const { ast, html } = parse(':::warning Careful\n```py\nx = 1\n```\n:::');
  const admonition = ast.children[0];
  assert.equal(admonition.type, 'admonition');
  assert.equal(admonition.children[0].type, 'code');
  assert.equal(admonition.children[0].lang, 'py');
  assert.ok(html.includes('<aside class="admonition warning" role="warning">'));
  assert.ok(html.includes('<pre><code class="language-py">'));
});

test('every AST node type conforms to the documented schema', () => {
  const source = [
    '---',
    'title: All extensions',
    '---',
    '# Heading',
    '',
    'Paragraph with **bold**, *italic*, `code` and [link](https://example.com).',
    '',
    ':::note',
    'A note',
    ':::',
    '',
    ':::tabs',
    ':::tab A',
    'Content A',
    ':::tab B',
    'Content B',
    ':::',
    '',
    '```js',
    'const x=1',
    '```',
    '',
    '- item one',
    '- item two',
    '',
    '> quoted',
    '',
    '---',
  ].join('\n');
  const { ast } = parse(source);
  const types = collectTypes(ast);
  assert.ok(types.length > 0);
  for (const type of types) {
    assert.ok(schema.nodeTypes.includes(type), `unknown node type: ${type}`);
  }
  // Required fields present on every node of the document.
  const check = (node) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) return node.forEach(check);
    if (typeof node.type === 'string') {
      for (const field of schema.requiredFields[node.type] || []) {
        assert.ok(field in node, `${node.type} missing field ${field}`);
      }
    }
    if (node.children) check(node.children);
    if (node.tabs) check(node.tabs);
  };
  check(ast);
});

test('parse() returns frontMatter, ast and html for a page with all four extensions', () => {
  const source = [
    '---',
    'title: Test',
    '---',
    ':::note',
    'Hello',
    ':::',
    ':::tabs',
    ':::tab A',
    'Content A',
    ':::',
    '```js',
    'const x=1',
    '```',
  ].join('\n');
  const result = parse(source);
  assert.deepEqual(Object.keys(result).sort(), ['ast', 'frontMatter', 'html']);
  assert.equal(result.frontMatter.title, 'Test');
  assert.equal(result.ast.type, 'document');
  assert.ok(result.html.includes('<aside class="admonition note" role="note">'));
  assert.ok(result.html.includes('<input type="radio"'));
  assert.ok(result.html.includes('<pre><code class="language-js">'));
});

test('render(ast) reproduces the same HTML as parse().html', () => {
  const source = ':::tip\nUse **bold**\n:::\n\n```js\nconst x=1\n```';
  const { ast, html } = parse(source);
  assert.equal(render(ast), html);
});

test('round-trip: AST serializes back to equivalent Markdown', () => {
  const source = '# Title\n\n:::note\nHello\n:::\n\n```js\nconst x=1\n```';
  const { ast } = parse(source);
  const markdown = toMarkdown(ast);
  const reparsed = parse(markdown);
  assert.equal(reparsed.ast.children[0].type, 'heading');
  assert.equal(reparsed.ast.children[1].type, 'admonition');
  assert.equal(reparsed.ast.children[1].kind, 'note');
  assert.equal(reparsed.ast.children[2].type, 'code');
  assert.equal(reparsed.ast.children[2].content, 'const x=1');
});
