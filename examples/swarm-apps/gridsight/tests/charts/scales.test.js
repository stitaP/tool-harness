import test from 'node:test';
import assert from 'node:assert/strict';
import { LinearScale, LogScale, TimeScale } from '../../src/charts/scales.js';

test('LinearScale: domain [0,100] range [0,400] maps 50 → 200', () => {
  const scale = new LinearScale([0, 100], [0, 400]);
  assert.equal(scale.map(50), 200);
});

test('LinearScale: map edge cases', () => {
  const scale = new LinearScale([0, 100], [0, 400]);
  assert.equal(scale.map(0), 0);
  assert.equal(scale.map(100), 400);
  assert.equal(scale.map(25), 100);
  assert.equal(scale.map(75), 300);
});

test('LinearScale: reversed range', () => {
  const scale = new LinearScale([0, 100], [400, 0]);
  assert.equal(scale.map(0), 400);
  assert.equal(scale.map(100), 0);
  assert.equal(scale.map(50), 200);
});

test('LinearScale: negative domain', () => {
  const scale = new LinearScale([-100, 100], [0, 400]);
  assert.equal(scale.map(-100), 0);
  assert.equal(scale.map(0), 200);
  assert.equal(scale.map(100), 400);
});

test('LinearScale.ticks(5) returns 5 ticks at positions 0,100,200,300,400', () => {
  const scale = new LinearScale([0, 100], [0, 400]);
  const ticks = scale.ticks(5);
  assert.equal(ticks.length, 5);
  assert.deepEqual(ticks.map(t => t.position), [0, 100, 200, 300, 400]);
  assert.deepEqual(ticks.map(t => t.value), [0, 25, 50, 75, 100]);
  assert.deepEqual(ticks.map(t => t.label), ['0', '25', '50', '75', '100']);
});

test('LinearScale: domain validation - min >= max throws', () => {
  assert.throws(() => new LinearScale([100, 0], [0, 400]), /Domain minimum must be less than maximum/);
  assert.throws(() => new LinearScale([50, 50], [0, 400]), /Domain minimum must be less than maximum/);
});

test('LinearScale: domain validation - non-finite throws', () => {
  assert.throws(() => new LinearScale([0, Infinity], [0, 400]), /Domain values must be finite numbers/);
  assert.throws(() => new LinearScale([NaN, 100], [0, 400]), /Domain values must be finite numbers/);
});

test('LinearScale: range validation - min === max throws', () => {
  assert.throws(() => new LinearScale([0, 100], [200, 200]), /Range minimum must not equal maximum/);
});

test('LinearScale: range validation - non-finite throws', () => {
  assert.throws(() => new LinearScale([0, 100], [0, Infinity]), /Range values must be finite numbers/);
});

test('LinearScale: map validation - non-finite throws', () => {
  const scale = new LinearScale([0, 100], [0, 400]);
  assert.throws(() => scale.map(NaN), /Value must be a finite number/);
  assert.throws(() => scale.map(Infinity), /Value must be a finite number/);
});

test('LogScale: domain [1,1000] range [0,300] maps 10 → 100', () => {
  const scale = new LogScale([1, 1000], [0, 300]);
  assert.equal(scale.map(10), 100);
});

test('LogScale: map edge cases', () => {
  const scale = new LogScale([1, 1000], [0, 300]);
  assert.equal(scale.map(1), 0);
  assert.equal(scale.map(1000), 300);
  assert.equal(scale.map(100), 200);
});

test('LogScale: reversed range', () => {
  const scale = new LogScale([1, 1000], [300, 0]);
  assert.equal(scale.map(1), 300);
  assert.equal(scale.map(1000), 0);
  assert.equal(scale.map(10), 200);
});

test('LogScale: domain [0,100] throws RangeError', () => {
  assert.throws(() => new LogScale([0, 100], [0, 300]), /Log scale domain must be > 0/);
  assert.throws(() => new LogScale([-1, 100], [0, 300]), /Log scale domain must be > 0/);
  assert.throws(() => new LogScale([-10, -1], [0, 300]), /Log scale domain must be > 0/);
});

test('LogScale: map validation - value <= 0 throws', () => {
  const scale = new LogScale([1, 1000], [0, 300]);
  assert.throws(() => scale.map(0), /Log scale value must be > 0/);
  assert.throws(() => scale.map(-1), /Log scale value must be > 0/);
});

test('LogScale: map validation - non-finite throws', () => {
  const scale = new LogScale([1, 1000], [0, 300]);
  assert.throws(() => scale.map(NaN), /Value must be a finite number/);
  assert.throws(() => scale.map(Infinity), /Value must be a finite number/);
});

test('LogScale: ticks generates decade ticks', () => {
  const scale = new LogScale([1, 1000], [0, 300]);
  const ticks = scale.ticks(5);
  assert.ok(ticks.length >= 3);
  assert.ok(ticks.every(t => t.major === true));
  assert.equal(ticks[0].value, 1);
  assert.equal(ticks[ticks.length - 1].value, 1000);
});

test('LogScale: ticks with minor ticks', () => {
  const scale = new LogScale([1, 1000], [0, 300]);
  const ticks = scale.ticks(5, true);
  const majorTicks = ticks.filter(t => t.major);
  const minorTicks = ticks.filter(t => !t.major);
  assert.ok(majorTicks.length >= 3);
  assert.ok(minorTicks.length > 0);
});

test('TimeScale: domain [2024-01-01, 2024-12-31] range [0,500] maps mid-year → 250', () => {
  const start = new Date('2024-01-01');
  const end = new Date('2024-12-31');
  // 2024 is a leap year (366 days), midpoint is at 183 days = July 1 12:00
  const midYear = new Date(start.getTime() + (end.getTime() - start.getTime()) / 2);
  const scale = new TimeScale([start, end], [0, 500]);
  assert.equal(scale.map(midYear), 250);
});

test('TimeScale: map edge cases', () => {
  const start = new Date('2024-01-01');
  const end = new Date('2024-12-31');
  const scale = new TimeScale([start, end], [0, 500]);
  assert.equal(scale.map(start), 0);
  assert.equal(scale.map(end), 500);
});

test('TimeScale: reversed range', () => {
  const start = new Date('2024-01-01');
  const end = new Date('2024-12-31');
  const scale = new TimeScale([start, end], [500, 0]);
  assert.equal(scale.map(start), 500);
  assert.equal(scale.map(end), 0);
});

test('TimeScale: accepts timestamps', () => {
  const start = new Date('2024-01-01').getTime();
  const end = new Date('2024-12-31').getTime();
  const scale = new TimeScale([start, end], [0, 500]);
  const mid = (start + end) / 2;
  assert.equal(scale.map(mid), 250);
});

test('TimeScale: map validation - invalid date throws', () => {
  const scale = new TimeScale([new Date('2024-01-01'), new Date('2024-12-31')], [0, 500]);
  assert.throws(() => scale.map(NaN), /Value must be a valid date or timestamp/);
  assert.throws(() => scale.map('invalid'), /Value must be a valid date or timestamp/);
});

test('TimeScale: ticks generates time-aware ticks', () => {
  const start = new Date('2024-01-01');
  const end = new Date('2024-12-31');
  const scale = new TimeScale([start, end], [0, 500]);
  const ticks = scale.ticks(5);
  assert.ok(ticks.length >= 2);
  assert.ok(ticks.every(t => t.value instanceof Date));
  assert.ok(ticks.every(t => typeof t.label === 'string'));
  assert.ok(ticks.every(t => typeof t.position === 'number'));
});

test('TimeScale: domain validation - min >= max throws', () => {
  const start = new Date('2024-01-01');
  const end = new Date('2024-12-31');
  assert.throws(() => new TimeScale([end, start], [0, 500]), /Domain minimum must be less than maximum/);
});

test('Performance: LinearScale.map() ≤ 0.5µs per call (10000 calls < 5ms)', () => {
  const scale = new LinearScale([0, 100], [0, 400]);
  const iterations = 10000;
  const start = performance.now();
  for (let i = 0; i < iterations; i++) {
    scale.map(i % 100);
  }
  const elapsed = performance.now() - start;
  assert.ok(elapsed < 5, `LinearScale.map() took ${elapsed}ms for ${iterations} calls (expected < 5ms)`);
});

test('Performance: LogScale.map() ≤ 0.5µs per call (10000 calls < 5ms)', () => {
  const scale = new LogScale([1, 1000], [0, 300]);
  const iterations = 10000;
  const start = performance.now();
  for (let i = 0; i < iterations; i++) {
    scale.map(1 + (i % 999));
  }
  const elapsed = performance.now() - start;
  assert.ok(elapsed < 5, `LogScale.map() took ${elapsed}ms for ${iterations} calls (expected < 5ms)`);
});

test('Performance: TimeScale.map() ≤ 0.5µs per call (10000 calls < 5ms)', () => {
  const scale = new TimeScale([new Date('2024-01-01'), new Date('2024-12-31')], [0, 500]);
  const iterations = 10000;
  const start = performance.now();
  for (let i = 0; i < iterations; i++) {
    scale.map(new Date('2024-01-01').getTime() + i * 86400000);
  }
  const elapsed = performance.now() - start;
  assert.ok(elapsed < 5, `TimeScale.map() took ${elapsed}ms for ${iterations} calls (expected < 5ms)`);
});

test('Performance: LinearScale.ticks() ≤ 50µs for 20 ticks', () => {
  const scale = new LinearScale([0, 100], [0, 400]);
  const iterations = 1000;
  const start = performance.now();
  for (let i = 0; i < iterations; i++) {
    scale.ticks(20);
  }
  const elapsed = performance.now() - start;
  const perCall = elapsed / iterations * 1000; // µs
  assert.ok(perCall < 50, `LinearScale.ticks() took ${perCall.toFixed(2)}µs per call (expected < 50µs)`);
});

test('Performance: LogScale.ticks() ≤ 50µs for 20 ticks', () => {
  const scale = new LogScale([1, 1000], [0, 300]);
  const iterations = 1000;
  const start = performance.now();
  for (let i = 0; i < iterations; i++) {
    scale.ticks(20);
  }
  const elapsed = performance.now() - start;
  const perCall = elapsed / iterations * 1000; // µs
  assert.ok(perCall < 50, `LogScale.ticks() took ${perCall.toFixed(2)}µs per call (expected < 50µs)`);
});

test('Performance: TimeScale.ticks() ≤ 50µs for 20 ticks', () => {
  const scale = new TimeScale([new Date('2024-01-01'), new Date('2024-12-31')], [0, 500]);
  const iterations = 1000;
  const start = performance.now();
  for (let i = 0; i < iterations; i++) {
    scale.ticks(20);
  }
  const elapsed = performance.now() - start;
  const perCall = elapsed / iterations * 1000; // µs
  assert.ok(perCall < 50, `TimeScale.ticks() took ${perCall.toFixed(2)}µs per call (expected < 50µs)`);
});

test('Scale base class: domain and range getters/setters', () => {
  const scale = new LinearScale([0, 100], [0, 400]);
  assert.deepEqual(scale.domain, [0, 100]);
  assert.deepEqual(scale.range, [0, 400]);
  
  scale.domain = [0, 200];
  assert.deepEqual(scale.domain, [0, 200]);
  assert.equal(scale.map(100), 200);
  
  scale.range = [0, 800];
  assert.deepEqual(scale.range, [0, 800]);
  assert.equal(scale.map(100), 400);
});

test('Scale base class: setters validate input', () => {
  const scale = new LinearScale([0, 100], [0, 400]);
  assert.throws(() => { scale.domain = [100, 0]; }, /Domain minimum must be less than maximum/);
  assert.throws(() => { scale.range = [200, 200]; }, /Range minimum must not equal maximum/);
});