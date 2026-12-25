// Pure-logic time-series forecasting. No browser APIs.
//
// Merge note (US01012): this module keeps BOTH sides of the merge.
//   * main: `holtWinters` with additive/multiplicative seasonality, parameter
//     grid search and `calculateMAPE`.
//   * US01012: the simpler `forecast(series, periods, { seasonLength, ... })`
//     helper used by the pure-logic tests.
//
// Spec: "time-series forecast (Holt-Winters exponential smoothing)" (design/gridsight-design.md §6).

import { linearRegression } from './regression.ts';

export interface HoltWintersOptions {
  /** Seasonality type: 'additive' or 'multiplicative' */
  seasonalityType?: 'additive' | 'multiplicative';
  /** Level smoothing parameter (0 < alpha <= 1) */
  alpha?: number;
  /** Trend smoothing parameter (0 < beta <= 1) */
  beta?: number;
  /** Seasonal smoothing parameter (0 < gamma <= 1) */
  gamma?: number;
  /** Whether to optimize alpha, beta, gamma via grid search */
  optimize?: boolean;
}

export interface HoltWintersResult {
  /** Forecasted values for the requested periods */
  forecast: number[];
  /** Fitted values for the training data */
  fitted: number[];
  /** Final level component */
  level: number;
  /** Final trend component */
  trend: number;
  /** Seasonal indices (length = seasonalPeriods) */
  seasonal: number[];
  /** Mean squared error on training data */
  mse: number;
  /** Optimized or provided parameters */
  params: { alpha: number; beta: number; gamma: number };
}

/** Result of the simple additive forecast helper (pure-logic API). */
export interface ForecastResult {
  /** One-step-ahead fitted values for the history. */
  fitted: number[];
  /** The next `periods` values. */
  forecast: number[];
  /** Level smoothing parameter used. */
  alpha: number;
  /** Trend smoothing parameter used. */
  beta: number;
  /** Seasonal smoothing parameter used. */
  gamma: number;
}

/**
 * Holt-Winters exponential smoothing with additive or multiplicative seasonality.
 *
 * @param series - Time series data (array of numbers)
 * @param periods - Number of periods to forecast ahead
 * @param seasonalPeriods - Length of seasonal cycle (e.g., 12 for monthly data)
 * @param options - Optional parameters for seasonality type and smoothing
 * @returns HoltWintersResult with forecast, fitted values, components, and metrics
 */
export function holtWinters(
  series: number[],
  periods: number,
  seasonalPeriods: number,
  options: HoltWintersOptions = {}
): HoltWintersResult {
  // Validate inputs
  if (!Array.isArray(series) || series.length === 0) {
    throw new TypeError('series must be a non-empty array');
  }
  if (!Number.isInteger(periods) || periods < 1) {
    throw new RangeError('periods must be a positive integer');
  }
  if (!Number.isInteger(seasonalPeriods) || seasonalPeriods < 2) {
    throw new RangeError('seasonalPeriods must be an integer >= 2');
  }
  if (series.length < seasonalPeriods * 2) {
    throw new RangeError('series must have at least 2 full seasonal cycles');
  }
  if (series.some(v => !Number.isFinite(v))) {
    throw new TypeError('series must contain only finite numbers');
  }

  const {
    seasonalityType = 'additive',
    alpha = 0.3,
    beta = 0.1,
    gamma = 0.1,
    optimize = false,
  } = options;

  // Validate parameters
  if (seasonalityType !== 'additive' && seasonalityType !== 'multiplicative') {
    throw new RangeError("seasonalityType must be 'additive' or 'multiplicative'");
  }
  if (alpha <= 0 || alpha > 1) throw new RangeError('alpha must be in (0, 1]');
  if (beta <= 0 || beta > 1) throw new RangeError('beta must be in (0, 1]');
  if (gamma <= 0 || gamma > 1) throw new RangeError('gamma must be in (0, 1]');

  // If optimize is true, run grid search
  if (optimize) {
    return optimizeParameters(series, periods, seasonalPeriods, seasonalityType);
  }

  return runHoltWinters(series, periods, seasonalPeriods, seasonalityType, alpha, beta, gamma);
}

/**
 * Run Holt-Winters with given parameters
 */
function runHoltWinters(
  series: number[],
  periods: number,
  seasonalPeriods: number,
  seasonalityType: 'additive' | 'multiplicative',
  alpha: number,
  beta: number,
  gamma: number
): HoltWintersResult {
  const n = series.length;
  const m = seasonalPeriods;

  // Initialize level, trend, and seasonal components
  // Use linear regression on first seasonal period for trend
  const firstSeason = series.slice(0, m);
  const x = firstSeason.map((_, i) => i);
  const regResult = linearRegression(x, firstSeason);
  const initialLevel = regResult.coefficients[0];
  const initialTrend = regResult.coefficients[1];

  // Initialize seasonal indices
  let seasonal: number[];
  if (seasonalityType === 'additive') {
    // Seasonal averages - deviation from trend
    seasonal = new Array(m);
    for (let i = 0; i < m; i++) {
      seasonal[i] = firstSeason[i] - (initialLevel + initialTrend * i);
    }
    // Normalize to sum to zero
    const sum = seasonal.reduce((a, b) => a + b, 0);
    const avg = sum / m;
    for (let i = 0; i < m; i++) {
      seasonal[i] -= avg;
    }
  } else {
    // Multiplicative: seasonal indices as ratios
    seasonal = new Array(m);
    for (let i = 0; i < m; i++) {
      const trendValue = initialLevel + initialTrend * i;
      seasonal[i] = trendValue !== 0 ? firstSeason[i] / trendValue : 1;
    }
    // Normalize to average 1
    const sum = seasonal.reduce((a, b) => a + b, 0);
    const avg = sum / m;
    for (let i = 0; i < m; i++) {
      seasonal[i] /= avg;
    }
  }

  // Initialize arrays for level, trend, seasonal
  const level = new Array(n);
  const trend = new Array(n);
  const fitted = new Array(n);

  // Set initial values
  level[0] = initialLevel;
  trend[0] = initialTrend;

  // Compute fitted values and update components
  for (let t = 0; t < n; t++) {
    const sIdx = t % m;
    const prevLevel = t === 0 ? initialLevel : level[t - 1];
    const prevTrend = t === 0 ? initialTrend : trend[t - 1];
    const prevSeasonal = seasonal[sIdx];

    if (seasonalityType === 'additive') {
      // Level equation: L_t = alpha * (y_t - S_{t-m}) + (1 - alpha) * (L_{t-1} + T_{t-1})
      level[t] = alpha * (series[t] - prevSeasonal) + (1 - alpha) * (prevLevel + prevTrend);
      // Trend equation: T_t = beta * (L_t - L_{t-1}) + (1 - beta) * T_{t-1}
      trend[t] = beta * (level[t] - prevLevel) + (1 - beta) * prevTrend;
      // Seasonal equation: S_t = gamma * (y_t - L_t) + (1 - gamma) * S_{t-m}
      seasonal[sIdx] = gamma * (series[t] - level[t]) + (1 - gamma) * prevSeasonal;
      // Fitted value: F_t = L_{t-1} + T_{t-1} + S_{t-m}
      fitted[t] = prevLevel + prevTrend + prevSeasonal;
    } else {
      // Multiplicative
      // Level equation: L_t = alpha * (y_t / S_{t-m}) + (1 - alpha) * (L_{t-1} + T_{t-1})
      level[t] = alpha * (series[t] / prevSeasonal) + (1 - alpha) * (prevLevel + prevTrend);
      // Trend equation: T_t = beta * (L_t - L_{t-1}) + (1 - beta) * T_{t-1}
      trend[t] = beta * (level[t] - prevLevel) + (1 - beta) * prevTrend;
      // Seasonal equation: S_t = gamma * (y_t / L_t) + (1 - gamma) * S_{t-m}
      seasonal[sIdx] = gamma * (series[t] / level[t]) + (1 - gamma) * prevSeasonal;
      // Fitted value: F_t = (L_{t-1} + T_{t-1}) * S_{t-m}
      fitted[t] = (prevLevel + prevTrend) * prevSeasonal;
    }
  }

  // Generate forecasts
  const forecast = new Array(periods);
  const finalLevel = level[n - 1];
  const finalTrend = trend[n - 1];

  for (let h = 1; h <= periods; h++) {
    const sIdx = (n + h - 1) % m;
    if (seasonalityType === 'additive') {
      forecast[h - 1] = finalLevel + h * finalTrend + seasonal[sIdx];
    } else {
      forecast[h - 1] = (finalLevel + h * finalTrend) * seasonal[sIdx];
    }
  }

  // Calculate MSE
  let sse = 0;
  for (let t = 0; t < n; t++) {
    const diff = series[t] - fitted[t];
    sse += diff * diff;
  }
  const mse = sse / n;

  return {
    forecast,
    fitted,
    level: finalLevel,
    trend: finalTrend,
    seasonal: [...seasonal],
    mse,
    params: { alpha, beta, gamma },
  };
}

/**
 * Grid search for optimal alpha, beta, gamma parameters
 */
function optimizeParameters(
  series: number[],
  periods: number,
  seasonalPeriods: number,
  seasonalityType: 'additive' | 'multiplicative'
): HoltWintersResult {
  // Grid search over reasonable parameter ranges
  const alphaValues = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9];
  const betaValues = [0.01, 0.05, 0.1, 0.2, 0.3, 0.4, 0.5];
  const gammaValues = [0.01, 0.05, 0.1, 0.2, 0.3, 0.4, 0.5];

  let bestMse = Infinity;
  let bestResult: HoltWintersResult | null = null;
  let bestParams = { alpha: 0.3, beta: 0.1, gamma: 0.1 };

  for (const alpha of alphaValues) {
    for (const beta of betaValues) {
      for (const gamma of gammaValues) {
        try {
          const result = runHoltWinters(series, periods, seasonalPeriods, seasonalityType, alpha, beta, gamma);
          if (result.mse < bestMse) {
            bestMse = result.mse;
            bestResult = result;
            bestParams = { alpha, beta, gamma };
          }
        } catch {
          // Skip invalid parameter combinations
        }
      }
    }
  }

  if (!bestResult) {
    // Fallback to default parameters
    return runHoltWinters(series, periods, seasonalPeriods, seasonalityType, 0.3, 0.1, 0.1);
  }

  return {
    ...bestResult,
    params: bestParams,
  };
}

/**
 * Calculate Mean Absolute Percentage Error (MAPE)
 */
export function calculateMAPE(actual: number[], predicted: number[]): number {
  if (actual.length !== predicted.length) {
    throw new RangeError('actual and predicted must have the same length');
  }
  let sum = 0;
  let count = 0;
  for (let i = 0; i < actual.length; i++) {
    if (actual[i] !== 0) {
      sum += Math.abs((actual[i] - predicted[i]) / actual[i]);
      count++;
    }
  }
  return count > 0 ? (sum / count) * 100 : Infinity;
}

/**
 * Holt-Winters additive seasonality with fixed smoothing parameters.
 *
 * This is the simple pure-logic entry point used by the US01012 tests: it
 * returns the fitted history, the forecast horizon and the smoothing
 * parameters that were used.
 */
export function forecast(
  series: number[],
  periods: number,
  options: { seasonLength?: number; alpha?: number; beta?: number; gamma?: number } = {},
): ForecastResult {
  const { seasonLength = 4, alpha = 0.5, beta = 0.3, gamma = 0.3 } = options;
  if (!Array.isArray(series) || series.length === 0) {
    throw new Error('forecast: series must be a non-empty array');
  }
  if (series.length < 2 * seasonLength) {
    throw new Error(`forecast: need at least ${2 * seasonLength} points for seasonLength ${seasonLength}`);
  }
  if (!Number.isInteger(periods) || periods < 1) throw new Error('forecast: periods must be >= 1');
  const m = seasonLength;
  // Initial level/trend from first two seasons; initial seasonal indices from season averages.
  const seasonAvg = (s: number) => {
    let sum = 0;
    for (let i = s * m; i < (s + 1) * m; i++) sum += series[i];
    return sum / m;
  };
  const a0 = seasonAvg(0);
  const a1 = seasonAvg(1);
  const level = a1;
  const trend = (a1 - a0) / m;
  const seasonal: number[] = [];
  for (let i = 0; i < m; i++) seasonal.push(series[i] - a0);
  const fitted: number[] = [];
  let levelPrev = level;
  let trendPrev = trend;
  for (let t = 0; t < series.length; t++) {
    const s = seasonal[t % m];
    const fittedT = levelPrev + trendPrev + s;
    fitted.push(fittedT);
    const value = series[t];
    const levelNew = alpha * (value - s) + (1 - alpha) * (levelPrev + trendPrev);
    const trendNew = beta * (levelNew - levelPrev) + (1 - beta) * trendPrev;
    seasonal[t % m] = gamma * (value - levelNew) + (1 - gamma) * s;
    levelPrev = levelNew;
    trendPrev = trendNew;
  }
  const forecastValues: number[] = [];
  for (let h = 1; h <= periods; h++) {
    forecastValues.push(levelPrev + h * trendPrev + seasonal[(series.length + h - 1) % m]);
  }
  return { fitted, forecast: forecastValues, alpha, beta, gamma };
}
