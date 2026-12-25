// NO REUSE: PortalForge inserts Markdown templates, incompatible with contenteditable model synchronization.
// QuillDeck contenteditable editor.
// Copied and adapted from module:portalforge/public/js/guide-step-editor.mjs
// (US0284): direct button creation, data-action, listener, toolbar insertion.
// Lifecycle also adapts module:gridsight/public/js/workbook-toolbar.mjs.
import { Heading, Paragraph, Run } from '../../src/document/model.ts';
import { UndoRedoManager, StateCommand } from '../../src/document/undo.ts';
import { find, replace, highlightMatches, clearHighlights, createFindDialog, openFindDialog } from '../../src/document/find.ts';
import { StatsUpdater } from '../../src/document/stats.ts';

/** Add a formatting button to the editor toolbar (adapted PortalForge helper). */
export function addFormatButton(editor, format, label) {
  const doc = editor.container.ownerDocument;
  const button = doc.createElement('button');
  button.type = 'button';
  button.className = `editor-tool editor-tool-${format}`;
  button.dataset.action = format;
  button.dataset.format = format;
  button.textContent = label;
  button.setAttribute('aria-label', format);
  button.addEventListener('mousedown', (event) => event.preventDefault());
  button.addEventListener('click', () => applyInlineFormatting(editor, format));
  editor.toolbar.appendChild(button);
  return button;
}

export const STYLE_OPTIONS = Object.freeze([
  { value: 'normal', label: 'Normal' },
  { value: 'heading-1', label: 'Heading 1' },
  { value: 'heading-2', label: 'Heading 2' },
  { value: 'heading-3', label: 'Heading 3' },
  { value: 'title', label: 'Title' },
  { value: 'quote', label: 'Quote' },
  { value: 'code', label: 'Code' },
]);

let nextModelId = 1;
const modelId = () => `block-${nextModelId++}`;

function appendRun(doc, parent, run) {
  let node = doc.createElement('span');
  node.dataset.modelId = modelId();
  node.textContent = run.text;
  if (run.formatting.bold) {
    const strong = doc.createElement('strong');
    strong.appendChild(node);
    node = strong;
  }
  if (run.formatting.italic) {
    const em = doc.createElement('em');
    em.appendChild(node);
    node = em;
  }
  if (run.formatting.underline) {
    const underline = doc.createElement('u');
    underline.appendChild(node);
    node = underline;
  }
  parent.appendChild(node);
}

/** Render one Paragraph or Heading without using innerHTML. */
export function renderBlock(block, doc = globalThis.document) {
  if (!doc) throw new Error('renderBlock requires a Document');
  const isHeading = block instanceof Heading;
  const element = doc.createElement(isHeading ? `h${block.level}` : 'p');
  element.dataset.modelId = modelId();
  element.dataset.blockType = isHeading ? 'heading' : 'paragraph';
  if (isHeading) element.dataset.level = String(block.level);
  for (const run of block.runs) appendRun(doc, element, run);
  if (!block.runs.length) element.appendChild(doc.createElement('br'));
  return element;
}

/** Render model blocks into a contenteditable surface. */
export function renderDocument(blocks, surface) {
  surface.replaceChildren(...blocks.map((block) => renderBlock(block, surface.ownerDocument)));
  return surface;
}

function formattingFor(node, block) {
  const formatting = { bold: false, italic: false, underline: false };
  let current = node;
  while (current && current !== block) {
    const tag = current.nodeName?.toLowerCase();
    if (tag === 'strong' || tag === 'b') formatting.bold = true;
    if (tag === 'em' || tag === 'i') formatting.italic = true;
    if (tag === 'u') formatting.underline = true;
    current = current.parentNode;
  }
  return formatting;
}

function runsFromBlock(block) {
  const runs = [];
  const visit = (node) => {
    if (node.nodeType === 3) {
      if (node.nodeValue) runs.push(new Run(node.nodeValue, formattingFor(node, block)));
      return;
    }
    if (node.nodeType !== 1 || node.nodeName.toLowerCase() === 'br') return;
    for (const child of node.childNodes) visit(child);
  };
  for (const child of block.childNodes) visit(child);
  return runs;
}

/** Parse one rendered block back into the document model. */
export function parseBlock(element) {
  const tag = element.nodeName.toLowerCase();
  const runs = runsFromBlock(element);
  if (/^h[1-3]$/.test(tag)) return new Heading(Number(tag[1]), runs);
  return new Paragraph(runs);
}

/** Parse all direct block children of the editing surface. */
export function parseDocument(surface) {
  return Array.from(surface.children).map(parseBlock);
}

function selectedBlock(surface, selection) {
  let node = selection?.anchorNode;
  if (node?.nodeType === 3) node = node.parentNode;
  while (node && node.parentNode !== surface) node = node.parentNode;
  return node?.parentNode === surface ? node : null;
}

/** Apply a block style to the block containing the selection. */
export function applyBlockStyle(editor, style) {
  const block = selectedBlock(editor.surface, editor.document.getSelection());
  if (!block) return null;
  const model = parseBlock(block);
  let replacement;
  if (/^heading-[1-3]$/.test(style)) {
    replacement = editor.document.createElement(`h${style.at(-1)}`);
    replacement.dataset.blockType = 'heading';
    replacement.dataset.level = style.at(-1);
  } else {
    replacement = editor.document.createElement('p');
    replacement.dataset.blockType = 'paragraph';
    replacement.classList.toggle('title', style === 'title');
    replacement.classList.toggle('quote', style === 'quote');
    replacement.classList.toggle('code', style === 'code');
  }
  replacement.dataset.modelId = block.dataset.modelId || modelId();
  while (block.firstChild) replacement.appendChild(block.firstChild);
  block.replaceWith(replacement);
  editor.model[editor.surfaceChildren().indexOf(replacement)] = model instanceof Heading && !/^heading-/.test(style)
    ? new Paragraph(model.runs)
    : /^heading-[1-3]$/.test(style) ? new Heading(Number(style.at(-1)), model.runs) : model;
  const after = parseDocument(editor.surface);
  if (editor.recordChange) editor.recordChange(editor.model, after);
  else editor.syncModel();
  return replacement;
}

/** Toggle inline formatting on the current selection, splitting runs as needed. */
export function applyInlineFormatting(editor, format) {
  const selection = editor.document.getSelection();
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return false;
  const range = selection.getRangeAt(0);
  const block = selectedBlock(editor.surface, selection);
  if (!block || !block.contains(range.commonAncestorContainer)) return false;
  const model = parseBlock(block);
  const start = textOffset(block, range.startContainer, range.startOffset);
  const end = textOffset(block, range.endContainer, range.endOffset);
  const runs = splitAndFormat(model.runs, start, end, format);
  const replacement = renderBlock(model instanceof Heading ? new Heading(model.level, runs) : new Paragraph(runs), editor.document);
  replacement.dataset.modelId = block.dataset.modelId || modelId();
  replacement.className = block.className;
  block.replaceWith(replacement);
  const after = parseDocument(editor.surface);
  if (editor.recordChange) editor.recordChange(editor.model, after);
  else editor.syncModel();
  return true;
}

function textOffset(block, node, offset) {
  const range = block.ownerDocument.createRange();
  range.selectNodeContents(block);
  range.setEnd(node, offset);
  return range.toString().length;
}

export function splitAndFormat(runs, start, end, format) {
  const result = [];
  let offset = 0;
  for (const run of runs) {
    const runEnd = offset + run.text.length;
    if (runEnd <= start || offset >= end) {
      result.push(run);
    } else {
      const before = run.text.slice(0, Math.max(0, start - offset));
      const middle = run.text.slice(Math.max(0, start - offset), Math.min(run.text.length, end - offset));
      const after = run.text.slice(Math.min(run.text.length, end - offset));
      if (before) result.push(new Run(before, run.formatting));
      if (middle) result.push(new Run(middle, { ...run.formatting, [format]: !run.formatting[format] }));
      if (after) result.push(new Run(after, run.formatting));
    }
    offset = runEnd;
  }
  return result;
}

export class Editor {
  constructor(options = {}) {
    this.document = options.document ?? globalThis.document;
    this.container = options.container ?? this.document?.getElementById('editor-container');
    this.toolbar = options.toolbar ?? this.document?.getElementById('editor-toolbar');
    this.surface = options.surface ?? this.document?.getElementById('editor-surface');
    this.model = options.model ?? [new Paragraph([new Run('')])];
    this.onChange = options.onChange ?? (() => {});
    this.history = options.history ?? new UndoRedoManager();
    this.statsUpdater = new StatsUpdater((stats) => this.updateStats(stats));
    this.lastInputModel = null;
  }

  init() {
    if (!this.document || !this.container) return this;
    this.render();
    this.setupEventListeners();
    this.renderModel();
    return this;
  }

  render() {
    if (!this.toolbar) {
      this.toolbar = this.document.createElement('div');
      this.toolbar.id = 'editor-toolbar';
      this.container.appendChild(this.toolbar);
    }
    this.toolbar.setAttribute('role', 'toolbar');
    this.toolbar.setAttribute('aria-label', 'Document formatting');
    this.toolbar.replaceChildren();
    const select = this.document.createElement('select');
    select.id = 'editor-style';
    select.setAttribute('aria-label', 'Paragraph style');
    for (const option of STYLE_OPTIONS) {
      const element = this.document.createElement('option');
      element.value = option.value;
      element.textContent = option.label;
      select.appendChild(element);
    }
    this.toolbar.appendChild(select);
    for (const [format, label] of [['bold', 'B'], ['italic', 'I'], ['underline', 'U']]) {
      addFormatButton(this, format, label);
    }
    for (const [action, label] of [['undo', 'Undo'], ['redo', 'Redo'], ['find', 'Find']]) {
      const button = this.document.createElement('button');
      button.type = 'button';
      button.id = `editor-${action}`;
      button.dataset.action = action;
      button.textContent = label;
      button.addEventListener('click', () => {
        if (action === 'undo') this.history.undo();
        else if (action === 'redo') this.history.redo();
        else openFindDialog(this.document);
      });
      this.toolbar.appendChild(button);
    }
    if (!this.surface) {
      this.surface = this.document.createElement('div');
      this.surface.id = 'editor-surface';
      this.container.appendChild(this.surface);
    }
    this.surface.contentEditable = 'true';
    this.surface.setAttribute('role', 'textbox');
    this.surface.setAttribute('aria-multiline', 'true');
    this.statusBar = this.document.getElementById('editor-status') ?? this.document.createElement('div');
    this.statusBar.id = 'editor-status';
    this.statusBar.setAttribute('role', 'status');
    this.statusBar.setAttribute('aria-live', 'polite');
    if (!this.statusBar.parentNode) this.container.appendChild(this.statusBar);
    this.findDialog = createFindDialog(this.document);
    this.findDialog.querySelector('#find-query').addEventListener('input', () => this.updateFindHighlights());
    this.findDialog.querySelector('#find-replace-all').addEventListener('click', () => this.replaceAll());
    this.findDialog.addEventListener('close', () => clearHighlights(this.surface));
    this.statsUpdater.flush(this.model);
  }

  setupEventListeners() {
    this.toolbar.querySelector('#editor-style').addEventListener('change', (event) => {
      applyBlockStyle(this, event.target.value);
    });
    this.surface.addEventListener('beforeinput', () => {
      this.lastInputModel = this.model;
    });
    this.surface.addEventListener('input', () => {
      const before = this.lastInputModel ?? this.model;
      const after = parseDocument(this.surface);
      this.recordChange(before, after);
      this.lastInputModel = null;
    });
    this.document.addEventListener('selectionchange', () => this.updateToolbar());
    this.history.attachKeyboard(this.document);
    this.document.addEventListener('keydown', (event) => {
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'f') {
        event.preventDefault();
        openFindDialog(this.document);
      }
    });
  }

  surfaceChildren() { return Array.from(this.surface.children); }
  renderModel() { renderDocument(this.model, this.surface); }
  syncModel() {
    this.model = parseDocument(this.surface);
    this.onChange(this.model);
    this.statsUpdater.schedule(this.model);
    return this.model;
  }
  recordChange(before, after) {
    const apply = (model) => {
      this.model = model;
      this.renderModel();
      this.onChange(this.model);
      this.statsUpdater.schedule(this.model);
    };
    this.history.push(new StateCommand(before, after, apply));
  }
  updateStats(stats) {
    if (this.statusBar) this.statusBar.textContent = `${stats.words} words · ${stats.characters} characters · ${stats.paragraphs} paragraphs`;
  }
  updateFindHighlights() {
    const query = this.findDialog.querySelector('#find-query').value;
    highlightMatches(this.surface, find(this.model, query));
  }
  replaceAll() {
    const query = this.findDialog.querySelector('#find-query').value;
    const replacement = this.findDialog.querySelector('#find-replacement').value;
    const before = this.model;
    const after = parseDocument(this.surface);
    const count = replace(after, query, replacement);
    if (count) this.recordChange(before, after);
    return count;
  }
  updateToolbar() {
    const block = selectedBlock(this.surface, this.document.getSelection());
    if (!block) return;
    const tag = block.nodeName.toLowerCase();
    const value = /^h[1-3]$/.test(tag) ? `heading-${tag[1]}` : block.classList.contains('title') ? 'title' : block.classList.contains('quote') ? 'quote' : block.classList.contains('code') ? 'code' : 'normal';
    this.toolbar.querySelector('#editor-style').value = value;
  }
}

export default Editor;

// QuillDeck editor - layout settings panel
// Provides UI for page size, margins, headers/footers, and TOC generation

// Track changes integration constants (for visual marks)
// TODO: Full track-changes toggle button and change acceptance UI to be added
const TC_INSERT_CLASS = 'tc-insert';
const TC_DELETE_CLASS = 'tc-delete';
const TC_CHANGE_ID_ATTR = 'data-change-id';

// Default page size - TODO_OWNER: confirm with owner
const DEFAULT_SIZE = 'A4';

/**
 * Create layout settings panel HTML
 * @returns {string} HTML for the layout settings panel
 */
export function createLayoutPanel() {
  return `
    <section id="layout-settings" class="panel">
      <h2>Page Layout</h2>
      
      <div class="setting-group">
        <label for="page-size">Page Size</label>
        <select id="page-size" name="pageSize">
          <option value="A4">A4</option>
          <option value="Letter">Letter</option>
        </select>
      </div>
      
      <div class="setting-group">
        <label>Margins (inches)</label>
        <div class="margin-inputs">
          <div class="margin-input">
            <label for="margin-top">Top</label>
            <input type="number" id="margin-top" name="margins.top" step="0.25" min="0" value="1">
          </div>
          <div class="margin-input">
            <label for="margin-right">Right</label>
            <input type="number" id="margin-right" name="margins.right" step="0.25" min="0" value="1">
          </div>
          <div class="margin-input">
            <label for="margin-bottom">Bottom</label>
            <input type="number" id="margin-bottom" name="margins.bottom" step="0.25" min="0" value="1">
          </div>
          <div class="margin-input">
            <label for="margin-left">Left</label>
            <input type="number" id="margin-left" name="margins.left" step="0.25" min="0" value="1">
          </div>
        </div>
      </div>
      
      <div class="setting-group">
        <label>Header Content</label>
        <div class="header-footer-editors">
          <div class="hf-input">
            <label for="header-left">Left</label>
            <input type="text" id="header-left" placeholder="Left header">
          </div>
          <div class="hf-input">
            <label for="header-center">Center</label>
            <input type="text" id="header-center" placeholder="Center header">
          </div>
          <div class="hf-input">
            <label for="header-right">Right</label>
            <input type="text" id="header-right" placeholder="Right header">
          </div>
        </div>
      </div>
      
      <div class="setting-group">
        <label>Footer Content</label>
        <div class="header-footer-editors">
          <div class="hf-input">
            <label for="footer-left">Left</label>
            <input type="text" id="footer-left" placeholder="Left footer">
          </div>
          <div class="hf-input">
            <label for="footer-center">Center</label>
            <input type="text" id="footer-center" placeholder="Center footer">
          </div>
          <div class="hf-input">
            <label for="footer-right">Right</label>
            <input type="text" id="footer-right" placeholder="Right footer (use {pageNumber})">
          </div>
        </div>
      </div>
      
      <div class="setting-group">
        <label for="page-number-format">Page Number Format</label>
        <select id="page-number-format" name="pageNumberFormat">
          <option value="arabic">1, 2, 3...</option>
          <option value="roman">i, ii, iii...</option>
          <option value="upper-alpha">A, B, C...</option>
          <option value="lower-alpha">a, b, c...</option>
        </select>
      </div>
      
      <button type="button" id="generate-toc">Generate Table of Contents</button>
      <button type="button" id="apply-layout">Apply Layout</button>
    </section>
  `;
}

/**
 * Get current layout settings from form elements
 * @returns {Object} Current layout settings
 */
export function getLayoutSettings() {
  var pageSize = document.getElementById('page-size')?.value || DEFAULT_SIZE;
  var margins = {
    top: parseFloat(document.getElementById('margin-top')?.value || '1'),
    right: parseFloat(document.getElementById('margin-right')?.value || '1'),
    bottom: parseFloat(document.getElementById('margin-bottom')?.value || '1'),
    left: parseFloat(document.getElementById('margin-left')?.value || '1'),
  };
  var pageNumberFormat =
    document.getElementById('page-number-format')?.value || 'arabic';

  return {
    pageSize: pageSize,
    margins: margins,
    pageNumberFormat: pageNumberFormat,
  };
}

/**
 * Apply layout settings to the document
 * @param {Object} layout - The page layout settings
 */
export function applyLayout(layout) {
  // Update print CSS with new page settings
  var style = document.getElementById('print-styles');
  if (style) {
    style.textContent = layout.getPageCSS();
  }

  // Update header/footer placeholders
  updateHeadersFooters(layout);
}

/**
 * Update header and footer content in the document
 * @param {Object} layout - The page layout with header/footer content
 */
function updateHeadersFooters(layout) {
  // This would update the document's header/footer placeholders
  // For now, we just store the settings
  console.log('Headers and footers updated:', {
    headerLeft: layout.headerLeft.map(function (r) {
      return r.text;
    }),
    headerCenter: layout.headerCenter.map(function (r) {
      return r.text;
    }),
    headerRight: layout.headerRight.map(function (r) {
      return r.text;
    }),
    footerLeft: layout.footerLeft.map(function (r) {
      return r.text;
    }),
    footerCenter: layout.footerCenter.map(function (r) {
      return r.text;
    }),
    footerRight: layout.footerRight.map(function (r) {
      return r.text;
    }),
  });
}

/**
 * Generate TOC from document headings
 * @param {Array} elements - Document elements (Paragraphs and Headings)
 * @returns {string} HTML for the TOC
 */
export function generateTOCHTML(elements) {
  var toc = generateTOC(elements);
  return toHTML(toc);
}

/**
 * Convert TOC to HTML
 * @param {Object} toc - The TOC to convert
 * @returns {string} HTML string
 */
function toHTML(toc) {
  if (toc.count === 0) {
    return '<nav class="toc"><p>No table of contents</p></nav>';
  }

  var result = '<nav class="toc"><ol>\n';
  for (var i = 0; i < toc.entries.length; i++) {
    var entry = toc.entries[i];
    var indent = (entry.level - 1) * 2;
    var pageInfo =
      entry.pageNumber !== undefined
        ? ' <span class="toc-page">' + entry.pageNumber + '</span>'
        : '';
    result +=
      '  '.repeat(indent) +
      '<li class="toc-level-' +
      entry.level +
      '"><a href="#heading-' +
      entry.level +
      '-' +
      i +
      '">' +
      escapeHTML(entry.text) +
      '</a>' +
      pageInfo +
      '</li>\n';
  }
  result += '</ol></nav>';

  return result;
}

/**
 * Escape HTML special characters
 * @param {string} text - Text to escape
 * @returns {string} Escaped text
 */
function escapeHTML(text) {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Initialize layout panel on DOM load
if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', function () {
    // Create layout settings panel
    var layoutPanel = document.getElementById('layout-panel');
    if (layoutPanel) {
      layoutPanel.innerHTML = createLayoutPanel();
    }

    // Add event listeners
    var applyBtn = document.getElementById('apply-layout');
    if (applyBtn) {
      applyBtn.addEventListener('click', function () {
        var settings = getLayoutSettings();
        var layout = new PageLayout(settings);
        applyLayout(layout);
      });
    }

    var tocBtn = document.getElementById('generate-toc');
    if (tocBtn) {
      tocBtn.addEventListener('click', function () {
        // This would be called with actual document elements
        console.log('TOC generation triggered');
      });
    }
  });
}

// Import PageLayout and generateTOC for re-export
import { PageLayout } from '../../src/document/layout.ts';
import { generateTOC } from '../../src/document/toc.ts';

export { PageLayout, generateTOC };
