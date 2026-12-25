import type { Matrix, Vector } from './matrix.ts';
import { DecisionTree, type DecisionTreeOptions, type DecisionTreeResult } from './tree.ts';

/** Options accepted by {@link RandomForest.fit}. */
export interface RandomForestOptions {
  /** Number of trees in the forest. */
  n_estimators?: number;
  /** Number of features to consider at each split: 'sqrt', 'log2', number, or fraction. */
  max_features?: number | 'sqrt' | 'log2';
  /** Whether to use bootstrap sampling (with replacement). */
  bootstrap?: boolean;
  /** Whether to compute out-of-bag score. */
  oob_score?: boolean;
  /** Random seed for reproducibility. */
  random_state?: number;
  /** Options passed to each DecisionTree. */
  treeOptions?: DecisionTreeOptions;
}

/** Result returned by {@link RandomForest.fit}. */
export interface RandomForestResult {
  /** Predict one value per row of a feature matrix. */
  predict: (X: Matrix) => Vector;
  /** Normalized feature importances (sum to 1, or all zeros). */
  featureImportances: Vector;
  /** Out-of-bag score (classification accuracy or regression R²) if oob_score=true. */
  oobScore?: number;
  /** Training score: accuracy (classification) or R² (regression). */
  score: number;
  /** Individual tree results for inspection. */
  trees: DecisionTreeResult[];
}

/**
 * Random Forest ensemble of decision trees.
 *
 * Classification uses majority voting; regression uses mean prediction.
 * Bootstrap sampling (with replacement) is used for each tree.
 * Feature subsetting at each split uses max_features parameter.
 */
export class RandomForest {
  private trees: DecisionTreeResult[] = [];
  private featureImportances: Vector = [];
  private oobScore: number | undefined;
  private nFeatures = 0;
  private task: 'classification' | 'regression' = 'classification';
  private nEstimators = 100;
  private maxFeatures: number | 'sqrt' | 'log2' = 'sqrt';
  private bootstrap = true;
  private oobScoreEnabled = false;
  private randomState: number | undefined;

  /**
   * Fit the random forest and return prediction/importance accessors.
   */
  fit(X: Matrix, y: Vector, options: RandomForestOptions = {}): RandomForestResult {
    this.validateData(X, y);

    // Parse options
    this.nEstimators = options.n_estimators ?? 100;
    this.maxFeatures = options.max_features ?? 'sqrt';
    this.bootstrap = options.bootstrap ?? true;
    this.oobScoreEnabled = options.oob_score ?? false;
    this.randomState = options.random_state;

    if (!Number.isInteger(this.nEstimators) || this.nEstimators < 1) {
      throw new RangeError('n_estimators must be a positive integer');
    }

    this.nFeatures = X[0].length;
    this.task = options.treeOptions?.task ?? 'classification';

    // Initialize random number generator
    const rng = this.createRNG();

    // OOB tracking
    const oobPredictions: Map<number, number[]> = new Map();
    const oobCounts: number[] = new Array(X.length).fill(0);

    // Feature importances accumulator
    const importances = new Array(this.nFeatures).fill(0);

    // Train each tree
    for (let t = 0; t < this.nEstimators; t++) {
      // Bootstrap sample
      const indices = this.bootstrapSample(X.length, rng);
      const oobIndices = this.getOOBIndices(X.length, indices);

      // Create bootstrap sample
      const XBoot = indices.map((i) => X[i]);
      const yBoot = indices.map((i) => y[i]);

      // Train tree with feature subsetting
      const tree = new DecisionTree();
      const treeOptions: DecisionTreeOptions & { rng?: () => number } = {
        ...options.treeOptions,
        max_features: this.getMaxFeaturesForTree(rng),
        rng,
      };
      const result = tree.fit(XBoot, yBoot, treeOptions);
      this.trees.push(result);

      // Accumulate feature importances
      for (let j = 0; j < this.nFeatures; j++) {
        importances[j] += result.featureImportances[j];
      }

      // OOB predictions
      if (this.oobScoreEnabled && oobIndices.length > 0) {
        const oobX = oobIndices.map((i) => X[i]);
        const oobPreds = result.predict(oobX);
        for (let k = 0; k < oobIndices.length; k++) {
          const idx = oobIndices[k];
          if (!oobPredictions.has(idx)) {
            oobPredictions.set(idx, []);
          }
          oobPredictions.get(idx)!.push(oobPreds[k]);
          oobCounts[idx]++;
        }
      }
    }

    // Normalize feature importances
    const totalImportance = importances.reduce((sum, value) => sum + value, 0);
    this.featureImportances = totalImportance > 0
      ? importances.map((value) => value / totalImportance)
      : importances.map(() => 0);

    // Compute training score
    const trainPredictions = this.ensemblePredict(X);
    let score: number;
    if (this.task === 'classification') {
      score = trainPredictions.filter((value, i) => value === y[i]).length / y.length;
    } else {
      const meanY = y.reduce((sum, value) => sum + value, 0) / y.length;
      const ssTot = y.reduce((sum, value) => sum + (value - meanY) ** 2, 0);
      const ssRes = y.reduce((sum, value, i) => sum + (value - trainPredictions[i]) ** 2, 0);
      score = ssTot > 0 ? 1 - ssRes / ssTot : 1;
    }

    // Compute OOB score
    if (this.oobScoreEnabled) {
      this.oobScore = this.computeOOBScore(y, oobPredictions, oobCounts);
    }

    const predict = (rows: Matrix): Vector => {
      if (this.trees.length === 0) throw new Error('RandomForest must be fitted before predict');
      if (!Array.isArray(rows) || rows.length === 0 || !Array.isArray(rows[0]) || rows[0].length !== this.nFeatures) {
        throw new TypeError('X must have one column per fitted feature');
      }
      return this.ensemblePredict(rows);
    };

    return {
      predict,
      featureImportances: this.featureImportances,
      oobScore: this.oobScore,
      score,
      trees: this.trees,
    };
  }

  /** Predict using the fitted forest (requires a prior fit). */
  predict(X: Matrix): Vector {
    if (this.trees.length === 0) throw new Error('RandomForest must be fitted before predict');
    if (!Array.isArray(X) || X.length === 0 || !Array.isArray(X[0]) || X[0].length !== this.nFeatures) {
      throw new TypeError('X must have one column per fitted feature');
    }
    return this.ensemblePredict(X);
  }

  private validateData(X: Matrix, y: Vector): void {
    if (!Array.isArray(X) || X.length === 0 || !Array.isArray(X[0]) || X[0].length === 0) {
      throw new TypeError('X must be a non-empty matrix');
    }
    const features = X[0].length;
    for (const row of X) {
      if (!Array.isArray(row) || row.length !== features || row.some((value) => typeof value !== 'number' || !Number.isFinite(value))) {
        throw new TypeError('X must be a rectangular matrix of finite numbers');
      }
    }
    if (!Array.isArray(y) || y.length !== X.length) {
      throw new RangeError('y must contain one value per row of X');
    }
    for (const value of y) {
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        throw new RangeError('y must contain only finite numbers');
      }
    }
  }

  private createRNG(): () => number {
    const seed = this.randomState ?? Date.now();
    console.log(`[RandomForest] Creating RNG with seed: ${seed}`);
    let s = seed;
    return () => {
      // Simple LCG
      s = (s * 1664525 + 1013904223) % 4294967296;
      return s / 4294967296;
    };
  }

  private bootstrapSample(n: number, rng: () => number): number[] {
    if (!this.bootstrap) {
      return Array.from({ length: n }, (_, i) => i);
    }
    const indices = new Array(n);
    for (let i = 0; i < n; i++) {
      indices[i] = Math.floor(rng() * n);
    }
    return indices;
  }

  private getOOBIndices(n: number, bootstrapIndices: number[]): number[] {
    const inBag = new Set(bootstrapIndices);
    const oob: number[] = [];
    for (let i = 0; i < n; i++) {
      if (!inBag.has(i)) oob.push(i);
    }
    return oob;
  }

  private getMaxFeaturesForTree(rng: () => number): number {
    if (typeof this.maxFeatures === 'number') {
      return Math.max(1, Math.min(this.maxFeatures, this.nFeatures));
    }
    if (this.maxFeatures === 'sqrt') {
      return Math.max(1, Math.floor(Math.sqrt(this.nFeatures)));
    }
    if (this.maxFeatures === 'log2') {
      return Math.max(1, Math.floor(Math.log2(this.nFeatures)));
    }
    return Math.max(1, Math.floor(Math.sqrt(this.nFeatures)));
  }

  private ensemblePredict(X: Matrix): Vector {
    const nSamples = X.length;
    const allPredictions: number[][] = [];

    // Get predictions from each tree
    for (const treeResult of this.trees) {
      allPredictions.push(treeResult.predict(X));
    }

    // Aggregate predictions
    const predictions: Vector = [];
    for (let i = 0; i < nSamples; i++) {
      const samplePredictions = allPredictions.map((treePreds) => treePreds[i]);
      if (this.task === 'classification') {
        // Majority vote
        const counts = new Map<number, number>();
        for (const pred of samplePredictions) {
          counts.set(pred, (counts.get(pred) ?? 0) + 1);
        }
        let best = samplePredictions[0];
        let bestCount = -1;
        for (const [label, count] of counts) {
          if (count > bestCount) {
            best = label;
            bestCount = count;
          }
        }
        predictions.push(best);
      } else {
        // Mean for regression
        const mean = samplePredictions.reduce((sum, val) => sum + val, 0) / samplePredictions.length;
        predictions.push(mean);
      }
    }
    return predictions;
  }

  private computeOOBScore(y: Vector, oobPredictions: Map<number, number[]>, oobCounts: number[]): number {
    let correct = 0;
    let total = 0;

    if (this.task === 'classification') {
      for (let i = 0; i < y.length; i++) {
        if (oobCounts[i] > 0) {
          const preds = oobPredictions.get(i)!;
          // Majority vote
          const counts = new Map<number, number>();
          for (const pred of preds) {
            counts.set(pred, (counts.get(pred) ?? 0) + 1);
          }
          let best = preds[0];
          let bestCount = -1;
          for (const [label, count] of counts) {
            if (count > bestCount) {
              best = label;
              bestCount = count;
            }
          }
          if (best === y[i]) correct++;
          total++;
        }
      }
      return total > 0 ? correct / total : 0;
    } else {
      // Regression: R²
      let ssRes = 0;
      let ssTot = 0;
      const yMean = y.reduce((sum, val) => sum + val, 0) / y.length;
      for (let i = 0; i < y.length; i++) {
        if (oobCounts[i] > 0) {
          const preds = oobPredictions.get(i)!;
          const meanPred = preds.reduce((sum, val) => sum + val, 0) / preds.length;
          ssRes += (y[i] - meanPred) ** 2;
          ssTot += (y[i] - yMean) ** 2;
          total++;
        }
      }
      return ssTot > 0 ? 1 - ssRes / ssTot : 1;
    }
  }
}

export default RandomForest;