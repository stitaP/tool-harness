// US0281: Markdown parser with front matter, admonitions, tabs and highlighted code blocks.
// NO REUSE: gridsight/src/formula/ast.mjs is a spreadsheet DAX formula AST (Literal/Reference/
// BinaryOp nodes) and src/portal/parsers/openapi.mjs is an OpenAPI importer; neither parses
// Markdown. Only the ParseError shape from the formula AST is adapted here as MarkdownParseError.

import { load as loadYaml } from 'js-yaml';
import hljs from 'highlight.js';

import { parseMediaRef, defaultMediaUrl, resolveMediaRefs } from './media-ref.mjs';
import { parseGuideSteps, renderGuideSteps, serializeGuideStep } from './guide-step.mjs';

/** @typedef {import('./ast-schema.json').DocNode} DocNode */

export const ADMONITION_KINDS = ['note', 'tip', 'warning'];

const CONTAINER_OPEN_RE = /^:::(note|tip|warning|tabs|guide-step)\b\s*(.*)$/;
const ADMONITION_OPEN_RE = /^:::(note|tip|warning)\s*(.*)$/;
const TABS_OPEN_RE = /^:::tabs\s*$/;
const TAB_OPEN_RE = /^:::tab\s+(.*)$/;
const GUIDE_STEP_OPEN_RE = /^:::guide-step\s*$/;
const FENCE_OPEN_RE = /^```\s*([A-Za-z0-9_+-]*)\s*$/;
const HEADING_RE = /^(#{1,6})\s+(.*)$/;
const HR_RE = /^(?:-{3,}|\*{3,}|_{3,})\s*$/;
const LIST_ITEM_RE = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
const BLOCKQUOTE_RE = /^>\s?(.*)$/;

/** Error thrown for malformed Markdown input. */
export class MarkdownParseError extends Error {
  constructor(message, position = 0) {
    super(message);
    this.name = 'MarkdownParseError';
    this.position = position;
  }
}

/* ------------------------------------------------------------------ */
/* Front matter                                                        */
/* ------------------------------------------------------------------ */

/**
 * Extract YAML front matter from the start of a Markdown document.
 * Supports both `---` and `+++` boundary styles.
 * @param {string} markdown
 * @returns {{frontMatter: Record<string, unknown>, body: string}}
 */
export function extractFrontMatter(markdown) {
  const text = String(markdown ?? '');
  const match = /^(\uFEFF?)(---|\+\+\+)[ \t]*\r?\n/.exec(text);
  if (!match) return { frontMatter: {}, body: text };

  const delimiter = match[2];
  const bodyStart = match[0].length;
  const lines = text.slice(bodyStart).split(/\r?\n/);
  let end = -1;
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i].trim() === delimiter) {
      end = i;
      break;
    }
  }
  if (end === -1) {
    throw new MarkdownParseError(`Unterminated front matter: missing closing "${delimiter}"`, 0);
  }

  const yamlText = lines.slice(0, end).join('\n');
  let frontMatter = {};
  if (yamlText.trim() !== '') {
    try {
      const loaded = loadYaml(yamlText);
      if (loaded && typeof loaded === 'object' && !Array.isArray(loaded)) {
        frontMatter = loaded;
      } else if (loaded !== undefined && loaded !== null) {
        throw new MarkdownParseError('Front matter must be a YAML mapping', bodyStart);
      }
    } catch (err) {
      if (err instanceof MarkdownParseError) throw err;
      throw new MarkdownParseError(`Invalid YAML front matter: ${err.message}`, bodyStart);
    }
  }

  const body = lines.slice(end + 1).join('\n');
  return { frontMatter, body };
}

/* ------------------------------------------------------------------ */
/* Block parsing                                                       */
/* ------------------------------------------------------------------ */

/**
 * Parse a list of Markdown lines into block-level AST nodes.
 * @param {string[]} lines
 * @returns {DocNode[]}
 */
export function parseBlocks(lines) {
  const nodes = [];
  let i = 0;
  let stepIndex = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (line.trim() === '') {
      i += 1;
      continue;
    }

    const fence = FENCE_OPEN_RE.exec(line);
    if (fence) {
      const lang = fence[1] || '';
      const content = [];
      i += 1;
      while (i < lines.length && !/^```\s*$/.test(lines[i])) {
        content.push(lines[i]);
        i += 1;
      }
      if (i >= lines.length) {
        throw new MarkdownParseError('Unterminated fenced code block', 0);
      }
      i += 1; // consume closing fence
      nodes.push(createCodeNode(lang, content.join('\n')));
      continue;
    }

    if (TABS_OPEN_RE.test(line)) {
      const { node, next } = parseTabs(lines, i);
      nodes.push(node);
      i = next;
      continue;
    }

    if (GUIDE_STEP_OPEN_RE.test(line)) {
      const { nodes: stepNodes, nextIndex, nextStepIndex } = parseGuideSteps(lines, i, stepIndex);
      nodes.push(...stepNodes);
      i = nextIndex;
      stepIndex = nextStepIndex;
      continue;
    }

    const admonition = ADMONITION_OPEN_RE.exec(line);
    if (admonition) {
      const { node, next } = parseAdmonition(lines, i, admonition[1], admonition[2].trim());
      nodes.push(node);
      i = next;
      continue;
    }

    const heading = HEADING_RE.exec(line);
    if (heading) {
      nodes.push({
        type: 'heading',
        depth: heading[1].length,
        children: parseInline(heading[2].trim()),
      });
      i += 1;
      continue;
    }

    if (HR_RE.test(line)) {
      nodes.push({ type: 'thematicBreak' });
      i += 1;
      continue;
    }

    if (BLOCKQUOTE_RE.test(line)) {
      const quoted = [];
      while (i < lines.length) {
        const m = BLOCKQUOTE_RE.exec(lines[i]);
        if (!m) break;
        quoted.push(m[1]);
        i += 1;
      }
      nodes.push({ type: 'blockquote', children: parseBlocks(quoted) });
      continue;
    }

    if (LIST_ITEM_RE.test(line)) {
      const { node, next } = parseList(lines, i);
      nodes.push(node);
      i = next;
      continue;
    }

    // Paragraph: consume until blank line or the start of another block construct.
    const paragraph = [];
    while (i < lines.length && lines[i].trim() !== '') {
      if (paragraph.length > 0 && startsBlock(lines[i])) break;
      paragraph.push(lines[i].trim());
      i += 1;
    }
    if (paragraph.length > 0) {
      nodes.push({ type: 'paragraph', children: parseInline(paragraph.join('\n')) });
    }
  }

  return nodes;
}

function startsBlock(line) {
  return (
    FENCE_OPEN_RE.test(line) ||
    TABS_OPEN_RE.test(line) ||
    ADMONITION_OPEN_RE.test(line) ||
    GUIDE_STEP_OPEN_RE.test(line) ||
    HEADING_RE.test(line) ||
    HR_RE.test(line) ||
    BLOCKQUOTE_RE.test(line) ||
    LIST_ITEM_RE.test(line)
  );
}

/**
 * Parse an admonition container: `:::note|tip|warning [Title]` ... `:::`.
 */
function parseAdmonition(lines, start, kind, title) {
  let depth = 1;
  let i = start + 1;
  while (i < lines.length) {
    const line = lines[i];
    if (CONTAINER_OPEN_RE.test(line)) {
      depth += 1;
      i += 1;
      continue;
    }
    if (line.trim() === ':::') {
      depth -= 1;
      if (depth === 0) {
        const children = parseBlocks(lines.slice(start + 1, i));
        return {
          node: { type: 'admonition', kind, title: title || kind, children },
          next: i + 1,
        };
      }
      i += 1;
      continue;
    }
    i += 1;
  }
  // Unterminated container: treat the remainder as its content.
  const children = parseBlocks(lines.slice(start + 1));
  return { node: { type: 'admonition', kind, title: title || kind, children }, next: lines.length };
}

/**
 * Parse a tab group: `:::tabs` with `:::tab Label` sections ... `:::`.
 */
function parseTabs(lines, start) {
  const tabs = [];
  let current = null;
  let depth = 1;
  let i = start + 1;

  const closeCurrent = (endIndex) => {
    if (!current) return;
    current.children = parseBlocks(current.lines);
    delete current.lines;
    tabs.push({ type: 'tab', label: current.label, children: current.children });
    current = null;
    void endIndex;
  };

  while (i < lines.length) {
    const line = lines[i];
    const tabMatch = TAB_OPEN_RE.exec(line);
    if (tabMatch && depth === 1) {
      closeCurrent(i);
      current = { label: tabMatch[1].trim(), lines: [] };
      i += 1;
      continue;
    }
    if (CONTAINER_OPEN_RE.test(line)) {
      depth += 1;
      if (current) current.lines.push(line);
      i += 1;
      continue;
    }
    if (line.trim() === ':::') {
      if (depth === 1) {
        closeCurrent(i);
        return { node: { type: 'tabs', tabs }, next: i + 1 };
      }
      // Closing marker of a nested container: keep it so the nested block parses.
      depth -= 1;
      if (current) current.lines.push(line);
      i += 1;
      continue;
    }
    if (current) current.lines.push(line);
    i += 1;
  }

  closeCurrent(lines.length);
  return { node: { type: 'tabs', tabs }, next: lines.length };
}

/**
 * Parse a (possibly nested) list.
 */
function parseList(lines, start) {
  const ordered = /^\s*\d+[.)]\s/.test(lines[start]);
  const items = [];
  let i = start;

  while (i < lines.length) {
    const m = LIST_ITEM_RE.exec(lines[i]);
    if (!m) {
      if (lines[i].trim() === '') {
        // A blank line ends the list unless the next line continues it.
        const next = lines[i + 1];
        if (next && LIST_ITEM_RE.test(next)) {
          i += 1;
          continue;
        }
      }
      break;
    }
    const itemLines = [m[3]];
    i += 1;
    while (i < lines.length && lines[i].trim() !== '' && !LIST_ITEM_RE.test(lines[i])) {
      itemLines.push(lines[i].trim());
      i += 1;
    }
    items.push({ type: 'listItem', children: parseBlocks(itemLines) });
  }

  return { node: { type: 'list', ordered, children: items }, next: i };
}

/* ------------------------------------------------------------------ */
/* Inline parsing                                                      */
/* ------------------------------------------------------------------ */

/**
 * Parse inline Markdown into a list of inline AST nodes.
 * @param {string} text
 * @returns {DocNode[]}
 */
export function parseInline(text) {
  const nodes = [];
  let buffer = '';
  let i = 0;

  const flush = () => {
    if (buffer !== '') {
      nodes.push({ type: 'text', content: buffer });
      buffer = '';
    }
  };

  while (i < text.length) {
    const ch = text[i];

    if (ch === '\\' && i + 1 < text.length) {
      buffer += text[i + 1];
      i += 2;
      continue;
    }

    if (text.startsWith('**', i)) {
      const end = text.indexOf('**', i + 2);
      if (end !== -1) {
        flush();
        nodes.push({ type: 'strong', children: parseInline(text.slice(i + 2, end)) });
        i = end + 2;
        continue;
      }
    }

    if (ch === '*' || ch === '_') {
      const end = text.indexOf(ch, i + 1);
      if (end !== -1 && end > i + 1) {
        flush();
        nodes.push({ type: 'emphasis', children: parseInline(text.slice(i + 1, end)) });
        i = end + 1;
        continue;
      }
    }

    if (ch === '`') {
      const end = text.indexOf('`', i + 1);
      if (end !== -1) {
        flush();
        nodes.push({ type: 'inlineCode', content: text.slice(i + 1, end) });
        i = end + 1;
        continue;
      }
    }

    if (ch === '!' && text[i + 1] === '[') {
      const closeBracket = text.indexOf(']', i + 2);
      if (closeBracket !== -1 && text[closeBracket + 1] === '(') {
        const closeParen = text.indexOf(')', closeBracket + 2);
        if (closeParen !== -1) {
          flush();
          nodes.push({
            type: 'image',
            url: text.slice(closeBracket + 2, closeParen).trim(),
            alt: text.slice(i + 2, closeBracket),
            children: parseInline(text.slice(i + 2, closeBracket)),
          });
          i = closeParen + 1;
          continue;
        }
      }
    }

    if (ch === '[') {
      const closeBracket = text.indexOf(']', i + 1);
      if (closeBracket !== -1 && text[closeBracket + 1] === '(') {
        const closeParen = text.indexOf(')', closeBracket + 2);
        if (closeParen !== -1) {
          flush();
          nodes.push({
            type: 'link',
            url: text.slice(closeBracket + 2, closeParen).trim(),
            children: parseInline(text.slice(i + 1, closeBracket)),
          });
          i = closeParen + 1;
          continue;
        }
      }
    }

    buffer += ch;
    i += 1;
  }

  flush();
  return nodes;
}

/* ------------------------------------------------------------------ */
/* Code blocks                                                         */
/* ------------------------------------------------------------------ */

/**
 * Create a code AST node with highlight.js highlighted HTML.
 * @param {string} lang
 * @param {string} content
 * @returns {DocNode}
 */
export function createCodeNode(lang, content) {
  const language = (lang || '').trim();
  let highlightedHtml;
  if (language && hljs.getLanguage(language)) {
    highlightedHtml = hljs.highlight(content, { language }).value;
  } else if (language) {
    highlightedHtml = escapeHtml(content);
  } else {
    highlightedHtml = escapeHtml(content);
  }
  return { type: 'code', lang: language, content, highlightedHtml };
}

/* ------------------------------------------------------------------ */
/* Rendering                                                           */
/* ------------------------------------------------------------------ */

function escapeHtml(value) {
  const AMP = String.fromCharCode(38);
  const LT = String.fromCharCode(60);
  const GT = String.fromCharCode(62);
  const QUOT = String.fromCharCode(34);
  return String(value)
    .replace(/&/g, AMP + 'amp;')
    .replace(/</g, AMP + 'lt;')
    .replace(/>/g, AMP + 'gt;')
    .replace(/"/g, AMP + 'quot;');
}

/**
 * Render an AST (or a single node) to HTML.
 * @param {DocNode|DocNode[]} ast
 * @returns {string}
 */
export function render(ast, options = {}) {
  const state = { tabGroup: 0 };
  const tree = options.mediaLibrary
    ? resolveMediaRefs(ast, options.mediaLibrary)
    : ast;
  return renderNodes(Array.isArray(tree) ? tree : [tree], state);
}

function renderNodes(nodes, state) {
  return nodes.map((node) => renderNode(node, state)).join('');
}

function renderNode(node, state) {
  switch (node.type) {
    case 'document':
      return renderNodes(node.children, state);
    case 'heading': {
      const depth = Math.min(Math.max(node.depth || 1, 1), 6);
      return `<h${depth}>${renderNodes(node.children, state)}</h${depth}>`;
    }
    case 'paragraph':
      return `<p>${renderNodes(node.children, state)}</p>`;
    case 'text':
      return escapeHtml(node.content);
    case 'strong':
      return `<strong>${renderNodes(node.children, state)}</strong>`;
    case 'emphasis':
      return `<em>${renderNodes(node.children, state)}</em>`;
    case 'inlineCode':
      return `<code>${escapeHtml(node.content)}</code>`;
    case 'code': {
      const cls = node.lang ? ` class="language-${escapeHtml(node.lang)}"` : '';
      return `<pre><code${cls}>${node.highlightedHtml}</code></pre>`;
    }
    case 'link':
      return `<a href="${escapeHtml(node.url)}">${renderNodes(node.children, state)}</a>`;
    case 'image': {
      const ref = parseMediaRef(node.url);
      const src = ref ? defaultMediaUrl(ref.kind, ref.id) : node.url;
      return `<img src="${escapeHtml(src)}" alt="${escapeHtml(node.alt ?? '')}">`;
    }
    case 'media': {
      const src = escapeHtml(node.url ?? '');
      const alt = escapeHtml(node.alt ?? '');
      if (node.mediaType === 'vid') {
        return `<video src="${src}" controls></video>`;
      }
      return `<img src="${src}" alt="${alt}">`;
    }
    case 'list': {
      const tag = node.ordered ? 'ol' : 'ul';
      return `<${tag}>${renderNodes(node.children, state)}</${tag}>`;
    }
    case 'listItem':
      return `<li>${renderNodes(node.children, state)}</li>`;
    case 'blockquote':
      return `<blockquote>${renderNodes(node.children, state)}</blockquote>`;
    case 'admonition': {
      const kind = ADMONITION_KINDS.includes(node.kind) ? node.kind : 'note';
      const title = escapeHtml(node.title || kind);
      return (
        `<aside class="admonition ${kind}" role="${kind}">` +
        `<p class="admonition-title">${title}</p>` +
        `${renderNodes(node.children, state)}` +
        '</aside>'
      );
    }
    case 'tabs': {
      state.tabGroup += 1;
      const group = state.tabGroup;
      const name = `tabs-${group}`;
      let html = `<div class="tabs" data-tab-group="${group}">`;
      node.tabs.forEach((tab, index) => {
        const inputId = `${name}-input-${index}`;
        const panelId = `${name}-panel-${index}`;
        const checked = index === 0 ? ' checked' : '';
        html += `<input type="radio" name="${name}" id="${inputId}"${checked}>`;
        html += `<label for="${inputId}">${escapeHtml(tab.label)}</label>`;
      });
      node.tabs.forEach((tab, index) => {
        const inputId = `${name}-input-${index}`;
        const panelId = `${name}-panel-${index}`;
        html += `<div class="tab-panel" id="${panelId}" role="tabpanel" aria-labelledby="${inputId}">`;
        html += renderNodes(tab.children, state);
        html += '</div>';
      });
      html += '</div>';
      return html;
    }
    case 'tab':
      return `<div class="tab-panel">${renderNodes(node.children, state)}</div>`;
    case 'guideStep':
      return renderGuideSteps([node], state);
    case 'thematicBreak':
      return '<hr>';
    default:
      return '';
  }
}

/* ------------------------------------------------------------------ */
/* Serialization (round-trip)                                          */
/* ------------------------------------------------------------------ */

/**
 * Serialize an AST back to Markdown. Used for round-trip checks.
 * @param {DocNode|DocNode[]} ast
 * @returns {string}
 */
export function toMarkdown(ast) {
  const nodes = Array.isArray(ast) ? ast : [ast];
  return nodes.map((node) => serializeNode(node)).filter((s) => s !== '').join('\n\n');
}

function serializeInline(nodes) {
  return nodes
    .map((node) => {
      switch (node.type) {
        case 'text':
          return node.content;
        case 'strong':
          return `**${serializeInline(node.children)}**`;
        case 'emphasis':
          return `*${serializeInline(node.children)}*`;
        case 'inlineCode':
          return `\`${node.content}\``;
        case 'link':
          return `[${serializeInline(node.children)}](${node.url})`;
        case 'image':
          return `![${node.alt ?? ''}](${node.url})`;
        case 'media':
          return `![${node.alt ?? ''}](media:${node.mediaType}:${node.id})`;
        default:
          return '';
      }
    })
    .join('');
}

function serializeNode(node) {
  switch (node.type) {
    case 'document':
      return node.children.map((c) => serializeNode(c)).filter(Boolean).join('\n\n');
    case 'heading':
      return `${'#'.repeat(node.depth)} ${serializeInline(node.children)}`;
    case 'paragraph':
      return serializeInline(node.children);
    case 'code':
      return `\`\`\`${node.lang}\n${node.content}\n\`\`\``;
    case 'list':
      return node.children
        .map((item, index) => {
          const marker = node.ordered ? `${index + 1}.` : '-';
          const body = item.children.map((c) => serializeNode(c)).filter(Boolean).join('\n');
          return `${marker} ${body}`;
        })
        .join('\n');
    case 'listItem':
      return node.children.map((c) => serializeNode(c)).filter(Boolean).join('\n');
    case 'blockquote':
      return node.children
        .map((c) => serializeNode(c))
        .filter(Boolean)
        .join('\n')
        .split('\n')
        .map((l) => `> ${l}`)
        .join('\n');
    case 'admonition':
      return `:::${node.kind}${node.title && node.title !== node.kind ? ` ${node.title}` : ''}\n${node.children
        .map((c) => serializeNode(c))
        .filter(Boolean)
        .join('\n\n')}\n:::`;
    case 'tabs':
      return `:::tabs\n${node.tabs
        .map((tab) => `:::tab ${tab.label}\n${tab.children
          .map((c) => serializeNode(c))
          .filter(Boolean)
          .join('\n\n')}\n:::`)
        .join('\n')}\n:::`;
    case 'guideStep':
      return serializeGuideStep(node);
    case 'thematicBreak':
      return '---';
    default:
      return '';
  }
}

/* ------------------------------------------------------------------ */
/* Public API                                                          */
/* ------------------------------------------------------------------ */

/**
 * Parse a Markdown document into front matter, an AST and rendered HTML.
 * @param {string} markdown
 * @returns {{frontMatter: Record<string, unknown>, ast: DocNode, html: string}}
 */
export function parse(markdown, options = {}) {
  const { frontMatter, body } = extractFrontMatter(markdown);
  let ast = { type: 'document', children: parseBlocks(body.split(/\r?\n/)) };
  if (options.mediaLibrary) {
    ast = resolveMediaRefs(ast, options.mediaLibrary);
  }
  return { frontMatter, ast, html: render(ast) };
}

/**
 * Render a Markdown document to HTML, resolving `media:` references against
 * the media library. This is the shared entry point used by the server-side
 * render and by the static export (both go through `resolveMediaRefs`).
 * @param {string} markdown
 * @param {{mediaLibrary?:Array}} [options]
 * @returns {string} the rendered HTML
 */
export function renderMarkdown(markdown, options = {}) {
  const { html } = parse(markdown, options);
  return html;
}

export default { parse, render, renderMarkdown, toMarkdown, extractFrontMatter, parseBlocks, parseInline };