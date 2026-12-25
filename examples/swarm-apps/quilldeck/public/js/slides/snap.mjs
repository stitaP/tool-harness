/**
 * Snap guide engine for the slide canvas.
 * Computes horizontal/vertical guide lines from the slide center, slide
 * edges, and other objects' edges/centers, and the snap offset that pulls
 * a dragged object onto the nearest guide within a threshold.
 */

export const SNAP_THRESHOLD = 2; // slide units (slide is 100 x 75)
export const GUIDE_COLOR = '#ff00ff'; // magenta

/**
 * Collect candidate guide positions for an axis.
 * @param {number} slideSize - slide width or height
 * @param {Array<{x:number,y:number,width:number,height:number}>} others
 * @param {'x'|'y'} axis
 * @returns {number[]} candidate guide coordinates
 */
function axisGuides(slideSize, others, axis) {
  const guides = [0, slideSize / 2, slideSize]; // edges + center
  for (const o of others) {
    const start = axis === 'x' ? o.x : o.y;
    const size = axis === 'x' ? o.width : o.height;
    guides.push(start, start + size / 2, start + size); // edges + center
  }
  return guides;
}

/**
 * SnapGuide computes snap offsets and guide lines while dragging.
 */
export class SnapGuide {
  /**
   * @param {object} [options]
   * @param {number} [options.slideWidth] - slide width in slide units (default 100)
   * @param {number} [options.slideHeight] - slide height in slide units (default 75)
   * @param {number} [options.threshold] - max distance to snap (default SNAP_THRESHOLD)
   */
  constructor(options = {}) {
    this.slideWidth = options.slideWidth !== undefined ? options.slideWidth : 100;
    this.slideHeight = options.slideHeight !== undefined ? options.slideHeight : 75;
    this.threshold = options.threshold !== undefined ? options.threshold : SNAP_THRESHOLD;
  }

  /**
   * Compute the snap result for a dragged object.
   * @param {{x:number,y:number,width:number,height:number}} moving - proposed bounds of the dragged object
   * @param {Array<{x:number,y:number,width:number,height:number}>} others - other objects (excluding the dragged one)
   * @returns {{dx:number, dy:number, guides: Array<{orientation:'vertical'|'horizontal', position:number}>}}
   *   dx/dy are the offsets to add to moving.x/moving.y; guides are the lines to draw.
   */
  computeSnap(moving, others = []) {
    const result = { dx: 0, dy: 0, guides: [] };

    const xGuides = axisGuides(this.slideWidth, others, 'x');
    const yGuides = axisGuides(this.slideHeight, others, 'y');

    // Candidate anchor points of the moving object on each axis:
    // left/center/right (or top/middle/bottom)
    const xAnchors = [moving.x, moving.x + moving.width / 2, moving.x + moving.width];
    const yAnchors = [moving.y, moving.y + moving.height / 2, moving.y + moving.height];

    let bestX = null; // {offset, guide}
    for (const anchor of xAnchors) {
      for (const guide of xGuides) {
        const offset = guide - anchor;
        if (Math.abs(offset) <= this.threshold && (bestX === null || Math.abs(offset) < Math.abs(bestX.offset))) {
          bestX = { offset, guide };
        }
      }
    }

    let bestY = null;
    for (const anchor of yAnchors) {
      for (const guide of yGuides) {
        const offset = guide - anchor;
        if (Math.abs(offset) <= this.threshold && (bestY === null || Math.abs(offset) < Math.abs(bestY.offset))) {
          bestY = { offset, guide };
        }
      }
    }

    if (bestX) {
      result.dx = bestX.offset;
      result.guides.push({ orientation: 'vertical', position: bestX.guide });
    }
    if (bestY) {
      result.dy = bestY.offset;
      result.guides.push({ orientation: 'horizontal', position: bestY.guide });
    }
    return result;
  }

  /**
   * Convenience: apply the snap to a moving object, returning snapped bounds.
   * @param {{x:number,y:number,width:number,height:number}} moving
   * @param {Array} others
   * @returns {{x:number,y:number,width:number,height:number, guides: Array}}
   */
  snap(moving, others = []) {
    const { dx, dy, guides } = this.computeSnap(moving, others);
    return { x: moving.x + dx, y: moving.y + dy, width: moving.width, height: moving.height, guides };
  }
}

export default SnapGuide;
