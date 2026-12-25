/**
 * DonutChart — PieChart variant with a center cutout for KPI/label.
 * Extends PieChart (US0043) and adds innerRadius, center text rendering,
 * and hit-testing that excludes the inner cutout area.
 */

import { PieChart, normalizeAngle } from './pie-chart.js';

const TAU = Math.PI * 2;
const DEFAULT_INNER_RADIUS_RATIO = 0.6;
const DEFAULT_START_ANGLE = -Math.PI / 2;

function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

/**
 * DonutChart extends PieChart with a configurable inner radius and center text.
 */
export class DonutChart extends PieChart {
  /**
   * @param {{
   *   startAngle?: number,
   *   innerRadiusRatio?: number,
   *   centerText?: { value?: string|number, label?: string, formatter?: (value: number) => string }
   * }} [options]
   */
  constructor(options = {}) {
    if (options === null || typeof options !== 'object') {
      throw new TypeError('DonutChart options must be an object');
    }
    const { startAngle = DEFAULT_START_ANGLE, innerRadiusRatio = DEFAULT_INNER_RADIUS_RATIO, centerText = {} } = options;

    if (!isFiniteNumber(startAngle)) {
      throw new TypeError('DonutChart startAngle must be a finite number');
    }
    if (!isFiniteNumber(innerRadiusRatio) || innerRadiusRatio < 0 || innerRadiusRatio >= 1) {
      throw new RangeError('DonutChart innerRadiusRatio must be a finite number in [0, 1)');
    }

    super({ startAngle });
    this.innerRadiusRatio = innerRadiusRatio;
    this.centerText = centerText;
    this._innerRadius = 0;
  }

  /**
   * Compute slices with inner radius stored for rendering and hit-testing.
   * @param {Array<{label?: string, value: number, color?: string}>} data
   * @param {{cx: number, cy: number, outerRadius: number}} bounds
   * @returns {Array<{startAngle:number,endAngle:number,label:string,value:number,color:string,centroid:{x:number,y:number,angle:number,radius:number}}>}
   */
  computeSlices(data, bounds) {
    const slices = super.computeSlices(data, bounds);
    this._innerRadius = bounds.outerRadius * this.innerRadiusRatio;
    return slices;
  }

  /**
   * Get the inner radius (computed after computeSlices).
   * @returns {number}
   */
  get innerRadius() {
    return this._innerRadius;
  }

  /**
   * Find the slice containing the given point, excluding the inner cutout.
   * @param {number} x
   * @param {number} y
   * @param {{cx: number, cy: number, outerRadius: number}} [bounds]
   * @returns {number} slice index, or -1 when point is in cutout or no slice
   */
  getSliceAtPoint(x, y, bounds = this._bounds) {
    if (!bounds || !isFiniteNumber(x) || !isFiniteNumber(y)) return -1;
    const { cx, cy, outerRadius } = bounds;
    const dx = x - cx;
    const dy = y - cy;
    const dist = Math.hypot(dx, dy);

    // Point is in the inner cutout (including boundary)
    if (dist <= this._innerRadius) return -1;
    // Point is outside the outer radius
    if (dist > outerRadius) return -1;

    const angle = Math.atan2(dy, dx);
    return this.getSliceAtAngle(angle);
  }

  /**
   * Render the donut chart (ring slices + center text).
   * @param {CanvasRenderingContext2D} ctx
   * @param {Array} slices slices produced by computeSlices()
   * @param {{cx: number, cy: number, outerRadius: number}} [bounds]
   * @returns {number} number of slices rendered
   */
  render(ctx, slices, bounds = this._bounds) {
    if (!ctx || typeof ctx.arc !== 'function' || typeof ctx.fill !== 'function') {
      throw new TypeError('DonutChart.render requires a canvas 2D context');
    }
    if (!Array.isArray(slices)) {
      throw new TypeError('DonutChart.render requires an array of slices');
    }
    const { cx = 0, cy = 0, outerRadius = 0 } = bounds || {};
    const innerRadius = this._innerRadius || outerRadius * this.innerRadiusRatio;

    // Draw ring slices (arc from innerRadius to outerRadius)
    for (const slice of slices) {
      if (!slice || !isFiniteNumber(slice.startAngle) || !isFiniteNumber(slice.endAngle)) {
        throw new TypeError('Each slice requires numeric startAngle and endAngle');
      }
      if (typeof ctx.beginPath === 'function') ctx.beginPath();
      // Outer arc
      ctx.arc(cx, cy, outerRadius, slice.startAngle, slice.endAngle, false);
      // Inner arc (counter-clockwise to close the ring)
      ctx.arc(cx, cy, innerRadius, slice.endAngle, slice.startAngle, true);
      if (typeof ctx.closePath === 'function') ctx.closePath();
      ctx.fillStyle = slice.color;
      ctx.fill();
    }

    // Render center text if configured
    this._renderCenterText(ctx, cx, cy, innerRadius, slices);

    return slices.length;
  }

  /**
   * Render center text in the cutout area.
   * @param {CanvasRenderingContext2D} ctx
   * @param {number} cx
   * @param {number} cy
   * @param {number} innerRadius
   * @param {Array} slices
   */
  _renderCenterText(ctx, cx, cy, innerRadius, slices) {
    const { value, label, formatter } = this.centerText;
    if (value === undefined && label === undefined && typeof formatter !== 'function') return;

    let text = '';
    if (typeof formatter === 'function') {
      // Sum all slice values for the formatter
      const total = slices.reduce((sum, s) => sum + (s.value || 0), 0);
      text = formatter(total);
    } else if (value !== undefined) {
      text = String(value);
    }

    if (label) {
      text = text ? `${text}\n${label}` : label;
    }

    if (!text) return;

    ctx.save();
    // Scale font to fit within inner radius (max 80% of diameter)
    const maxWidth = innerRadius * 1.6;
    const maxHeight = innerRadius * 1.6;
    let fontSize = Math.min(innerRadius * 0.8, 48);
    let font = `${fontSize}px system-ui`;
    ctx.font = font;

    // Reduce font size if text is too wide
    let metrics = ctx.measureText(text.split('\n')[0]);
    while (metrics.width > maxWidth && fontSize > 8) {
      fontSize *= 0.9;
      font = `${fontSize}px system-ui`;
      ctx.font = font;
      metrics = ctx.measureText(text.split('\n')[0]);
    }

    ctx.fillStyle = '#0f172a';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const lines = text.split('\n');
    const lineHeight = fontSize * 1.2;
    const totalHeight = lines.length * lineHeight;
    const startY = cy - totalHeight / 2 + lineHeight / 2;

    for (let i = 0; i < lines.length; i++) {
      const y = startY + i * lineHeight;
      ctx.fillText(lines[i], cx, y);
    }
    ctx.restore();
  }
}

export default DonutChart;