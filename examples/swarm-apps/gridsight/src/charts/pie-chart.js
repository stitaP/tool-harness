/**
 * PieChart — exact slice angle computation and hit-testing (US0043).
 *
 * Angles are radians, measured clockwise from the positive x-axis in canvas
 * coordinates (y grows downwards), matching CanvasRenderingContext2D.arc().
 */

import { DEFAULT_PALETTE } from '../../public/charts/chart2d.js';

const TAU = Math.PI * 2;
const DEFAULT_START_ANGLE = -Math.PI / 2; // start at the top
const CENTROID_RADIUS_RATIO = 0.7;
const EPSILON = 1e-4; // tolerance for boundary angles (acceptance: within 0.0001 rad)

/** Normalize an angle into [0, 2π). */
export function normalizeAngle(angle) {
  const a = angle % TAU;
  return a < 0 ? a + TAU : a;
}

function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

export class PieChart {
  /**
   * @param {{startAngle?: number}} [options]
   */
  constructor(options = {}) {
    if (options === null || typeof options !== 'object') {
      throw new TypeError('PieChart options must be an object');
    }
    const { startAngle = DEFAULT_START_ANGLE } = options;
    if (!isFiniteNumber(startAngle)) {
      throw new TypeError('PieChart startAngle must be a finite number');
    }
    this.startAngle = startAngle;
    this._slices = [];
    this._bounds = null;
  }

  /**
   * Compute the slices for the given data.
   * @param {Array<{label?: string, value: number, color?: string}>} data
   * @param {{cx: number, cy: number, outerRadius: number}} bounds
   * @returns {Array<{startAngle:number,endAngle:number,label:string,value:number,color:string,centroid:{x:number,y:number,angle:number,radius:number}}>}
   */
  computeSlices(data, bounds) {
    if (!Array.isArray(data) || data.length === 0) {
      throw new RangeError('Pie chart data must be a non-empty array');
    }
    if (!bounds || typeof bounds !== 'object') {
      throw new TypeError('Pie chart bounds must be an object');
    }
    const { cx, cy, outerRadius } = bounds;
    if (!isFiniteNumber(cx) || !isFiniteNumber(cy)) {
      throw new TypeError('Pie chart bounds cx and cy must be finite numbers');
    }
    if (!isFiniteNumber(outerRadius) || outerRadius <= 0) {
      throw new RangeError('Pie chart bounds outerRadius must be a positive finite number');
    }

    const items = data.map((item, index) => {
      if (!item || typeof item !== 'object') {
        throw new TypeError(`Pie chart data item ${index} must be an object`);
      }
      const { value } = item;
      if (!isFiniteNumber(value)) {
        throw new TypeError(`Pie chart data item ${index} value must be a finite number`);
      }
      if (value <= 0) {
        throw new RangeError(`Pie chart data item ${index} value must be greater than 0`);
      }
      const label = item.label === undefined || item.label === null ? '' : String(item.label);
      const color = typeof item.color === 'string' && item.color.length > 0
        ? item.color
        : DEFAULT_PALETTE[index % DEFAULT_PALETTE.length];
      return { label, value, color };
    });

    const total = items.reduce((sum, item) => sum + item.value, 0);
    if (!isFiniteNumber(total) || total <= 0) {
      throw new RangeError('Pie chart total value must be greater than 0');
    }

    let cursor = this.startAngle;
    const slices = items.map((item) => {
      const angle = (item.value / total) * TAU;
      const startAngle = cursor;
      const endAngle = startAngle + angle;
      cursor = endAngle;
      const midAngle = (startAngle + endAngle) / 2;
      const radius = outerRadius * CENTROID_RADIUS_RATIO;
      return {
        startAngle,
        endAngle,
        label: item.label,
        value: item.value,
        color: item.color,
        centroid: {
          x: cx + radius * Math.cos(midAngle),
          y: cy + radius * Math.sin(midAngle),
          angle: midAngle,
          radius,
        },
      };
    });

    this._slices = slices;
    this._bounds = { cx, cy, outerRadius };
    return slices;
  }

  /** The slices computed by the last computeSlices() call. */
  get slices() {
    return this._slices.map((slice) => ({ ...slice }));
  }

  /**
   * Find the slice containing the given angle.
   * Boundaries belong to the slice that ends there (end-inclusive), so a
   * boundary angle resolves to the earlier slice.
   * @param {number} angle radians
   * @returns {number} slice index, or -1 when no slice contains the angle
   */
  getSliceAtAngle(angle) {
    if (!isFiniteNumber(angle)) return -1;
    if (!this._slices.length) return -1;
    const target = normalizeAngle(angle);
    for (let i = 0; i < this._slices.length; i += 1) {
      const slice = this._slices[i];
      const start = normalizeAngle(slice.startAngle);
      const end = normalizeAngle(slice.endAngle);
      let span = end - start;
      if (span < 0) span += TAU;
      if (span === 0) span = TAU; // full circle
      const relative = normalizeAngle(target - start);
      if (span >= TAU - EPSILON) {
        // full-circle slice contains every angle
        return i;
      }
      // start-exclusive, end-inclusive: a boundary angle belongs to the slice
      // that ends there (e.g. the final slice owns the wrap-around boundary).
      if (relative > EPSILON && relative <= span + EPSILON) return i;
    }
    return -1;
  }

  /**
   * Draw the slices as filled arcs.
   * @param {CanvasRenderingContext2D} ctx
   * @param {Array} slices slices produced by computeSlices()
   */
  render(ctx, slices, bounds = this._bounds) {
    if (!ctx || typeof ctx.arc !== 'function' || typeof ctx.fill !== 'function') {
      throw new TypeError('PieChart.render requires a canvas 2D context');
    }
    if (!Array.isArray(slices)) {
      throw new TypeError('PieChart.render requires an array of slices');
    }
    const { cx = 0, cy = 0, outerRadius = 0 } = bounds || {};
    for (const slice of slices) {
      if (!slice || !isFiniteNumber(slice.startAngle) || !isFiniteNumber(slice.endAngle)) {
        throw new TypeError('Each slice requires numeric startAngle and endAngle');
      }
      if (typeof ctx.beginPath === 'function') ctx.beginPath();
      if (typeof ctx.moveTo === 'function') ctx.moveTo(cx, cy);
      ctx.arc(
        cx,
        cy,
        outerRadius,
        slice.startAngle,
        slice.endAngle,
        false,
      );
      if (typeof ctx.closePath === 'function') ctx.closePath();
      ctx.fillStyle = slice.color;
      ctx.fill();
    }
    return slices.length;
  }
}

export default PieChart;
