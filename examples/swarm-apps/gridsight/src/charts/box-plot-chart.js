/**
 * BoxPlotChart - Box plot with Tukey whiskers and exact statistics
 * Computes quartiles using linear interpolation (method: (n+1)*p)
 */

export class BoxPlotChart {
  constructor(options = {}) {
    this.whiskerMethod = options.whiskerMethod || 'tukey';
    if (!['tukey', 'minmax'].includes(this.whiskerMethod)) {
      throw new Error(`Invalid whiskerMethod: ${this.whiskerMethod}. Must be 'tukey' or 'minmax'`);
    }
  }

  /**
   * Compute statistics for a single group of values
   * @param {number[]} values - Array of numeric values
   * @returns {Object} Statistics object with min, q1, median, q3, max, iqr, lowerWhisker, upperWhisker, outliers
   */
  computeStats(values) {
    if (!Array.isArray(values) || values.length < 4) {
      throw new Error('At least 4 values are required for quartile computation');
    }

    // Filter and sort valid numbers
    const sorted = values
      .filter(v => Number.isFinite(v))
      .sort((a, b) => a - b);

    if (sorted.length < 4) {
      throw new Error('At least 4 finite values are required for quartile computation');
    }

    const n = sorted.length;
    const min = sorted[0];
    const max = sorted[n - 1];

    // Linear interpolation for quartiles using (n+1)*p method
    const q1 = this._percentile(sorted, 0.25);
    const median = this._percentile(sorted, 0.5);
    const q3 = this._percentile(sorted, 0.75);

    const iqr = q3 - q1;

    let lowerWhisker, upperWhisker;

    if (this.whiskerMethod === 'tukey') {
      lowerWhisker = Math.max(min, q1 - 1.5 * iqr);
      upperWhisker = Math.min(max, q3 + 1.5 * iqr);
    } else { // minmax
      lowerWhisker = min;
      upperWhisker = max;
    }

    // Find outliers
    const outliers = sorted.filter(v => v < lowerWhisker || v > upperWhisker);

    return {
      min,
      q1,
      median,
      q3,
      max,
      iqr,
      lowerWhisker,
      upperWhisker,
      outliers
    };
  }

  /**
   * Compute percentile using linear interpolation (method: (n-1)*p + 1, R type 7)
   * @param {number[]} sorted - Sorted array of numbers
   * @param {number} p - Percentile (0 to 1)
   * @returns {number} Interpolated percentile value
   */
  _percentile(sorted, p) {
    const n = sorted.length;
    const pos = (n - 1) * p + 1;
    const idx = Math.floor(pos) - 1;
    const fraction = pos - Math.floor(pos);

    if (idx < 0) return sorted[0];
    if (idx >= n - 1) return sorted[n - 1];

    return sorted[idx] + fraction * (sorted[idx + 1] - sorted[idx]);
  }

  /**
   * Compute layout geometries for box plot groups
   * @param {Array<{label: string, values: number[], color?: string}>} groups - Array of group data
   * @param {Object} bounds - {x, y, width, height, yScale} where yScale is a LinearScale instance
   * @returns {Array<Object>} Array of box geometries
   */
  computeLayout(groups, bounds) {
    if (!Array.isArray(groups) || groups.length === 0) {
      throw new Error('At least one group is required');
    }

    if (!bounds || !bounds.yScale || typeof bounds.yScale.map !== 'function') {
      throw new Error('bounds must include a yScale with a map function');
    }

    const { x, y, width, height, yScale } = bounds;
    const groupCount = groups.length;
    const groupWidth = width / groupCount;
    const boxWidth = groupWidth * 0.6;
    const boxOffset = (groupWidth - boxWidth) / 2;

    return groups.map((group, index) => {
      const stats = this.computeStats(group.values);
      const groupX = x + index * groupWidth + boxOffset;

      // Box: y = yScale.map(q3), height = yScale.map(q1) - yScale.map(q3) (inverted y)
      const boxTop = yScale.map(stats.q3);
      const boxBottom = yScale.map(stats.q1);
      const boxHeight = boxBottom - boxTop;

      // Median line
      const medianY = yScale.map(stats.median);

      // Whiskers
      const whiskerTop = yScale.map(stats.upperWhisker);
      const whiskerBottom = yScale.map(stats.lowerWhisker);

      // Outliers
      const outlierYs = stats.outliers.map(v => yScale.map(v));

      return {
        label: group.label,
        color: group.color,
        x: groupX,
        y: boxTop,
        width: boxWidth,
        height: boxHeight,
        whiskerTop,
        whiskerBottom,
        medianY,
        outlierYs,
        stats
      };
    });
  }
}

export default BoxPlotChart;