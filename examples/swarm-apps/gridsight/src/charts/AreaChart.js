/**
 * AreaChart class for GridSight chart renderer.
 * Renders area charts with fill between line and baseline, stacked area mode,
 * and exact fill path construction.
 */

import { LineChart } from './LineChart.js';

// Path2D polyfill for environments without a canvas implementation (e.g. Node.js tests).
let Path2D = globalThis.Path2D;
if (typeof Path2D !== 'function') {
  Path2D = class Path2D {
    constructor() {
      this.commands = [];
      this.x = 0;
      this.y = 0;
      this.x2 = 0;
      this.y2 = 0;
    }
    moveTo(x, y) {
      this.commands.push({ type: 'moveTo', x, y });
      this.x = x;
      this.y = y;
    }
    lineTo(x, y) {
      this.commands.push({ type: 'lineTo', x, y });
      this.x2 = x;
      this.y2 = y;
    }
    bezierCurveTo(cp1x, cp1y, cp2x, cp2y, x, y) {
      this.commands.push({ type: 'bezierCurveTo', cp1x, cp1y, cp2x, cp2y, x, y });
      this.x2 = x;
      this.y2 = y;
    }
    arc(x, y, radius, startAngle, endAngle) {
      this.commands.push({ type: 'arc', x, y, radius, startAngle, endAngle });
    }
    closePath() {
      this.commands.push({ type: 'closePath' });
    }
  };
}

/**
 * AreaChart extends LineChart with fill between line and baseline.
 * Supports single series and stacked area mode.
 */
export class AreaChart extends LineChart {
  /**
   * @param {Object} options
   * @param {LinearScale|TimeScale} options.xScale - X axis scale
   * @param {LinearScale} options.yScale - Y axis scale
   * @param {number} [options.tension=0] - Catmull-Rom spline tension
   * @param {string} [options.fillColor='#3b82f6'] - Fill color (hex or CSS color)
   * @param {string} [options.strokeColor='#2563eb'] - Line color
   * @param {number} [options.lineWidth=2] - Line width in pixels
   * @param {number} [options.stackedBaseline=0] - Baseline for stacked mode (default 0 for zero baseline)
   * @param {boolean} [options.stacked=false] - Whether this is a stacked area series
   * @param {number} [options.previousBaseline=0] - Cumulative baseline from previous series
   */
  constructor({
    xScale,
    yScale,
    tension = 0,
    fillColor = '#3b82f6',
    strokeColor = '#2563eb',
    lineWidth = 2,
    stackedBaseline = 0,
    stacked = false,
    previousBaseline = 0,
  }) {
    super({ xScale, yScale, tension, strokeColor, lineWidth });
    this.fillColor = fillColor;
    this.stackedBaseline = stackedBaseline;
    this.stacked = stacked;
    this.previousBaseline = previousBaseline;
  }

  /**
   * Compute the fill path from the line path to the baseline.
   * For stacked areas, the baseline is the previous series' top.
   * @param {Object} layout - Layout from computeLayout()
   * @param {Object} bounds - Plot bounds {left, top, right, bottom}
   * @returns {Path2D} Path2D object representing the fill area
   */
  computeFillPath(layout, bounds) {
    const path = new Path2D();
    
    if (!layout.points || layout.points.length === 0) {
      return path;
    }

    // Get the baseline Y position in pixel coordinates
    const baselineY = this.yScale.map(this.stackedBaseline);

    // Start from the first point
    const firstPoint = layout.points[0];
    path.moveTo(firstPoint.x, firstPoint.y);

    // Draw line to all points (reusing line path logic)
    for (let i = 1; i < layout.points.length; i++) {
      const point = layout.points[i];
      path.lineTo(point.x, point.y);
    }

    // Close the path by going to baseline and back to start
    // For the fill area, we need to trace back along the baseline
    if (layout.points.length === 1) {
      // Single point - draw a vertical line to baseline and back
      path.lineTo(firstPoint.x, baselineY);
      path.closePath();
    } else {
      // Multiple points - trace baseline from last to first point
      const lastPoint = layout.points[layout.points.length - 1];
      path.lineTo(lastPoint.x, baselineY);
      
      // Trace back along baseline to first point
      path.lineTo(firstPoint.x, baselineY);
      path.closePath();
    }

    return path;
  }

  /**
   * Render the area chart onto a canvas context.
   * @param {CanvasRenderingContext2D} ctx
   * @param {Object} layout - Layout from computeLayout()
   * @param {Object} [bounds] - Optional bounds override {left, top, right, bottom}
   */
  render(ctx, layout, bounds) {
    if (!ctx || typeof ctx.save !== 'function' || typeof ctx.beginPath !== 'function') {
      throw new TypeError('A valid CanvasRenderingContext2D is required');
    }

    ctx.save();

    // Compute fill path
    const fillPath = this.computeFillPath(layout, bounds);

    // Set fill style
    ctx.fillStyle = this.fillColor;

    // Fill the area
    ctx.beginPath();
    if (Array.isArray(fillPath.commands)) {
      // Polyfilled Path2D: replay the recorded commands
      for (const cmd of fillPath.commands) {
        if (cmd.type === 'moveTo') ctx.moveTo(cmd.x, cmd.y);
        else if (cmd.type === 'lineTo') ctx.lineTo(cmd.x, cmd.y);
        else if (cmd.type === 'bezierCurveTo') {
          ctx.bezierCurveTo(cmd.cp1x, cmd.cp1y, cmd.cp2x, cmd.cp2y, cmd.x, cmd.y);
        }
        else if (cmd.type === 'arc') ctx.arc(cmd.x, cmd.y, cmd.radius, cmd.startAngle, cmd.endAngle);
        else if (cmd.type === 'closePath') ctx.closePath();
      }
    } else {
      // Native Path2D - fill it directly
      ctx.fill(fillPath);
    }
    ctx.fill();

    // Restore context for line rendering
    ctx.restore();
    ctx.save();

    // Set line styles
    ctx.strokeStyle = this.strokeColor;
    ctx.lineWidth = this.lineWidth;
    ctx.lineJoin = this.lineJoin;
    ctx.lineCap = this.lineCap;

    // Draw the line on top of the fill
    super.render(ctx, layout);

    ctx.restore();
  }

  /**
   * Get the cumulative baseline for stacked areas.
   * @returns {number} The baseline Y value in data coordinates
   */
  getCumulativeBaseline() {
    return this.stackedBaseline + this.previousBaseline;
  }
}

export default AreaChart;