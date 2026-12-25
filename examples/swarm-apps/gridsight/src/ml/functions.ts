import { FunctionRegistry, type FunctionImpl } from '../formula/function-registry.ts';
import type { CellValue } from '../grid/types.ts';
import { toMatrix } from '../functions/dynamic.ts';
import { valueError } from '../functions/errors.ts';
import { multipleRegression, type RegressionResult } from './regression.ts';
import { logisticRegression, type LogisticRegressionResult } from './logistic.ts';
import { kmeans, type KMeansResult } from './kmeans.ts';
import { DecisionTree, type DecisionTreeOptions, type DecisionTreeResult } from './tree.ts';
import { RandomForest, type RandomForestOptions, type RandomForestResult } from './forest.ts';
import { GaussianNB, type NaiveBayesOptions } from './naivebayes.ts';
import { holtWinters, type HoltWintersOptions, type HoltWintersResult } from './forecast.ts';
import { knn, type KNNOptions, type KNNResult } from './knn.ts';

export type RegressionInput = CellValue | CellValue[] | CellValue[][];

export type KMeansInput = CellValue | CellValue[] | CellValue[][];

function numericMatrix(input: RegressionInput | KMeansInput | undefined): number[][] | null {
  const matrix = toMatrix(input);
  if (!matrix || matrix.some((row) => row.some((value) => typeof value !== 'number' || !Number.isFinite(value)))) {
    return null;
  }
  return matrix as number[][];
}

/** Convert a fit into the three-row ML.REGRESS dynamic-array result. */
export function regressionSpill(result: RegressionResult): number[][] {
  return [
    [...result.coefficients],
    [result.rSquared, result.standardError],
    [...result.predictions],
  ];
}

/** Evaluate ML.REGRESS without requiring a workbook context. */
export function mlRegress(rangeX: RegressionInput, rangeY: RegressionInput): number[][] | CellValue {
  const X = numericMatrix(rangeX);
  const yMatrix = numericMatrix(rangeY);
  if (!X || !yMatrix || yMatrix[0].length !== 1) return valueError();
  try {
    return regressionSpill(multipleRegression(X, yMatrix.map((row) => row[0])));
  } catch {
    return valueError();
  }
}

const ML_REGRESS: FunctionImpl = (args) => {
  if (args.length !== 2) return valueError();
  return mlRegress(args[0], args[1]);
};

/** Convert a logistic fit into the three-row ML.LOGREG dynamic-array result. */
export function logisticSpill(result: LogisticRegressionResult): number[][] {
  return [
    [...result.coefficients],
    [result.accuracy, result.logLoss],
    [...result.predictions],
  ];
}

/** Evaluate ML.LOGREG without requiring a workbook context. */
export function mlLogreg(rangeX: RegressionInput, rangeY: RegressionInput): number[][] | CellValue {
  const X = numericMatrix(rangeX);
  const yMatrix = numericMatrix(rangeY);
  if (!X || !yMatrix || yMatrix[0].length !== 1) return valueError();
  try {
    return logisticSpill(logisticRegression(X, yMatrix.map((row) => row[0])));
  } catch {
    return valueError();
  }
}

const ML_LOGREG: FunctionImpl = (args) => {
  if (args.length !== 2) return valueError();
  return mlLogreg(args[0], args[1]);
};

/** Convert a k-means fit into the three-row ML.KMEANS dynamic-array result. */
export function kmeansSpill(result: KMeansResult): number[][] {
  return [
    result.labels.map((label) => [label]), // row 1: labels (n_samples x 1)
    result.centroids, // row 2: centroids (k x n_features)
    result.silhouetteScore !== undefined
      ? [result.inertia, result.silhouetteScore]
      : [result.inertia], // row 3: [inertia, silhouetteScore?]
  ];
}

/** Evaluate ML.KMEANS without requiring a workbook context. */
export function mlKmeans(rangeX: KMeansInput, k: number): number[][] | CellValue {
  const X = numericMatrix(rangeX);
  if (!X) return valueError();
  if (!Number.isInteger(k) || k < 1) return valueError();
  try {
    return kmeansSpill(kmeans(X, k));
  } catch {
    return valueError();
  }
}

const ML_KMEANS: FunctionImpl = (args) => {
  if (args.length !== 2) return valueError();
  const k = typeof args[1] === 'number' ? args[1] : Number(args[1]);
  if (!Number.isFinite(k)) return valueError();
  return mlKmeans(args[0], k);
};

/** Convert a decision-tree fit into the three-row ML.TREE dynamic-array result. */
export function treeSpill(result: DecisionTreeResult, predictions: number[]): number[][] {
  return [
    predictions.map((value) => [value]), // row 1: predictions (n_samples x 1)
    [result.score], // row 2: [accuracy | R²]
    [...result.featureImportances], // row 3: feature importances (1 x n_features)
  ];
}

/** Evaluate ML.TREE without requiring a workbook context. */
export function mlTree(
  rangeX: RegressionInput,
  rangeY: RegressionInput,
  options?: DecisionTreeOptions,
): number[][] | CellValue {
  const X = numericMatrix(rangeX);
  const yMatrix = numericMatrix(rangeY);
  if (!X || !yMatrix || yMatrix[0].length !== 1) return valueError();
  try {
    const tree = new DecisionTree();
    const result = tree.fit(X, yMatrix.map((row) => row[0]), options);
    return treeSpill(result, result.predict(X));
  } catch {
    return valueError();
  }
}

const ML_TREE: FunctionImpl = (args) => {
  if (args.length < 2 || args.length > 3) return valueError();
  let options: DecisionTreeOptions | undefined;
  if (args.length === 3) {
    const raw = args[2];
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return valueError();
    const record = raw as Record<string, CellValue>;
    options = {};
    for (const key of ['maxDepth', 'minSamplesSplit', 'minSamplesLeaf'] as const) {
      const value = record[key];
      if (value !== undefined) {
        if (typeof value !== 'number' || !Number.isFinite(value)) return valueError();
        options[key] = value;
      }
    }
    const task = record.task;
    if (task !== undefined) {
      if (task !== 'classification' && task !== 'regression') return valueError();
      options.task = task;
    }
  }
  return mlTree(args[0], args[1], options);
};

/** Convert a Gaussian Naive Bayes fit into the three-row ML.NAIVEBAYES dynamic-array result. */
export function naiveBayesSpill(
  X: number[][],
  y: number[],
  options?: NaiveBayesOptions,
): number[][] {
  const model = new GaussianNB();
  model.fit(X, y, options);
  const predictions = model.predict(X);
  const probabilities = model.predict_proba(X);

  // Compute accuracy on training data
  let correct = 0;
  for (let i = 0; i < y.length; i++) {
    if (predictions[i] === y[i]) correct++;
  }
  const accuracy = correct / y.length;

  return [
    predictions.map((p) => [p]), // row 1: predictions (n_samples x 1)
    [accuracy], // row 2: [accuracy]
    probabilities, // row 3: class probabilities (n_samples x n_classes)
  ];
}

/** Evaluate ML.NAIVEBAYES without requiring a workbook context. */
export function mlNaiveBayes(
  rangeX: RegressionInput,
  rangeY: RegressionInput,
  options?: NaiveBayesOptions,
): number[][] | CellValue {
  const X = numericMatrix(rangeX);
  const yMatrix = numericMatrix(rangeY);
  if (!X || !yMatrix || yMatrix[0].length !== 1) return valueError();
  try {
    return naiveBayesSpill(X, yMatrix.map((row) => row[0]), options);
  } catch {
    return valueError();
  }
}

const ML_NAIVEBAYES: FunctionImpl = (args) => {
  if (args.length < 2 || args.length > 3) return valueError();
  const options = args.length === 3 ? args[2] as NaiveBayesOptions : undefined;
  return mlNaiveBayes(args[0], args[1], options);
};

/** Convert a Holt-Winters forecast into the three-row ML.FORECAST dynamic-array result. */
export function forecastSpill(result: HoltWintersResult, includeFitted: boolean = true): number[][] {
  const rows: number[][] = [];
  // Row 1: forecast values (periods x 1)
  rows.push(result.forecast.map((v) => [v]));
  // Row 2: fitted values (n_samples x 1) if requested
  if (includeFitted) {
    rows.push(result.fitted.map((v) => [v]));
  } else {
    rows.push([]);
  }
  // Row 3: [mse, alpha, beta, gamma]
  rows.push([result.mse, result.params.alpha, result.params.beta, result.params.gamma]);
  return rows;
}

/** Evaluate ML.FORECAST without requiring a workbook context. */
export function mlForecast(
  series: number[] | number[][],
  periods: number,
  seasonalPeriods: number,
  options?: { seasonalityType?: 'additive' | 'multiplicative'; alpha?: number; beta?: number; gamma?: number; optimize?: boolean }
): number[][] | CellValue {
  // Convert series to flat array if it's a matrix
  const flatSeries = Array.isArray(series[0]) ? series.flat() : series;
  
  if (!Array.isArray(flatSeries) || flatSeries.length === 0) return valueError();
  if (!Number.isInteger(periods) || periods < 1) return valueError();
  if (!Number.isInteger(seasonalPeriods) || seasonalPeriods < 2) return valueError();
  
  try {
    const result = holtWinters(flatSeries, periods, seasonalPeriods, options);
    return forecastSpill(result, true);
  } catch {
    return valueError();
  }
}

const ML_FORECAST: FunctionImpl = (args) => {
  if (args.length < 3 || args.length > 4) return valueError();
  const series = args[0];
  const periods = typeof args[1] === 'number' ? args[1] : Number(args[1]);
  const seasonalPeriods = typeof args[2] === 'number' ? args[2] : Number(args[2]);
  if (!Number.isFinite(periods) || !Number.isFinite(seasonalPeriods)) return valueError();
  const options = args.length === 4 ? args[3] as HoltWintersOptions : undefined;
  return mlForecast(series, periods, seasonalPeriods, options);
};

/** Convert a k-nearest-neighbours fit into the two-row ML.KNN dynamic-array result. */
export function knnSpill(result: KNNResult): number[][] {
  return [
    result.predictions.map((prediction) => [prediction]), // row 1: predictions (n_samples x 1)
    [result.score], // row 2: [accuracy | R²]
  ];
}

/** Evaluate ML.KNN without requiring a workbook context. */
export function mlKnn(
  rangeX: RegressionInput,
  rangeY: RegressionInput,
  k?: number,
  options?: KNNOptions,
): number[][] | CellValue {
  const X = numericMatrix(rangeX);
  const yMatrix = numericMatrix(rangeY);
  if (!X || !yMatrix || yMatrix[0].length !== 1) return valueError();
  const neighbours = k === undefined ? undefined : Number(k);
  if (neighbours !== undefined && (!Number.isInteger(neighbours) || neighbours < 1)) return valueError();
  try {
    const merged: KNNOptions = { ...(options ?? {}) };
    if (neighbours !== undefined) merged.k = neighbours;
    return knnSpill(knn(X, yMatrix.map((row) => row[0]), merged));
  } catch {
    return valueError();
  }
}

/** Convert a random forest fit into the three-row ML.FOREST dynamic-array result. */
export function forestSpill(
  result: RandomForestResult,
  predictions: number[],
): number[][] {
  const row2 = result.oobScore !== undefined
    ? [result.score, result.oobScore]
    : [result.score];
  return [
    predictions.map((value) => [value]), // row 1: predictions (n_samples x 1)
    row2, // row 2: [accuracy|R², oobScore?]
    [...result.featureImportances], // row 3: feature importances (1 x n_features)
  ];
}

/** Evaluate ML.FOREST without requiring a workbook context. */
export function mlForest(
  rangeX: RegressionInput,
  rangeY: RegressionInput,
  options?: RandomForestOptions,
): number[][] | CellValue {
  const X = numericMatrix(rangeX);
  const yMatrix = numericMatrix(rangeY);
  if (!X || !yMatrix || yMatrix[0].length !== 1) return valueError();
  try {
    const forest = new RandomForest();
    const result = forest.fit(X, yMatrix.map((row) => row[0]), options);
    return forestSpill(result, result.predict(X));
  } catch {
    return valueError();
  }
}

const ML_FOREST: FunctionImpl = (args) => {
  if (args.length < 2 || args.length > 3) return valueError();
  let options: RandomForestOptions | undefined;
  if (args.length === 3) {
    const raw = args[2];
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return valueError();
    const record = raw as Record<string, CellValue>;
    options = {};
    for (const key of ['n_estimators', 'max_features', 'bootstrap', 'oob_score', 'random_state'] as const) {
      const value = record[key];
      if (value !== undefined) {
        if (key === 'max_features') {
          if (typeof value !== 'number' && value !== 'sqrt' && value !== 'log2') return valueError();
          options[key] = value;
        } else if (key === 'bootstrap' || key === 'oob_score') {
          if (typeof value !== 'boolean') return valueError();
          options[key] = value;
        } else {
          if (typeof value !== 'number' || !Number.isFinite(value)) return valueError();
          options[key] = value;
        }
      }
    }
    // treeOptions
    const treeOptions: DecisionTreeOptions = {};
    for (const key of ['maxDepth', 'minSamplesSplit', 'minSamplesLeaf'] as const) {
      const value = record[key];
      if (value !== undefined) {
        if (typeof value !== 'number' || !Number.isFinite(value)) return valueError();
        treeOptions[key] = value;
      }
    }
    const task = record.task;
    if (task !== undefined) {
      if (task !== 'classification' && task !== 'regression') return valueError();
      treeOptions.task = task;
    }
    if (Object.keys(treeOptions).length > 0) {
      options.treeOptions = treeOptions;
    }
  }
  return mlForest(args[0], args[1], options);
};

const ML_KNN: FunctionImpl = (args) => {
  if (args.length < 2 || args.length > 4) return valueError();
  const k = args.length >= 3 && typeof args[2] === 'number' ? args[2] : undefined;
  const options = args.length === 4 ? args[3] as KNNOptions : undefined;
  return mlKnn(args[0], args[1], k, options);
};

/** Register the machine-learning spreadsheet functions. */
export function registerMLFunctions(registry: FunctionRegistry): void {
  registry.register('ML.REGRESS', ML_REGRESS);
  registry.register('ML.LOGREG', ML_LOGREG);
  registry.register('ML.KMEANS', ML_KMEANS);
  registry.register('ML.TREE', ML_TREE);
  registry.register('ML.NAIVEBAYES', ML_NAIVEBAYES);
  registry.register('ML.FORECAST', ML_FORECAST);
  registry.register('ML.KNN', ML_KNN);
  registry.register('ML.FOREST', ML_FOREST);
}

export default registerMLFunctions;