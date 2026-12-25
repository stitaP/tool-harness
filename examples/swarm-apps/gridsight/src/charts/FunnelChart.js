import { LinearScale } from './scales.js';

const DEFAULT_COLORS = ['#2563eb', '#0891b2', '#059669', '#65a30d', '#ca8a04', '#ea580c'];

function finite(value, name) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new TypeError(`${name} must be a finite number`);
  }
  return value;
}

function pointInPolygon(x, y, vertices) {
  let inside = false;
  for (let i = 0, j = vertices.length - 1; i < vertices.length; j = i++) {
    const a = vertices[i];
    const b = vertices[j];
    if (((a.y > y) !== (b.y > y)) &&
        (x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x)) {
      inside = !inside;
    }
  }
  return inside;
}

/** Canvas 2D funnel with value-proportional, horizontally centered stages. */
export class FunnelChart {
  constructor({
    gap = 8,
    labelGap = 12,
    labelSide = 'left',
    fillColor = DEFAULT_COLORS[0],
    strokeColor = '#ffffff',
    lineWidth = 1,
    labelColor = '#334155',
    valueColor = '#ffffff',
    font = '12px system-ui',
    valueFormatter = (value) => String(value),
  } = {}) {
    finite(gap, 'gap');
    finite(labelGap, 'labelGap');
    finite(lineWidth, 'lineWidth');
    if (gap < 0 || labelGap < 0 || lineWidth < 0) {
      throw new RangeError('gap, labelGap and lineWidth must be non-negative');
    }
    if (labelSide !== 'left' && labelSide !== 'right') {
      throw new TypeError('labelSide must be "left" or "right"');
    }
    if (typeof valueFormatter !== 'function') {
      throw new TypeError('valueFormatter must be a function');
    }
    Object.assign(this, {
      gap, labelGap, labelSide, fillColor, strokeColor, lineWidth,
      labelColor, valueColor, font, valueFormatter,
    });
  }

  /**
   * @param {Array<{label:string,value:number,color?:string}>} data
   * @param {{left:number,top:number,right:number,bottom:number}} bounds
   */
  computeLayout(data, bounds) {
    if (!Array.isArray(data)) throw new TypeError('data must be an array');
    if (!bounds || typeof bounds !== 'object') throw new TypeError('bounds are required');
    const left = finite(bounds.left, 'bounds.left');
    const right = finite(bounds.right, 'bounds.right');
    const top = finite(bounds.top, 'bounds.top');
    const bottom = finite(bounds.bottom, 'bounds.bottom');
    if (right <= left || bottom <= top) throw new RangeError('bounds must have positive width and height');

    const stages = data.map((stage, index) => {
      if (!stage || typeof stage !== 'object') throw new TypeError(`Stage ${index} must be an object`);
      finite(stage.value, `Stage ${index} value`);
      if (stage.value < 0) throw new RangeError(`Stage ${index} value must be non-negative`);
      return {
        label: stage.label == null ? '' : String(stage.label),
        value: stage.value,
        color: stage.color || this.fillColor || DEFAULT_COLORS[index % DEFAULT_COLORS.length],
      };
    });
    const maxValue = Math.max(0, ...stages.map((stage) => stage.value));
    const plotWidth = right - left;
    const centerX = (left + right) / 2;
    const scale = new LinearScale([0, Math.max(maxValue, 1)], [0, plotWidth]);
    const totalGap = this.gap * Math.max(0, stages.length - 1);
    const segmentHeight = stages.length ? Math.max(0, (bottom - top - totalGap) / stages.length) : 0;

    const segments = stages.map((stage, index) => {
      const y = top + index * (segmentHeight + this.gap);
      const topWidth = scale.map(stage.value);
      // A stage narrows toward the next stage. The final stage and equal-value
      // neighbours form rectangular necks; a single stage is also a rectangle.
      const bottomWidth = index < stages.length - 1 ? scale.map(stages[index + 1].value) : topWidth;
      const vertices = [
        { x: centerX - topWidth / 2, y },
        { x: centerX + topWidth / 2, y },
        { x: centerX + bottomWidth / 2, y: y + segmentHeight },
        { x: centerX - bottomWidth / 2, y: y + segmentHeight },
      ];
      const labelX = this.labelSide === 'left'
        ? Math.min(...vertices.map((point) => point.x)) - this.labelGap
        : Math.max(...vertices.map((point) => point.x)) + this.labelGap;
      return {
        index,
        ...stage,
        topWidth,
        bottomWidth,
        width: topWidth,
        x: centerX - topWidth / 2,
        y,
        height: segmentHeight,
        centerX,
        centerY: y + segmentHeight / 2,
        vertices,
        stageLabel: {
          text: stage.label,
          x: labelX,
          y: y + segmentHeight / 2,
          align: this.labelSide === 'left' ? 'right' : 'left',
        },
        valueLabel: {
          text: this.valueFormatter(stage.value, stage, index),
          x: centerX,
          y: y + segmentHeight / 2,
          align: 'center',
        },
      };
    });
    return { segments, bounds: { left, top, right, bottom }, centerX, maxValue, segmentHeight, gap: this.gap };
  }

  render(ctx, layout) {
    if (!ctx || typeof ctx.beginPath !== 'function' || typeof ctx.fill !== 'function') {
      throw new TypeError('FunnelChart.render requires a canvas 2D context');
    }
    if (!layout || !Array.isArray(layout.segments)) throw new TypeError('layout from computeLayout is required');
    ctx.save();
    ctx.font = this.font;
    ctx.textBaseline = 'middle';
    ctx.lineWidth = this.lineWidth;
    for (const segment of layout.segments) {
      ctx.beginPath();
      segment.vertices.forEach((point, index) => {
        if (index === 0) ctx.moveTo(point.x, point.y);
        else ctx.lineTo(point.x, point.y);
      });
      ctx.closePath();
      ctx.fillStyle = segment.color;
      ctx.fill();
      if (this.lineWidth > 0) {
        ctx.strokeStyle = this.strokeColor;
        ctx.stroke();
      }
      ctx.fillStyle = this.valueColor;
      ctx.textAlign = 'center';
      ctx.fillText(segment.valueLabel.text, segment.valueLabel.x, segment.valueLabel.y);
      ctx.fillStyle = this.labelColor;
      ctx.textAlign = segment.stageLabel.align;
      ctx.fillText(segment.stageLabel.text, segment.stageLabel.x, segment.stageLabel.y);
    }
    ctx.restore();
    return layout.segments.length;
  }

  hitTest(x, y, layout) {
    if (!layout || !Array.isArray(layout.segments) || !Number.isFinite(x) || !Number.isFinite(y)) return -1;
    const segment = layout.segments.find((item) => pointInPolygon(x, y, item.vertices));
    return segment ? segment.index : -1;
  }

  getStageAtPoint(x, y, layout) {
    return this.hitTest(x, y, layout);
  }
}

export default FunnelChart;
