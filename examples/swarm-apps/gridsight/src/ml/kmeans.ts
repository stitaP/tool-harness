// Pure-logic k-means clustering with k-means++ initialisation. No browser APIs.
//
// Merge note (US01012): this module keeps BOTH sides of the merge.
//   * main: seeded RNG, silhouette score, tolerance-based early stopping and
//     the `labels` result field.
//   * US01012: the injectable `rand` source and the `assignments` result field.
//
// Spec: "k-means clustering (k-means++ init)" in src/ml/ (design/gridsight-design.md §6).

import type { Matrix, Vector } from './matrix.ts';

/** Options accepted by {@link kmeans}. */
export interface KMeansOptions {
  /** Maximum number of Lloyd iterations. */
  maxIterations?: number;
  /** Stop when relative inertia change falls below this value. */
  tolerance?: number;
  /** Compute silhouette score (O(n²) - warning for large datasets). */
  computeSilhouette?: boolean;
  /** Random seed for reproducible initialization. */
  randomSeed?: number;
  /** Injectable random source (pure-logic API; overrides randomSeed). */
  rand?: () => number;
}

/** Result of a k-means clustering fit. */
export interface KMeansResult {
  /** Cluster centroids (k x n_features). */
  centroids: Matrix;
  /** Cluster assignment for each sample (n_samples). */
  labels: Vector;
  /** Alias of {@link labels} (pure-logic API). */
  assignments: Vector;
  /** Sum of squared distances to closest centroid (inertia). */
  inertia: number;
  /** Silhouette score (only if computeSilhouette=true). */
  silhouetteScore?: number;
  /** Number of iterations performed. */
  iterations: number;
}

const DEFAULTS = {
  maxIterations: 300,
  tolerance: 1e-4,
  computeSilhouette: false,
  randomSeed: 42,
};

/** Simple seeded pseudo-random number generator (Mulberry32). */
function createRNG(seed: number): () => number {
  let state = seed >>> 0;
  return function() {
    state += 0x6D2B79F5;
    let z = state;
    z = Math.imul(z ^ (z >>> 15), 1 | z);
    z ^= z + Math.imul(z ^ (z >>> 7), 61 | z);
    return ((z ^ (z >>> 14)) >>> 0) / 4294967296;
  };
}

/** Compute squared Euclidean distance between two vectors. */
function squaredDistance(a: Vector, b: Vector): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) {
    const diff = a[i] - b[i];
    sum += diff * diff;
  }
  return sum;
}

/** Find the index of the closest centroid to a point. */
function findClosestCentroid(point: Vector, centroids: Matrix): number {
  let minDist = Infinity;
  let bestIdx = 0;
  for (let i = 0; i < centroids.length; i++) {
    const dist = squaredDistance(point, centroids[i]);
    if (dist < minDist) {
      minDist = dist;
      bestIdx = i;
    }
  }
  return bestIdx;
}

/** Compute inertia (sum of squared distances to closest centroid). */
function computeInertia(X: Matrix, centroids: Matrix, labels: Vector): number {
  let inertia = 0;
  for (let i = 0; i < X.length; i++) {
    const centroid = centroids[labels[i]];
    inertia += squaredDistance(X[i], centroid);
  }
  return inertia;
}

/** Compute silhouette score for all samples. */
function computeSilhouetteScore(X: Matrix, labels: Vector, k: number): number {
  const n = X.length;
  if (n === 0) return 0;

  // Precompute all pairwise distances
  const distances: number[][] = Array.from({ length: n }, () => new Array(n).fill(0));
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const dist = Math.sqrt(squaredDistance(X[i], X[j]));
      distances[i][j] = dist;
      distances[j][i] = dist;
    }
  }

  let totalSilhouette = 0;
  for (let i = 0; i < n; i++) {
    const label = labels[i];

    // a(i): mean distance to other points in same cluster
    let aSum = 0;
    let aCount = 0;
    for (let j = 0; j < n; j++) {
      if (j !== i && labels[j] === label) {
        aSum += distances[i][j];
        aCount++;
      }
    }
    const a = aCount > 0 ? aSum / aCount : 0;

    // b(i): minimum mean distance to points in another cluster
    let b = Infinity;
    for (let otherLabel = 0; otherLabel < k; otherLabel++) {
      if (otherLabel === label) continue;
      let bSum = 0;
      let bCount = 0;
      for (let j = 0; j < n; j++) {
        if (labels[j] === otherLabel) {
          bSum += distances[i][j];
          bCount++;
        }
      }
      if (bCount > 0) {
        const meanDist = bSum / bCount;
        if (meanDist < b) b = meanDist;
      }
    }
    if (b === Infinity) b = 0;

    const silhouette = (b - a) / Math.max(a, b);
    totalSilhouette += silhouette;
  }

  return totalSilhouette / n;
}

/** K-means++ initialization: pick first centroid randomly, then each subsequent
 *  with probability proportional to squared distance to nearest centroid. */
function kmeansPlusPlusInit(X: Matrix, k: number, rng: () => number): Matrix {
  const n = X.length;
  const features = X[0].length;
  const centroids: Matrix = [];

  // Pick first centroid randomly
  const firstIdx = Math.floor(rng() * n);
  centroids.push([...X[firstIdx]]);

  // Pick remaining centroids
  for (let c = 1; c < k; c++) {
    // Compute squared distances to nearest centroid for each point
    const distances: number[] = new Array(n).fill(0);
    let totalDist = 0;
    for (let i = 0; i < n; i++) {
      let minDist = Infinity;
      for (const centroid of centroids) {
        const dist = squaredDistance(X[i], centroid);
        if (dist < minDist) minDist = dist;
      }
      distances[i] = minDist;
      totalDist += minDist;
    }

    // Pick next centroid with probability proportional to squared distance
    if (totalDist === 0) {
      // All points are at the same location, pick randomly
      const idx = Math.floor(rng() * n);
      centroids.push([...X[idx]]);
    } else {
      const target = rng() * totalDist;
      let cumulative = 0;
      let selectedIdx = n - 1;
      for (let i = 0; i < n; i++) {
        cumulative += distances[i];
        if (cumulative >= target) {
          selectedIdx = i;
          break;
        }
      }
      centroids.push([...X[selectedIdx]]);
    }
  }

  return centroids;
}

/** Update centroids by computing mean of assigned points. */
function updateCentroids(X: Matrix, labels: Vector, k: number, features: number): Matrix {
  const centroids: Matrix = Array.from({ length: k }, () => new Array(features).fill(0));
  const counts: number[] = new Array(k).fill(0);

  for (let i = 0; i < X.length; i++) {
    const label = labels[i];
    counts[label]++;
    for (let j = 0; j < features; j++) {
      centroids[label][j] += X[i][j];
    }
  }

  for (let c = 0; c < k; c++) {
    if (counts[c] > 0) {
      for (let j = 0; j < features; j++) {
        centroids[c][j] /= counts[c];
      }
    }
  }

  return centroids;
}

/** Validate input data. */
function validateData(X: Matrix): void {
  if (!Array.isArray(X) || X.length === 0 || !Array.isArray(X[0]) || X[0].length === 0) {
    throw new TypeError('X must be a non-empty matrix');
  }
  const features = X[0].length;
  for (const row of X) {
    if (!Array.isArray(row) || row.length !== features) {
      throw new TypeError('kmeans: all points must have the same dimension');
    }
    if (row.some((value) => typeof value !== 'number' || !Number.isFinite(value))) {
      throw new TypeError('X must be a rectangular matrix of finite numbers');
    }
  }
}

/**
 * Run Lloyd's algorithm from a given initialisation.
 * @param {Matrix} X
 * @param {number} k
 * @param {Matrix} initialCentroids
 * @param {number} maxIterations
 * @param {number} tolerance
 * @returns {{centroids: Matrix, labels: Vector, inertia: number, iterations: number}}
 */
function lloyd(
  X: Matrix,
  k: number,
  initialCentroids: Matrix,
  maxIterations: number,
  tolerance: number,
): { centroids: Matrix; labels: Vector; inertia: number; iterations: number } {
  const n = X.length;
  const features = X[0].length;

  let centroids = initialCentroids;
  let labels: Vector = new Array(n).fill(0);
  let prevInertia = Infinity;
  let iterations = 0;

  while (iterations < maxIterations) {
    // Assignment step: assign each point to closest centroid
    for (let i = 0; i < n; i++) {
      labels[i] = findClosestCentroid(X[i], centroids);
    }

    // Update step: recompute centroids
    const newCentroids = updateCentroids(X, labels, k, features);

    // Compute inertia
    const inertia = computeInertia(X, newCentroids, labels);
    iterations++;

    // Check convergence: relative change in inertia
    const relativeChange = Math.abs(prevInertia - inertia) / Math.max(1, prevInertia);
    if (relativeChange < tolerance) {
      centroids = newCentroids;
      break;
    }

    centroids = newCentroids;
    prevInertia = inertia;
  }

  // Final inertia computation
  const finalInertia = computeInertia(X, centroids, labels);
  return { centroids, labels, inertia: finalInertia, iterations };
}

/**
 * K-means clustering with k-means++ initialization and Lloyd's algorithm.
 *
 * @param X - Feature matrix (n_samples x n_features)
 * @param k - Number of clusters
 * @param options - Optional configuration
 * @returns Clustering result with centroids, labels, inertia, and optional silhouette score
 */
export function kmeans(
  X: Matrix,
  k: number,
  options: KMeansOptions = {},
): KMeansResult {
  validateData(X);

  if (!Number.isInteger(k) || k < 1) {
    throw new RangeError('k must be a positive integer');
  }
  if (k > X.length) {
    throw new RangeError('kmeans: need at least k points (k cannot exceed number of samples)');
  }

  const maxIterations = options.maxIterations ?? DEFAULTS.maxIterations;
  const tolerance = options.tolerance ?? DEFAULTS.tolerance;
  const computeSilhouette = options.computeSilhouette ?? DEFAULTS.computeSilhouette;
  const randomSeed = options.randomSeed ?? DEFAULTS.randomSeed;

  if (!Number.isFinite(maxIterations) || maxIterations < 1) {
    throw new RangeError('maxIterations must be a positive finite number');
  }
  if (!Number.isFinite(tolerance) || tolerance < 0) {
    throw new RangeError('tolerance must be a non-negative finite number');
  }
  if (!Number.isFinite(randomSeed)) {
    throw new RangeError('randomSeed must be a finite number');
  }

  const n = X.length;
  const features = X[0].length;
  const rng = options.rand ?? createRNG(randomSeed);

  // K-means++ initialisation, repeated over a few restarts. A single
  // k-means++ draw can place two seeds inside the same cluster, which traps
  // Lloyd's algorithm in a local optimum; the restart with the lowest inertia
  // is kept, so the result is deterministic for a given seed.
  const restarts = options.restarts ?? 5;
  let best: { centroids: Matrix; labels: Vector; inertia: number; iterations: number } | null = null;
  for (let attempt = 0; attempt < Math.max(1, restarts); attempt++) {
    const attemptRng = attempt === 0 ? rng : createRNG(randomSeed + attempt * 7919);
    const initial = kmeansPlusPlusInit(X, k, attemptRng);
    const run = lloyd(X, k, initial, maxIterations, tolerance);
    if (best === null || run.inertia < best.inertia) {
      best = run;
    }
  }

  const { centroids, labels, inertia: finalInertia, iterations } = best!;

  // Optional silhouette score
  let silhouetteScore: number | undefined;
  if (computeSilhouette) {
    silhouetteScore = computeSilhouetteScore(X, labels, k);
  }

  return {
    centroids,
    labels,
    assignments: labels,
    inertia: finalInertia,
    silhouetteScore,
    iterations,
  };
}
