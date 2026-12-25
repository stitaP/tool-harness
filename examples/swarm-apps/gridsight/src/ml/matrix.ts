/** Small, dependency-free matrix operations used by GridSight's ML methods. */

export type Matrix = number[][];
export type Vector = number[];

export interface QRDecomposition {
  /** Orthogonal m x m matrix. */
  Q: Matrix;
  /** Upper-trapezoidal m x n matrix. */
  R: Matrix;
}

function validateMatrix(a: Matrix, name = 'matrix'): void {
  if (!Array.isArray(a) || a.length === 0 || !Array.isArray(a[0]) || a[0].length === 0) {
    throw new TypeError(`${name} must be a non-empty rectangular matrix`);
  }
  const columns = a[0].length;
  for (const row of a) {
    if (!Array.isArray(row) || row.length !== columns || row.some((value) => !Number.isFinite(value))) {
      throw new TypeError(`${name} must be a rectangular matrix of finite numbers`);
    }
  }
}

function validateVector(b: Vector, length: number): void {
  if (!Array.isArray(b) || b.length !== length || b.some((value) => !Number.isFinite(value))) {
    throw new RangeError('vector length must match the matrix and contain finite numbers');
  }
}

/** Return the product of an m x n matrix and an n x p matrix. */
export function matrixMultiply(a: Matrix, b: Matrix): Matrix {
  validateMatrix(a, 'a');
  validateMatrix(b, 'b');
  if (a[0].length !== b.length) throw new RangeError('inner matrix dimensions must agree');
  return a.map((row) => b[0].map((_, column) => {
    let sum = 0;
    for (let k = 0; k < b.length; k++) sum += row[k] * b[k][column];
    return sum;
  }));
}

/** Return a new matrix with rows and columns exchanged. */
export function transpose(a: Matrix): Matrix {
  validateMatrix(a);
  return a[0].map((_, column) => a.map((row) => row[column]));
}

/**
 * Compute a full QR decomposition using Householder reflections.
 * Q is orthogonal, R is upper trapezoidal, and Q * R equals the input.
 */
export function qrDecomposition(a: Matrix): QRDecomposition {
  validateMatrix(a);
  const m = a.length;
  const n = a[0].length;
  const R = a.map((row) => [...row]);
  const Q: Matrix = Array.from({ length: m }, (_, row) =>
    Array.from({ length: m }, (_, column) => row === column ? 1 : 0));

  for (let k = 0; k < Math.min(m - 1, n); k++) {
    let norm = 0;
    for (let i = k; i < m; i++) norm = Math.hypot(norm, R[i][k]);
    if (norm === 0) continue;

    // Choosing this sign avoids cancellation when forming the reflector.
    const alpha = R[k][k] >= 0 ? -norm : norm;
    const v = Array<number>(m).fill(0);
    for (let i = k; i < m; i++) v[i] = R[i][k];
    v[k] -= alpha;
    let vtv = 0;
    for (let i = k; i < m; i++) vtv += v[i] * v[i];
    if (vtv === 0) continue;

    // R := H R, without explicitly constructing the Householder matrix.
    for (let j = k; j < n; j++) {
      let dot = 0;
      for (let i = k; i < m; i++) dot += v[i] * R[i][j];
      const scale = 2 * dot / vtv;
      for (let i = k; i < m; i++) R[i][j] -= scale * v[i];
    }
    // Q := Q H (the reflectors are symmetric).
    for (let j = 0; j < m; j++) {
      let dot = 0;
      for (let i = k; i < m; i++) dot += Q[j][i] * v[i];
      const scale = 2 * dot / vtv;
      for (let i = k; i < m; i++) Q[j][i] -= scale * v[i];
    }
    R[k][k] = alpha;
    for (let i = k + 1; i < m; i++) R[i][k] = 0;
  }
  return { Q, R };
}

/** Solve a square system A x = b through QR and back substitution. */
export function solveLinearSystem(a: Matrix, b: Vector): Vector {
  validateMatrix(a, 'a');
  if (a.length !== a[0].length) throw new RangeError('a must be square');
  validateVector(b, a.length);
  const { Q, R } = qrDecomposition(a);
  const n = a.length;
  const qty = Array<number>(n).fill(0);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) qty[i] += Q[j][i] * b[j];
  }
  const x = Array<number>(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    if (Math.abs(R[i][i]) <= Number.EPSILON * Math.max(1, R[0][0])) {
      throw new RangeError('matrix is singular or rank deficient');
    }
    let sum = qty[i];
    for (let j = i + 1; j < n; j++) sum -= R[i][j] * x[j];
    x[i] = sum / R[i][i];
  }
  return x;
}

/** Compute a square matrix determinant from the diagonal of its QR factor. */
export function determinant(a: Matrix): number {
  validateMatrix(a);
  if (a.length !== a[0].length) throw new RangeError('matrix must be square');
  const { R } = qrDecomposition(a);
  // Every Householder reflection has determinant -1; the loop applies
  // min(m - 1, n) reflections, hence (-1)^(n - 1) for a square matrix.
  let result = a.length % 2 === 0 ? -1 : 1;
  for (let i = 0; i < a.length; i++) result *= R[i][i];
  return result === 0 ? 0 : result;
}
