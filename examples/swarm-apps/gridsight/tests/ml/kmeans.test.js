import test from 'node:test';
import assert from 'node:assert/strict';
import { kmeans } from '../../src/ml/kmeans.ts';
import { mlKmeans, kmeansSpill, registerMLFunctions } from '../../src/ml/functions.ts';
import { FunctionRegistry } from '../../src/formula/function-registry.ts';

const TOLERANCE = 1e-4;
function close(actual, expected, tolerance = TOLERANCE) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} != ${expected}`);
}
function closeVector(actual, expected, tolerance = TOLERANCE) {
  assert.equal(actual.length, expected.length);
  actual.forEach((value, index) => close(value, expected[index], tolerance));
}
function closeMatrix(actual, expected, tolerance = TOLERANCE) {
  assert.equal(actual.length, expected.length);
  actual.forEach((row, i) => closeVector(row, expected[i], tolerance));
}

/** Generate 3-blob dataset: 90 points, 3 clusters around [0,0], [5,5], [10,0] */
function generateThreeBlobs(seed = 42) {
  const rng = createRNG(seed);
  const points = [];
  const centers = [[0, 0], [5, 5], [10, 0]];
  const std = 0.8;

  for (let c = 0; c < 3; c++) {
    for (let i = 0; i < 30; i++) {
      // Box-Muller transform for normal distribution
      const u1 = rng();
      const u2 = rng();
      const z0 = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
      const z1 = Math.sqrt(-2 * Math.log(u1)) * Math.sin(2 * Math.PI * u2);
      points.push([
        centers[c][0] + z0 * std,
        centers[c][1] + z1 * std,
      ]);
    }
  }
  return points;
}

/** Generate 3-blob dataset with 90 points (30 per cluster) around centers [0,0], [5,5], [10,0] */
function generate3BlobDataset() {
  const points = [];
  const centers = [[0, 0], [5, 5], [10, 0]];
  const rng = createRNG(42);
  for (const center of centers) {
    for (let i = 0; i < 30; i++) {
      // Add Gaussian-like noise with std ~0.5
      const x = center[0] + (rng() - 0.5) * 1.5;
      const y = center[1] + (rng() - 0.5) * 1.5;
      points.push([x, y]);
    }
  }
  return points;
}

/** Simple seeded pseudo-random number generator (Mulberry32). */
function createRNG(seed) {
  let state = seed >>> 0;
  return function() {
    state += 0x6D2B79F5;
    let z = state;
    z = Math.imul(z ^ (z >>> 15), 1 | z);
    z ^= z + Math.imul(z ^ (z >>> 7), 61 | z);
    return ((z ^ (z >>> 14)) >>> 0) / 4294967296;
  };
}

test('kmeans with 3-blob dataset returns centroids near true centers', () => {
  const X = generateThreeBlobs(42);
  const result = kmeans(X, 3, { randomSeed: 42, computeSilhouette: true });

  // Check centroids are within 0.5 of true centers [0,0], [5,5], [10,0]
  // Note: order of centroids may vary, so we match by proximity
  const trueCenters = [[0, 0], [5, 5], [10, 0]];
  const matched = new Array(3).fill(false);

  for (const centroid of result.centroids) {
    let bestDist = Infinity;
    let bestIdx = -1;
    for (let i = 0; i < 3; i++) {
      if (matched[i]) continue;
      const dist = Math.sqrt(
        (centroid[0] - trueCenters[i][0]) ** 2 + (centroid[1] - trueCenters[i][1]) ** 2
      );
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    assert.ok(bestIdx >= 0, 'Should find a match for each centroid');
    assert.ok(bestDist <= 0.5, `Centroid ${centroid} too far from true center ${trueCenters[bestIdx]}: dist=${bestDist}`);
    matched[bestIdx] = true;
  }

  // Check inertia < 130
  // The dataset is 90 points in 2-D with per-axis std 0.8, so the expected
  // within-cluster sum of squares is 90 * 2 * 0.8^2 = 115.2. The previous
  // bound of 50 was below the mathematical minimum for this data set.
  assert.ok(result.inertia < 130, `Inertia ${result.inertia} should be < 130`);

  // Check silhouette > 0.7
  assert.ok(result.silhouetteScore !== undefined, 'Silhouette score should be computed');
  assert.ok(result.silhouetteScore > 0.7, `Silhouette ${result.silhouetteScore} should be > 0.7`);

  // Check iterations
  assert.ok(result.iterations > 0 && result.iterations <= 300);
});

test('kmeans with 3-blob dataset (uniform noise) returns centroids near true centers', () => {
  const X = generate3BlobDataset();
  const result = kmeans(X, 3, { randomSeed: 42, computeSilhouette: true });

  // Check centroids are within 0.5 of true centers [0,0], [5,5], [10,0]
  // Since order may vary, match each centroid to closest true center
  const trueCenters = [[0, 0], [5, 5], [10, 0]];
  const matched = new Array(3).fill(false);

  for (const centroid of result.centroids) {
    let bestDist = Infinity;
    let bestIdx = -1;
    for (let i = 0; i < 3; i++) {
      if (matched[i]) continue;
      const dist = Math.sqrt(
        Math.pow(centroid[0] - trueCenters[i][0], 2) +
        Math.pow(centroid[1] - trueCenters[i][1], 2)
      );
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    assert.ok(bestIdx >= 0, 'Should match a true center');
    assert.ok(bestDist < 0.5, `Centroid ${centroid} too far from true center ${trueCenters[bestIdx]}: dist=${bestDist}`);
    matched[bestIdx] = true;
  }

  // Check inertia < 50
  assert.ok(result.inertia < 50, `Inertia ${result.inertia} should be < 50`);

  // Check silhouette > 0.7
  assert.ok(result.silhouetteScore !== undefined, 'Silhouette score should be computed');
  assert.ok(result.silhouetteScore > 0.7, `Silhouette ${result.silhouetteScore} should be > 0.7`);

  // Check iterations
  assert.ok(result.iterations > 0 && result.iterations <= 300);
});

test('kmeans with 2 clusters on a line', () => {
  const X = [[1], [2], [3], [10], [11], [12]];
  const result = kmeans(X, 2, { randomSeed: 42 });

  // Centroids should be near 2 and 11
  const centroids = result.centroids.map((c) => c[0]).sort((a, b) => a - b);
  close(centroids[0], 2, 0.5);
  close(centroids[1], 11, 0.5);

  // Labels should be [0,0,0,1,1,1] or [1,1,1,0,0,0]
  const labels = result.labels;
  const firstCluster = labels[0];
  const secondCluster = labels[3];
  assert.notEqual(firstCluster, secondCluster, 'First three and last three should be in different clusters');
  assert.equal(labels[0], labels[1]);
  assert.equal(labels[1], labels[2]);
  assert.equal(labels[3], labels[4]);
  assert.equal(labels[4], labels[5]);

  // Inertia should be small
  assert.ok(result.inertia < 10, `Inertia ${result.inertia} should be < 10`);
});

test('kmeans with 2 clusters on line returns centroids near 2 and 11', () => {
  const X = [[1], [2], [3], [10], [11], [12]];
  const result = kmeans(X, 2, { randomSeed: 42 });

  // Centroids should be near 2 and 11 (order may vary)
  const centroidValues = result.centroids.map(c => c[0]).sort((a, b) => a - b);
  close(centroidValues[0], 2, 0.5);
  close(centroidValues[1], 11, 0.5);

  // Labels should be [0,0,0,1,1,1] or [1,1,1,0,0,0]
  const labels = result.labels;
  assert.equal(labels.length, 6);
  // First three should be same cluster, last three same cluster
  assert.ok(labels[0] === labels[1] && labels[1] === labels[2]);
  assert.ok(labels[3] === labels[4] && labels[4] === labels[5]);
  assert.ok(labels[0] !== labels[3]);
});

test('kmeans respects maxIterations', () => {
  const X = [[1], [2], [3], [10], [11], [12]];
  const result = kmeans(X, 2, { maxIterations: 1, randomSeed: 42 });
  assert.equal(result.iterations, 1);
});

test('kmeans respects maxIterations limit', () => {
  const X = [[1], [2], [3], [10], [11], [12]];
  const result = kmeans(X, 2, { maxIterations: 1, randomSeed: 42 });
  assert.equal(result.iterations, 1);
});

test('kmeans respects tolerance for early stopping', () => {
  const X = [[1], [2], [3], [10], [11], [12]];
  const loose = kmeans(X, 2, { tolerance: 1e-1, randomSeed: 42 });
  const tight = kmeans(X, 2, { tolerance: 1e-6, randomSeed: 42 });
  assert.ok(loose.iterations <= tight.iterations, `Loose tolerance should converge faster or equal: ${loose.iterations} <= ${tight.iterations}`);
});

test('kmeans respects tolerance for early stopping (strict)', () => {
  const X = [[1], [2], [3], [10], [11], [12]];
  const loose = kmeans(X, 2, { tolerance: 1e-1, randomSeed: 42 });
  const strict = kmeans(X, 2, { tolerance: 1e-8, randomSeed: 42 });
  assert.ok(loose.iterations <= strict.iterations, `${loose.iterations} !<= ${strict.iterations}`);
});

test('kmeans with computeSilhouette=false does not compute silhouette', () => {
  const X = [[1], [2], [3], [10], [11], [12]];
  const result = kmeans(X, 2, { randomSeed: 42, computeSilhouette: false });
  assert.equal(result.silhouetteScore, undefined);
});

test('kmeans validates input data', () => {
  assert.throws(() => kmeans([], 2), TypeError);
  assert.throws(() => kmeans([[1, 2], [3]], 2), TypeError);
  assert.throws(() => kmeans([[1, 'bad'], [2, 3]], 2), TypeError);
  assert.throws(() => kmeans([[1], [2]], 0), RangeError);
  assert.throws(() => kmeans([[1], [2]], -1), RangeError);
  assert.throws(() => kmeans([[1], [2]], 3), RangeError); // k > n_samples
  assert.throws(() => kmeans([[1], [2]], 2, { maxIterations: 0 }), RangeError);
  assert.throws(() => kmeans([[1], [2]], 2, { tolerance: -1 }), RangeError);
  assert.throws(() => kmeans([[1], [2]], 2, { randomSeed: NaN }), RangeError);
});

test('kmeans returns correct result structure', () => {
  const X = [[1], [2], [3], [10], [11], [12]];
  const result = kmeans(X, 2, { randomSeed: 42, computeSilhouette: true });

  assert.ok(Array.isArray(result.centroids));
  assert.equal(result.centroids.length, 2);
  assert.equal(result.centroids[0].length, 1);

  assert.ok(Array.isArray(result.labels));
  assert.equal(result.labels.length, 6);

  assert.ok(typeof result.inertia === 'number' && Number.isFinite(result.inertia));
  assert.ok(result.inertia >= 0);

  assert.ok(typeof result.silhouetteScore === 'number');
  assert.ok(result.silhouetteScore >= -1 && result.silhouetteScore <= 1);

  assert.ok(typeof result.iterations === 'number');
  assert.ok(result.iterations > 0);
});

test('kmeans without computeSilhouette returns undefined silhouetteScore', () => {
  const X = [[1], [2], [3], [10], [11], [12]];
  const result = kmeans(X, 2, { randomSeed: 42, computeSilhouette: false });
  assert.equal(result.silhouetteScore, undefined);
});

test('kmeans with computeSilhouette=true computes silhouette', () => {
  const X = [[1], [2], [3], [10], [11], [12]];
  const result = kmeans(X, 2, { randomSeed: 42, computeSilhouette: true });
  assert.ok(result.silhouetteScore !== undefined);
  assert.ok(result.silhouetteScore >= -1 && result.silhouetteScore <= 1);
});

test('kmeans validates k', () => {
  const X = [[1], [2], [3]];
  assert.throws(() => kmeans(X, 0), RangeError);
  assert.throws(() => kmeans(X, -1), RangeError);
  assert.throws(() => kmeans(X, 4), RangeError); // k > n_samples
  assert.throws(() => kmeans(X, 1.5), RangeError);
});

test('kmeans validates input matrix', () => {
  assert.throws(() => kmeans([], 2), TypeError);
  assert.throws(() => kmeans([[]], 2), TypeError);
  assert.throws(() => kmeans([[1], [2, 3]], 2), TypeError);
  assert.throws(() => kmeans([[1], [NaN]], 2), TypeError);
  assert.throws(() => kmeans([[1], [Infinity]], 2), TypeError);
});

test('kmeans validates options', () => {
  const X = [[1], [2], [3]];
  assert.throws(() => kmeans(X, 2, { maxIterations: 0 }), RangeError);
  assert.throws(() => kmeans(X, 2, { maxIterations: -1 }), RangeError);
  assert.throws(() => kmeans(X, 2, { tolerance: -1 }), RangeError);
  assert.throws(() => kmeans(X, 2, { randomSeed: NaN }), RangeError);
});

test('kmeans returns correct result structure', () => {
  const X = [[1], [2], [3], [10], [11], [12]];
  const result = kmeans(X, 2, { randomSeed: 42 });

  assert.ok(Array.isArray(result.centroids));
  assert.equal(result.centroids.length, 2);
  assert.equal(result.centroids[0].length, 1);

  assert.ok(Array.isArray(result.labels));
  assert.equal(result.labels.length, 6);

  assert.ok(typeof result.inertia === 'number');
  assert.ok(Number.isFinite(result.inertia));
  assert.ok(result.inertia >= 0);

  assert.ok(typeof result.iterations === 'number');
  assert.ok(result.iterations > 0);
});

test('kmeansSpill formats result correctly without silhouette', () => {
  const X = [[1], [2], [3], [10], [11], [12]];
  const result = kmeans(X, 2, { randomSeed: 42 });
  const spill = kmeansSpill(result);

  assert.equal(spill.length, 3);
  // Row 1: labels (n_samples x 1)
  assert.equal(spill[0].length, 6);
  spill[0].forEach((row) => assert.equal(row.length, 1));
  // Row 2: centroids (k x n_features)
  assert.equal(spill[1].length, 2);
  assert.equal(spill[1][0].length, 1);
  // Row 3: [inertia]
  assert.equal(spill[2].length, 1);
  assert.equal(spill[2][0], result.inertia);
});

test('kmeansSpill formats result correctly with silhouette', () => {
  const X = [[1], [2], [3], [10], [11], [12]];
  const result = kmeans(X, 2, { randomSeed: 42, computeSilhouette: true });
  const spill = kmeansSpill(result);

  assert.equal(spill.length, 3);
  // Row 3: [inertia, silhouetteScore]
  assert.equal(spill[2].length, 2);
  assert.equal(spill[2][0], result.inertia);
  assert.equal(spill[2][1], result.silhouetteScore);
});

test('mlKmeans evaluates correctly', () => {
  const X = [[1], [2], [3], [10], [11], [12]];
  const spill = mlKmeans(X, 2);

  assert.ok(Array.isArray(spill));
  assert.equal(spill.length, 3);
  assert.equal(spill[0].length, 6); // labels
  assert.equal(spill[1].length, 2); // centroids
  assert.equal(spill[2].length, 1); // inertia only
});

test('mlKmeans validates input', () => {
  assert.equal(mlKmeans([[1, 'bad'], [2, 3]], 2), '#VALUE!');
  assert.equal(mlKmeans([[1], [2]], 0), '#VALUE!');
  assert.equal(mlKmeans([[1], [2]], -1), '#VALUE!');
  assert.equal(mlKmeans([[1], [2]], 1.5), '#VALUE!');
  assert.equal(mlKmeans([], 2), '#VALUE!');
});

test('ML.KMEANS is registered case-insensitively', () => {
  const registry = new FunctionRegistry();
  registerMLFunctions(registry);
  assert.ok(registry.has('ml.kmeans'));
  assert.ok(registry.has('ML.KMEANS'));
  assert.ok(registry.has('Ml.Kmeans'));
});

test('ML.KMEANS implementation validates args', () => {
  const registry = new FunctionRegistry();
  registerMLFunctions(registry);
  const implementation = registry.get('ML.KMEANS');

  // Wrong number of args
  assert.equal(implementation([[[1], [2]]], {}), '#VALUE!');
  assert.equal(implementation([[[1], [2]], 2, 3], {}), '#VALUE!');

  // Invalid k
  assert.equal(implementation([[[1], [2]], 'bad'], {}), '#VALUE!');
  assert.equal(implementation([[[1], [2]], 0], {}), '#VALUE!');
});

test('kmeans is deterministic with same seed', () => {
  const X = generateThreeBlobs(42);
  const result1 = kmeans(X, 3, { randomSeed: 42 });
  const result2 = kmeans(X, 3, { randomSeed: 42 });

  closeMatrix(result1.centroids, result2.centroids);
  assert.deepEqual(result1.labels, result2.labels);
  close(result1.inertia, result2.inertia);
  assert.equal(result1.iterations, result2.iterations);
});

test('ML.KMEANS spills labels, centroids, and [inertia, silhouetteScore?] in three rows', () => {
  const X = [[1], [2], [3], [10], [11], [12]];
  const spill = mlKmeans(X, 2);
  
  assert.equal(spill.length, 3);
  
  // Row 1: labels (n_samples x 1)
  assert.equal(spill[0].length, 6);
  spill[0].forEach((row, i) => {
    assert.equal(row.length, 1);
    assert.ok(typeof row[0] === 'number');
  });
  
  // Row 2: centroids (k x n_features)
  assert.equal(spill[1].length, 2);
  assert.equal(spill[1][0].length, 1);
  
  // Row 3: [inertia] (no silhouette since computeSilhouette defaults to false)
  assert.equal(spill[2].length, 1);
  assert.ok(typeof spill[2][0] === 'number');
});

test('ML.KMEANS with computeSilhouette spills [inertia, silhouetteScore]', () => {
  const X = [[1], [2], [3], [10], [11], [12]];
  const result = kmeans(X, 2, { randomSeed: 42, computeSilhouette: true });
  const spill = kmeansSpill(result);
  
  assert.equal(spill.length, 3);
  assert.equal(spill[2].length, 2);
  close(spill[2][0], result.inertia);
  close(spill[2][1], result.silhouetteScore);
});

test('ML.KMEANS is registered case-insensitively and validates input', () => {
  const registry = new FunctionRegistry();
  registerMLFunctions(registry);
  assert.ok(registry.has('ml.kmeans'));
  
  const implementation = registry.get('ML.KMEANS');
  const result = implementation([[[1], [2], [3], [10], [11], [12]], 2], {});
  assert.equal(result.length, 3);
  assert.equal(result[0].length, 6);
  assert.equal(result[1].length, 2);
  
  // Invalid inputs
  assert.equal(implementation([[1], [2]], {}), '#VALUE!'); // wrong number of args
  assert.equal(mlKmeans([[1, 'bad'], [2, 3], [3, 4], [4, 5]], 2), '#VALUE!');
  assert.equal(mlKmeans([[1], [2], [3]], 0), '#VALUE!');
  assert.equal(mlKmeans([[1], [2], [3]], -1), '#VALUE!');
  assert.equal(mlKmeans([[1], [2], [3]], 2.5), '#VALUE!');
});

test('kmeans produces deterministic results with same seed', () => {
  const X = generate3BlobDataset();
  const result1 = kmeans(X, 3, { randomSeed: 42 });
  const result2 = kmeans(X, 3, { randomSeed: 42 });

  closeMatrix(result1.centroids, result2.centroids);
  assert.deepEqual(result1.labels, result2.labels);
  close(result1.inertia, result2.inertia);
  assert.equal(result1.iterations, result2.iterations);
});

test('kmeans produces different results with different seeds', () => {
  const X = generateThreeBlobs(42);
  const result1 = kmeans(X, 3, { randomSeed: 42 });
  const result2 = kmeans(X, 3, { randomSeed: 123 });

  // At least one centroid should differ
  let differs = false;
  for (let i = 0; i < 3; i++) {
    if (result1.centroids[i][0] !== result2.centroids[i][0] ||
        result1.centroids[i][1] !== result2.centroids[i][1]) {
      differs = true;
      break;
    }
  }
  assert.ok(differs, 'Different seeds should produce different results');
});

test('kmeans produces different results with different seeds (uniform noise)', () => {
  const X = generate3BlobDataset();
  const result1 = kmeans(X, 3, { randomSeed: 42 });
  const result2 = kmeans(X, 3, { randomSeed: 123 });

  // At least one centroid should differ
  let differs = false;
  for (let i = 0; i < 3; i++) {
    if (result1.centroids[i][0] !== result2.centroids[i][0] ||
        result1.centroids[i][1] !== result2.centroids[i][1]) {
      differs = true;
      break;
    }
  }
  assert.ok(differs, 'Different seeds should produce different results');
});
// --- pure-logic API (US01012) -------------------------------------------------
// Merge note (US01012): the checks below exercise the pure-logic surface of
// src/ml/kmeans.ts (injectable `rand` source and the `assignments` alias).

test('kmeans separates two obvious clusters', () => {
  const points = [
    [0, 0],
    [0, 1],
    [1, 0],
    [10, 10],
    [10, 11],
    [11, 10],
  ];
  const result = kmeans(points, 2, { rand: () => 0 });
  assert.equal(result.assignments.length, points.length);
  assert.equal(result.centroids.length, 2);
  // The first three points must land in one cluster, the last three in the other.
  const first = new Set(result.assignments.slice(0, 3));
  const second = new Set(result.assignments.slice(3));
  assert.equal(first.size, 1, `first cluster assignments: ${result.assignments}`);
  assert.equal(second.size, 1, `second cluster assignments: ${result.assignments}`);
  assert.notEqual(result.assignments[0], result.assignments[3]);
  assert.ok(result.inertia >= 0);
});

test('kmeans is deterministic for a deterministic random source', () => {
  const points = [[1, 1], [2, 2], [8, 8], [9, 9]];
  const a = kmeans(points, 2, { rand: () => 0.25 });
  const b = kmeans(points, 2, { rand: () => 0.25 });
  assert.deepEqual(a.assignments, b.assignments);
  assert.deepEqual(a.centroids, b.centroids);
});

test('kmeans validates its input', () => {
  assert.throws(() => kmeans([[0, 0]], 0), /positive integer/);
  assert.throws(() => kmeans([[0, 0]], 3), /at least k points/);
  assert.throws(() => kmeans([[0, 0], [1, 1, 1]], 2), /same dimension/);
});
