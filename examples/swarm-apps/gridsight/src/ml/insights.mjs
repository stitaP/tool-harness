/**
 * Insight computation engine (US0071).
 *
 * Computes statistical insights (correlations, clusters, outliers, trends,
 * seasonality) for a selected table so the fractal insight map can visualize
 * key drivers and patterns. Reuses ML primitives from src/ml (k-means,
 * linear regression, Holt-Winters).
 *
 * @module src/ml/insights.mjs
 */

import { kmeans } from './kmeans.ts';
import { linearRegression } from './regression.ts';
import { holtWinters } from './forecast.ts';

/** Default options for {@link computeInsights}. */
const DEFAULTS = {
  maxClusters: 5,
  outlierThreshold: 3,
  topN: 10,
  sheetName: 'Sheet1',
};

/**
 * Coerce a table to a clean numeric structure.
 * Accepts an array of row objects ({col1: number, ...}) or a 2D number array.
 * Non-numeric cells become NaN; rows containing any NaN are dropped.
 *
 * @param {Array<Object|Array>} tableData
 * @returns {{columns: string[], rows: number[][]}} clean numeric table
 */
export function coerceTable(tableData) {
  if (!Array.isArray(tableData) || tableData.length === 0) {
    throw new TypeError('tableData must be a non-empty array');
  }
  let columns;
  let rawRows;
  if (Array.isArray(tableData[0])) {
    columns = tableData[0].map((_, i) => `col${i}`);
    rawRows = tableData;
  } else if (typeof tableData[0] === 'object' && tableData[0] !== null) {
    columns = Object.keys(tableData[0]);
    rawRows = tableData.map((row) => columns.map((c) => row[c]));
  } else {
    throw new TypeError('tableData rows must be objects or arrays');
  }
  const width = columns.length;
  const rows = [];
  const at = [];
  rawRows.forEach((raw, index) => {
    if (!Array.isArray(raw) || raw.length !== width) return;
    const row = raw.map((v) => {
      if (v === null || v === undefined || v === '') return NaN;
      const n = typeof v === 'number' ? v : Number(v);
      return Number.isFinite(n) ? n : NaN;
    });
    rows.push(row); at.push(index);
  });
  // A label column (Month, Region …) has no numbers at all: leave it out rather than dropping every row.
  // `sourceIndex` keeps each kept column's position in the original table, for cell references.
  const keep = columns.map((_, c) => c).filter((c) => rows.some((row) => Number.isFinite(row[c])));
  const numeric = [], sourceRow = [];
  rows.forEach((row, i) => {
    const kept = keep.map((c) => row[c]);
    if (kept.length && kept.every((v) => Number.isFinite(v))) { numeric.push(kept); sourceRow.push(at[i]); }
  });
  if (numeric.length === 0) {
    throw new RangeError('no fully numeric rows after coercion');
  }
  // `sourceRow` keeps each kept row's position in the input, so an outlier names the row it really is in.
  return { columns: keep.map((c) => columns[c]), rows: numeric, sourceIndex: keep, sourceRow };
}

/** Pearson correlation coefficient between two equal-length vectors. */
export function pearson(x, y) {
  const n = x.length;
  if (n < 2 || y.length !== n) return NaN;
  let mx = 0, my = 0;
  for (let i = 0; i < n; i++) { mx += x[i]; my += y[i]; }
  mx /= n; my /= n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) {
    const dx = x[i] - mx, dy = y[i] - my;
    sxy += dx * dy; sxx += dx * dx; syy += dy * dy;
  }
  if (sxx === 0 || syy === 0) return NaN;
  return sxy / Math.sqrt(sxx * syy);
}

/** Correlation matrix over the columns of a row matrix. */
export function correlationMatrix(rows) {
  const nCols = rows[0].length;
  const cols = [];
  for (let c = 0; c < nCols; c++) cols.push(rows.map((r) => r[c]));
  const matrix = [];
  for (let i = 0; i < nCols; i++) {
    const row = [];
    for (let j = 0; j < nCols; j++) row.push(pearson(cols[i], cols[j]));
    matrix.push(row);
  }
  return matrix;
}

/** z-score outliers: |z| > threshold. Returns [{rowIndex, column, value, z, severity}]. */
export function zScoreOutliers(rows, columns, threshold) {
  const out = [];
  for (let c = 0; c < columns.length; c++) {
    const col = rows.map((r) => r[c]);
    const mean = col.reduce((a, b) => a + b, 0) / col.length;
    const sd = Math.sqrt(col.reduce((a, b) => a + (b - mean) ** 2, 0) / col.length);
    if (sd === 0) continue;
    for (let r = 0; r < col.length; r++) {
      const z = (col[r] - mean) / sd;
      if (Math.abs(z) > threshold) {
        out.push({
          rowIndex: r,
          column: columns[c],
          value: col[r],
          z,
          severity: Math.min(1, Math.abs(z) / (threshold * 2)),
        });
      }
    }
  }
  return out;
}

/** IQR outliers: value outside [Q1 - 1.5*IQR, Q3 + 1.5*IQR]. */
export function iqrOutliers(rows, columns) {
  const out = [];
  for (let c = 0; c < columns.length; c++) {
    const col = rows.map((r) => r[c]).slice().sort((a, b) => a - b);
    const q = (p) => {
      const idx = (col.length - 1) * p;
      const lo = Math.floor(idx), hi = Math.ceil(idx);
      return col[lo] + (col[hi] - col[lo]) * (idx - lo);
    };
    const q1 = q(0.25), q3 = q(0.75);
    const iqr = q3 - q1;
    const low = q1 - 1.5 * iqr, high = q3 + 1.5 * iqr;
    for (let r = 0; r < rows.length; r++) {
      const v = rows[r][c];
      if (v < low || v > high) {
        const deviation = v > high ? v - high : low - v;
        out.push({
          rowIndex: r,
          column: columns[c],
          value: v,
          severity: Math.min(1, deviation / (iqr || 1)),
        });
      }
    }
  }
  return out;
}

/** Silhouette score for a clustering (O(n^2)). */
export function silhouetteScore(rows, labels, centroids) {
  const n = rows.length;
  const k = centroids.length;
  if (k < 2 || n <= k) return 0;
  const dist = (a, b) => {
    let s = 0;
    for (let i = 0; i < a.length; i++) s += (a[i] - b[i]) ** 2;
    return Math.sqrt(s);
  };
  let total = 0;
  for (let i = 0; i < n; i++) {
    const own = labels[i];
    let a = 0, b = Infinity;
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const d = dist(rows[i], rows[j]);
      if (labels[j] === own) a += d;
      else b = Math.min(b, d);
    }
    const countOwn = labels.filter((l) => l === own).length - 1;
    a = countOwn > 0 ? a / countOwn : 0;
    total += countOwn > 0 ? (b - a) / Math.max(a, b) : 0;
  }
  return total / n;
}

/** Detect dominant period of a series via autocorrelation; strength in 0..1. */
export function detectSeasonality(series, maxPeriod = Math.floor(series.length / 2)) {
  const n = series.length;
  const mean = series.reduce((a, b) => a + b, 0) / n;
  const centered = series.map((v) => v - mean);
  const denom = centered.reduce((a, v) => a + v * v, 0);
  let best = { period: 0, strength: 0 };
  for (let p = 2; p <= Math.min(maxPeriod, n - 1); p++) {
    let num = 0;
    for (let i = 0; i + p < n; i++) num += centered[i] * centered[i + p];
    const strength = denom > 0 ? num / denom : 0;
    if (strength > best.strength) best = { period: p, strength: Math.max(0, Math.min(1, strength)) };
  }
  return best;
}

/**
 * Compute all statistical insights for a table.
 *
 * @param {Array<Object|Array>} tableData - rows as objects or 2D number array
 * @param {Object} [options]
 * @param {string} [options.targetColumn] - column correlations/seasonality target
 * @param {number} [options.maxClusters=5] - max k for k-means search
 * @param {number} [options.outlierThreshold=3] - z-score threshold
 * @param {number} [options.topN=10] - max correlations returned
 * @param {string} [options.sheetName='Sheet1'] - used in insightRef ranges
 * @returns {{correlations: Array, clusters: Array, outliers: Array, trends: Array, seasonality: Array}}
 */
export function computeInsights(tableData, options = {}) {
  const { columns, rows, sourceIndex, sourceRow } = coerceTable(tableData);
  const rowOf = (r) => sourceRow[r] ?? r;
  const maxClusters = options.maxClusters ?? DEFAULTS.maxClusters;
  const outlierThreshold = options.outlierThreshold ?? DEFAULTS.outlierThreshold;
  const topN = options.topN ?? DEFAULTS.topN;
  const sheetName = options.sheetName ?? DEFAULTS.sheetName;
  const nRows = rows.length;
  const range = `A1:${String.fromCharCode(65 + sourceIndex[columns.length - 1])}${nRows}`;
  const target = options.targetColumn ?? columns[columns.length - 1];
  const targetIdx = columns.indexOf(target);

  // --- Correlations: top N absolute correlations with targetColumn ---
  const corrMatrix = correlationMatrix(rows);
  const correlations = [];
  if (targetIdx >= 0) {
    for (let c = 0; c < columns.length; c++) {
      if (c === targetIdx) continue;
      const value = corrMatrix[targetIdx][c];
      if (!Number.isFinite(value)) continue;
      correlations.push({
        column: columns[c],
        targetColumn: target,
        value,
        insightRef: { type: 'cells', sheetName, range },
      });
    }
  }
  correlations.sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
  const topCorrelations = correlations.slice(0, topN);

  // --- Clusters: k-means++ for k=2..maxClusters, pick best silhouette ---
  const clusters = [];
  const maxK = Math.max(2, Math.min(maxClusters, nRows - 1));
  let best = null;
  for (let k = 2; k <= maxK; k++) {
    const result = kmeans(rows, k, { computeSilhouette: true, randomSeed: 42 });
    const score = result.silhouetteScore ?? silhouetteScore(rows, result.labels, result.centroids);
    if (!best || score > best.silhouette) {
      best = {
        k,
        labels: result.labels,
        centroids: result.centroids,
        inertia: result.inertia,
        silhouette: score,
      };
    }
  }
  if (best) {
    clusters.push({
      k: best.k,
      assignments: best.labels,
      centroids: best.centroids,
      silhouette: best.silhouette,
      inertia: best.inertia,
      insightRef: { type: 'chart', chartId: 'kmeans-scatter' },
    });
  }

  // --- Outliers: z-score and IQR ---
  const outliers = [];
  for (const o of zScoreOutliers(rows, columns, outlierThreshold)) {
    const colLetter = String.fromCharCode(65 + sourceIndex[columns.indexOf(o.column)]);
    outliers.push({
      ...o,
      rowIndex: rowOf(o.rowIndex),
      method: 'z-score',
      insightRef: { type: 'cells', sheetName, range: `${colLetter}${rowOf(o.rowIndex) + 1}:${colLetter}${rowOf(o.rowIndex) + 1}` },
    });
  }
  for (const o of iqrOutliers(rows, columns)) {
    const colLetter = String.fromCharCode(65 + sourceIndex[columns.indexOf(o.column)]);
    outliers.push({
      ...o,
      rowIndex: rowOf(o.rowIndex),
      method: 'IQR',
      insightRef: { type: 'cells', sheetName, range: `${colLetter}${rowOf(o.rowIndex) + 1}:${colLetter}${rowOf(o.rowIndex) + 1}` },
    });
  }

  // --- Trends: simple linear regression per column vs row index ---
  const trends = [];
  const x = rows.map((_, i) => i);
  for (let c = 0; c < columns.length; c++) {
    const y = rows.map((r) => r[c]);
    if (nRows < 3) continue;
    const fit = linearRegression(x, y);
    trends.push({
      column: columns[c],
      slope: fit.coefficients[1],
      intercept: fit.coefficients[0],
      rSquared: fit.rSquared,
      insightRef: { type: 'chart', chartId: 'trend-line' },
    });
  }

  // --- Seasonality: period detection on targetColumn ---
  const seasonality = [];
  if (targetIdx >= 0 && nRows >= 8) {
    const series = rows.map((r) => r[targetIdx]);
    const detected = detectSeasonality(series);
    if (detected.period > 0) {
      // Confirm with Holt-Winters: compare seasonal vs flat fit MSE.
      let strength = detected.strength;
      try {
        const hw = holtWinters(series, 0, detected.period, { optimize: false, alpha: 0.3, beta: 0.1, gamma: 0.1 });
        const flat = holtWinters(series, 0, 2, { optimize: false, alpha: 0.3, beta: 0.1, gamma: 0.1 });
        if (flat.mse > 0) strength = Math.max(0, Math.min(1, 1 - hw.mse / flat.mse));
      } catch { /* keep autocorrelation strength */ }
      seasonality.push({
        column: target,
        period: detected.period,
        strength,
        insightRef: { type: 'chart', chartId: 'seasonal-decomp' },
      });
    }
  }

  return {
    correlations: topCorrelations,
    clusters,
    outliers,
    trends,
    seasonality,
  };
}
