// US0392: styles toolbar integration with the QuillDeck contenteditable editor.
//
// Adapted from module:portalforge/public/js/guide-step-editor.mjs (US0284):
// the toolbar element is created directly, carries a `data-action`, wires its
// own listener and is inserted into the editor toolbar.
//
// The style definitions come from the style registry built by US0391
// (src/editor/styles/registry.mjs): Normal, Heading 1, Heading 2, Heading 3,
// Title, Quote, Code.

import {
  list,
  resolveInheritance,
} from '../../../src/editor/styles/registry.mjs';

/** Registry style name -> toolbar slug (the slug style used by public/js/editor.mjs). */
export const STYLE_SLUGS = Object.freeze({
  Normal: 'normal',
  'Heading 1': 'heading-1',
  'Heading 2': 'heading-2',
  'Heading 3': 'heading-3',
  Title: 'title',
  Quote: 'quote',
  Code: 'code',
});

/** Toolbar slug -> registry style name. */
export const STYLE_NAMES = Object.freeze(
  Object.fromEntries(
    Object.entries(STYLE_SLUGS).map(([name, slug]) => [slug, name]),
  ),
);

/**
 * Normalise a style reference to its registry name.
 * Accepts a registry name ("Heading 1"), a slug ("heading-1") or a Style instance.
 * @param {string|object} style
 * @returns {string|null} The registry style name, or null when unknown.
 */
export function styleName(style) {
  if (!style) return null;
  if (typeof style === 'object' && typeof style.name === 'string')
    return style.name;
  if (typeof style !== 'string') return null;
  const trimmed = style.trim();
  if (STYLE_NAMES[trimmed]) return STYLE_NAMES[trimmed];
  if (STYLE_SLUGS[trimmed]) return trimmed;
  const match = list().find(
    (entry) => entry.name.toLowerCase() === trimmed.toLowerCase(),
  );
  return match ? match.name : null;
}

/**
 * Normalise a style reference to its toolbar slug.
 * @param {string|object} style
 * @returns {string|null}
 */
export function styleSlug(style) {
  const name = styleName(style);
  return name ? (STYLE_SLUGS[name] ?? null) : null;
}

/**
 * The block element of the editing surface that contains a node.
 * @param {HTMLElement} surface
 * @param {Node|null} node
 * @returns {HTMLElement|null}
 */
export function blockOf(surface, node) {
  let current = node;
  if (current?.nodeType === 3) current = current.parentNode;
  while (current && current.parentNode !== surface)
    current = current.parentNode;
  return current && current.parentNode === surface ? current : null;
}

/**
 * The blocks of the editing surface touched by the current selection.
 * A collapsed selection yields the single block under the cursor; a range
 * spanning several paragraphs yields every block from the first to the last.
 * @param {object} editor
 * @returns {HTMLElement[]}
 */
export function selectedBlocks(editor) {
  const surface = editor?.surface;
  const selection = editor?.document?.getSelection?.();
  if (!surface || !selection || selection.rangeCount === 0) return [];
  const range = selection.getRangeAt(0);
  const children = Array.from(surface.children);
  const start = blockOf(surface, range.startContainer);
  const end = blockOf(surface, range.endContainer);
  if (!start && !end) return [];
  if (!start || !end) return [start ?? end];
  const from = children.indexOf(start);
  const to = children.indexOf(end);
  if (from === -1 || to === -1) return [start ?? end];
  return children.slice(Math.min(from, to), Math.max(from, to) + 1);
}

/**
 * The block that holds the start of the current selection.
 * @param {object} editor
 * @returns {HTMLElement|null}
 */
export function currentBlock(editor) {
  const selection = editor?.document?.getSelection?.();
  if (!selection || selection.rangeCount === 0) return null;
  const range = selection.getRangeAt(0);
  return (
    blockOf(editor.surface, range.startContainer) ??
    blockOf(editor.surface, selection.anchorNode)
  );
}

function pointsToPt(value) {
  if (typeof value !== 'string') return null;
  const match = value.match(/(-?[\d.]+)\s*(px|pt|em|rem)?/);
  if (!match) return null;
  const number = Number.parseFloat(match[1]);
  if (!Number.isFinite(number)) return null;
  const unit = match[2] ?? 'px';
  if (unit === 'pt') return number;
  if (unit === 'em' || unit === 'rem') return number * 11;
  return number * 0.75;
}

/**
 * Match the computed style of a block against the style registry.
 * @param {HTMLElement} block
 * @param {object} [view] - window used for getComputedStyle
 * @returns {string|null} Registry style name.
 */
export function styleFromComputedStyle(block, view) {
  if (!block || typeof view?.getComputedStyle !== 'function') return null;
  const computed = view.getComputedStyle(block);
  if (!computed) return null;
  const size = pointsToPt(computed.fontSize);
  const bold =
    computed.fontWeight === 'bold' ||
    Number.parseInt(computed.fontWeight, 10) >= 600;
  const italic = computed.fontStyle === 'italic';
  for (const style of list()) {
    const resolved = resolveInheritance(style);
    if (size !== null && Math.abs(size - resolved.fontSize) > 0.6) continue;
    if (bold !== resolved.bold) continue;
    if (italic !== resolved.italic) continue;
    return style.name;
  }
  return null;
}

/**
 * The paragraph style of the paragraph holding the selection start.
 * @param {object} editor
 * @returns {string|null} Registry style name, or null when there is no selection.
 */
export function getCurrentParagraphStyle(editor) {
  const block = currentBlock(editor);
  if (!block) return null;
  // The style applied by this module is recorded on the block itself.
  if (block.dataset.style) return block.dataset.style;
  const tag = block.nodeName.toLowerCase();
  if (/^h[1-3]$/.test(tag)) return `Heading ${tag[1]}`;
  if (block.classList.contains('title')) return 'Title';
  if (block.classList.contains('quote')) return 'Quote';
  if (block.classList.contains('code')) return 'Code';
  // Fall back to the computed style of the selection start for blocks that were
  // styled outside of this module.
  if (block.style?.fontSize || block.style?.fontFamily) {
    const computed = styleFromComputedStyle(
      block,
      editor.document?.defaultView,
    );
    if (computed) return computed;
  }
  return 'Normal';
}

/**
 * The toolbar slug of the paragraph style at the selection start.
 * @param {object} editor
 * @returns {string|null}
 */
export function getCurrentParagraphStyleSlug(editor) {
  return styleSlug(getCurrentParagraphStyle(editor));
}

function textOffset(block, node, offset) {
  const range = block.ownerDocument.createRange();
  range.selectNodeContents(block);
  try {
    range.setEnd(node, offset);
  } catch {
    return 0;
  }
  return range.toString().length;
}

function textNodeAt(block, offset) {
  const walker = block.ownerDocument.createTreeWalker(
    block,
    4 /* NodeFilter.SHOW_TEXT */,
  );
  let remaining = offset;
  let node = walker.nextNode();
  while (node) {
    const length = node.nodeValue.length;
    if (remaining <= length) return node;
    remaining -= length;
    node = walker.nextNode();
  }
  return walker.currentNode ?? null;
}

function applyStyleProperties(block, styleNameValue) {
  const resolved = resolveInheritance(styleNameValue);
  block.style.fontFamily = resolved.fontFamily;
  block.style.fontSize = `${resolved.fontSize}pt`;
  block.style.color = resolved.color;
  block.style.textAlign = resolved.alignment;
  block.style.lineHeight = String(resolved.lineSpacing);
  if (resolved.bold) block.style.fontWeight = 'bold';
  else block.style.fontWeight = '';
  if (resolved.italic) block.style.fontStyle = 'italic';
  else block.style.fontStyle = '';
  if (resolved.background) block.style.backgroundColor = resolved.background;
  else block.style.backgroundColor = '';
  block.dataset.style = resolved.name;
}

/**
 * Apply a paragraph style to every paragraph touched by the selection.
 * @param {object} editor - The editor instance (surface, document, model).
 * @param {string} styleNameValue - Registry name ("Heading 1") or slug ("heading-1").
 * @returns {HTMLElement[]} The blocks that were restyled.
 */
export function applyParagraphStyle(editor, styleNameValue) {
  const name = styleName(styleNameValue);
  if (!name) return [];
  const blocks = selectedBlocks(editor);
  if (!blocks.length) return [];
  const slug = STYLE_SLUGS[name];
  const replacements = [];
  const selection = editor.document?.getSelection?.();
  const range =
    selection && selection.rangeCount ? selection.getRangeAt(0) : null;
  const offsets = blocks.map((block) => {
    if (!range) return null;
    try {
      return {
        start: textOffset(block, range.startContainer, range.startOffset),
        end: textOffset(block, range.endContainer, range.endOffset),
      };
    } catch {
      return null;
    }
  });
  for (const [index, block] of blocks.entries()) {
    const doc = editor.document;
    let replacement;
    if (/^heading-[1-3]$/.test(slug)) {
      replacement = doc.createElement(`h${slug.at(-1)}`);
      replacement.dataset.blockType = 'heading';
      replacement.dataset.level = slug.at(-1);
    } else {
      replacement = doc.createElement('p');
      replacement.dataset.blockType = 'paragraph';
      replacement.classList.toggle('title', slug === 'title');
      replacement.classList.toggle('quote', slug === 'quote');
      replacement.classList.toggle('code', slug === 'code');
    }
    replacement.dataset.modelId = block.dataset.modelId ?? '';
    while (block.firstChild) replacement.appendChild(block.firstChild);
    applyStyleProperties(replacement, name);
    block.replaceWith(replacement);
    replacements.push(replacement);
    // Keep the caret in the same place after the block was replaced.
    const offset = offsets[index];
    if (offset && selection) {
      const target = textNodeAt(replacement, offset.start);
      if (target) {
        const newRange = editor.document.createRange();
        newRange.setStart(
          target,
          Math.min(offset.start, target.nodeValue.length),
        );
        const endTarget = textNodeAt(replacement, offset.end);
        newRange.setEnd(
          endTarget ?? target,
          endTarget ? Math.min(offset.end, endTarget.nodeValue.length) : 0,
        );
        selection.removeAllRanges();
        selection.addRange(newRange);
      }
    }
  }
  if (typeof editor.syncModel === 'function') editor.syncModel();
  return replacements;
}

function inlineValue(node, block, property) {
  let current = node;
  while (current && current !== block) {
    if (current.nodeType === 1 && current.style?.[property]) {
      return current.style[property];
    }
    current = current.parentNode;
  }
  if (block?.style?.[property]) return block.style[property];
  return '';
}

function pointsFromValue(value) {
  if (typeof value !== 'string') return null;
  const match = value.match(/(-?[\d.]+)\s*(px|pt|em|rem)?/);
  if (!match) return null;
  const number = Number.parseFloat(match[1]);
  if (!Number.isFinite(number)) return null;
  const unit = match[2] ?? 'px';
  if (unit === 'pt') return number;
  if (unit === 'em' || unit === 'rem') return number * 11;
  return number * 0.75;
}

function hexFromColor(value) {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed) return '';
  if (/^#[0-9a-f]{6}$/i.test(trimmed)) return trimmed.toLowerCase();
  if (/^#[0-9a-f]{3}$/i.test(trimmed)) {
    const [, r, g, b] = trimmed.match(/^#(.)(.)(.)$/);
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  const rgb = trimmed.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (rgb) {
    const hex = (n) => Number(n).toString(16).padStart(2, '0');
    return `#${hex(rgb[1])}${hex(rgb[2])}${hex(rgb[3])}`;
  }
  return trimmed.toLowerCase();
}

function containsNode(block, node) {
  let current = node;
  if (current?.nodeType === 3) current = current.parentNode;
  while (current) {
    if (current === block) return true;
    current = current.parentNode;
  }
  return false;
}

function textNodesInRange(range, blocks) {
  const nodes = [];
  for (const block of blocks) {
    let start = 0;
    let end = 0;
    if (containsNode(block, range.startContainer)) {
      try {
        start = textOffset(block, range.startContainer, range.startOffset);
      } catch {
        start = 0;
      }
    }
    if (containsNode(block, range.endContainer)) {
      try {
        end = textOffset(block, range.endContainer, range.endOffset);
      } catch {
        end = 0;
      }
    } else {
      end = block.textContent.length;
    }
    if (end < start) [start, end] = [end, start];
    const walker = block.ownerDocument.createTreeWalker(
      block,
      4 /* NodeFilter.SHOW_TEXT */,
    );
    let offset = 0;
    let node = walker.nextNode();
    while (node) {
      const length = node.nodeValue.length;
      const nodeStart = offset;
      const nodeEnd = offset + length;
      offset = nodeEnd;
      if (nodeEnd > start && nodeStart < end) nodes.push(node);
      else if (range.collapsed && nodeStart <= start && start <= nodeEnd) {
        nodes.push(node);
      }
      node = walker.nextNode();
    }
  }
  return nodes;
}

/**
 * The direct formatting of the current selection.
 *
 * Character properties (font family, font size, colour) are read from the
 * selected text nodes; paragraph properties (alignment, line spacing) from the
 * paragraphs touched by the selection. When the selection mixes values the
 * matching `mixed` flag is true and the value is null.
 *
 * @param {object} editor
 * @returns {object|null} The selection format, or null when there is no selection.
 */
export function getSelectionFormat(editor) {
  const surface = editor?.surface;
  const selection = editor?.document?.getSelection?.();
  if (!surface || !selection || selection.rangeCount === 0) return null;
  const range = selection.getRangeAt(0);
  const blocks = selectedBlocks(editor);
  if (!blocks.length) return null;

  const nodes = textNodesInRange(range, blocks);
  const families = new Set();
  const sizes = new Set();
  const colors = new Set();
  for (const node of nodes) {
    const block = blockOf(surface, node);
    families.add(inlineValue(node, block, 'fontFamily'));
    const size = pointsFromValue(inlineValue(node, block, 'fontSize'));
    sizes.add(size === null ? '' : String(size));
    colors.add(hexFromColor(inlineValue(node, block, 'color')));
  }

  const alignments = new Set();
  const heights = new Set();
  for (const block of blocks) {
    alignments.add(block.style?.textAlign ?? '');
    heights.add(block.style?.lineHeight ?? '');
  }

  const unique = (set) => [...set].filter((value) => value !== '');
  const pick = (set) => {
    const values = unique(set);
    if (!values.length) return null;
    return values.length === 1 ? values[0] : null;
  };
  const isMixed = (set) => unique(set).length > 1;

  const family = pick(families);
  const size = pick(sizes);
  const color = pick(colors);
  const alignment = pick(alignments);
  const height = pick(heights);

  return {
    fontFamily: family,
    fontSize: size === null ? null : Number(size),
    color: color || null,
    textAlign: alignment,
    lineHeight: height,
    mixed: {
      fontFamily: isMixed(families),
      fontSize: isMixed(sizes),
      color: isMixed(colors),
      textAlign: isMixed(alignments),
      lineHeight: isMixed(heights),
    },
  };
}

/**
 * Attach the paragraph-style helpers to an editor instance so the toolbar can
 * call `editor.applyParagraphStyle(styleName)` and `editor.getCurrentParagraphStyle()`.
 * @param {object} editor
 * @returns {object} The same editor instance.
 */
export function attachEditorIntegration(editor) {
  if (!editor) return editor;
  editor.applyParagraphStyle = (styleNameValue) =>
    applyParagraphStyle(editor, styleNameValue);
  editor.getCurrentParagraphStyle = () => getCurrentParagraphStyle(editor);
  editor.getCurrentParagraphStyleSlug = () =>
    getCurrentParagraphStyleSlug(editor);
  editor.getSelectionFormat = () => getSelectionFormat(editor);
  return editor;
}

export default {
  STYLE_SLUGS,
  STYLE_NAMES,
  styleName,
  styleSlug,
  blockOf,
  selectedBlocks,
  currentBlock,
  styleFromComputedStyle,
  getCurrentParagraphStyle,
  getCurrentParagraphStyleSlug,
  applyParagraphStyle,
  getSelectionFormat,
  attachEditorIntegration,
};
