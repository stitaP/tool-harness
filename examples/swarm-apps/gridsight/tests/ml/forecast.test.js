import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { holtWinters, calculateMAPE, forecast } from '../../src/ml/forecast.ts';
import { mlForecast, forecastSpill, registerMLFunctions } from '../../src/ml/functions.ts';
import { FunctionRegistry } from '../../src/formula/function-registry.ts';

const TOLERANCE = 1e-4;
function close(actual, expected, tolerance = TOLERANCE) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} != ${expected} (tolerance ${tolerance})`);
}
function closeVector(actual, expected, tolerance = TOLERANCE) {
  assert.equal(actual.length, expected.length);
  actual.forEach((value, index) => close(value, expected[index], tolerance));
}

test('holtWinters validates input', () => {
  assert.throws(() => holtWinters([], 12, 12), TypeError);
  assert.throws(() => holtWinters([1, 2, 3], 0, 12), RangeError);
  assert.throws(() => holtWinters([1, 2, 3], 12, 1), RangeError);
  assert.throws(() => holtWinters([1, 2, 3], 12, 12), RangeError); // need at least 2 cycles
  assert.throws(() => holtWinters([1, NaN, 3], 12, 12), RangeError);
  assert.throws(() => holtWinters([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24], 12, 12, { seasonalityType: 'invalid' }), RangeError);
  assert.throws(() => holtWinters([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24], 12, 12, { alpha: 0 }), RangeError);
  assert.throws(() => holtWinters([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24], 12, 12, { alpha: 1.5 }), RangeError);
  assert.throws(() => holtWinters([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24], 12, 12, { beta: 0 }), RangeError);
  assert.throws(() => holtWinters([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24], 12, 12, { gamma: 0 }), RangeError);
});

test('holtWinters additive seasonality on simple trend + seasonality', () => {
  // Generate 24 points with trend + additive seasonality (period=4)
  // y = 10 + 0.5*t + seasonal[t%4] where seasonal = [2, -1, -2, 1]
  const series = [];
  const seasonalPattern = [2, -1, -2, 1];
  for (let t = 0; t < 24; t++) {
    series.push(10 + 0.5 * t + seasonalPattern[t % 4]);
  }
  
  const result = holtWinters(series, 4, 4, { seasonalityType: 'additive', alpha: 0.3, beta: 0.1, gamma: 0.1 });
  
  // Check structure
  assert.equal(result.forecast.length, 4);
  assert.equal(result.fitted.length, 24);
  assert.equal(result.seasonal.length, 4);
  assert.ok(typeof result.level === 'number');
  assert.ok(typeof result.trend === 'number');
  assert.ok(typeof result.mse === 'number');
  assert.ok(result.mse >= 0);
  assert.equal(result.params.alpha, 0.3);
  assert.equal(result.params.beta, 0.1);
  assert.equal(result.params.gamma, 0.1);
  
  // Forecast should follow the pattern
  // Next 4 points (t=24,25,26,27) should be around 22+2, 22.5-1, 23-2, 23.5+1 = 24, 21.5, 21, 24.5
  close(result.forecast[0], 24, 2);
  close(result.forecast[1], 21.5, 2);
  close(result.forecast[2], 21, 2);
  close(result.forecast[3], 24.5, 2);
});

test('holtWinters multiplicative seasonality on simple trend * seasonality', () => {
  // Generate 24 points with trend * multiplicative seasonality (period=4)
  // y = (10 + 0.5*t) * seasonal[t%4] where seasonal = [1.2, 0.9, 0.8, 1.1]
  const series = [];
  const seasonalPattern = [1.2, 0.9, 0.8, 1.1];
  for (let t = 0; t < 24; t++) {
    series.push((10 + 0.5 * t) * seasonalPattern[t % 4]);
  }
  
  const result = holtWinters(series, 4, 4, { seasonalityType: 'multiplicative', alpha: 0.3, beta: 0.1, gamma: 0.1 });
  
  // Check structure
  assert.equal(result.forecast.length, 4);
  assert.equal(result.fitted.length, 24);
  assert.equal(result.seasonal.length, 4);
  assert.ok(typeof result.level === 'number');
  assert.ok(typeof result.trend === 'number');
  assert.ok(typeof result.mse === 'number');
  assert.ok(result.mse >= 0);
  assert.equal(result.params.alpha, 0.3);
  assert.equal(result.params.beta, 0.1);
  assert.equal(result.params.gamma, 0.1);
  
  // Forecast should follow the pattern
  // Next 4 points (t=24,25,26,27) base = 22, 22.5, 23, 23.5
  // * seasonal = 26.4, 20.25, 18.4, 25.85
  close(result.forecast[0], 26.4, 2);
  close(result.forecast[1], 20.25, 2);
  close(result.forecast[2], 18.4, 2);
  close(result.forecast[3], 25.85, 2);
});

test('holtWinters with optimize=true finds reasonable parameters', () => {
  // Simple series with known pattern
  const series = [];
  const seasonalPattern = [2, -1, -2, 1];
  for (let t = 0; t < 24; t++) {
    series.push(10 + 0.5 * t + seasonalPattern[t % 4]);
  }
  
  const result = holtWinters(series, 4, 4, { seasonalityType: 'additive', optimize: true });
  
  // Check structure
  assert.equal(result.forecast.length, 4);
  assert.equal(result.fitted.length, 24);
  assert.ok(result.params.alpha > 0 && result.params.alpha <= 1);
  assert.ok(result.params.beta > 0 && result.params.beta <= 1);
  assert.ok(result.params.gamma > 0 && result.params.gamma <= 1);
  assert.ok(result.mse >= 0);
});

test('Airline passengers dataset - multiplicative seasonality', () => {
  const fixture = JSON.parse(readFileSync(new URL('./fixtures/air-passengers.json', import.meta.url), 'utf8'));
  const series = fixture.series;
  
  assert.equal(series.length, 144); // 12 years * 12 months
  
  // Forecast 12 months ahead with multiplicative seasonality (period=12)
  const result = holtWinters(series, 12, 12, { 
    seasonalityType: 'multiplicative', 
    alpha: 0.3, 
    beta: 0.1, 
    gamma: 0.1 
  });
  
  // Check structure
  assert.equal(result.forecast.length, 12);
  assert.equal(result.fitted.length, 144);
  assert.equal(result.seasonal.length, 12);
  assert.ok(typeof result.mse === 'number');
  assert.ok(result.mse >= 0);
  
  // MSE threshold: < 1000
  assert.ok(result.mse < 1000, `MSE ${result.mse} should be < 1000`);
  
  // MAPE threshold: < 10%
  const mape = calculateMAPE(series, result.fitted);
  assert.ok(mape < 10, `MAPE ${mape}% should be < 10%`);
  
  // Forecast values should be positive and reasonable (around 400-600 range)
  result.forecast.forEach((value) => {
    assert.ok(value > 0, 'Forecast should be positive');
    assert.ok(value < 1000, 'Forecast should be reasonable');
  });
});

test('Airline passengers dataset - with optimization', () => {
  const fixture = JSON.parse(readFileSync(new URL('./fixtures/air-passengers.json', import.meta.url), 'utf8'));
  const series = fixture.series;
  
  const result = holtWinters(series, 12, 12, { 
    seasonalityType: 'multiplicative', 
    optimize: true 
  });
  
  // Check structure
  assert.equal(result.forecast.length, 12);
  assert.equal(result.fitted.length, 144);
  assert.equal(result.seasonal.length, 12);
  assert.ok(typeof result.mse === 'number');
  assert.ok(result.mse >= 0);
  
  // Optimized MSE should be <= non-optimized (or at least reasonable)
  assert.ok(result.mse < 1500, `Optimized MSE ${result.mse} should be reasonable`);
  
  // Parameters should be in valid range
  assert.ok(result.params.alpha > 0 && result.params.alpha <= 1);
  assert.ok(result.params.beta > 0 && result.params.beta <= 1);
  assert.ok(result.params.gamma > 0 && result.params.gamma <= 1);
});

test('calculateMAPE works correctly', () => {
  const actual = [100, 200, 300, 400];
  const predicted = [110, 190, 330, 380];
  // MAPE = (10/100 + 10/200 + 30/300 + 20/400) / 4 * 100 = (0.1 + 0.05 + 0.1 + 0.05) / 4 * 100 = 7.5%
  const mape = calculateMAPE(actual, predicted);
  close(mape, 7.5, 0.01);
  
  // With zero in actual
  const actualWithZero = [100, 0, 300];
  const predictedWithZero = [110, 50, 330];
  // Should skip the zero: (10/100 + 30/300) / 2 * 100 = (0.1 + 0.1) / 2 * 100 = 10%
  const mapeZero = calculateMAPE(actualWithZero, predictedWithZero);
  close(mapeZero, 10, 0.01);
  
  // All zeros
  const allZero = [0, 0, 0];
  const predAllZero = [10, 20, 30];
  assert.equal(calculateMAPE(allZero, predAllZero), Infinity);
});

test('mlForecast function works correctly', () => {
  const series = [];
  const seasonalPattern = [2, -1, -2, 1];
  for (let t = 0; t < 24; t++) {
    series.push(10 + 0.5 * t + seasonalPattern[t % 4]);
  }
  
  const spill = mlForecast(series, 4, 4, { seasonalityType: 'additive' });
  
  // Check spill structure: 3 rows
  assert.equal(spill.length, 3);
  
  // Row 1: forecast (4 x 1)
  assert.equal(spill[0].length, 4);
  spill[0].forEach((row) => {
    assert.equal(row.length, 1);
    assert.ok(typeof row[0] === 'number');
  });
  
  // Row 2: fitted (24 x 1)
  assert.equal(spill[1].length, 24);
  spill[1].forEach((row) => {
    assert.equal(row.length, 1);
    assert.ok(typeof row[0] === 'number');
  });
  
  // Row 3: [mse, alpha, beta, gamma]
  assert.equal(spill[2].length, 4);
  assert.ok(typeof spill[2][0] === 'number'); // mse
  assert.ok(typeof spill[2][1] === 'number'); // alpha
  assert.ok(typeof spill[2][2] === 'number'); // beta
  assert.ok(typeof spill[2][3] === 'number'); // gamma
});

test('mlForecast handles matrix input (column vector)', () => {
  const series = [[10], [12], [13], [11], [14], [16], [17], [15], [18], [20], [21], [19]];
  
  const spill = mlForecast(series, 4, 4, { seasonalityType: 'additive' });
  
  assert.equal(spill.length, 3);
  assert.equal(spill[0].length, 4);
  assert.equal(spill[1].length, 12);
  assert.equal(spill[2].length, 4);
});

test('mlForecast validates input', () => {
  assert.equal(mlForecast([], 12, 12), '#VALUE!');
  assert.equal(mlForecast([1, 2, 3], 0, 12), '#VALUE!');
  assert.equal(mlForecast([1, 2, 3], 12, 1), '#VALUE!');
  assert.equal(mlForecast([1, 2, 3], 12, 12), '#VALUE!'); // need at least 2 cycles
  assert.equal(mlForecast([1, NaN, 3], 12, 12), '#VALUE!');
  assert.equal(mlForecast('not an array', 12, 12), '#VALUE!');
});

test('forecastSpill creates correct structure', () => {
  const mockResult = {
    forecast: [100, 110, 120],
    fitted: [90, 95, 100, 105],
    level: 100,
    trend: 5,
    seasonal: [2, -1, -2, 1],
    mse: 25,
    params: { alpha: 0.3, beta: 0.1, gamma: 0.1 }
  };
  
  const spill = forecastSpill(mockResult, true);
  
  assert.equal(spill.length, 3);
  assert.equal(spill[0].length, 3); // 3 forecasts
  assert.equal(spill[1].length, 4); // 4 fitted
  assert.equal(spill[2].length, 4); // [mse, alpha, beta, gamma]
  
  close(spill[2][0], 25);
  close(spill[2][1], 0.3);
  close(spill[2][2], 0.1);
  close(spill[2][3], 0.1);
});

test('forecastSpill without fitted values', () => {
  const mockResult = {
    forecast: [100, 110, 120],
    fitted: [90, 95, 100, 105],
    level: 100,
    trend: 5,
    seasonal: [2, -1, -2, 1],
    mse: 25,
    params: { alpha: 0.3, beta: 0.1, gamma: 0.1 }
  };
  
  const spill = forecastSpill(mockResult, false);
  
  assert.equal(spill.length, 3);
  assert.equal(spill[0].length, 3);
  assert.equal(spill[1].length, 0); // empty when not included
  assert.equal(spill[2].length, 4);
});

test('ML.FORECAST is registered case-insensitively and validates input', () => {
  const registry = new FunctionRegistry();
  registerMLFunctions(registry);
  assert.ok(registry.has('ml.forecast'));
  
  const implementation = registry.get('ML.FORECAST');
  
  // Valid call
  const series = [];
  const seasonalPattern = [2, -1, -2, 1];
  for (let t = 0; t < 24; t++) {
    series.push(10 + 0.5 * t + seasonalPattern[t % 4]);
  }
  const result = implementation([series, 4, 4], {});
  assert.equal(result.length, 3);
  assert.equal(result[0].length, 4);
  assert.equal(result[1].length, 24);
  assert.equal(result[2].length, 4);
  
  // Invalid: wrong number of args
  assert.equal(implementation([[1], [2]], {}), '#VALUE!');
  assert.equal(implementation([series, 4], {}), '#VALUE!');
  assert.equal(implementation([series, 4, 4, 4, 4], {}), '#VALUE!');
  
  // Invalid: bad series
  assert.equal(mlForecast([[1, 'bad'], [2, 3]], 4, 4), '#VALUE!');
  assert.equal(mlForecast([1, 2, 3], 4, 4), '#VALUE!'); // too short
  assert.equal(mlForecast([1, 2, 3, 4, 5, 6, 7], 4, 4), '#VALUE!'); // too short for period 4 (need 8)
  
  // Invalid: bad periods/seasonalPeriods
  assert.equal(mlForecast(series, 'bad', 4), '#VALUE!');
  assert.equal(mlForecast(series, 4, 'bad'), '#VALUE!');
  assert.equal(mlForecast(series, -1, 4), '#VALUE!');
  assert.equal(mlForecast(series, 4, -1), '#VALUE!');
});

test('holtWinters produces deterministic results with same parameters', () => {
  const series = [];
  const seasonalPattern = [2, -1, -2, 1];
  for (let t = 0; t < 24; t++) {
    series.push(10 + 0.5 * t + seasonalPattern[t % 4]);
  }
  
  const result1 = holtWinters(series, 4, 4, { seasonalityType: 'additive', alpha: 0.3, beta: 0.1, gamma: 0.1 });
  const result2 = holtWinters(series, 4, 4, { seasonalityType: 'additive', alpha: 0.3, beta: 0.1, gamma: 0.1 });
  
  closeVector(result1.forecast, result2.forecast);
  closeVector(result1.fitted, result2.fitted);
  close(result1.level, result2.level);
  close(result1.trend, result2.trend);
  closeVector(result1.seasonal, result2.seasonal);
  close(result1.mse, result2.mse);
});

test('holtWinters additive and multiplicative give different results', () => {
  const series = [];
  const seasonalPattern = [1.2, 0.9, 0.8, 1.1];
  for (let t = 0; t < 24; t++) {
    series.push((10 + 0.5 * t) * seasonalPattern[t % 4]);
  }
  
  const additiveResult = holtWinters(series, 4, 4, { seasonalityType: 'additive', alpha: 0.3, beta: 0.1, gamma: 0.1 });
  const multiplicativeResult = holtWinters(series, 4, 4, { seasonalityType: 'multiplicative', alpha: 0.3, beta: 0.1, gamma: 0.1 });
  
  // Results should differ
  let differs = false;
  for (let i = 0; i < 4; i++) {
    if (Math.abs(additiveResult.forecast[i] - multiplicativeResult.forecast[i]) > 0.1) {
      differs = true;
      break;
    }
  }
  assert.ok(differs, 'Additive and multiplicative should give different forecasts');
});
// --- pure-logic API (US01012) -------------------------------------------------
// Merge note (US01012): the checks below exercise the simple additive
// `forecast()` helper of src/ml/forecast.ts in plain Node.js.

test('forecast extrapolates a seasonal series', () => {
  // Season length 4, repeating pattern with a mild upward trend.
  const series = [10, 12, 14, 16, 11, 13, 15, 17, 12, 14, 16, 18];
  const result = forecast(series, 4, { seasonLength: 4 });
  assert.equal(result.fitted.length, series.length);
  assert.equal(result.forecast.length, 4);
  for (const value of result.forecast) {
    assert.ok(Number.isFinite(value), `forecast value must be finite, got ${value}`);
  }
  assert.equal(result.alpha, 0.5);
  assert.equal(result.beta, 0.3);
  assert.equal(result.gamma, 0.3);
});

test('forecast continues an upward trend', () => {
  // Season length 4 with a seasonal offset and a steady upward trend.
  const seasonal = [0, 2, 4, 6];
  const series = [];
  for (let i = 0; i < 12; i++) series.push(100 + i * 2 + seasonal[i % 4]);
  const result = forecast(series, 3, { seasonLength: 4 });
  assert.ok(result.forecast[2] > result.forecast[0], 'forecast should keep rising');
  assert.ok(result.forecast[0] > series[series.length - 1] - 10, 'forecast should stay near the trend');
  assert.ok(result.forecast[0] < series[series.length - 1] + 10, 'forecast should stay near the trend');
});

test('forecast validates its input', () => {
  assert.throws(() => forecast([1, 2, 3], 2, { seasonLength: 4 }), /at least 8 points/);
  assert.throws(() => forecast([1, 2, 3, 4, 5, 6, 7, 8], 0), /periods must be >= 1/);
});
