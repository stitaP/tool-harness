import type { Matrix, Vector } from './matrix.ts';

/** Options accepted by {@link GaussianNB}. */
export interface NaiveBayesOptions {
  /** Prior probabilities of the classes. If not provided, computed from training data. */
  priors?: Vector;
  /** Variance smoothing factor to avoid division by zero. */
  varSmoothing?: number;
}

/** Result of a Gaussian Naive Bayes fit. */
export interface GaussianNBResult {
  /** Predict class labels for samples in X. */
  predict: (X: Matrix) => Vector;
  /** Predict class probabilities for samples in X. */
  predict_proba: (X: Matrix) => number[][];
  /** Class prior probabilities (P(class)). */
  class_priors_: Vector;
  /** Class means (theta) for each feature: shape (n_classes, n_features). */
  theta_: number[][];
  /** Class variances for each feature: shape (n_classes, n_features). */
  var_: number[][];
}

const DEFAULTS = {
  varSmoothing: 1e-9,
};

/** Count unique class labels and their frequencies. */
function getClassCounts(y: Vector): Map<number, number> {
  const counts = new Map<number, number>();
  for (const label of y) {
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return counts;
}

/** Compute mean of an array of numbers. */
function mean(values: number[]): number {
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

/** Compute variance of an array of numbers. */
function variance(values: number[], meanVal: number): number {
  return values.reduce((sum, v) => sum + (v - meanVal) ** 2, 0) / values.length;
}

/** Gaussian probability density function. */
function gaussianPdf(x: number, mean: number, variance: number): number {
  const coeff = 1 / Math.sqrt(2 * Math.PI * variance);
  const exponent = -0.5 * ((x - mean) ** 2) / variance;
  return coeff * Math.exp(exponent);
}

/**
 * Fit a Gaussian Naive Bayes classifier.
 *
 * Gaussian Naive Bayes assumes that features follow a Gaussian (normal) distribution
 * and uses the maximum likelihood estimate for mean and variance.
 *
 * @param X - Training feature matrix (n_samples x n_features)
 * @param y - Target class labels (n_samples)
 * @param options - Optional configuration (priors, varSmoothing)
 * @returns Object with predict, predict_proba methods and learned parameters
 */
export function gaussianNB(
  X: Matrix,
  y: Vector,
  options: NaiveBayesOptions = {},
): GaussianNBResult {
  // Validate inputs
  if (!Array.isArray(X) || X.length === 0 || !Array.isArray(X[0]) || X[0].length === 0) {
    throw new TypeError('X must be a non-empty matrix');
  }
  if (!Array.isArray(y) || y.length !== X.length) {
    throw new RangeError('y must contain one value per row of X');
  }

  // Check that X is a rectangular matrix with finite numbers
  const nFeatures = X[0].length;
  for (const row of X) {
    if (!Array.isArray(row) || row.length !== nFeatures || row.some((v) => !Number.isFinite(v))) {
      throw new TypeError('X must be a rectangular matrix of finite numbers');
    }
  }

  // Check that y contains finite numbers
  if (y.some((v) => !Number.isFinite(v))) {
    throw new TypeError('y must contain finite numbers');
  }

  const nSamples = X.length;
  const varSmoothing = options.varSmoothing ?? DEFAULTS.varSmoothing;

  // Get unique classes
  const uniqueClasses = Array.from(new Set(y)).sort((a, b) => a - b);
  const nClasses = uniqueClasses.length;

  // Compute class counts
  const classCounts = getClassCounts(y);

  // Compute class priors
  let classPriors: Vector;
  if (options.priors !== undefined) {
    // Use provided priors
    if (options.priors.length !== nClasses) {
      throw new RangeError('priors must have one value per class');
    }
    classPriors = [...options.priors];
  } else {
    // Compute empirical priors from training data
    classPriors = uniqueClasses.map((c) => classCounts.get(c)! / nSamples);
  }

  // Compute class means (theta) and variances
  const theta: number[][] = [];
  const var_: number[][] = [];

  for (const cls of uniqueClasses) {
    // Get samples for this class
    const classSamples: number[][] = [];
    for (let i = 0; i < nSamples; i++) {
      if (y[i] === cls) {
        classSamples.push(X[i]);
      }
    }

    // Compute mean for each feature
    const classMean: number[] = [];
    const classVar: number[] = [];

    for (let j = 0; j < nFeatures; j++) {
      const featureValues = classSamples.map((row) => row[j]);
      const featMean = mean(featureValues);
      const featVar = variance(featureValues, featMean) + varSmoothing;
      classMean.push(featMean);
      classVar.push(featVar);
    }

    theta.push(classMean);
    var_.push(classVar);
  }

  // Create predict function
  function predict(Xpred: Matrix): Vector {
    const proba = predict_proba(Xpred);
    return proba.map((probaRow) => {
      let bestIdx = 0;
      let bestProb = probaRow[0];
      for (let i = 1; i < probaRow.length; i++) {
        if (probaRow[i] > bestProb) {
          bestProb = probaRow[i];
          bestIdx = i;
        }
      }
      return uniqueClasses[bestIdx];
    });
  }

  // Create predict_proba function
  function predict_proba(Xpred: Matrix): number[][] {
    const nPred = Xpred.length;
    const result: number[][] = [];

    for (let i = 0; i < nPred; i++) {
      const sample = Xpred[i];
      const logProbs: number[] = [];

      for (let c = 0; c < nClasses; c++) {
        // Start with log prior
        let logProb = Math.log(classPriors[c]);

        // Add log likelihood for each feature
        for (let j = 0; j < nFeatures; j++) {
          const likelihood = gaussianPdf(sample[j], theta[c][j], var_[c][j]);
          logProb += Math.log(likelihood);
        }

        logProbs.push(logProb);
      }

      // Normalize using softmax
      const maxLogProb = Math.max(...logProbs);
      const expProbs = logProbs.map((lp) => Math.exp(lp - maxLogProb));
      const sumExp = expProbs.reduce((a, b) => a + b, 0);
      const normalizedProbs = expProbs.map((p) => p / sumExp);

      result.push(normalizedProbs);
    }

    return result;
  }

  return {
    predict,
    predict_proba,
    class_priors_: classPriors,
    theta_: theta,
    var_: var_,
  };
}

/**
 * Gaussian Naive Bayes classifier.
 *
 * Usage:
 *   const model = new GaussianNB();
 *   model.fit(X, y);
 *   const predictions = model.predict(XTest);
 *   const probabilities = model.predict_proba(XTest);
 */
export class GaussianNB {
  private result: GaussianNBResult | null = null;

  /** Fit the model to training data. */
  fit(X: Matrix, y: Vector, options?: NaiveBayesOptions): this {
    this.result = gaussianNB(X, y, options);
    return this;
  }

  /** Predict class labels for samples in X. */
  predict(X: Matrix): Vector {
    if (!this.result) {
      throw new Error('Model not fitted. Call fit() first.');
    }
    return this.result.predict(X);
  }

  /** Predict class probabilities for samples in X. */
  predict_proba(X: Matrix): number[][] {
    if (!this.result) {
      throw new Error('Model not fitted. Call fit() first.');
    }
    return this.result.predict_proba(X);
  }

  /** Get class prior probabilities. */
  get class_priors_(): Vector {
    if (!this.result) {
      throw new Error('Model not fitted. Call fit() first.');
    }
    return this.result.class_priors_;
  }

  /** Get class means (theta). */
  get theta_(): number[][] {
    if (!this.result) {
      throw new Error('Model not fitted. Call fit() first.');
    }
    return this.result.theta_;
  }

  /** Get class variances. */
  get var_(): number[][] {
    if (!this.result) {
      throw new Error('Model not fitted. Call fit() first.');
    }
    return this.result.var_;
  }
}