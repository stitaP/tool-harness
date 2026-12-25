// US0284: User guide step component tests.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parse, render, toMarkdown } from '../../src/docs/markdown.mjs';
import { parseGuideSteps, renderGuideSteps, renderGuideStep, serializeGuideStep } from '../../src/docs/guide-step.mjs';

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

test('parseGuideSteps extracts a single guide-step block', () => {
  const lines = [
    ':::guide-step',
    'Click the Save button',
    '![Screenshot](media:img:abc123)',
    ':::',
  ];
  const { nodes, nextIndex } = parseGuideSteps(lines, 0);
  assert.equal(nodes.length, 1);
  assert.equal(nodes[0].type, 'guideStep');
  assert.equal(nodes[0].index, 0);
  assert.equal(nextIndex, 4);
});

test('parseGuideSteps extracts multiple guide-step blocks', () => {
  const lines = [
    ':::guide-step',
    'Step one',
    '![img](media:img:a)',
    ':::',
    ':::guide-step',
    'Step two',
    '![vid](media:vid:b)',
    ':::',
    ':::guide-step',
    'Step three',
    ':::',
  ];
  const { nodes, nextIndex } = parseGuideSteps(lines, 0);
  assert.equal(nodes.length, 3);
  assert.equal(nodes[0].index, 0);
  assert.equal(nodes[1].index, 1);
  assert.equal(nodes[2].index, 2);
  assert.equal(nextIndex, 11);
});

test('parseGuideSteps parses text content and media refs', () => {
  const lines = [
    ':::guide-step',
    'Click **Save** to continue',
    '![Screenshot](media:img:uuid1)',
    '![Video](media:vid:uuid2)',
    ':::',
  ];
  const { nodes } = parseGuideSteps(lines, 0);
  const step = nodes[0];
  assert.ok(step.children.length > 0);
  // Check for strong element
  const hasStrong = step.children.some(c => c.type === 'strong');
  assert.ok(hasStrong, 'should have strong element for **Save**');
  assert.equal(step.media.length, 2);
  assert.equal(step.media[0].kind, 'img');
  assert.equal(step.media[0].url, 'media:img:uuid1');
  assert.equal(step.media[1].kind, 'vid');
  assert.equal(step.media[1].url, 'media:vid:uuid2');
});

test('parseGuideSteps handles empty step', () => {
  const lines = [
    ':::guide-step',
    ':::',
  ];
  const { nodes } = parseGuideSteps(lines, 0);
  assert.equal(nodes.length, 1);
  assert.equal(nodes[0].children.length, 0);
  assert.equal(nodes[0].media.length, 0);
});

test('parseGuideSteps skips non-guide-step lines before first block', () => {
  const lines = [
    '# Heading',
    'Some paragraph',
    ':::guide-step',
    'Step content',
    ':::',
  ];
  const { nodes, nextIndex } = parseGuideSteps(lines, 0);
  assert.equal(nodes.length, 1);
  assert.equal(nodes[0].index, 0);
  assert.equal(nextIndex, 5);
});

test('renderGuideStep produces correct HTML structure', () => {
  const stepNode = {
    type: 'guideStep',
    index: 0,
    children: [{ type: 'text', content: 'Click Save' }],
    media: [
      { kind: 'img', url: 'media:img:abc123', alt: 'Screenshot' },
      { kind: 'vid', url: 'media:vid:xyz789', alt: 'Video' },
    ],
  };
  const html = renderGuideStep(stepNode, {});
  assert.ok(html.includes('<li class="guide-step">'));
  assert.ok(html.includes('<div class="step-badge" aria-hidden="true"></div>'));
  assert.ok(html.includes('<div class="step-content">'));
  assert.ok(html.includes('<div class="step-text">Click Save</div>'));
  assert.ok(html.includes('<div class="step-media">'));
  assert.ok(html.includes('<img src="media:img:abc123" alt="Screenshot" class="guide-step-image">'));
  assert.ok(html.includes('<video src="media:vid:xyz789" controls class="guide-step-video"></video>'));
  assert.ok(html.endsWith('</li>'));
});

test('renderGuideSteps wraps steps in <ol class="guide">', () => {
  const steps = [
    { type: 'guideStep', index: 0, children: [{ type: 'text', content: 'Step 1' }], media: [] },
    { type: 'guideStep', index: 1, children: [{ type: 'text', content: 'Step 2' }], media: [] },
    { type: 'guideStep', index: 2, children: [{ type: 'text', content: 'Step 3' }], media: [] },
  ];
  const html = renderGuideSteps(steps, {});
  assert.ok(html.startsWith('<ol class="guide">'));
  assert.ok(html.endsWith('</ol>'));
  const liCount = (html.match(/<li class="guide-step">/g) || []).length;
  assert.equal(liCount, 3);
});

test('serializeGuideStep round-trips to Markdown', () => {
  const stepNode = {
    type: 'guideStep',
    index: 0,
    children: [{ type: 'text', content: 'Click **Save**' }],
    media: [
      { kind: 'img', url: 'media:img:abc123', alt: 'Screenshot' },
    ],
  };
  const markdown = serializeGuideStep(stepNode);
  assert.ok(markdown.startsWith(':::guide-step'));
  assert.ok(markdown.includes('Click **Save**'));
  assert.ok(markdown.includes('![Screenshot](media:img:abc123)'));
  assert.ok(markdown.endsWith(':::'));
});

test('full parse() handles guide-step blocks in Markdown', () => {
  const markdown = `:::guide-step
Click **Save**
![Screenshot](media:img:abc123)
:::`;
  const { ast, html } = parse(markdown);
  assert.equal(ast.type, 'document');
  assert.equal(ast.children.length, 1);
  assert.equal(ast.children[0].type, 'guideStep');
  assert.equal(ast.children[0].index, 0);
  assert.ok(html.includes('<ol class="guide">'));
  assert.ok(html.includes('<li class="guide-step">'));
  assert.ok(html.includes('<div class="step-badge"'));
  assert.ok(html.includes('Click <strong>Save</strong>'));
  assert.ok(html.includes('<img src="media:img:abc123" alt="Screenshot" class="guide-step-image">'));
});

test('three guide steps render with sequential badges via CSS counters', () => {
  const markdown = `:::guide-step
Step one
:::

:::guide-step
Step two
![img](media:img:a)
:::

:::guide-step
Step three
![vid](media:vid:b)
:::`;
  const { ast, html } = parse(markdown);
  assert.equal(ast.children.length, 3);
  assert.equal(ast.children[0].index, 0);
  assert.equal(ast.children[1].index, 1);
  assert.equal(ast.children[2].index, 2);
  assert.ok(html.includes('<ol class="guide">'));
  const liCount = (html.match(/<li class="guide-step">/g) || []).length;
  assert.equal(liCount, 3);
  // CSS counters handle numbering automatically - verify structure
  assert.ok(html.includes('<div class="step-badge" aria-hidden="true"></div>'));
});

test('guide-step with only video media', () => {
  const markdown = `:::guide-step
Watch this
![Video](media:vid:video123)
:::`;
  const { ast, html } = parse(markdown);
  assert.equal(ast.children[0].media.length, 1);
  assert.equal(ast.children[0].media[0].kind, 'vid');
  assert.ok(html.includes('<video src="media:vid:video123" controls class="guide-step-video"></video>'));
});

test('guide-step with only image media', () => {
  const markdown = `:::guide-step
Look at this
![Image](media:img:image123)
:::`;
  const { ast, html } = parse(markdown);
  assert.equal(ast.children[0].media.length, 1);
  assert.equal(ast.children[0].media[0].kind, 'img');
  assert.ok(html.includes('<img src="media:img:image123" alt="Image" class="guide-step-image">'));
});

test('guide-step with inline formatting in text', () => {
  const markdown = `:::guide-step
Click **Save**, then *confirm* the \`dialog\`
:::`;
  const { ast, html } = parse(markdown);
  assert.ok(html.includes('<strong>Save</strong>'));
  assert.ok(html.includes('<em>confirm</em>'));
  assert.ok(html.includes('<code>dialog</code>'));
});

test('toMarkdown round-trips guide-step blocks', () => {
  const markdown = `:::guide-step
Step one
![img](media:img:a)
:::

:::guide-step
Step two
![vid](media:vid:b)
:::`;
  const { ast } = parse(markdown);
  const serialized = toMarkdown(ast);
  const { ast: reparsed } = parse(serialized);
  assert.equal(reparsed.children.length, 2);
  assert.equal(reparsed.children[0].type, 'guideStep');
  assert.equal(reparsed.children[1].type, 'guideStep');
  assert.equal(reparsed.children[0].index, 0);
  assert.equal(reparsed.children[1].index, 1);
});

test('guide-step blocks can appear alongside other block types', () => {
  const markdown = `# Title

:::note
A note
:::

:::guide-step
Step one
:::

:::tabs
:::tab A
Content A
:::
:::

:::guide-step
Step two
:::`;
  const { ast, html } = parse(markdown);
  const types = collectTypes(ast);
  assert.ok(types.includes('heading'));
  assert.ok(types.includes('admonition'));
  assert.ok(types.includes('guideStep'));
  assert.ok(types.includes('tabs'));
  assert.ok(types.includes('tab'));
  // Two guide steps
  const guideSteps = ast.children.filter(c => c.type === 'guideStep');
  assert.equal(guideSteps.length, 2);
  assert.equal(guideSteps[0].index, 0);
  assert.equal(guideSteps[1].index, 1);
});

test('render() handles guideStep nodes in AST', () => {
  const ast = {
    type: 'document',
    children: [
      { type: 'guideStep', index: 0, children: [{ type: 'text', content: 'Step' }], media: [] },
    ],
  };
  const html = render(ast);
  assert.ok(html.includes('<ol class="guide">'));
  assert.ok(html.includes('<li class="guide-step">'));
});

test('parseGuideSteps returns empty when no guide-step blocks', () => {
  const lines = [
    '# Heading',
    'Paragraph',
    ':::note',
    'Note',
    ':::',
  ];
  const { nodes, nextIndex } = parseGuideSteps(lines, 0);
  assert.equal(nodes.length, 0);
  assert.equal(nextIndex, 5);
});

test('guide-step media refs are resolved via media library', () => {
  const markdown = `:::guide-step
Step
![img](media:img:abc123)
:::`;
  const mediaLibrary = [
    { id: 'abc123', kind: 'img', url: '/media/img/abc123.png' },
  ];
  const { html } = parse(markdown, { mediaLibrary });
  assert.ok(html.includes('<img src="/media/img/abc123.png" alt="img" class="guide-step-image">'));
});

test('guide-step video media refs are resolved via media library', () => {
  const markdown = `:::guide-step
Step
![vid](media:vid:xyz789)
:::`;
  const mediaLibrary = [
    { id: 'xyz789', kind: 'vid', url: '/media/vid/xyz789.mp4' },
  ];
  const { html } = parse(markdown, { mediaLibrary });
  assert.ok(html.includes('<video src="/media/vid/xyz789.mp4" controls class="guide-step-video"></video>'));
});