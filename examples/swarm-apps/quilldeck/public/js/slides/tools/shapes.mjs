/**
 * Shape tool for inserting and manipulating shapes on slides.
 * Provides rectangle, ellipse, and line tools.
 */

import { Shape } from '../../../../src/slides/model.mjs';

export class ShapeTool {
  constructor(canvas) {
    this.canvas = canvas;
    this.activeShapeType = null;
    this.currentShape = null;
    this.isDrawing = false;
    this.startX = 0;
    this.startY = 0;
  }

  /**
   * Activate the shape tool for a specific shape type
   * @param {string} type - Shape type: 'rect', 'ellipse', 'line'
   */
  activate(type) {
    this.activeShapeType = type;
    this.isDrawing = false;
    this.currentShape = null;
  }

  /**
   * Deactivate the shape tool
   */
  deactivate() {
    this.activeShapeType = null;
    this.isDrawing = false;
    this.currentShape = null;
  }

  /**
   * Handle pointer down event
   * @param {MouseEvent} e - The mouse event
   */
  onPointerDown(e) {
    if (!this.activeShapeType) return;

    const rect = this.canvas.svg.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * 100;
    const y = ((e.clientY - rect.top) / rect.height) * 75;

    this.startX = x;
    this.startY = y;
    this.isDrawing = true;

    // Create a new shape
    this.currentShape = new Shape({
      type: this.activeShapeType,
      x: x,
      y: y,
      width: 0,
      height: 0,
      fill: 'none',
      stroke: '#000000',
      strokeWidth: 1,
    });
  }

  /**
   * Handle pointer move event while drawing
   * @param {MouseEvent} e - The mouse event
   */
  onPointerMove(e) {
    if (!this.isDrawing || !this.currentShape) return;

    const rect = this.canvas.svg.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * 100;
    const y = ((e.clientY - rect.top) / rect.height) * 75;

    let width = Math.abs(x - this.startX);
    let height = Math.abs(y - this.startY);

    // Ensure minimum size
    width = Math.max(width, 1);
    height = Math.max(height, 1);

    // Update shape dimensions
    this.currentShape.x = Math.min(x, this.startX);
    this.currentShape.y = Math.min(y, this.startY);
    this.currentShape.width = width;
    this.currentShape.height = height;
  }

  /**
   * Handle pointer up event - finalize shape creation
   * @param {MouseEvent} e - The mouse event
   */
  onPointerUp() {
    if (!this.isDrawing || !this.currentShape) return;

    // Ensure minimum size
    if (this.currentShape.width < 1) this.currentShape.width = 1;
    if (this.currentShape.height < 1) this.currentShape.height = 1;

    // Add shape to slide
    if (this.canvas.slide) {
      this.canvas.slide.shapes.push(this.currentShape);
      this.canvas.render();
    }

    this.isDrawing = false;
    this.currentShape = null;
  }

  /**
   * Create a shape at the specified position
   * @param {string} type - Shape type
   * @param {number} x - X position
   * @param {number} y - Y position
   * @returns {Shape} The created shape
   */
  createShape(type, x, y) {
    const shape = new Shape({
      type: type,
      x: x,
      y: y,
      width: 100,
      height: 50,
      fill: 'none',
      stroke: '#000000',
      strokeWidth: 1,
    });

    if (this.canvas.slide) {
      this.canvas.slide.shapes.push(shape);
      this.canvas.render();
    }

    return shape;
  }
}

/**
 * Create a shape at the specified position (standalone function)
 * @param {Object} slide - The slide to add the shape to
 * @param {string} type - Shape type
 * @param {number} x - X position
 * @param {number} y - Y position
 * @returns {Shape} The created shape
 */
export function createShape(slide, type, x, y) {
  const shape = new Shape({
    type: type,
    x: x,
    y: y,
    width: 100,
    height: 50,
    fill: 'none',
    stroke: '#000000',
    strokeWidth: 1,
  });

  slide.shapes.push(shape);
  return shape;
}

/**
 * Calculate bounding box for a shape
 * @param {Shape} shape - The shape
 * @returns {{x: number, y: number, width: number, height: number}}
 */
export function getShapeBounds(shape) {
  return {
    x: shape.x,
    y: shape.y,
    width: shape.width,
    height: shape.height,
  };
}

/**
 * Check if a point is inside a shape
 * @param {Shape} shape - The shape
 * @param {number} x - X coordinate
 * @param {number} y - Y coordinate
 * @returns {boolean}
 */
export function shapeContainsPoint(shape, x, y) {
  return shape.containsPoint(x, y);
}
