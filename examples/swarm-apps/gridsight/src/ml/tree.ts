import type { Matrix, Vector } from './matrix.ts';

/** Options accepted by {@link DecisionTree.fit}. */
export interface DecisionTreeOptions {
  /** Maximum depth of the tree (root is depth 0). */
  maxDepth?: number;
  /** A node is only split when it contains at least this many samples. */
  minSamplesSplit?: number;
  /** Each child of a split must contain at least this many samples. */
  minSamplesLeaf?: number;
  /** 'classification' uses Gini impurity, 'regression' uses variance reduction. */
  task?: 'classification' | 'regression';
  /** Number of features to consider at each split (for random forest). */
  max_features?: number;
}

/** A node of the fitted CART tree. */
export interface TreeNode {
  /** True for leaf nodes. */
  leaf: boolean;
  /** Predicted class (classification) or mean value (regression) for leaves. */
  value?: number;
  /** Class distribution at this node (classification leaves). */
  distribution?: number[];
  /** Feature index used for the split (internal nodes). */
  feature?: number;
  /** Threshold: samples with value <= threshold go left (internal nodes). */
  threshold?: number;
  /** Impurity reduction achieved by this split (internal nodes). */
  gain?: number;
  /** Number of training samples reaching this node. */
  samples: number;
  left?: TreeNode;
  right?: TreeNode;
}

/** Result returned by {@link DecisionTree.fit}. */
export interface DecisionTreeResult {
  /** Predict one value per row of a feature matrix. */
  predict: (X: Matrix) => Vector;
  /** Normalized impurity-decrease importance per feature (sums to 1, or all zeros). */
  featureImportances: Vector;
  /** Root of the fitted tree. */
  treeStructure: TreeNode;
  /** Training accuracy (classification) or R² (regression). */
  score: number;
  /** Number of leaves in the tree. */
  leafCount: number;
}

const DEFAULTS = {
  maxDepth: 5,
  minSamplesSplit: 2,
  minSamplesLeaf: 1,
  task: 'classification' as const,
};

function validateData(X: Matrix, y: Vector): void {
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

/** Gini impurity of a label vector. */
function gini(labels: Vector): number {
  const counts = new Map<number, number>();
  for (const label of labels) counts.set(label, (counts.get(label) ?? 0) + 1);
  let impurity = 1;
  for (const count of counts.values()) {
    const p = count / labels.length;
    impurity -= p * p;
  }
  return impurity;
}

/** Variance of a value vector (population variance). */
function variance(values: Vector): number {
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  return values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length;
}

function majorityVote(labels: Vector): number {
  const counts = new Map<number, number>();
  for (const label of labels) counts.set(label, (counts.get(label) ?? 0) + 1);
  let best = labels[0];
  let bestCount = -1;
  for (const [label, count] of counts) {
    if (count > bestCount) {
      best = label;
      bestCount = count;
    }
  }
  return best;
}

function mean(values: Vector): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

interface Split {
  feature: number;
  threshold: number;
  gain: number;
  leftIdx: number[];
  rightIdx: number[];
}

/**
 * Find the best threshold split for a node.
 *
 * For classification the gain is the weighted Gini impurity reduction; for
 * regression it is the variance reduction. Candidate thresholds are the
 * midpoints between consecutive distinct sorted values of each feature.
 * If maxFeatures is provided, only a random subset of features is considered.
 */
function bestSplit(
  X: Matrix,
  y: Vector,
  indices: number[],
  task: 'classification' | 'regression',
  minSamplesLeaf: number,
  maxFeatures?: number,
  rng?: () => number,
): Split | null {
  const parentLabels = indices.map((i) => y[i]);
  const parentImpurity = task === 'classification' ? gini(parentLabels) : variance(parentLabels);
  let best: Split | null = null;
  const features = X[0].length;
  
  // Determine which features to consider
  let featureIndices: number[];
  if (maxFeatures && maxFeatures < features) {
    // Randomly select maxFeatures features
    const allFeatures = Array.from({ length: features }, (_, i) => i);
    // Shuffle using Fisher-Yates
    for (let i = allFeatures.length - 1; i > 0; i--) {
      const j = Math.floor((rng ?? Math.random)() * (i + 1));
      [allFeatures[i], allFeatures[j]] = [allFeatures[j], allFeatures[i]];
    }
    featureIndices = allFeatures.slice(0, maxFeatures);
  } else {
    featureIndices = Array.from({ length: features }, (_, i) => i);
  }
  
  for (const j of featureIndices) {
    const values = indices.map((i) => X[i][j]).sort((a, b) => a - b);
    for (let k = 1; k < values.length; k++) {
      const threshold = (values[k - 1] + values[k]) / 2;
      if (threshold === values[k - 1]) continue; // duplicate value, no real split
      const leftIdx: number[] = [];
      const rightIdx: number[] = [];
      for (const i of indices) {
        if (X[i][j] <= threshold) leftIdx.push(i);
        else rightIdx.push(i);
      }
      if (leftIdx.length < minSamplesLeaf || rightIdx.length < minSamplesLeaf) continue;
      const leftLabels = leftIdx.map((i) => y[i]);
      const rightLabels = rightIdx.map((i) => y[i]);
      const childImpurity =
        task === 'classification'
          ? (leftIdx.length * gini(leftLabels) + rightIdx.length * gini(rightLabels)) / indices.length
          : (leftIdx.length * variance(leftLabels) + rightIdx.length * variance(rightLabels)) / indices.length;
      const gain = parentImpurity - childImpurity;
      if (!best || gain > best.gain) {
        best = { feature: j, threshold, gain, leftIdx, rightIdx };
      }
    }
  }
  // Only accept splits that actually reduce impurity.
  if (best && best.gain <= 1e-12) return null;
  return best;
}

function buildTree(
  X: Matrix,
  y: Vector,
  indices: number[],
  depth: number,
  options: Required<DecisionTreeOptions> & { max_features?: number },
  importances: Vector,
  rng?: () => number,
): TreeNode {
  const labels = indices.map((i) => y[i]);
  const node: TreeNode = { leaf: false, samples: indices.length };

  const isPure = options.task === 'classification'
    ? new Set(labels).size === 1
    : variance(labels) <= 1e-12;
  if (
    isPure ||
    depth >= options.maxDepth ||
    indices.length < options.minSamplesSplit
  ) {
    node.leaf = true;
    node.value = options.task === 'classification' ? majorityVote(labels) : mean(labels);
    if (options.task === 'classification') {
      const classes = [...new Set(y)].sort((a, b) => a - b);
      node.distribution = classes.map((c) => labels.filter((l) => l === c).length);
    }
    return node;
  }

  const split = bestSplit(X, y, indices, options.task, options.minSamplesLeaf, options.max_features, rng);
  if (!split) {
    node.leaf = true;
    node.value = options.task === 'classification' ? majorityVote(labels) : mean(labels);
    if (options.task === 'classification') {
      const classes = [...new Set(y)].sort((a, b) => a - b);
      node.distribution = classes.map((c) => labels.filter((l) => l === c).length);
    }
    return node;
  }

  node.feature = split.feature;
  node.threshold = split.threshold;
  node.gain = split.gain;
  importances[split.feature] += split.gain * indices.length;
  node.left = buildTree(X, y, split.leftIdx, depth + 1, options, importances, rng);
  node.right = buildTree(X, y, split.rightIdx, depth + 1, options, importances, rng);
  return node;
}

function predictOne(node: TreeNode, row: Vector): number {
  let current = node;
  while (!current.leaf) {
    // Missing values are not expected (validated as finite), but if a NaN
    // slips through it is sent to the child with more training samples.
    const value = row[current.feature!];
    if (Number.isNaN(value)) {
      current = (current.left?.samples ?? 0) >= (current.right?.samples ?? 0)
        ? current.left!
        : current.right!;
    } else {
      current = value <= current.threshold! ? current.left! : current.right!;
    }
  }
  return current.value!;
}

function countLeaves(node: TreeNode): number {
  if (node.leaf) return 1;
  return countLeaves(node.left!) + countLeaves(node.right!);
}

/**
 * CART decision tree.
 *
 * Classification splits minimize Gini impurity; regression splits maximize
 * variance reduction. Continuous features are split at threshold midpoints.
 * Missing values are not supported in training data (validated as finite);
 * at prediction time a NaN feature value is routed to the child with more
 * training samples.
 */
export class DecisionTree {
  private root: TreeNode | null = null;
  private importances: Vector = [];
  private task: 'classification' | 'regression' = DEFAULTS.task;
  private nFeatures = 0;

  /**
   * Fit the tree and return prediction/importance accessors.
   */
  fit(X: Matrix, y: Vector, options: DecisionTreeOptions = {}): DecisionTreeResult {
    validateData(X, y);
    const opts: Required<DecisionTreeOptions> & { max_features?: number } = {
      maxDepth: options.maxDepth ?? DEFAULTS.maxDepth,
      minSamplesSplit: options.minSamplesSplit ?? DEFAULTS.minSamplesSplit,
      minSamplesLeaf: options.minSamplesLeaf ?? DEFAULTS.minSamplesLeaf,
      task: options.task ?? DEFAULTS.task,
      max_features: options.max_features,
    };
    if (!Number.isInteger(opts.maxDepth) || opts.maxDepth < 0) {
      throw new RangeError('maxDepth must be a non-negative integer');
    }
    if (!Number.isInteger(opts.minSamplesSplit) || opts.minSamplesSplit < 2) {
      throw new RangeError('minSamplesSplit must be an integer >= 2');
    }
    if (!Number.isInteger(opts.minSamplesLeaf) || opts.minSamplesLeaf < 1) {
      throw new RangeError('minSamplesLeaf must be an integer >= 1');
    }

    this.task = opts.task;
    this.nFeatures = X[0].length;
    this.importances = new Array(this.nFeatures).fill(0);
    const indices = X.map((_, i) => i);
    
    // Use provided RNG for feature subsetting if max_features is specified
    const rng = opts.rng;
    
    this.root = buildTree(X, y, indices, 0, opts, this.importances, rng);

    const totalImportance = this.importances.reduce((sum, value) => sum + value, 0);
    const featureImportances = totalImportance > 0
      ? this.importances.map((value) => value / totalImportance)
      : this.importances.map(() => 0);

    const predict = (rows: Matrix): Vector => {
      if (!this.root) throw new Error('DecisionTree must be fitted before predict');
      if (!Array.isArray(rows) || rows.length === 0 || !Array.isArray(rows[0]) || rows[0].length !== this.nFeatures) {
        throw new TypeError('X must have one column per fitted feature');
      }
      return rows.map((row) => predictOne(this.root!, row));
    };

    const predictions = predict(X);
    let score: number;
    if (opts.task === 'classification') {
      score = predictions.filter((value, i) => value === y[i]).length / y.length;
    } else {
      const meanY = mean(y);
      const ssTot = y.reduce((sum, value) => sum + (value - meanY) ** 2, 0);
      const ssRes = y.reduce((sum, value, i) => sum + (value - predictions[i]) ** 2, 0);
      score = ssTot > 0 ? 1 - ssRes / ssTot : 1;
    }

    return {
      predict,
      featureImportances,
      treeStructure: this.root,
      score,
      leafCount: countLeaves(this.root),
    };
  }

  /** Predict one value per row of a feature matrix (requires a prior fit). */
  predict(X: Matrix): Vector {
    if (!this.root) throw new Error('DecisionTree must be fitted before predict');
    if (!Array.isArray(X) || X.length === 0 || !Array.isArray(X[0]) || X[0].length !== this.nFeatures) {
      throw new TypeError('X must have one column per fitted feature');
    }
    return X.map((row) => predictOne(this.root!, row));
  }
}

export default DecisionTree;