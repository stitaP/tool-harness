// GridSight 3D Chart Axis Label Renderer (US0053)
// Renders axis labels and tick labels in screen space using canvas 2D context
// Labels remain axis-aligned (not billboarded)

import { LABEL_FONT, TITLE_FONT } from '../../charts/chart2d.js';

/**
 * @typedef {Object} AxisLabelConfig
 * @property {string} [xLabel='X'] - Label for X axis
 * @property {string} [yLabel='Y'] - Label for Y axis
 * @property {string} [zLabel='Z'] - Label for Z axis
 * @property {string} [labelFont] - Font for tick labels
 * @property {string} [titleFont] - Font for axis titles
 * @property {number} [margin=40] - Margin from chart edge for labels
 */

/**
 * @typedef {Object} RenderContext
 * @property {CanvasRenderingContext2D} ctx - 2D canvas context
 * @property {number} width - Canvas width
 * @property {number} height - Canvas height
 * @property {Float32Array} viewMatrix - 4x4 view matrix (column-major)
 * @property {Float32Array} projectionMatrix - 4x4 projection matrix (column-major)
 */

/**
 * AxisLabelRenderer draws axis labels in screen space
 * Labels remain axis-aligned (not billboarded) following 3D chart conventions
 */
export class AxisLabelRenderer {
  /**
   * @param {AxisLabelConfig} [config={}] - Configuration options
   */
  constructor(config = {}) {
    this.config = {
      xLabel: 'X', yLabel: 'Y', zLabel: 'Z',
      labelFont: LABEL_FONT, titleFont: TITLE_FONT,
      margin: 24, ...config
    };
    this.lastLabels = [];
  }

  /**
   * Project a 3D world position to 2D screen coordinates
   * @param {number[]} worldPos - [x, y, z] world position
   * @param {Float32Array} viewMatrix - 4x4 view matrix (column-major)
   * @param {Float32Array} projectionMatrix - 4x4 projection matrix (column-major)
   * @param {number} width - Canvas width
   * @param {number} height - Canvas height
   * @returns {{x: number, y: number, visible: boolean}} Screen position and visibility
   */
  projectToScreen(worldPos, viewMatrix, projectionMatrix, width, height) {
    // Multiply world position by view matrix
    const viewPos = this._multiplyMatrixVector(viewMatrix, worldPos);
    
    // Multiply by projection matrix
    const clipPos = this._multiplyMatrixVector(projectionMatrix, viewPos);
    
    // Perspective divide
    const w = clipPos[3];
    if (Math.abs(w) < 1e-10) {
      return { x: 0, y: 0, visible: false };
    }
    
    const ndcX = clipPos[0] / w;
    const ndcY = clipPos[1] / w;
    
    // Convert to screen coordinates
    const x = (ndcX + 1) / 2 * width;
    const y = (1 - ndcY) / 2 * height;
    
    // Depth must be tested after perspective division, not in clip space.
    const ndcZ = clipPos[2] / w;
    const visible = w > 0 && ndcZ >= -1 && ndcZ <= 1 && viewPos[2] < 0;
    
    return { x, y, visible };
  }

  /** Multiply a column-major WebGL matrix by a world position (w=1). */
  _multiplyMatrixVector(matrix, vec) {
    const [x, y, z] = vec;
    return [0, 1, 2, 3].map(column =>
      matrix[column] * x + matrix[4 + column] * y +
      matrix[8 + column] * z + matrix[12 + column]
    );
  }

  /**
   * Render axis labels for a 3D chart
   * @param {RenderContext} context - Rendering context
   * @param {Object} options - Chart options
   * @param {number} options.xMin - X axis minimum
   * @param {number} options.xMax - X axis maximum
   * @param {number} options.yMin - Y axis minimum
   * @param {number} options.yMax - Y axis maximum
   * @param {number} options.zMin - Z axis minimum
   * @param {number} options.zMax - Z axis maximum
   */
  render(context, options = {}) {
    const { ctx, width, height, viewMatrix, projectionMatrix } = context;
    const { xMin = -1, xMax = 1, yMin = -1, yMax = 1, zMin = -1, zMax = 1 } = options;
    this.lastLabels = [];
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    
    // Render X axis label (at bottom, centered)
    if (xMin !== undefined && xMax !== undefined) {
      const xLabelPos = this.projectToScreen(
        [(xMin + xMax) / 2, yMin, zMin],
        viewMatrix,
        projectionMatrix,
        width,
        height
      );
      if (xLabelPos.visible) {
        ctx.font = this.config.titleFont;
        ctx.fillStyle = '#475569';
        ctx.textAlign = 'center';
        ctx.fillText(this.config.xLabel, xLabelPos.x, xLabelPos.y + this.config.margin);
        this.lastLabels.push({ text: this.config.xLabel, axis: 'x', kind: 'title', world: [(xMin + xMax) / 2, yMin, zMin], x: xLabelPos.x, y: xLabelPos.y + this.config.margin, rotation: 0 });
      }
    }
    
    // Render Y axis label (at left, centered)
    if (yMin !== undefined && yMax !== undefined) {
      const yLabelPos = this.projectToScreen(
        [xMin, (yMin + yMax) / 2, zMin],
        viewMatrix,
        projectionMatrix,
        width,
        height
      );
      if (yLabelPos.visible) {
        ctx.font = this.config.titleFont;
        ctx.fillStyle = '#475569';
        ctx.textAlign = 'right';
        ctx.fillText(this.config.yLabel, yLabelPos.x - this.config.margin, yLabelPos.y);
        this.lastLabels.push({ text: this.config.yLabel, axis: 'y', kind: 'title', world: [xMin, (yMin + yMax) / 2, zMin], x: yLabelPos.x - this.config.margin, y: yLabelPos.y, rotation: 0 });
      }
    }
    
    // Render Z axis label (out of screen toward viewer)
    if (zMin !== undefined && zMax !== undefined) {
      const zLabelPos = this.projectToScreen(
        [(xMin + xMax) / 2, (yMin + yMax) / 2, Math.min(zMax, 5)],
        viewMatrix,
        projectionMatrix,
        width,
        height
      );
      if (zLabelPos.visible) {
        ctx.font = this.config.titleFont;
        ctx.fillStyle = '#475569';
        ctx.textAlign = 'right';
        ctx.fillText(this.config.zLabel, zLabelPos.x - this.config.margin, zLabelPos.y);
        this.lastLabels.push({ text: this.config.zLabel, axis: 'z', kind: 'title', world: [(xMin + xMax) / 2, (yMin + yMax) / 2, Math.min(zMax, 5)], x: zLabelPos.x - this.config.margin, y: zLabelPos.y, rotation: 0 });
      }
    }
    
    ctx.restore();
  }

  /**
   * Render tick labels for all axes
   * @param {RenderContext} context - Rendering context
   * @param {Object} options - Tick options
   * @param {number[]} options.xTicks - Array of {value, label, position} for X axis
   * @param {number[]} options.yTicks - Array of {value, label, position} for Y axis
   * @param {number[]} options.zTicks - Array of {value, label, position} for Z axis
   * @param {Object} options.bounds - Chart bounds {xMin, xMax, yMin, yMax, zMin, zMax}
   */
  renderTicks(context, options = {}) {
    const { ctx, width, height, viewMatrix, projectionMatrix } = context;
    const { xTicks, yTicks, zTicks, bounds } = options;
    
    ctx.save();
    ctx.font = this.config.labelFont;
    ctx.fillStyle = '#475569';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    
    // Render X axis tick labels
    if (xTicks && bounds) {
      for (const tick of xTicks) {
        const pos = this.projectToScreen(
          [tick.position, bounds.yMin, 0],
          viewMatrix,
          projectionMatrix,
          width,
          height
        );
        if (pos.visible) {
          ctx.fillText(tick.label, pos.x, pos.y + this.config.margin);
        }
      }
    }
    
    // Render Y axis tick labels
    if (yTicks && bounds) {
      for (const tick of yTicks) {
        const pos = this.projectToScreen(
          [bounds.xMin, tick.position, 0],
          viewMatrix,
          projectionMatrix,
          width,
          height
        );
        if (pos.visible) {
          ctx.textAlign = 'right';
          ctx.fillText(tick.label, pos.x - this.config.margin, pos.y);
        }
      }
    }
    
    // Render Z axis tick labels
    if (zTicks && bounds) {
      for (const tick of zTicks) {
        const pos = this.projectToScreen(
          [(bounds.xMin + bounds.xMax) / 2, (bounds.yMin + bounds.yMax) / 2, tick.position],
          viewMatrix,
          projectionMatrix,
          width,
          height
        );
        if (pos.visible) {
          ctx.textAlign = 'center';
          ctx.fillText(tick.label, pos.x, pos.y);
        }
      }
    }
    
    ctx.restore();
  }
}

export default AxisLabelRenderer;