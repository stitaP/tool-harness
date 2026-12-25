/**
 * GroupTool - Handles grouping and ungrouping of selected shapes on slides.
 * Provides groupSelection() and ungroupSelection() methods.
 */

import { Group } from '../../../../src/slides/model.mjs';

export class GroupTool {
  constructor(canvas) {
    this.canvas = canvas;
    this.slide = null;
  }

  /**
   * Group the currently selected shapes into a single Group object.
   * @param {Array} selectedItems - Array of Shape, TextBox, Image, or Group objects to group
   * @returns {Group|null} The created Group or null if selection is invalid
   */
  groupSelection(selectedItems) {
    if (!selectedItems || selectedItems.length < 2) {
      return null;
    }

    // Calculate bounds of all selected items
    const bounds = this._calculateGroupBounds(selectedItems);
    
    // Create the group
    const group = new Group({
      id: `group-${Date.now()}`,
      children: [...selectedItems],
      x: bounds.x,
      y: bounds.y,
      width: bounds.width,
      height: bounds.height,
      rotation: 0
    });

    // Add group to slide's shapes
    if (this.canvas.slide) {
      this.canvas.slide.shapes.push(group);
      this.canvas.render();
    }

    return group;
  }

  /**
   * Ungroup a Group object, restoring its children to the slide root.
   * @param {Group} group - The Group to ungroup
   * @returns {Array} Array of ungrouped children
   */
  ungroupSelection(group) {
    if (!group || !group.children || group.children.length === 0) {
      return [];
    }

    // Get the slide reference
    const slide = this.canvas.slide;
    if (!slide) return [];

    // Get children before removing the group
    const children = [...group.children];

    // Remove the group from slide's shapes
    slide.shapes = slide.shapes.filter(s => s.id !== group.id);

    // Add all children to slide's shapes
    children.forEach(child => {
      slide.shapes.push(child);
    });

    // Re-render
    this.canvas.render();

    return children;
  }

  /**
   * Calculate the bounding box that encompasses all items.
   * @param {Array} items - Array of Shape, TextBox, Image, or Group objects
   * @returns {Object} Bounds with x, y, width, height
   * @private
   */
  _calculateGroupBounds(items) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    items.forEach(item => {
      const bounds = item.getBounds ? item.getBounds() : {
        x: item.x,
        y: item.y,
        width: item.width,
        height: item.height
      };

      // Apply rotation offset for center calculation
      const cx = bounds.x + bounds.width / 2;
      const cy = bounds.y + bounds.height / 2;

      minX = Math.min(minX, bounds.x);
      minY = Math.min(minY, bounds.y);
      maxX = Math.max(maxX, bounds.x + bounds.width);
      maxY = Math.max(maxY, bounds.y + bounds.height);
    });

    return {
      x: minX,
      y: minY,
      width: maxX - minX,
      height: maxY - minY
    };
  }
}

/**
 * Create a group from selected items.
 * @param {Object} slide - The slide model
 * @param {Array} items - Array of items to group
 * @returns {Group} The created group
 */
export function createGroup(slide, items) {
  if (!items || items.length < 2) return null;

  // Calculate bounds
  let minX = Infinity, minY = Infinity;
  let maxX = -Infinity, maxY = -Infinity;

  items.forEach(item => {
    const bounds = item.getBounds ? item.getBounds() : {
      x: item.x, y: item.y, width: item.width, height: item.height
    };
    minX = Math.min(minX, bounds.x);
    minY = Math.min(minY, bounds.y);
    maxX = Math.max(maxX, bounds.x + bounds.width);
    maxY = Math.max(maxY, bounds.y + bounds.height);
  });

  const group = new Group({
    id: `group-${Date.now()}`,
    children: items,
    x: minX,
    y: minY,
    width: maxX - minX,
    height: maxY - minY,
    rotation: 0
  });

  slide.shapes.push(group);
  return group;
}

/**
 * Ungroup a group, returning its children.
 * @param {Object} slide - The slide model
 * @param {Group} group - The group to ungroup
 * @returns {Array} The ungrouped children
 */
export function ungroup(slide, group) {
  if (!group || !group.children) return [];

  const children = [...group.children];
  slide.shapes = slide.shapes.filter(s => s.id !== group.id);
  children.forEach(c => slide.shapes.push(c));
  return children;
}