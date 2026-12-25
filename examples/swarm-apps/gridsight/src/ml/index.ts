// Barrel for the pure-logic ML domain (src/ml/). No browser APIs.
// Spec (design/gridsight-design.md §6): methods in src/ml/ power spreadsheet functions
// =ML.REGRESS(...), =ML.KMEANS(...), =ML.FORECAST(...).
//
// Merge note (US01012): this barrel keeps BOTH the main-branch ML surface
// (matrix/QR, tree, naive Bayes, KNN, Holt-Winters) and the US01012 pure-logic
// helpers (forecast, logistic/kmeans/regression result aliases).
export {
  matrixMultiply,
  transpose,
  qrDecomposition,
  solveLinearSystem,
  determinant,
  type Matrix,
  type Vector,
  type QRDecomposition,
} from './matrix.ts';
export {
  linearRegression,
  multipleRegression,
  type RegressionResult,
} from './regression.ts';
export {
  logisticRegression,
  predictProbabilities,
  sigmoid,
  featureStatistics,
  standardizeFeatures,
  type LogisticRegressionOptions,
  type LogisticRegressionResult,
  type LogisticResult,
} from './logistic.ts';
export {
  kmeans,
  type KMeansOptions,
  type KMeansResult,
} from './kmeans.ts';
export {
  DecisionTree,
  type DecisionTreeOptions,
  type DecisionTreeResult,
  type TreeNode,
} from './tree.ts';
export {
  RandomForest,
  type RandomForestOptions,
  type RandomForestResult,
} from './forest.ts';
export {
  GaussianNB,
  gaussianNB,
  type NaiveBayesOptions,
  type GaussianNBResult,
} from './naivebayes.ts';
export {
  holtWinters,
  calculateMAPE,
  type HoltWintersOptions,
  type HoltWintersResult,
} from './forecast.ts';
export {
  forecast,
  type ForecastResult,
} from './forecast.ts';
export {
  KNN,
  knn,
  knnDistance,
  detectKNNTask,
  rSquared,
  type KNNOptions,
  type KNNResult,
  type KNNMetric,
  type KNNWeights,
  type KNNTieBreak,
  type KNNTask,
} from './knn.ts';
export {
  mlRegress,
  regressionSpill,
  mlLogreg,
  logisticSpill,
  mlKmeans,
  kmeansSpill,
  mlTree,
  treeSpill,
  mlNaiveBayes,
  naiveBayesSpill,
  mlForecast,
  forecastSpill,
  mlKnn,
  knnSpill,
  mlForest,
  forestSpill,
  registerMLFunctions,
} from './functions.ts';
