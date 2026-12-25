/**
 * LineChart class for GridSight chart renderer.
 * Renders line charts with Catmull-Rom spline tension, exact point-to-pixel mapping,
 * line join/cap styles, and point hit-testing.
 */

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
 * Catmull-Rom spline interpolation.
 * Returns control points for a cubic bezier curve between p0-p1, using p-1 and p2 as handles.
 * @param {number} p0 - Start point
 * @param {number} p1 - End point
 * @param {number} p2 - Next point
 * @param {number} tension - Tension factor (0 = straight, higher = smoother)
 * @returns {Array} [cp1x, cp1y, cp2x, cp2y] control points
 */
function catmullRom(p0, p1, p2, tension = 0.5) {
  const tensionFactor = 1 - tension;
  const cp1x = p1 + (p2 - p0) / 2 * tensionFactor;
  const cp1y = p1 + (p2 - p0) / 2 * tensionFactor;
  const cp2x = p2 - (p1 - p0) / 2 * tensionFactor;
  const cp2y = p2 - (p1 - p0) / 2 * tensionFactor;
  return [cp1x, cp1y, cp2x, cp2y];
}

export class LineChart {
  /**
   * @param {Object} options
   * @param {LinearScale|TimeScale} options.xScale - X axis scale
   * @param {LinearScale} options.yScale - Y axis scale
   * @param {number} [options.tension=0] - Catmull-Rom spline tension (0 = straight lines)
   * @param {string} [options.pointStyle='circle'] - Point shape: 'circle' or 'square'
   * @param {number} [options.pointRadius=4] - Point radius in pixels
   * @param {string} [options.strokeColor='#2563eb'] - Line color
   * @param {number} [options.lineWidth=2] - Line width in pixels
   * @param {string} [options.lineJoin='round'] - Line join style: 'miter', 'round', 'bevel'
   * @param {string} [options.lineCap='round'] - Line cap style: 'butt', 'round', 'square'
   * @param {string} [options.pointColor='#2563eb'] - Point fill color
   */
  constructor({
    xScale,
    yScale,
    tension = 0,
    pointStyle = 'circle',
    pointRadius = 4,
    strokeColor = '#2563eb',
    lineWidth = 2,
    lineJoin = 'round',
    lineCap = 'round',
    pointColor = '#2563eb',
  }) {
    if (!xScale || typeof xScale.map !== 'function') {
      throw new TypeError('xScale must be a Scale instance with a map() method');
    }
    if (!yScale || typeof yScale.map !== 'function') {
      throw new TypeError('yScale must be a Scale instance with a map() method');
    }
    if (typeof tension !== 'number' || tension < 0) {
      throw new TypeError('tension must be a non-negative number');
    }
    if (pointStyle !== 'circle' && pointStyle !== 'square') {
      throw new TypeError('pointStyle must be "circle" or "square"');
    }

    this.xScale = xScale;
    this.yScale = yScale;
    this.tension = tension;
    this.pointStyle = pointStyle;
    this.pointRadius = pointRadius;
    this.strokeColor = strokeColor;
    this.lineWidth = lineWidth;
    this.lineJoin = lineJoin;
    this.lineCap = lineCap;
    this.pointColor = pointColor;
  }

  /**
   * Compute layout for line chart with points and interpolated curve.
   * @param {Array<{x: number, y: number}>} data - Array of data points (null values create gaps)
   * @param {Object} bounds - Plot bounds {left, top, right, bottom}
   * @returns {Object} Layout with points, path, segments
   */
  computeLayout(data, bounds) {
    if (!Array.isArray(data)) {
      throw new TypeError('data must be an array');
    }

    const points = [];
    const segments = [];
    let currentSegment = [];

    // Map data points to pixel coordinates
    for (let i = 0; i < data.length; i++) {
      const d = data[i];
      if (d === null || d === undefined) {
        // Null creates a gap - save current segment and start new one
        if (currentSegment.length > 0) {
          segments.push(currentSegment);
          currentSegment = [];
        }
        continue;
      }

      if (typeof d.x !== 'number' || typeof d.y !== 'number') {
        throw new TypeError(`Point at index ${i} must have numeric x and y properties`);
      }

      if (!Number.isFinite(d.x) || !Number.isFinite(d.y)) {
        throw new RangeError(`Point at index ${i} has non-finite coordinates`);
      }

      const px = this.xScale.map(d.x);
      const py = this.yScale.map(d.y);

      points.push({
        x: px,
        y: py,
        dataX: d.x,
        dataY: d.y,
        index: i,
      });

      currentSegment.push(points[points.length - 1]);
    }

    // Save last segment
    if (currentSegment.length > 0) {
      segments.push(currentSegment);
    }

    // Generate path for each segment
    const paths = segments.map((segment) => {
      const path = new Path2D();
      if (segment.length === 0) return path;

      if (segment.length === 1) {
        // Single point - just move to it
        path.moveTo(segment[0].x, segment[0].y);
        return path;
      }

      if (segment.length === 2) {
        // Two points - straight line
        path.moveTo(segment[0].x, segment[0].y);
        path.lineTo(segment[1].x, segment[1].y);
        return path;
      }

      // 3+ points - draw with tension
      path.moveTo(segment[0].x, segment[0].y);

      if (this.tension === 0) {
        // Straight lines
        for (let i = 1; i < segment.length; i++) {
          path.lineTo(segment[i].x, segment[i].y);
        }
      } else {
        // Catmull-Rom spline with tension
        for (let i = 1; i < segment.length - 1; i++) {
          const p0 = segment[i - 1];
          const p1 = segment[i];
          const p2 = segment[i + 1];

          // Calculate control points using Catmull-Rom formula
          const [cp1x, cp1y, cp2x, cp2y] = catmullRom(
            p0.x, p1.x, p2.x, this.tension
          );

          if (i === 1) {
            // First bezier curve from first to second point
            path.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, p2.x, p2.y);
          } else {
            // Continue from previous curve
            const prevP2 = segment[i];
            const [prevCp1x, prevCp1y, prevCp2x, prevCp2y] = catmullRom(
              segment[i - 2].x, prevP2.x, p2.x, this.tension
            );
            path.bezierCurveTo(prevCp2x, prevCp2y, cp2x, cp2y, p2.x, p2.y);
          }
        }
      }

      return path;
    });

    return {
      points,
      paths,
      segments,
    };
  }

  /**
   * Render the line chart onto a canvas context.
   * @param {CanvasRenderingContext2D} ctx
   * @param {Object} layout - Layout returned by computeLayout()
   */
  render(ctx, layout) {
    if (!ctx || typeof ctx.save !== 'function' || typeof ctx.beginPath !== 'function') {
      throw new TypeError('A valid CanvasRenderingContext2D is required');
    }

    ctx.save();

    // Set line styles
    ctx.strokeStyle = this.strokeColor;
    ctx.lineWidth = this.lineWidth;
    ctx.lineJoin = this.lineJoin;
    ctx.lineCap = this.lineCap;

    // Draw each segment
    for (const path of layout.paths) {
      if (path.commands.length === 0) continue;

      ctx.beginPath();
      if (Array.isArray(path.commands)) {
        // Polyfilled Path2D: replay the recorded commands
        for (const cmd of path.commands) {
          if (cmd.type === 'moveTo') ctx.moveTo(cmd.x, cmd.y);
          else if (cmd.type === 'lineTo') ctx.lineTo(cmd.x, cmd.y);
          else if (cmd.type === 'bezierCurveTo') {
            ctx.bezierCurveTo(cmd.cp1x, cmd.cp1y, cmd.cp2x, cmd.cp2y, cmd.x, cmd.y);
          }
          else if (cmd.type === 'arc') ctx.arc(cmd.x, cmd.y, cmd.radius, cmd.startAngle, cmd.endAngle);
          else if (cmd.type === 'closePath') ctx.closePath();
        }
      } else {
        // Native Path2D
        ctx.stroke(path);
      }
      ctx.stroke();
    }

    // Draw points
    for (const point of layout.points) {
      ctx.beginPath();
      if (this.pointStyle === 'circle') {
        ctx.arc(point.x, point.y, this.pointRadius, 0, Math.PI * 2);
      } else {
        // Square
        ctx.rect(
          point.x - this.pointRadius,
          point.y - this.pointRadius,
          this.pointRadius * 2,
          this.pointRadius * 2
        );
      }
      ctx.fillStyle = this.pointColor;
      ctx.fill();
    }

    ctx.restore();
  }

  /**
   * Find the point nearest to the given pixel coordinates.
   * @param {number} x - X coordinate in pixels
   * @param {number} y - Y coordinate in pixels
   * @param {Object} layout - Layout returned by computeLayout()
   * @param {number} [hitRadius=10] - Maximum distance in pixels for hit
   * @returns {Object|null} Nearest point layout, or null when there are no points
   */
  getNearestPoint(x, y, layout, hitRadius = 10) {
    if (!layout || !layout.points || layout.points.length === 0) {
      return null;
    }

    let nearest = null;
    let minDistSq = hitRadius * hitRadius;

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

  /**
   * Check if a point is on a line segment (for hit-testing on the line itself).
   * @param {number} x - X coordinate in pixels
   * @param {number} y - Y coordinate in pixels
   * @param {Object} layout - Layout returned by computeLayout()
   * @param {number} [hitRadius=6] - Maximum distance in pixels
   * @returns {Object|null} Point or segment info, or null
   */
  getHit(x, y, layout, hitRadius = 6) {
    // First check points
    const point = this.getNearestPoint(x, y, layout, hitRadius);
    if (point) {
      return { type: 'point', point };
    }

    // Then check line segments
    if (!layout.segments) {
      return null;
    }

    for (const segment of layout.segments) {
      if (segment.length < 2) continue;

      for (let i = 0; i < segment.length - 1; i++) {
        const p1 = segment[i];
        const p2 = segment[i + 1];

        // Distance from point to line segment
        const dx = p2.x - p1.x;
        const dy = p2.y - p1.y;
        const lenSq = dx * dx + dy * dy;

        if (lenSq === 0) continue;

        const t = ((x - p1.x) * dx + (y - p1.y) * dy) / lenSq;
        if (t < 0 || t > 1) continue;

        const closestX = p1.x + t * dx;
        const closestY = p1.y + t * dy;
        const distSq = (x - closestX) ** 2 + (y - closestY) ** 2;

        if (distSq <= hitRadius * hitRadius) {
          return {
            type: 'segment',
            segment: { start: p1, end: p2, index: i },
            distance: Math.sqrt(distSq),
          };
        }
      }
    }

    return null;
  }
}

export default LineChart;