/**
 * Unit tests for slide transitions: fade, push, zoom.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  TransitionEngine,
  clampDuration,
  normalizeTransition,
  buildKeyframes,
  setSlideTransition,
  getSlideTransition,
  DEFAULT_TRANSITION_DURATION,
  MIN_TRANSITION_DURATION,
  MAX_TRANSITION_DURATION
} from '../../src/slides/transitions.mjs';
import { Slide } from '../../src/slides/model.mjs';

/**
 * Minimal fake Element implementing the Web Animations API surface
 * used by TransitionEngine (animate + Animation.finished/cancel).
 */
function fakeElement(name) {
  return {
    name,
    animations: [],
    animate(keyframes, options) {
      const anim = {
        keyframes,
        options,
        cancelled: false,
        cancel() { this.cancelled = true; },
        finished: Promise.resolve()
      };
      this.animations.push(anim);
      return anim;
    }
  };
}

test('exports: TransitionEngine and helpers exist', () => {
  assert.equal(typeof TransitionEngine, 'function');
  assert.equal(typeof clampDuration, 'function');
  assert.equal(typeof normalizeTransition, 'function');
  assert.equal(typeof buildKeyframes, 'function');
  assert.equal(typeof setSlideTransition, 'function');
  assert.equal(typeof getSlideTransition, 'function');
});

test('default duration is 300ms, clamp range is 0-5000ms', () => {
  assert.equal(DEFAULT_TRANSITION_DURATION, 300);
  assert.equal(MIN_TRANSITION_DURATION, 0);
  assert.equal(MAX_TRANSITION_DURATION, 5000);
});

test('clampDuration clamps to 0-5000ms', () => {
  assert.equal(clampDuration(300), 300);
  assert.equal(clampDuration(-50), 0);
  assert.equal(clampDuration(99999), 5000);
  assert.equal(clampDuration(0), 0);
  assert.equal(clampDuration(5000), 5000);
  assert.equal(clampDuration(NaN), 300, 'NaN falls back to default');
});

test('normalizeTransition applies defaults and clamps duration', () => {
  assert.deepEqual(normalizeTransition({ type: 'fade' }), { type: 'fade', duration: 300, direction: 'left' });
  assert.deepEqual(normalizeTransition({ type: 'push', duration: 10000, direction: 'right' }), { type: 'push', duration: 5000, direction: 'right' });
  assert.deepEqual(normalizeTransition(), { type: 'fade', duration: 300, direction: 'left' });
});

test('fade transition animates opacity 1→0 (from) and 0→1 (to)', async () => {
  const engine = new TransitionEngine();
  const from = fakeElement('from');
  const to = fakeElement('to');

  const result = engine.play(from, to, { type: 'fade', duration: 300 });
  assert.ok(result instanceof Promise, 'play() must return a Promise');
  await result;

  assert.equal(from.animations.length, 1);
  assert.equal(to.animations.length, 1);
  assert.deepEqual(from.animations[0].keyframes, [{ opacity: 1 }, { opacity: 0 }]);
  assert.deepEqual(to.animations[0].keyframes, [{ opacity: 0 }, { opacity: 1 }]);
  assert.equal(from.animations[0].options.duration, 300);
  assert.equal(to.animations[0].options.duration, 300);
});

test('push transition direction left: fromSlide -100%, toSlide 100%→0', async () => {
  const engine = new TransitionEngine();
  const from = fakeElement('from');
  const to = fakeElement('to');

  await engine.play(from, to, { type: 'push', duration: 300, direction: 'left' });

  assert.deepEqual(from.animations[0].keyframes, [
    { transform: 'translateX(0%)', opacity: 1 },
    { transform: 'translateX(-100%)', opacity: 1 }
  ]);
  assert.deepEqual(to.animations[0].keyframes, [
    { transform: 'translateX(100%)', opacity: 1 },
    { transform: 'translateX(0%)', opacity: 1 }
  ]);
});

test('push transition direction right uses +100% / -100% on X', async () => {
  const engine = new TransitionEngine();
  const from = fakeElement('from');
  const to = fakeElement('to');

  await engine.play(from, to, { type: 'push', duration: 300, direction: 'right' });

  assert.deepEqual(from.animations[0].keyframes[1], { transform: 'translateX(100%)', opacity: 1 });
  assert.deepEqual(to.animations[0].keyframes[0], { transform: 'translateX(-100%)', opacity: 1 });
});

test('push transition direction up/down uses translateY ±100%', async () => {
  const engine = new TransitionEngine();
  const from = fakeElement('from');
  const to = fakeElement('to');

  await engine.play(from, to, { type: 'push', duration: 300, direction: 'up' });
  assert.deepEqual(from.animations[0].keyframes[1], { transform: 'translateY(-100%)', opacity: 1 });
  assert.deepEqual(to.animations[0].keyframes[0], { transform: 'translateY(100%)', opacity: 1 });

  const from2 = fakeElement('from2');
  const to2 = fakeElement('to2');
  await engine.play(from2, to2, { type: 'push', duration: 300, direction: 'down' });
  assert.deepEqual(from2.animations[0].keyframes[1], { transform: 'translateY(100%)', opacity: 1 });
  assert.deepEqual(to2.animations[0].keyframes[0], { transform: 'translateY(-100%)', opacity: 1 });
});

test('zoom transition: fromSlide 1→1.2 fade out, toSlide 0.8→1 fade in', async () => {
  const engine = new TransitionEngine();
  const from = fakeElement('from');
  const to = fakeElement('to');

  await engine.play(from, to, { type: 'zoom', duration: 300 });

  assert.deepEqual(from.animations[0].keyframes, [
    { transform: 'scale(1)', opacity: 1 },
    { transform: 'scale(1.2)', opacity: 0 }
  ]);
  assert.deepEqual(to.animations[0].keyframes, [
    { transform: 'scale(0.8)', opacity: 0 },
    { transform: 'scale(1)', opacity: 1 }
  ]);
});

test('duration is clamped to 0-5000ms during playback', async () => {
  const engine = new TransitionEngine();
  const from = fakeElement('from');
  const to = fakeElement('to');

  await engine.play(from, to, { type: 'fade', duration: 60000 });
  assert.equal(from.animations[0].options.duration, 5000);

  const from2 = fakeElement('from2');
  const to2 = fakeElement('to2');
  await engine.play(from2, to2, { type: 'fade', duration: -10 });
  assert.equal(from2.animations[0].options.duration, 0);
});

test('play() resolves on complete and cleans up active animations', async () => {
  const engine = new TransitionEngine();
  const from = fakeElement('from');
  const to = fakeElement('to');

  await engine.play(from, to, { type: 'fade', duration: 300 });
  assert.equal(engine.activeAnimations.length, 0, 'animations cleaned after finish');
  assert.ok(from.animations[0].cancelled, 'finished animation cancelled in cleanup');
});

test('cleanup() cancels active animations on demand', async () => {
  const engine = new TransitionEngine();
  const from = fakeElement('from');
  const to = fakeElement('to');

  // Never-resolving animation to simulate in-flight playback
  from.animate = (kf, opts) => {
    const anim = { keyframes: kf, options: opts, cancelled: false, cancel() { this.cancelled = true; }, finished: new Promise(() => {}) };
    from.animations.push(anim);
    return anim;
  };
  to.animate = from.animate.bind(to);

  const pending = engine.play(from, to, { type: 'fade', duration: 300 });
  assert.equal(engine.activeAnimations.length, 2);
  engine.cleanup();
  assert.equal(engine.activeAnimations.length, 0);
  assert.ok(from.animations[0].cancelled);
  // `pending` intentionally never resolves (in-flight playback); do not await it.
  void pending;
});

test('buildKeyframes covers all types and roles', () => {
  for (const type of ['fade', 'push', 'zoom']) {
    for (const role of ['from', 'to']) {
      const kf = buildKeyframes(type, role, 'left');
      assert.ok(kf.from && kf.to, `${type}/${role} has from and to keyframes`);
    }
  }
});

test('per-slide transition setting persists in slide model', () => {
  const slide = new Slide({ layout: 'blank' });
  assert.equal(slide.transition, null, 'default is null');

  const stored = setSlideTransition(slide, { type: 'zoom', duration: 450, direction: 'up' });
  assert.deepEqual(stored, { type: 'zoom', duration: 450, direction: 'up' });
  assert.deepEqual(slide.transition, stored);

  // Persists through JSON round-trip
  const restored = Slide.fromJSON(JSON.parse(JSON.stringify(slide)));
  assert.deepEqual(restored.transition, { type: 'zoom', duration: 450, direction: 'up' });

  // getSlideTransition returns stored config, or fade default when unset
  assert.deepEqual(getSlideTransition(slide), { type: 'zoom', duration: 450, direction: 'up' });
  const plain = new Slide({ layout: 'blank' });
  assert.deepEqual(getSlideTransition(plain), { type: 'fade', duration: 300, direction: 'left' });
});

test('setSlideTransition clamps out-of-range duration', () => {
  const slide = new Slide({ layout: 'blank' });
  const stored = setSlideTransition(slide, { type: 'push', duration: 99999 });
  assert.equal(stored.duration, 5000);
});
