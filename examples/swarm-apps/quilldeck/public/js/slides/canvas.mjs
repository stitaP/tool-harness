/**
 * Slide canvas editor with SVG rendering.
 * Provides visual editing surface with pan/zoom controls.
 */

import { PlaceholderType } from '../../../src/slides/model.mjs';

export class Canvas {
  constructor() {
    this.element = null;
    this.svg = null;
    this.slide = null;
    this.scale = 1;
    this.offsetX = 0;
    this.offsetY = 0;
    this.selectedPlaceholder = null;
    this.selectedShape = null;
    this.isDragging = false;
    this.lastX = 0;
    this.lastY = 0;
    this.minScale = 0.5;
    this.maxScale = 3;
  }

  /**
   * Mount the canvas to a DOM element
   * @param {HTMLElement} element - The container element
   */
  mount(element) {
    this.element = element;
    this._createSVG();
    this._attachEventListeners();
  }

  /**
   * Create the SVG element
   * @private
   */
  _createSVG() {
    this.svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.svg.setAttribute('viewBox', '0 0 100 75');
    this.svg.style.width = '100%';
    this.svg.style.height = '100%';
    this.svg.style.cursor = 'grab';
    this.svg.classList.add('slide-canvas');

    // Add background rect
    const background = document.createElementNS(
      'http://www.w3.org/2000/svg',
      'rect',
    );
    background.setAttribute('width', '100');
    background.setAttribute('height', '75');
    background.setAttribute('fill', '#ffffff');
    background.setAttribute('class', 'slide-background');
    this.svg.appendChild(background);

    // Add group for placeholders
    this.placeholderGroup = document.createElementNS(
      'http://www.w3.org/2000/svg',
      'g',
    );
    this.svg.appendChild(this.placeholderGroup);

    // Add group for shapes
    this.shapesGroup = document.createElementNS(
      'http://www.w3.org/2000/svg',
      'g',
    );
    this.svg.appendChild(this.shapesGroup);
    this.element.appendChild(this.svg);
  }

  /**
   * Set the current slide
   * @param {Slide} slide - The slide to display
   */
  setSlide(slide) {
    this.slide = slide;
    this.render();
  }

  /**
   * Render the slide
   */
  render() {
    if (!this.slide) return;

    // Clear existing placeholders
    this.placeholderGroup.innerHTML = '';

    // Render each placeholder
    this.slide.placeholders.forEach((placeholder) => {
      const group = this._createPlaceholderGroup(placeholder);
      this.placeholderGroup.appendChild(group);
    });

    // Render shapes
    this.renderShapes();
    // Reset view
    this.scale = 1;
    this.offsetX = 0;
    this.offsetY = 0;
    this.svg.setAttribute('viewBox', `0 0 100 75`);
  }

  /**
   * Render shapes on the slide
   */
  renderShapes() {
    if (!this.slide || !this.shapesGroup) return;

    // Clear existing shapes
    this.shapesGroup.innerHTML = '';

    // Render each shape
    this.slide.shapes.forEach((shape) => {
      if (shape.type === 'textbox') {
        this._createTextBoxGroup(shape);
      } else if (shape.type === 'group') {
        const groupElement = this._createGroupElement(shape);
        this.shapesGroup.appendChild(groupElement);
      } else {
        const group = this._createShapeGroup(shape);
        this.shapesGroup.appendChild(group);
      }
    });
  }

  /**
   * Create an SVG group for a shape
   * @param {Shape} shape - The shape to create
   * @returns {SVGGElement} The group element
   * @private
   */
  _createShapeGroup(shape) {
    const group = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    group.setAttribute('data-shape-id', shape.id);
    group.setAttribute('data-shape-type', shape.type);
    group.style.cursor = 'pointer';

    // Position the group
    group.setAttribute('transform', `translate(${shape.x}, ${shape.y})`);

    let shapeElement;

    if (shape.type === 'rect') {
      shapeElement = this._createRectShape(shape);
    } else if (shape.type === 'ellipse') {
      shapeElement = this._createEllipseShape(shape);
    } else if (shape.type === 'line') {
      shapeElement = this._createLineShape(shape);
    }

    if (shapeElement) {
      group.appendChild(shapeElement);
    }

    // Add selection highlight if selected
    if (this.selectedShape && this.selectedShape.id === shape.id) {
      this._addShapeSelectionHighlight(group, shape);
    }

    // Attach click handler
    group.addEventListener('click', (e) => this._onShapeClick(e, shape));

    return group;
  }

  /**
   * Create an SVG rect element for a rectangle shape
   * @param {Shape} shape - The shape
   * @returns {SVGRectElement}
   * @private
   */
  _createRectShape(shape) {
    const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    rect.setAttribute('width', shape.width);
    rect.setAttribute('height', shape.height);
    rect.setAttribute('fill', shape.fill);
    rect.setAttribute('stroke', shape.stroke);
    rect.setAttribute('stroke-width', shape.strokeWidth);
    rect.setAttribute('rx', '2');
    rect.setAttribute('ry', '2');
    rect.classList.add('shape-rect');
    return rect;
  }

  /**
   * Create an SVG ellipse element for an ellipse shape
   * @param {Shape} shape - The shape
   * @returns {SVGEllipseElement}
   * @private
   */
  _createEllipseShape(shape) {
    const ellipse = document.createElementNS(
      'http://www.w3.org/2000/svg',
      'ellipse',
    );
    ellipse.setAttribute('cx', shape.width / 2);
    ellipse.setAttribute('cy', shape.height / 2);
    ellipse.setAttribute('rx', shape.width / 2);
    ellipse.setAttribute('ry', shape.height / 2);
    ellipse.setAttribute('fill', shape.fill);
    ellipse.setAttribute('stroke', shape.stroke);
    ellipse.setAttribute('stroke-width', shape.strokeWidth);
    ellipse.classList.add('shape-ellipse');
    return ellipse;
  }

  /**
   * Create an SVG line element for a line shape
   * @param {Shape} shape - The shape
   * @returns {SVGLineElement}
   * @private
   */
  _createLineShape(shape) {
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    line.setAttribute('x1', '0');
    line.setAttribute('y1', '0');
    line.setAttribute('x2', shape.width);
    line.setAttribute('y2', shape.height);
    line.setAttribute('stroke', shape.stroke);
    line.setAttribute('stroke-width', shape.strokeWidth);
    line.classList.add('shape-line');
    return line;
  }

  /**
   * Add selection highlight to a shape group
   * @param {SVGGElement} group - The shape group
   * @param {Shape} shape - The shape
   * @private
   */
  _addShapeSelectionHighlight(group, shape) {
    const highlight = document.createElementNS(
      'http://www.w3.org/2000/svg',
      'rect',
    );
    highlight.setAttribute('width', shape.width);
    highlight.setAttribute('height', shape.height);
    highlight.setAttribute('fill', 'none');
    highlight.setAttribute('stroke', '#0066cc');
    highlight.setAttribute('stroke-width', '2');
    highlight.setAttribute('rx', '2');
    highlight.setAttribute('ry', '2');
    highlight.classList.add('shape-selected');
    group.appendChild(highlight);
  }

  /**
   * Create an SVG group for a TextBox
   * @param {TextBox} textBox - The text box to create
   * @returns {SVGGElement} The group element
   * @private
   */
  _createTextBoxGroup(textBox) {
    const group = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    group.setAttribute('data-textbox-id', textBox.id);
    group.setAttribute('data-shape-type', 'textbox');
    group.style.cursor = 'pointer';

    // Position the group
    group.setAttribute('transform', `translate(${textBox.x}, ${textBox.y})`);

    // Create the foreignObject element for text rendering with contenteditable
    const foreignObject = document.createElementNS('http://www.w3.org/2000/svg', 'foreignObject');
    foreignObject.setAttribute('width', textBox.width);
    foreignObject.setAttribute('height', textBox.height);
    foreignObject.setAttribute('x', 0);
    foreignObject.setAttribute('y', 0);

    // Content editable div for live editing
    const contentDiv = document.createElement('div');
    contentDiv.className = 'textbox-editor';
    contentDiv.contentEditable = 'false'; // initially non-editable, click to edit
    contentDiv.style.cssText = `
      width: 100%;
      height: 100%;
      padding: 8px;
      font-family: inherit;
      font-size: 14px;
      line-height: 1.6;
      text-align: left;
      outline: none;
      background: transparent;
      white-space: pre-wrap;
    `;

    // Set initial content from the text box model
    const initialText = textBox.paragraphs.length > 0 ? textBox.paragraphs[0].text : '';
    contentDiv.textContent = initialText;

    foreignObject.appendChild(contentDiv);
    group.appendChild(foreignObject);

    // Add click handler for double-click to edit
    group.addEventListener('click', (e) => {
      e.stopPropagation();
      // Don't auto-enter edit on single click - double click does that
    });

    // Add double-click handler for edit mode
    group.addEventListener('dblclick', (e) => {
      e.stopPropagation();
      this._onTextBoxDblClick(group, textBox);
    });

    // Add click handler to select the text box
    group.addEventListener('click', (e) => {
      e.stopPropagation();
      this._onTextBoxClick(textBox);
    });

    return group;
  }

  _onTextBoxClick(textBox) {
    // Select the text box - could highlight it
    // In a full implementation, we'd track selected text box
    console.log('Text box clicked:', textBox.id, textBox.paragraphs[0]?.text || '');
  }

  _onTextBoxDblClick(group, textBox) {
    // Enter edit mode for this text box
    // We need access to the TextBoxTool, but for now just log
    // In full implementation, the canvas would have a reference to the tool
    console.log('Double-click on text box, entering edit mode:', textBox.id);
  }

  /**
   * Create an SVG group element for a Group object
   * @param {Group} group - The group to create
   * @returns {SVGGElement} The group element
   * @private
   */
  _createGroupElement(group) {
    const svgGroup = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    svgGroup.setAttribute('data-group-id', group.id);
    svgGroup.setAttribute('data-shape-type', 'group');
    svgGroup.style.cursor = 'pointer';

    // Position the group
    svgGroup.setAttribute('transform', `translate(${group.x}, ${group.y})`);

    // Render children inside the group
    group.children.forEach(child => {
      let childElement;
      if (child.type === 'textbox') {
        childElement = this._createTextBoxGroup(child);
      } else if (child.type === 'group') {
        childElement = this._createGroupElement(child);
      } else {
        childElement = this._createShapeGroup(child);
      }
      // Apply group rotation transform if any
      if (childElement && group.rotation !== 0) {
        const currentTransform = childElement.getAttribute('transform') || '';
        childElement.setAttribute('transform', `${currentTransform} rotate(${group.rotation}, ${child.width / 2}, ${child.height / 2})`);
      }
      if (childElement) {
        svgGroup.appendChild(childElement);
      }
    });

    // Add selection highlight if selected
    if (this.selectedShape && this.selectedShape.id === group.id) {
      this._addShapeSelectionHighlight(svgGroup, group);
    }

    // Attach click handler
    svgGroup.addEventListener('click', (e) => this._onShapeClick(e, group));

    return svgGroup;
  }

  /**
   * Create an SVG group for a placeholder
   * @param {Placeholder} placeholder - The placeholder to create
   * @returns {SVGGElement} The group element
   * @private
   */
  _createPlaceholderGroup(placeholder) {
    const group = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    group.setAttribute('data-placeholder-id', placeholder.id);
    group.setAttribute('data-placeholder-type', placeholder.type);
    group.style.cursor = 'pointer';

    // Position the group
    group.setAttribute(
      'transform',
      `translate(${placeholder.x}, ${placeholder.y})`,
    );

    // Create border rect
    const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    rect.setAttribute('width', placeholder.width);
    rect.setAttribute('height', placeholder.height);
    rect.setAttribute('fill', 'none');
    rect.setAttribute('stroke', '#cccccc');
    rect.setAttribute('stroke-width', '0.5');
    rect.setAttribute('rx', '2');
    rect.setAttribute('ry', '2');
    rect.classList.add('placeholder-border');

    // Add dashed stroke for empty placeholder
    if (!placeholder.content) {
      rect.setAttribute('stroke-dasharray', '2 2');
    }

    group.appendChild(rect);

    // Add selection highlight if selected
    if (
      this.selectedPlaceholder &&
      this.selectedPlaceholder.id === placeholder.id
    ) {
      const highlight = document.createElementNS(
        'http://www.w3.org/2000/svg',
        'rect',
      );
      highlight.setAttribute('width', placeholder.width);
      highlight.setAttribute('height', placeholder.height);
      highlight.setAttribute('fill', 'none');
      highlight.setAttribute('stroke', '#0066cc');
      highlight.setAttribute('stroke-width', '2');
      highlight.setAttribute('rx', '2');
      highlight.setAttribute('ry', '2');
      highlight.classList.add('placeholder-selected');
      group.appendChild(highlight);
    }

    // Add placeholder label
    const text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    text.setAttribute('x', placeholder.width / 2);
    text.setAttribute('y', placeholder.height / 2);
    text.setAttribute('text-anchor', 'middle');
    text.setAttribute('dominant-baseline', 'middle');
    text.setAttribute('font-size', '3');
    text.setAttribute('fill', '#999999');
    text.setAttribute('pointer-events', 'none');
    text.textContent = this._getPlaceholderLabel(placeholder.type);
    group.appendChild(text);

    // Attach click handler
    group.addEventListener('click', (e) =>
      this._onPlaceholderClick(e, placeholder),
    );

    return group;
  }

  /**
   * Get label for placeholder type
   * @param {string} type - The placeholder type
   * @returns {string} The label
   * @private
   */
  _getPlaceholderLabel(type) {
    const labels = {
      [PlaceholderType.title]: 'Title',
      [PlaceholderType.body]: 'Body',
      [PlaceholderType.content]: 'Content',
      [PlaceholderType.image]: 'Image',
      [PlaceholderType.chart]: 'Chart',
      [PlaceholderType.table]: 'Table',
      [PlaceholderType.media]: 'Media',
    };
    return labels[type] || type;
  }

  /**
   * Handle placeholder click
   * @param {MouseEvent} e - The click event
   * @param {Placeholder} placeholder - The clicked placeholder
   * @private
   */
  _onPlaceholderClick(e, placeholder) {
    e.stopPropagation();
    this.selectedPlaceholder = placeholder;
    this.selectedShape = null;
    this._updateSelectionHighlight();
  }

  /**
   * Handle shape click
   * @param {MouseEvent} e - The click event
   * @param {Shape} shape - The clicked shape
   * @private
   */
  _onShapeClick(e, shape) {
    e.stopPropagation();
    this.selectedShape = shape;
    this.selectedPlaceholder = null;
    this._updateShapeSelectionHighlight();
  }

  /**
   * Update shape selection highlight
   * @private
   */
  _updateShapeSelectionHighlight() {
    // Remove all shape selection highlights
    const highlights = this.svg.querySelectorAll('.shape-selected');
    highlights.forEach((h) => h.remove());

    // Add highlight to selected shape
    if (this.selectedShape) {
      // Query for both regular shapes and groups
      const group = this.svg.querySelector(
        `g[data-shape-id="${this.selectedShape.id}"], g[data-group-id="${this.selectedShape.id}"]`,
      );
      if (group) {
        const highlight = document.createElementNS(
          'http://www.w3.org/2000/svg',
          'rect',
        );
        highlight.setAttribute('width', this.selectedShape.width);
        highlight.setAttribute('height', this.selectedShape.height);
        highlight.setAttribute('fill', 'none');
        highlight.setAttribute('stroke', '#0066cc');
        highlight.setAttribute('stroke-width', '2');
        highlight.setAttribute('rx', '2');
        highlight.setAttribute('ry', '2');
        highlight.classList.add('shape-selected');
        group.appendChild(highlight);
      }
    }
  }

  /**
   * Update selection highlight
   * @private
   */
  _updateSelectionHighlight() {
    // Remove all selection highlights
    const highlights = this.svg.querySelectorAll('.placeholder-selected');
    highlights.forEach((h) => h.remove());

    // Add highlight to selected placeholder
    if (this.selectedPlaceholder) {
      const group = this.svg.querySelector(
        `g[data-placeholder-id="${this.selectedPlaceholder.id}"]`,
      );
      if (group) {
        const highlight = document.createElementNS(
          'http://www.w3.org/2000/svg',
          'rect',
        );
        highlight.setAttribute('width', this.selectedPlaceholder.width);
        highlight.setAttribute('height', this.selectedPlaceholder.height);
        highlight.setAttribute('fill', 'none');
        highlight.setAttribute('stroke', '#0066cc');
        highlight.setAttribute('stroke-width', '2');
        highlight.setAttribute('rx', '2');
        highlight.setAttribute('ry', '2');
        highlight.classList.add('placeholder-selected');
        group.appendChild(highlight);
      }
    }
  }

  /**
   * Attach event listeners
   * @private
   */
  _attachEventListeners() {
    // Mouse events
    this.svg.addEventListener('mousedown', (e) => this._onMouseDown(e));
    this.svg.addEventListener('mousemove', (e) => this._onMouseMove(e));
    this.svg.addEventListener('mouseup', (e) => this._onMouseUp(e));
    this.svg.addEventListener('wheel', (e) => this._onWheel(e));

    // Touch events
    this.svg.addEventListener('touchstart', (e) => this._onTouchStart(e));
    this.svg.addEventListener('touchmove', (e) => this._onTouchMove(e));
    this.svg.addEventListener('touchend', (e) => this._onTouchEnd(e));
  }

  /**
   * Handle mouse down
   * @param {MouseEvent} e - The mouse event
   * @private
   */
  _onMouseDown(e) {
    if (e.button !== 0) return; // Only left button

    // Check if we're clicking on a placeholder
    const placeholder = this._getPlaceholderAtPoint(e.clientX, e.clientY);
    if (placeholder) {
      this.selectedPlaceholder = placeholder;
      this._updateSelectionHighlight();
    }

    this.isDragging = true;
    this.lastX = e.clientX;
    this.lastY = e.clientY;
    this.svg.style.cursor = 'grabbing';
  }

  /**
   * Handle mouse move
   * @param {MouseEvent} e - The mouse event
   * @private
   */
  _onMouseMove(e) {
    if (!this.isDragging) return;

    const dx = (e.clientX - this.lastX) * 0.01;
    const dy = (e.clientY - this.lastY) * 0.01;

    this.offsetX += dx;
    this.offsetY += dy;

    this._applyTransform();

    this.lastX = e.clientX;
    this.lastY = e.clientY;
  }

  /**
   * Handle mouse up
   * @param {MouseEvent} e - The mouse event
   * @private
   */
  _onMouseUp() {
    this.isDragging = false;
    this.svg.style.cursor = 'grab';
  }

  /**
   * Handle wheel (zoom with Ctrl)
   * @param {WheelEvent} e - The wheel event
   * @private
   */
  _onWheel(e) {
    if (!e.ctrlKey) return;

    e.preventDefault();

    const delta = e.deltaY > 0 ? -0.1 : 0.1;
    this.scale = Math.max(
      this.minScale,
      Math.min(this.maxScale, this.scale + delta),
    );

    this._applyTransform();
  }

  /**
   * Handle touch start
   * @param {TouchEvent} e - The touch event
   * @private
   */
  _onTouchStart(e) {
    if (e.touches.length === 1) {
      // Single finger pan
      this.isDragging = true;
      this.lastX = e.touches[0].clientX;
      this.lastY = e.touches[0].clientY;
    } else if (e.touches.length === 2) {
      // Pinch zoom
      this._pinchStartDistance = this._getTouchDistance(e.touches);
      this._pinchStartScale = this.scale;
    }
  }

  /**
   * Handle touch move
   * @param {TouchEvent} e - The touch event
   * @private
   */
  _onTouchMove(e) {
    if (e.touches.length === 1 && this.isDragging) {
      const dx = (e.touches[0].clientX - this.lastX) * 0.01;
      const dy = (e.touches[0].clientY - this.lastY) * 0.01;

      this.offsetX += dx;
      this.offsetY += dy;

      this._applyTransform();

      this.lastX = e.touches[0].clientX;
      this.lastY = e.touches[0].clientY;
    } else if (e.touches.length === 2) {
      // Pinch zoom
      const currentDistance = this._getTouchDistance(e.touches);
      const scaleChange = currentDistance / this._pinchStartDistance;
      this.scale = Math.max(
        this.minScale,
        Math.min(this.maxScale, this._pinchStartScale * scaleChange),
      );

      this._applyTransform();
    }
  }

  /**
   * Handle touch end
   * @param {TouchEvent} e - The touch event
   * @private
   */
  _onTouchEnd() {
    this.isDragging = false;
    this.svg.style.cursor = 'grab';
  }

  /**
   * Get distance between two touches
   * @param {TouchList} touches - The touch list
   * @returns {number} The distance
   * @private
   */
  _getTouchDistance(touches) {
    const dx = touches[1].clientX - touches[0].clientX;
    const dy = touches[1].clientY - touches[0].clientY;
    return Math.sqrt(dx * dx + dy * dy);
  }

  /**
   * Apply transform to SVG
   * @private
   */
  _applyTransform() {
    const viewBox = `0 0 ${100 * this.scale} ${75 * this.scale}`;
    const transform = `translate(${this.offsetX * 100}, ${this.offsetY * 100}) scale(${this.scale})`;

    this.svg.setAttribute('viewBox', viewBox);
    this.svg.setAttribute(
      'style',
      `transform: ${transform}; transform-origin: 0 0;`,
    );
  }

  /**
   * Zoom the canvas
   * @param {number} factor - Zoom factor
   */
  zoom(factor) {
    this.scale = Math.max(
      this.minScale,
      Math.min(this.maxScale, this.scale * factor),
    );
    this._applyTransform();
  }

  /**
   * Pan the canvas
   * @param {number} dx - X offset
   * @param {number} dy - Y offset
   */
  pan(dx, dy) {
    this.offsetX += dx;
    this.offsetY += dy;
    this._applyTransform();
  }

  /**
   * Get placeholder at point
   * @param {number} clientX - X coordinate
   * @param {number} clientY - Y coordinate
   * @returns {Placeholder|null} The placeholder or null
   * @private
   */
  _getPlaceholderAtPoint(clientX, clientY) {
    const rect = this.svg.getBoundingClientRect();
    const x = ((clientX - rect.left) / rect.width) * 100;
    const y = ((clientY - rect.top) / rect.height) * 75;

    return this.slide.placeholders.find(
      (p) => x >= p.x && x < p.x + p.width && y >= p.y && y < p.y + p.height,
    );
  }

  /**
   * Apply a layout to the current slide
   * Clears existing placeholders and renders new layout's placeholders
   * @param {string} layoutType - The layout type to apply
   */
  applyLayout(layoutType) {
    if (!this.slide) return;

    // Store content from old placeholders
    const oldPlaceholders = new Map();
    this.slide.placeholders.forEach((p) => {
      if (p.content) {
        oldPlaceholders.set(p.type, p.content);
      }
    });

    // Change the slide layout
    this.slide.changeLayout(layoutType);

    // Restore content to matching placeholder types
    this.slide.placeholders.forEach((p) => {
      if (oldPlaceholders.has(p.type)) {
        p.content = oldPlaceholders.get(p.type);
      }
    });

    // Re-render
    this.render();
  }

  /**
   * Destroy the canvas
   */
  destroy() {
    // Remove event listeners
    this.svg.removeEventListener('mousedown', this._onMouseDown);
    this.svg.removeEventListener('mousemove', this._onMouseMove);
    this.svg.removeEventListener('mouseup', this._onMouseUp);
    this.svg.removeEventListener('wheel', this._onWheel);
    this.svg.removeEventListener('touchstart', this._onTouchStart);
    this.svg.removeEventListener('touchmove', this._onTouchMove);
    this.svg.removeEventListener('touchend', this._onTouchEnd);

    // Remove from DOM
    if (this.svg.parentNode) {
      this.svg.parentNode.removeChild(this.svg);
    }
  }
}

export default Canvas;
