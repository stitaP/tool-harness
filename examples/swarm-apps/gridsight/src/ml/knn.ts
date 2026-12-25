import type { Matrix, Vector } from './matrix.ts';
import { featureStatistics, standardizeFeatures } from './logistic.ts';

/** Distance metrics supported by {@link KNN}. */
export type KNNMetric = 'euclidean' | 'manhattan';

/** How neighbour votes are combined. */
export type KNNWeights = 'uniform' | 'distance';

/** How ties between equally supported classes are resolved. */
export type KNNTieBreak = 'random' | 'nearest';

/** Whether the model predicts class labels or continuous values. */
export type KNNTask = 'classification' | 'regression' | 'auto';

/** Options accepted by {@link KNN}. */
export interface KNNOptions {
  /** Number of neighbours to use (default 3). */
  k?: number;
  /** Distance metric (default 'euclidean'). */
  metric?: KNNMetric;
  /** Vote weighting (default 'uniform'). */
  weights?: KNNWeights;
  /** Tie-breaking strategy (default 'random'). */
  tieBreak?: KNNTieBreak;
  /** Task; 'auto' classifies when the labels look like class ids. */
  task?: KNNTask;
  /** Standardize features to zero mean and unit variance (default true). */
  standardize?: boolean;
}

/** Result of a fitted k-nearest-neighbours model. */
export interface KNNResult {
  /** Predict labels/values for a feature matrix. */
  predict: (X: Matrix) => Vector;
  /** Training-set predictions. */
  predictions: Vector;
  /** Classification accuracy or regression R² of the training predictions. */
  score: number;
  /** Resolved task. */
  task: 'classification' | 'regression';
  /** Per-feature means used for standardization. */
  mean: Vector;
  /** Per-feature standard deviations used for standardization. */
  std: Vector;
}

const DEFAULTS = {
  k: 3,
  metric: 'euclidean' as KNNMetric,
  weights: 'uniform' as KNNWeights,
  tieBreak: 'random' as KNNTieBreak,
  task: 'auto' as KNNTask,
  standardize: true,
};

function validateData(X: Matrix, y: Vector): void {
  if (!Array.isArray(X) || X.length === 0 || !Array.isArray(X[0]) || X[0].length === 0) {
    throw new TypeError('X must be a non-empty matrix');
  }
  const features = X[0].length;
  for (const row of X) {
    if (!Array.isArray(row) || row.length !== features || row.some((value) => !Number.isFinite(value))) {
      throw new TypeError('X must be a rectangular matrix of finite numbers');
    }
  }
  if (!Array.isArray(y) || y.length !== X.length) {
    throw new RangeError('y must contain one value per row of X');
  }
  for (const value of y) {
    if (!Number.isFinite(value)) {
      throw new RangeError('y must contain only finite numbers');
    }
  }
}

/** Distance between two feature vectors. */
export function knnDistance(a: Vector, b: Vector, metric: KNNMetric = 'euclidean'): number {
  let total = 0;
  for (let j = 0; j < a.length; j++) {
    const diff = a[j] - b[j];
    if (metric === 'manhattan') total += Math.abs(diff);
    else total += diff * diff;
  }
  return metric === 'manhattan' ? total : Math.sqrt(total);
}

/** Decide whether the labels describe classes or continuous targets. */
export function detectKNNTask(y: Vector): 'classification' | 'regression' {
  const unique = new Set(y);
  const allIntegers = y.every((value) => Number.isInteger(value));
  return allIntegers && unique.size <= 20 ? 'classification' : 'regression';
}

/** Coefficient of determination (R²) of predictions against targets. */
export function rSquared(yTrue: Vector, yPred: Vector): number {
  const mean = yTrue.reduce((sum, value) => sum + value, 0) / yTrue.length;
  let ssRes = 0;
  let ssTot = 0;
  for (let i = 0; i < yTrue.length; i++) {
    ssRes += (yTrue[i] - yPred[i]) ** 2;
    ssTot += (yTrue[i] - mean) ** 2;
  }
  if (ssTot === 0) return ssRes === 0 ? 1 : 0;
  return 1 - ssRes / ssTot;
}

interface Neighbour {
  index: number;
  distance: number;
  label: number;
}

/**
 * Fit a k-nearest-neighbours model.
 *
 * Features are standardized by default. Classification uses a majority vote
 * (optionally weighted by inverse distance); regression uses the (optionally
 * weighted) mean of the neighbour targets.
 */
export function knn(X: Matrix, y: Vector, options: KNNOptions = {}): KNNResult {
  validateData(X, y);

  const k = options.k ?? DEFAULTS.k;
  const metric = options.metric ?? DEFAULTS.metric;
  const weights = options.weights ?? DEFAULTS.weights;
  const tieBreak = options.tieBreak ?? DEFAULTS.tieBreak;
  const standardize = options.standardize ?? DEFAULTS.standardize;

  if (!Number.isInteger(k) || k < 1) {
    throw new RangeError('k must be a positive integer');
  }
  if (metric !== 'euclidean' && metric !== 'manhattan') {
    throw new RangeError("metric must be 'euclidean' or 'manhattan'");
  }
  if (weights !== 'uniform' && weights !== 'distance') {
    throw new RangeError("weights must be 'uniform' or 'distance'");
  }
  if (tieBreak !== 'random' && tieBreak !== 'nearest') {
    throw new RangeError("tieBreak must be 'random' or 'nearest'");
  }

  const requestedTask = options.task ?? DEFAULTS.task;
  if (requestedTask !== 'auto' && requestedTask !== 'classification' && requestedTask !== 'regression') {
    throw new RangeError("task must be 'auto', 'classification' or 'regression'");
  }
  const task = requestedTask === 'auto' ? detectKNNTask(y) : requestedTask;

  const features = X[0].length;
  const { mean, std } = standardize
    ? featureStatistics(X)
    : { mean: new Array(features).fill(0), std: new Array(features).fill(1) };
  const scaled = standardize ? standardizeFeatures(X, mean, std) : X.map((row) => [...row]);

  const neighboursFor = (sample: Vector): Neighbour[] => {
    const distances = scaled.map((row, index) => ({
      index,
      distance: knnDistance(sample, row, metric),
      label: y[index],
    }));
    distances.sort((a, b) => a.distance - b.distance || a.index - b.index);
    return distances.slice(0, Math.min(k, distances.length));
  };

  const predictOne = (sample: Vector): number => {
    const neighbours = neighboursFor(sample);
    if (neighbours.length === 0) throw new RangeError('No neighbours available for prediction');

    // An exact match decides the prediction on its own.
    const exact = neighbours.filter((neighbour) => neighbour.distance === 0);
    const used = exact.length > 0 ? exact : neighbours;

    if (task === 'regression') {
      if (weights === 'uniform') {
        return used.reduce((sum, neighbour) => sum + neighbour.label, 0) / used.length;
      }
      let weighted = 0;
      let total = 0;
      for (const neighbour of used) {
        const weight = neighbour.distance === 0 ? 1 : 1 / neighbour.distance;
        weighted += weight * neighbour.label;
        total += weight;
      }
      return total === 0 ? used[0].label : weighted / total;
    }

    // Classification: tally the votes per class.
    const votes = new Map<number, number>();
    const nearestDistance = new Map<number, number>();
    for (const neighbour of used) {
      const weight = weights === 'uniform' ? 1 : neighbour.distance === 0 ? 1 : 1 / neighbour.distance;
      votes.set(neighbour.label, (votes.get(neighbour.label) ?? 0) + weight);
      const current = nearestDistance.get(neighbour.label);
      if (current === undefined || neighbour.distance < current) {
        nearestDistance.set(neighbour.label, neighbour.distance);
      }
    }

    let best = Number.NEGATIVE_INFINITY;
    const tied: number[] = [];
    for (const [label, vote] of votes) {
      if (vote > best + 1e-12) {
        best = vote;
        tied.length = 0;
        tied.push(label);
      } else if (Math.abs(vote - best) <= 1e-12) {
        tied.push(label);
      }
    }
    if (tied.length === 1) return tied[0];

    if (tieBreak === 'nearest') {
      // Prefer the class whose closest neighbour is nearest to the sample.
      let chosen = tied[0];
      let chosenDistance = nearestDistance.get(chosen) ?? Number.POSITIVE_INFINITY;
      for (const label of tied.slice(1)) {
        const distance = nearestDistance.get(label) ?? Number.POSITIVE_INFINITY;
        if (distance < chosenDistance) {
          chosen = label;
          chosenDistance = distance;
        }
      }
      return chosen;
    }
    return tied[Math.floor(Math.random() * tied.length)];
  };

  const predict = (Xpred: Matrix): Vector => {
    if (!Array.isArray(Xpred) || Xpred.length === 0 || !Array.isArray(Xpred[0])) {
      throw new TypeError('X must be a non-empty matrix');
    }
    if (Xpred[0].length !== features) {
      throw new TypeError('X must have one column per fitted feature');
    }
    const prepared = standardize ? standardizeFeatures(Xpred, mean, std) : Xpred.map((row) => [...row]);
    return prepared.map((row) => predictOne(row));
  };

  const predictions = predict(X);
  let score: number;
  if (task === 'classification') {
    let correct = 0;
    for (let i = 0; i < y.length; i++) if (predictions[i] === y[i]) correct++;
    score = correct / y.length;
  } else {
    score = rSquared(y, predictions);
  }

  return { predict, predictions, score, task, mean, std };
}

/**
 * K-nearest-neighbours classifier / regressor.
 *
 * Usage:
 *   const model = new KNN();
 *   model.fit(X, y, { k: 3 });
 *   const predictions = model.predict(XTest);
 */
export class KNN {
  private result: KNNResult | null = null;

  /** Options used by the last {@link KNN.fit} call. */
  options: KNNOptions = {};

  /** Fit the model to training data. */
  fit(X: Matrix, y: Vector, options: KNNOptions = {}): this {
    this.options = { ...options };
    this.result = knn(X, y, options);
    // Bind so that `const { predict } = model.fit(X, y)` also works.
    this.predict = this.predict.bind(this);
    return this;
  }

  /** Predict class labels or values for samples in X. */
  predict(X: Matrix): Vector {
    if (!this.result) {
      throw new Error('Model not fitted. Call fit() first.');
    }
    return this.result.predict(X);
  }

  /** Training-set predictions of the fitted model. */
  get predictions(): Vector {
    if (!this.result) {
      throw new Error('Model not fitted. Call fit() first.');
    }
    return this.result.predictions;
  }

  /** Classification accuracy or regression R² of the training predictions. */
  get score(): number {
    if (!this.result) {
      throw new Error('Model not fitted. Call fit() first.');
    }
    return this.result.score;
  }

  /** Resolved task of the fitted model. */
  get task(): 'classification' | 'regression' {
    if (!this.result) {
      throw new Error('Model not fitted. Call fit() first.');
    }
    return this.result.task;
  }
}

export default KNN;
