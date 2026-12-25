/**
 * TextBoxTool – click-to-create, double-click-to-edit text boxes on the slide canvas.
 *
 * Interaction flow:
 *   1. Click on empty canvas → create a new TextBox at the click position with default size.
 *   2. Double-click on a TextBox → enter edit mode: show a contenteditable <foreignObject>
 *      overlay with the text content, and render a minimal formatting toolbar.
 *   3. Blinking cursor appears in the contenteditable div.
 *   4. User types and uses formatting buttons (bold, italic, underline, font size, color).
 *   5. Click outside or press Esc → exit edit mode, sync model from DOM.
 *
 * Exported:
 *   TextBoxTool class
 *   Constants for default size and formatting options
 */

import { TextBox } from '../../src/slides/model.mjs';
import { Run, Paragraph } from '../document/model.ts';
import { addFormatButton, STYLE_OPTIONS, applyInlineFormatting, splitAndFormat, renderBlock } from '../editor.mjs';

// Default dimensions for a new text box
export const TEXTBOX_DEFAULT_WIDTH = 200;
export const TEXTBOX_DEFAULT_HEIGHT = 50;

// Formatting commands supported on text box content
export const TEXTBOX_FORMAT_COMMANDS = ['bold', 'italic', 'underline'];

/**
 * TextBoxTool manages creating, editing, and rendering text boxes on a slide.
 */
export class TextBoxTool {
  constructor({ canvas, onChange }) {
    this.canvas = canvas;
    this.onChange = onChange; // callback when model changes
    this.activeTextBox = null; // currently edited TextBox
    this.editing = false; // are we in edit mode?
    this.toolbar = null; // formatting toolbar element
    this._init();
  }

  _init() {
    // Attach click and double-click listeners to the canvas SVG
    this.canvas.svg.addEventListener('click', (e) => this._onCanvasClick(e));
    this.canvas.svg.addEventListener('dblclick', (e) => this._onCanvasDblClick(e));
  }

  /** Create a new TextBox at given coordinates */
  _createTextBoxAt(x, y) {
    const tb = new TextBox({ x, y, width: TEXTBOX_DEFAULT_WIDTH, height: TEXTBOX_DEFAULT_HEIGHT });
    this.canvas.slide.shapes.push(tb);
    this.canvas.renderShapes();
    this.onChange && this.onChange();
    this.activeTextBox = tb;
    this._enterEditMode(tb);
  }

  /** Enter edit mode for a TextBox */
  _enterEditMode(tb) {
    if (this.editing) this._exitEditMode();

    this.editing = true;
    this.activeTextBox = tb;

    // Create toolbar if not exists
    if (!this.toolbar) {
      this.toolbar = document.createElement('div');
      this.toolbar.className = 'textbox-toolbar';
      this.toolbar.style.cssText = `
        position: absolute;
        background: #f5f5f5;
        border: 1px solid #ddd;
        padding: 4px;
        z-index: 1000;
        font-size: 12px;
      `;

      // Add formatting buttons
      for (const [format, label] of [['bold', 'B'], ['italic', 'I'], ['underline', 'U']]) {
        const btn = addFormatButton(
          { container: this.toolbar, toolbar: this.toolbar, surface: null, document: globalThis.document },
          format,
          label
        );
        btn.textContent = label;
        btn.dataset.format = format;
        btn.addEventListener('click', () => this._onFormatClick(format));
      }
      document.body.appendChild(this.toolbar);
    }

    // Position toolbar near the text box
    this._positionToolbar();

    // Create the contenteditable <foreignObject> overlay
    const existing = document.querySelector('.textbox-editor-overlay');
    if (existing) existing.remove();

    const foreignObject = document.createElementNS('http://www.w3.org/2000/svg', 'foreignObject');
    foreignObject.setAttribute('x', this.activeTextBox.x);
    foreignObject.setAttribute('y', this.activeTextBox.y);
    foreignObject.setAttribute('width', this.activeTextBox.width);
    foreignObject.setAttribute('height', this.activeTextBox.height);
    foreignObject.setAttribute('pointer-events', 'all');

    const contentDiv = document.createElement('div');
    contentDiv.className = 'textbox-editor';
    contentDiv.contentEditable = 'true';
    contentDiv.style.cssText = `
      width: 100%;
      height: 100%;
      padding: 8px;
      font-family: inherit;
      font-size: 14px;
      line-height: 1.6;
      outline: none;
      background: transparent;
    `;

    // Set initial content from the text box model
    const initialText = tb.paragraphs.length > 0 ? tb.paragraphs[0].text : '';
    contentDiv.textContent = initialText;

    // Blink cursor focus
    contentDiv.focus();

    // Sync model when content changes
    contentDiv.addEventListener('input', () => this._onContentInput(tb, contentDiv));
    contentDiv.addEventListener('keydown', (e) => this._onKeyDown(tb, contentDiv, e));

    foreignObject.appendChild(contentDiv);
    this.canvas.svg.appendChild(foreignObject);

    // Position the foreignObject to align with the text box
    this._positionForeignObject(foreignObject);
  }

  _positionToolbar() {
    if (!this.activeTextBox) return;
    const rect = this.canvas.svg.parentNode.getBoundingClientRect();
    const boxRect = this.activeTextBox.getBounds ? this.activeTextBox.getBounds() : {
      x: this.activeTextBox.x,
      y: this.activeTextBox.y,
      width: this.activeTextBox.width,
      height: this.activeTextBox.height,
    };
    // Position above the text box, with some offset
    this.toolbar.style.top = `${rect.top - this.toolbar.offsetHeight - 8}px`;
    this.toolbar.style.left = `${rect.left + boxRect.x}px`;
  }

  _positionForeignObject(foreignObject) {
    if (!this.activeTextBox) return;
    const svgRect = this.canvas.svg.getBoundingClientRect();
    const scale = this.canvas.scale || 1;
    foreignObject.setAttribute('x', (this.activeTextBox.x - svgRect.left) * scale);
    foreignObject.setAttribute('y', (this.activeTextBox.y - svgRect.top) * scale);
    foreignObject.setAttribute('width', this.activeTextBox.width * scale);
    foreignObject.setAttribute('height', this.activeTextBox.height * scale);
  }

  /** Handle formatting button click */
  _onFormatClick(format) {
    if (!this.activeTextBox || !this.editing) return;

    const selection = globalThis.document.getSelection();
    if (!selection || selection.rangeCount === 0) return;

    const range = selection.getRangeAt(0);
    const block = this._getSelectedBlock();
    if (!block) return;

    // Apply inline formatting using the editor's splitAndFormat logic
    const model = this.activeTextBox.paragraphs.length > 0 ? this.activeTextBox.paragraphs[0] : new Paragraph([new Run('')]);
    const start = 0; // simplified: start of content
    const end = model.text.length; // end of content

    const runs = splitAndFormat(model.runs, start, end, format);
    this.activeTextBox.paragraphs = [new Paragraph(runs)];
    this.onChange && this.onChange();

    // Re-render the contenteditable with updated formatting
    this._rerenderContent();
  }

  _getSelectedBlock() {
    // Find the nearest block element containing the selection
    const selection = globalThis.document.getSelection();
    if (!selection || selection.rangeCount === 0) return null;
    const node = selection.anchorNode;
    let current = node;
    while (current && current.nodeType === 3) current = current.parentNode; // skip text nodes
    // Walk up to find a known element
    while (current && current !== this.canvas.svg) {
      if (current.tagName && (current.tagName === 'DIV' || current.tagName === 'SPAN')) return current;
      current = current.parentNode;
    }
    return null;
  }

  _rerenderContent() {
    if (!this.activeTextBox) return;

    // Remove existing foreignObject and re-create
    const existing = this.canvas.svg.querySelector('.textbox-editor-overlay');
    if (existing) existing.remove();

    const foreignObject = document.createElementNS('http://www.w3.org/2000/svg', 'foreignObject');
    foreignObject.setAttribute('class', 'textbox-editor-overlay');
    foreignObject.setAttribute('x', this.activeTextBox.x);
    foreignObject.setAttribute('y', this.activeTextBox.y);
    foreignObject.setAttribute('width', this.activeTextBox.width);
    foreignObject.setAttribute('height', this.activeTextBox.height);
    foreignObject.setAttribute('pointer-events', 'all');

    const contentDiv = document.createElement('div');
    contentDiv.className = 'textbox-editor';
    contentDiv.contentEditable = 'true';
    contentDiv.style.cssText = `
      width: 100%;
      height: 100%;
      padding: 8px;
      font-family: inherit;
      font-size: 14px;
      line-height: 1.6;
      outline: none;
      background: transparent;
    `;

    const text = this.activeTextBox.paragraphs.length > 0 ? this.activeTextBox.paragraphs[0].text : '';
    contentDiv.textContent = text;

    contentDiv.focus();
    contentDiv.addEventListener('input', () => this._onContentInput(this.activeTextBox, contentDiv));
    contentDiv.addEventListener('keydown', (e) => this._onKeyDown(this.activeTextBox, contentDiv, e));

    foreignObject.appendChild(contentDiv);
    this.canvas.svg.appendChild(foreignObject);
    this._positionForeignObject(foreignObject);
  }

  _onContentInput(tb, contentDiv) {
    // Update the text box model from the DOM
    tb.paragraphs = [new Paragraph([new Run(contentDiv.textContent)])];
    this.onChange && this.onChange();
  }

  _onKeyDown(tb, contentDiv, e) {
    // Enter key: exit edit mode (submit)
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      this._exitEditMode();
      return;
    }

    // Escape key: exit edit mode without saving
    if (e.key === 'Escape') {
      e.preventDefault();
      this._exitEditMode(false); // don't save changes
      return;
    }
  }

  /** Exit edit mode */
  _exitEditMode(commit = true) {
    if (!this.editing) return;
    this.editing = false;
    this.activeTextBox = null;

    // Remove toolbar
    if (this.toolbar && this.toolbar.parentNode) {
      this.toolbar.parentNode.removeChild(this.toolbar);
    }
    this.toolbar = null;

    // Remove the foreignObject overlay
    const overlay = this.canvas.svg.querySelector('.textbox-editor-overlay');
    if (overlay && overlay.parentNode) {
      overlay.parentNode.removeChild(overlay);
    }

    // Optionally sync model one more time if committing
    if (commit) {
      this._syncModelFromDOM();
    }
  }

  _syncModelFromDOM() {
    // Find all text box overlays and sync their content back to models
    const overlays = this.canvas.svg.querySelectorAll('.textbox-editor-overlay');
    overlays.forEach((overlay) => {
      const contentDiv = overlay.querySelector('.textbox-editor');
      if (contentDiv) {
        const text = contentDiv.textContent;
        // Find the associated TextBox (could store data attribute)
        // For now, just log - in a full impl we'd link them
        console.log('Text box content:', text);
      }
    });
  }

  /** Handle canvas click - create new text box or exit edit mode */
  _onCanvasClick(e) {
    // If we're currently editing, clicking outside the text box exits edit mode
    if (this.editing) {
      const target = e.target;
      // Check if click was on the toolbar or overlay
      if (target === this.toolbar || target === this.canvas.svg || target.classList?.contains('textbox-editor-overlay')) {
        this._exitEditMode();
      }
      return;
    }

    // Otherwise, check if we clicked on an existing text box
    const clickX = e.clientX;
    const clickY = e.clientY;
    const svg = this.canvas.svg;
    const rect = svg.getBoundingClientRect();
    const svgX = ((clickX - rect.left) / rect.width) * 100;
    const svgY = ((clickY - rect.top) / rect.height) * 75;

    const clickedShape = this.canvas.shapesGroup?.querySelector(`g[data-shape-id]`);
    // Simple hit test - check if we hit a textbox
    // In a full implementation, we'd have better hit testing

    // If no existing text box was clicked, create a new one
    this._createTextBoxAt(svgX, svgY);
  }

  _onCanvasDblClick(e) {
    // If editing, double-click should exit or handle special cases
    if (this.editing) return;

    // Check if double-click was on a textbox
    const target = e.target;
    // Walk up to find a textbox or its overlay
    let node = target;
    while (node) {
      if (node.classList?.contains('textbox-editor-overlay') || node.classList?.contains('textbox-editor')) {
        // Already editing or should enter edit mode - but we're not editing, so enter
        // For now, find the parent textbox
        const tb = this._findTextboxFromNode(node);
        if (tb) {
          this._enterEditMode(tb);
          break;
        }
      }
      if (node.tagName && node.tagName.toLowerCase() === 'g' && node.dataset.shapeId) {
        // It's a shape group - check if it's a textbox
        // Could add a data-type attribute to distinguish
        break;
      }
      node = node.parentNode;
    }
  }

  _findTextboxFromNode(node) {
    // Walk up to find a textbox by checking data attributes or class
    let current = node;
    while (current && current !== this.canvas.svg) {
      if (current.dataset && current.dataset.textboxId) {
        return this.canvas.slide.shapes.find(s => s.id === current.dataset.textboxId);
      }
      if (current.classList?.contains('textbox')) break;
      current = current.parentNode;
    }
    return null;
  }
}

/**
 * Initialize text box tool on a canvas element
 * @param {HTMLElement} svgElement - The SVG canvas element
 * @param {Object} options - Options { onChange: callback }
 * @returns {TextBoxTool} The initialized tool
 */
export function initTextBoxTool(svgElement, { onChange }) {
  const canvas = new Canvas(); // Canvas is already mounted; we just need the reference
  // Actually, the canvas should already be mounted; we just need to attach the tool
  // This is a simplified init - the canvas is passed in from the parent
  return new TextBoxTool({ canvas: { svg: svgElement, slide: { shapes: [], renderShapes: () => {} }, render: () => {} }, onChange });
}