/**
 * ScatterChart class for GridSight chart renderer.
 * Renders XY points with exact scale mapping and computes a least-squares trendline with R².
 *
 * NO REUSE: the dineflow routes module is for restaurant console API routing and is
 * completely unrelated to scatter chart rendering.
 */

// Path2D polyfill for environments without a canvas implementation (e.g. Node.js tests).
// Mirrors the browser Path2D API surface used here: moveTo(), lineTo(), arc(), closePath().
//
// src/ must not import bare packages (card US01012: only node: or relative
// modules), so the native Path2D is looked up from the global scope only.
// Without one, the pure-JS polyfill below is used.
let Path2D = globalThis.Path2D;
if (typeof Path2D !== 'function') {
  Path2D = class Path2D {
    constructor() {
      this.commands = [];
      // Convenience coordinates for the straight trendline segment.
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
    arc(x, y, radius, startAngle, endAngle) {
      this.commands.push({ type: 'arc', x, y, radius, startAngle, endAngle });
    }
    closePath() {
      this.commands.push({ type: 'closePath' });
    }
  };
}

export class ScatterChart {
  /**
   * @param {Object} options
   * @param {LinearScale|TimeScale} options.xScale - X axis scale
   * @param {LinearScale} options.yScale - Y axis scale
   * @param {number} [options.defaultRadius=4] - Default point radius in pixels
   * @param {Object} [options.trendlineOptions] - Trendline options
   * @param {boolean} [options.trendlineOptions.enabled=true]
   * @param {string} [options.trendlineOptions.color='#64748b']
   * @param {number} [options.trendlineOptions.lineWidth=2]
   */
  constructor({ xScale, yScale, defaultRadius = 4, trendlineOptions = {} }) {
    if (!xScale || typeof xScale.map !== 'function') {
      throw new TypeError('xScale must be a Scale instance with a map() method');
    }
    if (!yScale || typeof yScale.map !== 'function') {
      throw new TypeError('yScale must be a Scale instance with a map() method');
    }
    this.xScale = xScale;
    this.yScale = yScale;
    this.defaultRadius = defaultRadius;
    this.trendlineOptions = {
      enabled: true,
      color: '#64748b',
      lineWidth: 2,
      ...trendlineOptions,
    };
  }

  /**
   * Compute the least-squares linear regression for a set of points.
   * @param {Array<{x: number, y: number}>} points
   * @returns {{slope: number, intercept: number, r2: number}}
   */
  static leastSquaresFit(points) {
    if (!Array.isArray(points) || points.length < 2) {
      throw new Error('At least 2 points are required for least-squares fit');
    }

    for (const p of points) {
      if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) {
        throw new RangeError('All point coordinates must be finite numbers');
      }
    }

    const n = points.length;
    let sumX = 0;
    let sumY = 0;
    let sumXY = 0;
    let sumX2 = 0;
    let sumY2 = 0;

    for (const p of points) {
      sumX += p.x;
      sumY += p.y;
      sumXY += p.x * p.y;
      sumX2 += p.x * p.x;
      sumY2 += p.y * p.y;
    }

    const xMean = sumX / n;
    const yMean = sumY / n;

    const numerator = sumXY - n * xMean * yMean;
    const denominator = sumX2 - n * xMean * xMean;

    if (denominator === 0) {
      // Vertical line: the slope is undefined.
      throw new Error('Cannot compute trendline: all x values are identical');
    }

    const slope = numerator / denominator;
    const intercept = yMean - slope * xMean;

    let ssRes = 0;
    let ssTot = 0;
    for (const p of points) {
      const yPred = slope * p.x + intercept;
      ssRes += (p.y - yPred) ** 2;
      ssTot += (p.y - yMean) ** 2;
    }

    const r2 = ssTot === 0 ? 1 : 1 - ssRes / ssTot;

    return { slope, intercept, r2 };
  }

  /**
   * Compute the layout for scatter points and the optional trendline.
   * @param {Array<{x: number, y: number, label?: string, color?: string, radius?: number}>} points
   * @param {Object} bounds - Plot bounds {left, top, right, bottom}
   * @returns {{points: Array<Object>, trendline?: Object}}
   */
  computeLayout(points, bounds) {
    if (!Array.isArray(points)) {
      throw new TypeError('points must be an array');
    }

    const pointLayouts = [];
    const validPoints = [];

    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) {
        throw new RangeError(`Point at index ${i} has non-finite coordinates`);
      }

      pointLayouts.push({
        x: this.xScale.map(p.x),
        y: this.yScale.map(p.y),
        radius: p.radius ?? this.defaultRadius,
        color: p.color ?? '#2563eb',
        label: p.label ?? '',
        originalIndex: i,
      });

      validPoints.push({ x: p.x, y: p.y });
    }

    const result = { points: pointLayouts };

    if (this.trendlineOptions.enabled && validPoints.length >= 2) {
      try {
        const { slope, intercept, r2 } = ScatterChart.leastSquaresFit(validPoints);

        if (Number.isFinite(slope) && Number.isFinite(intercept)) {
          const [xMin, xMax] = this.xScale.domain;
          const yMin = slope * xMin + intercept;
          const yMax = slope * xMax + intercept;

          const path = new Path2D();
          path.moveTo(this.xScale.map(xMin), this.yScale.map(yMin));
          path.lineTo(this.xScale.map(xMax), this.yScale.map(yMax));

          result.trendline = { slope, intercept, r2, path };
        }
      } catch {
        // A trendline cannot be computed (e.g. all x values identical): omit it.
      }
    }

    return result;
  }

  /**
   * Render the scatter points and trendline onto a canvas context.
   * @param {CanvasRenderingContext2D} ctx
   * @param {Object} layout - Layout returned by computeLayout()
   */
  render(ctx, layout) {
    if (!ctx || typeof ctx.save !== 'function' || typeof ctx.beginPath !== 'function') {
      throw new TypeError('A valid CanvasRenderingContext2D is required');
    }

    ctx.save();

    // Trendline first, so points are drawn on top of it.
    if (layout.trendline) {
      const { path } = layout.trendline;
      ctx.strokeStyle = this.trendlineOptions.color;
      ctx.lineWidth = this.trendlineOptions.lineWidth;
      if (Array.isArray(path.commands)) {
        // Polyfilled Path2D: replay the recorded commands on the context.
        ctx.beginPath();
        for (const cmd of path.commands) {
          if (cmd.type === 'moveTo') ctx.moveTo(cmd.x, cmd.y);
          else if (cmd.type === 'lineTo') ctx.lineTo(cmd.x, cmd.y);
          else if (cmd.type === 'arc') ctx.arc(cmd.x, cmd.y, cmd.radius, cmd.startAngle, cmd.endAngle);
          else if (cmd.type === 'closePath') ctx.closePath();
        }
        ctx.stroke();
      } else {
        // Native Path2D: stroke it directly.
        ctx.stroke(path);
      }
    }

    for (const point of layout.points) {
      ctx.beginPath();
      ctx.arc(point.x, point.y, point.radius, 0, Math.PI * 2);
      ctx.fillStyle = point.color;
      ctx.fill();

      if (point.label && typeof ctx.fillText === 'function') {
        ctx.fillStyle = '#0f172a';
        ctx.font = '12px system-ui';
        ctx.textAlign = 'center';
        ctx.fillText(point.label, point.x, point.y - point.radius - 4);
      }
    }

    ctx.restore();
  }

  /**
   * Find the point nearest to the given pixel coordinates.
   * @param {number} x - X coordinate in pixels
   * @param {number} y - Y coordinate in pixels
   * @param {Object} layout - Layout returned by computeLayout()
   * @returns {Object|null} Nearest point layout, or null when there are no points
   */
  getNearestPoint(x, y, layout) {
    if (!layout || !layout.points || layout.points.length === 0) {
      return null;
    }

    let nearest = null;
    let minDistSq = Infinity;

    for (const point of layout.points) {
      const dx = point.x - x;
      const dy = point.y - y;
      const distSq = dx * dx + dy * dy;
      if (distSq < minDistSq) {
        minDistSq = distSq;
        nearest = point;
      }
    }

    return nearest;
  }
}

export default ScatterChart;
