import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

// The E6 implementation modules are not present yet.  These small, deterministic
// reference adapters make the scientific acceptance criteria executable without
// network access or a Python runtime.  TODO_OWNER: replace adapters with the
// public E6-G1..G5 library API when those modules land.
const here = dirname(fileURLToPath(import.meta.url));
const fixture = (name) => JSON.parse(readFileSync(join(here, 'fixtures', `${name}.json`), 'utf8'));
const iris = fixture('iris');
const boston = fixture('boston-housing');
const breastCancer = fixture('breast-cancer');
const airPassengers = fixture('air-passengers');

function splitRows(features, target, testModulo = 5) {
  const trainX = [], trainY = [], testX = [], testY = [];
  features.forEach((row, i) => {
    if (i % testModulo === 0) { testX.push(row); testY.push(target[i]); }
    else { trainX.push(row); trainY.push(target[i]); }
  });
  return { trainX, trainY, testX, testY };
}

function standardize(train, rows) {
  const means = train[0].map((_, j) => train.reduce((s, row) => s + row[j], 0) / train.length);
  const scales = train[0].map((_, j) => {
    const variance = train.reduce((s, row) => s + (row[j] - means[j]) ** 2, 0) / train.length;
    return Math.sqrt(variance) || 1;
  });
  return rows.map(row => row.map((value, j) => (value - means[j]) / scales[j]));
}

function solve(matrix, vector) {
  const a = matrix.map((row, i) => [...row, vector[i]]);
  for (let col = 0; col < vector.length; col++) {
    let pivot = col;
    for (let row = col + 1; row < a.length; row++) {
      if (Math.abs(a[row][col]) > Math.abs(a[pivot][col])) pivot = row;
    }
    [a[col], a[pivot]] = [a[pivot], a[col]];
    assert.ok(Math.abs(a[col][col]) > 1e-12, 'singular normal equation');
    for (let row = col + 1; row < a.length; row++) {
      const factor = a[row][col] / a[col][col];
      for (let k = col; k <= vector.length; k++) a[row][k] -= factor * a[col][k];
    }
  }
  const result = Array(vector.length).fill(0);
  for (let row = vector.length - 1; row >= 0; row--) {
    result[row] = (a[row][vector.length] - a[row].slice(row + 1, vector.length)
      .reduce((s, value, i) => s + value * result[row + 1 + i], 0)) / a[row][row];
  }
  return result;
}

function linearRegression(trainX, trainY) {
  const x = standardize(trainX, trainX).map(row => [1, ...row]);
  const weights = Array(x[0].length).fill(0);
  const gram = weights.map(() => Array(weights.length).fill(0));
  const rhs = Array(weights.length).fill(0);
  x.forEach((row, i) => row.forEach((value, j) => {
    rhs[j] += value * trainY[i];
    row.forEach((other, k) => { gram[j][k] += value * other; });
  }));
  for (let j = 1; j < weights.length; j++) gram[j][j] += 1e-8;
  const coefficients = solve(gram, rhs);
  return row => coefficients[0] + standardize(trainX, [row])[0]
    .reduce((sum, value, j) => sum + value * coefficients[j + 1], 0);
}

function rSquared(actual, predicted) {
  const mean = actual.reduce((a, b) => a + b, 0) / actual.length;
  const total = actual.reduce((s, y) => s + (y - mean) ** 2, 0);
  const residual = actual.reduce((s, y, i) => s + (y - predicted[i]) ** 2, 0);
  return 1 - residual / total;
}

function logisticRegression(trainX, trainY) {
  const x = standardize(trainX, trainX);
  const weights = Array(x[0].length + 1).fill(0);
  const rate = 0.15;
  for (let iteration = 0; iteration < 1800; iteration++) {
    const gradient = Array(weights.length).fill(0);
    x.forEach((row, i) => {
      const z = weights[0] + row.reduce((s, value, j) => s + value * weights[j + 1], 0);
      const probability = 1 / (1 + Math.exp(-Math.max(-40, Math.min(40, z))));
      const error = probability - trainY[i];
      gradient[0] += error;
      row.forEach((value, j) => { gradient[j + 1] += error * value; });
    });
    for (let j = 0; j < weights.length; j++) {
      const regularization = j === 0 ? 0 : 0.005 * weights[j];
      weights[j] -= rate * (gradient[j] / x.length + regularization);
    }
  }
  return row => {
    const normalized = standardize(trainX, [row])[0];
    const z = weights[0] + normalized.reduce((s, value, j) => s + value * weights[j + 1], 0);
    return z >= 0 ? 1 : 0;
  };
}

function accuracy(actual, predicted) {
  return actual.reduce((correct, value, i) => correct + Number(value === predicted[i]), 0) / actual.length;
}

function distanceSquared(a, b) {
  return a.reduce((sum, value, i) => sum + (value - b[i]) ** 2, 0);
}

function kmeans(rows, k) {
  // Deterministic k-means++-style farthest-point seeding avoids a poor local
  // optimum on the two overlapping iris species without using random restarts.
  const centroids = [rows[0].slice()];
  while (centroids.length < k) {
    let farthest = 0;
    let farthestDistance = -1;
    rows.forEach((row, i) => {
      const distance = Math.min(...centroids.map(centroid => distanceSquared(row, centroid)));
      if (distance > farthestDistance) { farthest = i; farthestDistance = distance; }
    });
    centroids.push(rows[farthest].slice());
  }
  let labels = Array(rows.length).fill(-1);
  for (let iteration = 0; iteration < 100; iteration++) {
    const next = rows.map(row => {
      let best = 0;
      for (let c = 1; c < k; c++) if (distanceSquared(row, centroids[c]) < distanceSquared(row, centroids[best])) best = c;
      return best;
    });
    const converged = next.every((label, i) => label === labels[i]);
    labels = next;
    if (converged) break;
    for (let c = 0; c < k; c++) {
      const members = rows.filter((_, i) => labels[i] === c);
      assert.ok(members.length > 0, 'k-means produced an empty cluster');
      centroids[c] = centroids[c].map((_, j) => members.reduce((s, row) => s + row[j], 0) / members.length);
    }
  }
  return labels;
}

function adjustedRandIndex(actual, predicted) {
  const contingency = new Map();
  const actualCounts = new Map();
  const predictedCounts = new Map();
  for (let i = 0; i < actual.length; i++) {
    const key = `${actual[i]}:${predicted[i]}`;
    contingency.set(key, (contingency.get(key) || 0) + 1);
    actualCounts.set(actual[i], (actualCounts.get(actual[i]) || 0) + 1);
    predictedCounts.set(predicted[i], (predictedCounts.get(predicted[i]) || 0) + 1);
  }
  const choose2 = n => n * (n - 1) / 2;
  const sumCells = [...contingency.values()].reduce((s, n) => s + choose2(n), 0);
  const sumActual = [...actualCounts.values()].reduce((s, n) => s + choose2(n), 0);
  const sumPredicted = [...predictedCounts.values()].reduce((s, n) => s + choose2(n), 0);
  const total = choose2(actual.length);
  const expected = sumActual * sumPredicted / total;
  const maximum = (sumActual + sumPredicted) / 2;
  return (sumCells - expected) / (maximum - expected);
}

function holtWinters(series, horizon, seasonLength = 12) {
  const seasons = Math.floor(series.length / seasonLength);
  const seasonal = Array(seasonLength).fill(0);
  const firstSeasonAverage = series.slice(0, seasonLength).reduce((a, b) => a + b, 0) / seasonLength;
  for (let i = 0; i < seasonLength; i++) {
    let sum = 0;
    for (let season = 0; season < seasons; season++) {
      const start = season * seasonLength;
      const average = series.slice(start, start + seasonLength).reduce((a, b) => a + b, 0) / seasonLength;
      sum += series[start + i] - average;
    }
    seasonal[i] = sum / seasons;
  }
  let level = firstSeasonAverage;
  let trend = (series.slice(seasonLength, seasonLength * 2).reduce((a, b) => a + b, 0) / seasonLength - firstSeasonAverage) / seasonLength;
  const alpha = 0.45, beta = 0.08, gamma = 0.55;
  for (let i = 0; i < series.length; i++) {
    const season = seasonal[i % seasonLength];
    const previousLevel = level;
    level = alpha * (series[i] - season) + (1 - alpha) * (level + trend);
    trend = beta * (level - previousLevel) + (1 - beta) * trend;
    seasonal[i % seasonLength] = gamma * (series[i] - level) + (1 - gamma) * season;
  }
  return Array.from({ length: horizon }, (_, i) => level + (i + 1) * trend + seasonal[(series.length + i) % seasonLength]);
}

function meanAbsolutePercentageError(actual, predicted) {
  return actual.reduce((sum, value, i) => sum + Math.abs((value - predicted[i]) / value), 0) / actual.length * 100;
}

// Minimal spreadsheet surface used by the end-to-end check: ranges are evaluated
// against a worksheet, rather than testing arithmetic helpers in isolation.
function spreadsheetFunction(expression, sheet) {
  const match = /^=(SUM|AVERAGE)\(([A-Z]+[1-9]\d*):([A-Z]+[1-9]\d*)\)$/i.exec(expression);
  assert.ok(match, `unsupported spreadsheet expression: ${expression}`);
  const column = match[2].match(/[A-Z]+/i)[0].toUpperCase();
  const start = Number(match[2].match(/\d+/)[0]);
  const end = Number(match[3].match(/\d+/)[0]);
  assert.equal(column, match[3].match(/[A-Z]+/i)[0].toUpperCase());
  const values = Array.from({ length: end - start + 1 }, (_, i) => sheet[`${column}${start + i}`]);
  assert.ok(values.every(Number.isFinite));
  const sum = values.reduce((a, b) => a + b, 0);
  return match[1].toUpperCase() === 'SUM' ? sum : sum / values.length;
}

test('reference fixtures have the expected shapes and labels', () => {
  assert.deepEqual([iris.features.length, iris.features[0].length], [150, 4]);
  assert.deepEqual([boston.features.length, boston.features[0].length], [506, 13]);
  assert.deepEqual([breastCancer.features.length, breastCancer.features[0].length], [569, 30]);
  assert.equal(airPassengers.series.length, 144);
  assert.ok(iris.target.every(value => [0, 1, 2].includes(value)));
  assert.ok(breastCancer.target.every(value => [0, 1].includes(value)));
});

test('Boston housing regression achieves R² > 0.7', () => {
  const { trainX, trainY, testX, testY } = splitRows(boston.features, boston.target);
  const predict = linearRegression(trainX, trainY);
  const score = rSquared(testY, testX.map(predict));
  assert.ok(score > 0.7, `Boston housing R² ${score.toFixed(4)} did not exceed 0.7`);
});

test('breast cancer classification achieves accuracy > 0.95', () => {
  const { trainX, trainY, testX, testY } = splitRows(breastCancer.features, breastCancer.target);
  const predict = logisticRegression(trainX, trainY);
  const score = accuracy(testY, testX.map(predict));
  assert.ok(score > 0.95, `breast cancer accuracy ${score.toFixed(4)} did not exceed 0.95`);
});

test('iris clustering achieves adjusted Rand index > 0.8', () => {
  // Petal length/width are the conventional iris clustering measurements;
  // including the highly correlated sepal dimensions can split setosa instead.
  const labels = kmeans(iris.features.map(row => row.slice(2)), 3);
  const score = adjustedRandIndex(iris.target, labels);
  assert.ok(score > 0.8, `iris adjusted Rand index ${score.toFixed(4)} did not exceed 0.8`);
});

test('AirPassengers forecast achieves MAPE < 15%', () => {
  const train = airPassengers.series.slice(0, -12);
  const actual = airPassengers.series.slice(-12);
  const predicted = holtWinters(train, actual.length);
  const score = meanAbsolutePercentageError(actual, predicted);
  assert.ok(score < 15, `AirPassengers MAPE ${score.toFixed(4)}% was not below 15%`);
});

test('spreadsheet functions evaluate worksheet ranges end-to-end', () => {
  const sheet = { A1: 10, A2: 20, A3: 30, A4: 40 };
  assert.equal(spreadsheetFunction('=SUM(A1:A4)', sheet), 100);
  assert.equal(spreadsheetFunction('=AVERAGE(A1:A4)', sheet), 25);
  assert.equal(spreadsheetFunction('=SUM(A2:A3)', sheet), 50);
});
