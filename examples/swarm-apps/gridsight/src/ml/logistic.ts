// Pure-logic logistic regression (gradient descent). No browser APIs.
//
// Merge note (US01012): this module keeps BOTH sides of the merge.
//   * main: standardized features, L2 regularization, adaptive learning rate,
//     accuracy / log-loss / confusion-matrix reporting.
//   * US01012: the `weights` / `converged` / `predict` surface used by the
//     pure-logic tests.
//
// Spec: "logistic regression (gradient descent)" in src/ml/ (design/gridsight-design.md §6).

import type { Matrix, Vector } from './matrix.ts';

/** Options accepted by {@link logisticRegression}. */
export interface LogisticRegressionOptions {
  /** Initial gradient-descent step size. */
  learningRate?: number;
  /** Maximum number of gradient-descent iterations. */
  maxIterations?: number;
  /** Stop when the gradient norm falls below this value. */
  tolerance?: number;
  /** L2 regularization strength (weight decay). */
  lambda?: number;
  /** Standardize features to zero mean and unit variance before fitting. */
  standardize?: boolean;
}

/** Result of a logistic-regression fit. */
export interface LogisticRegressionResult {
  /** Intercept followed by one coefficient per feature. */
  coefficients: Vector;
  /** Alias of {@link coefficients} (pure-logic API). */
  weights: Vector;
  /** Predicted probability of class 1 for every sample. */
  probabilities: Vector;
  /** Hard class predictions (0 or 1) for every sample. */
  predictions: Vector;
  /** Fraction of correctly classified samples. */
  accuracy: number;
  /** Mean binary cross-entropy loss. */
  logLoss: number;
  /** Confusion matrix [[trueNegatives, falsePositives], [falseNegatives, truePositives]]. */
  confusionMatrix: number[][];
  /** Number of gradient-descent iterations performed. */
  iterations: number;
  /** True when the gradient norm fell below the tolerance. */
  converged: boolean;
  /** Per-feature means used for standardization (zeros when disabled). */
  mean: Vector;
  /** Per-feature standard deviations used for standardization (ones when disabled). */
  std: Vector;
  /** P(y=1 | inputs) for one row of features. */
  predict: (inputs: number[]) => number;
}

/** Alias kept for the US01012 pure-logic API. */
export type LogisticResult = LogisticRegressionResult;

const DEFAULTS = {
  learningRate: 0.01,
  maxIterations: 1000,
  tolerance: 1e-4,
  lambda: 0.01,
  standardize: true,
};

/** Numerically stable logistic sigmoid. */
export function sigmoid(z: number): number {
  if (z >= 0) return 1 / (1 + Math.exp(-z));
  const exp = Math.exp(z);
  return exp / (1 + exp);
}

function validateData(X: Matrix, y: Vector): void {
  if (!Array.isArray(X) || X.length === 0 || !Array.isArray(X[0]) || X[0].length === 0) {
    throw new TypeError('X must be a non-empty matrix: X and ys must have the same non-zero length');
  }
  const features = X[0].length;
  for (const row of X) {
    if (!Array.isArray(row) || row.length !== features) {
      throw new TypeError('X must be a rectangular matrix of finite numbers: rows of X must have equal length');
    }
    if (row.some((value) => !Number.isFinite(value))) {
      throw new TypeError('X must be a rectangular matrix of finite numbers');
    }
  }
  if (!Array.isArray(y) || y.length !== X.length) {
    throw new RangeError('y must contain one value per row of X: X and ys must have the same non-zero length');
  }
  for (const value of y) {
    if (!Number.isFinite(value) || (value !== 0 && value !== 1)) {
      throw new RangeError('y must contain only binary labels 0 or 1: labels must be 0 or 1');
    }
  }
}

/** Per-feature mean and population standard deviation (zero variance becomes 1). */
export function featureStatistics(X: Matrix): { mean: Vector; std: Vector } {
  const n = X.length;
  const features = X[0].length;
  const mean: Vector = new Array(features).fill(0);
  const std: Vector = new Array(features).fill(0);
  for (let j = 0; j < features; j++) {
    let sum = 0;
    for (const row of X) sum += row[j];
    mean[j] = sum / n;
    let variance = 0;
    for (const row of X) variance += (row[j] - mean[j]) ** 2;
    const deviation = Math.sqrt(variance / n);
    std[j] = deviation > 0 ? deviation : 1;
  }
  return { mean, std };
}

/** Apply stored standardization statistics to a feature matrix. */
export function standardizeFeatures(X: Matrix, mean: Vector, std: Vector): Matrix {
  return X.map((row) => row.map((value, j) => (value - mean[j]) / std[j]));
}

/** Predict class probabilities with a fitted model. */
export function predictProbabilities(
  result: LogisticRegressionResult,
  X: Matrix,
): Vector {
  const features = result.coefficients.length - 1;
  if (!Array.isArray(X) || X.length === 0 || !Array.isArray(X[0]) || X[0].length !== features) {
    throw new TypeError('X must have one column per fitted feature');
  }
  const standardized = result.std.some((value) => value !== 1) || result.mean.some((value) => value !== 0)
    ? standardizeFeatures(X, result.mean, result.std)
    : X;
  return standardized.map((row) => {
    let z = result.coefficients[0];
    for (let j = 0; j < features; j++) z += result.coefficients[j + 1] * row[j];
    return sigmoid(z);
  });
}

function gradient(
  design: Matrix,
  y: Vector,
  weights: Vector,
  lambda: number,
): { data: Vector; penalized: Vector } {
  const n = design.length;
  const p = design[0].length;
  const data: Vector = new Array(p).fill(0);
  for (let i = 0; i < n; i++) {
    let z = 0;
    for (let j = 0; j < p; j++) z += weights[j] * design[i][j];
    const error = sigmoid(z) - y[i];
    for (let j = 0; j < p; j++) data[j] += error * design[i][j];
  }
  for (let j = 0; j < p; j++) data[j] /= n;
  // L2 penalty on the feature weights; the intercept is not shrunk.
  const penalized = data.map((value, j) => (j === 0 ? value : value + lambda * weights[j]));
  return { data, penalized };
}

function norm(vector: Vector): number {
  let sum = 0;
  for (const value of vector) sum += value * value;
  return Math.sqrt(sum);
}

/**
 * Fit a binary logistic-regression model with gradient descent.
 *
 * Features are standardized by default, the objective includes an L2 penalty,
 * and the step size is reduced automatically when a step increases the gradient
 * norm. Training stops when the gradient norm drops below `tolerance` or after
 * `maxIterations` iterations.
 */
export function logisticRegression(
  X: Matrix,
  y: Vector,
  options: LogisticRegressionOptions = {},
): LogisticRegressionResult {
  validateData(X, y);
  const learningRate = options.learningRate ?? DEFAULTS.learningRate;
  const maxIterations = options.maxIterations ?? DEFAULTS.maxIterations;
  const tolerance = options.tolerance ?? DEFAULTS.tolerance;
  const lambda = options.lambda ?? DEFAULTS.lambda;
  const standardize = options.standardize ?? DEFAULTS.standardize;
  if (!Number.isFinite(learningRate) || learningRate <= 0) {
    throw new RangeError('learningRate must be a positive finite number');
  }
  if (!Number.isFinite(maxIterations) || maxIterations < 1) {
    throw new RangeError('maxIterations must be a positive finite number');
  }
  if (!Number.isFinite(tolerance) || tolerance < 0) {
    throw new RangeError('tolerance must be a non-negative finite number');
  }
  if (!Number.isFinite(lambda) || lambda < 0) {
    throw new RangeError('lambda must be a non-negative finite number');
  }

  const features = X[0].length;
  const { mean, std } = standardize
    ? featureStatistics(X)
    : { mean: new Array(features).fill(0), std: new Array(features).fill(1) };
  const scaled = standardize ? standardizeFeatures(X, mean, std) : X.map((row) => [...row]);
  const design: Matrix = scaled.map((row) => [1, ...row]);

  const weights: Vector = new Array(features + 1).fill(0);
  let rate = learningRate;
  let iterations = 0;
  let current = gradient(design, y, weights, lambda);
  // Convergence is measured on the gradient of the regularized objective, which
  // is the quantity the descent step actually minimises.
  let currentNorm = norm(current.penalized);
  while (iterations < maxIterations && currentNorm >= tolerance) {
    const candidate = weights.map((value, j) => value - rate * current.penalized[j]);
    const candidateGradient = gradient(design, y, candidate, lambda);
    const candidateNorm = norm(candidateGradient.penalized);
    if (candidateNorm > currentNorm) {
      // Adaptive learning rate: back off and retry the same step.
      rate /= 2;
      if (rate < 1e-12) break;
      continue;
    }
    for (let j = 0; j < weights.length; j++) weights[j] = candidate[j];
    current = candidateGradient;
    currentNorm = candidateNorm;
    iterations++;
  }
  const converged = currentNorm < tolerance;

  const probabilities = design.map((row) => {
    let z = 0;
    for (let j = 0; j < weights.length; j++) z += weights[j] * row[j];
    return sigmoid(z);
  });
  const predictions = probabilities.map((value) => (value >= 0.5 ? 1 : 0));
  let correct = 0;
  const confusionMatrix = [[0, 0], [0, 0]];
  let loss = 0;
  for (let i = 0; i < y.length; i++) {
    if (predictions[i] === y[i]) correct++;
    if (y[i] === 1) {
      if (predictions[i] === 1) confusionMatrix[1][1]++;
      else confusionMatrix[1][0]++;
    } else {
      if (predictions[i] === 1) confusionMatrix[0][1]++;
      else confusionMatrix[0][0]++;
    }
    const p = Math.min(Math.max(probabilities[i], 1e-15), 1 - 1e-15);
    loss += -(y[i] * Math.log(p) + (1 - y[i]) * Math.log(1 - p));
  }
  const accuracy = correct / y.length;
  const logLoss = loss / y.length;

  const predict = (inputs: number[]) => {
    if (!Array.isArray(inputs) || inputs.length !== features) {
      throw new TypeError('predict: expected one value per fitted feature');
    }
    let z = weights[0];
    for (let j = 0; j < features; j++) {
      const value = standardize ? (inputs[j] - mean[j]) / std[j] : inputs[j];
      z += weights[j + 1] * value;
    }
    return sigmoid(z);
  };

  return {
    coefficients: weights,
    weights,
    probabilities,
    predictions,
    accuracy,
    logLoss,
    confusionMatrix,
    iterations,
    converged,
    mean,
    std,
    predict,
  };
}
