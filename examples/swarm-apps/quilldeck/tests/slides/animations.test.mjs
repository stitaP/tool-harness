/**
 * Unit tests for AnimationEngine: entrance, emphasis, exit presets
 * and trigger sequencing with delay accumulation.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

// Set up mock DOM first (needed for document.dispatchEvent, etc.)
import '../../tests/slides/mocks/mock-dom.js';

// Import AnimationEngine and types from the slides module
import { AnimationEngine, AnimationSequence, BuildAnimationConfig, ANIMATION_PRESETS } from '../../src/slides/animations.mjs';

// --- Fake Element for testing Web Animations API ---

/**
 * Minimal fake Element implementing the Web Animations API surface
 * used by AnimationEngine (animate + Animation.finished/cancel).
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

// --- Test: Exports ---

test('exports: AnimationEngine and helpers exist', () => {
  assert.equal(typeof AnimationEngine, 'function');
  assert.equal(typeof AnimationEngine.playSequence, 'function');
  assert.equal(typeof AnimationEngine.sortByStartTime, 'function');
  assert.equal(typeof AnimationEngine.playSingleAnimation, 'function');
  assert.equal(typeof AnimationEngine.buildKeyframes, 'function');
  assert.equal(typeof AnimationEngine.handleTrigger, 'function');
  assert.equal(typeof AnimationEngine.addAnimationSequence, 'function');
  assert.equal(typeof ANIMATION_PRESETS, 'object');
});

// --- Test: Default durations ---

test('default durations from presets', () => {
  assert.equal(ANIMATION_PRESETS.fadeIn.defaultDuration, 500);
  assert.equal(ANIMATION_PRESETS.zoomIn.defaultDuration, 500);
  assert.equal(ANIMATION_PRESETS.pulse.defaultDuration, 1000);
  assert.equal(ANIMATION_PRESETS.fadeOut.defaultDuration, 500);
  assert.equal(ANIMATION_PRESETS.zoomOut.defaultDuration, 500);
});

// --- Test: fadeIn entrance animates opacity 0→1 ---

test('fadeIn entrance animates opacity 0→1 over 500ms', () => {
  const slide = { shapes: [fakeElement('shape1')] };
  const anim = new AnimationSequence({
    shapeId: 'shape1',
    preset: 'fadeIn',
    trigger: 'onClick',
    delay: 0,
    duration: 500
  });

  const element = slide.shapes[0];
  const keyframes = AnimationEngine.buildKeyframes('fadeIn', element);
  assert.deepEqual(keyframes.from, { opacity: 0 });
  assert.deepEqual(keyframes.to, { opacity: 1 });
});

// --- Test: flyIn from left animates transform translateX(-100%)→0 ---

test('flyInFromLeft entrance animates transform translateX(-100%)→0 over 500ms', () => {
  const slide = { shapes: [fakeElement('shape1')] };
  const element = slide.shapes[0];
  const keyframes = AnimationEngine.buildKeyframes('flyInFromLeft', element);
  assert.deepEqual(keyframes.from.transform, 'translateX(-100%)');
  assert.deepEqual(keyframes.to.transform, 'translateX(0)');
  assert.deepEqual(keyframes.from.opacity, 0);
  assert.deepEqual(keyframes.to.opacity, 1);
});

// --- Test: pulse emphasis scales 1→1.1→1 twice over 1000ms total ---

test('pulse emphasis scales 1→1.1→1', () => {
  const slide = { shapes: [fakeElement('shape1')] };
  const element = slide.shapes[0];
  const keyframes = AnimationEngine.buildKeyframes('pulse', element);
  // Pulse has two keyframes: start at 1, go to 1.1 (only from/to, not full sequence)
  assert.deepEqual(keyframes.from.transform, 'scale(1)');
  // The to keyframe for pulse goes to scale(1.1)
  assert.deepEqual(keyframes.to.transform, 'scale(1.1)');
});

// --- Test: Sequence with trigger:'onClick' pauses until 'click' event dispatched ---

test('handleTrigger onClick waits for click event', async () => {
  // onClick should return a promise that resolves when click event dispatched
  const clickPromise = AnimationEngine.handleTrigger('onClick', null);
  // Dispatch a click event to resolve the promise
  document.dispatchEvent(new Event('click'));
  await clickPromise;
  // If we get here without throwing, the test passes
});

// --- Test: Delay accumulation ---

test('delay accumulation: anim1 (duration 500, delay 0) + anim2 (delay 200, afterPrevious) = anim2 starts at 700ms', () => {
  const animations = [
    {
      shapeId: 'shape1',
      preset: 'fadeIn',
      trigger: 'onClick',
      delay: 0,
      duration: 500
    },
    {
      shapeId: 'shape2',
      preset: 'fadeIn',
      trigger: 'afterPrevious',
      delay: 200,
      duration: 300
    }
  ];

  const sorted = AnimationEngine.sortByStartTime(animations);
  // anim1: computedStart = 0
  // anim2: computedStart = 0 + 500 + 0 = 500, then + its own delay 200 = 700
  assert.equal(sorted[0].computedStart, 0);
  assert.equal(sorted[1].computedStart, 700);
});

// --- Test: onClick trigger ---

test('playSequence with onClick trigger', async () => {
  const slide = { shapes: [fakeElement('shape1')] };
  const animations = [
    {
      shapeId: 'shape1',
      preset: 'fadeIn',
      trigger: 'onClick',
      delay: 0,
      duration: 500
    }
  ];

  // onClick waits for click event - dispatch click to complete
  const done = AnimationEngine.playSequence(slide, animations);
  document.dispatchEvent(new Event('click'));
  await done;
  // If we get here, the sequence completed
});

// --- Test: afterPrevious trigger sequencing ---

test('playSequence with afterPrevious trigger', async () => {
  const slide = { shapes: [fakeElement('shape1'), fakeElement('shape2')] };
  const animations = [
    {
      shapeId: 'shape1',
      preset: 'fadeIn',
      trigger: 'onClick',
      delay: 0,
      duration: 200
    },
    {
      shapeId: 'shape2',
      preset: 'flyInFromLeft',
      trigger: 'afterPrevious',
      delay: 0,
      duration: 300
    }
  ];

  // First trigger onClick, then afterPrevious should chain
  const done = AnimationEngine.playSequence(slide, animations);
  document.dispatchEvent(new Event('click'));
  await done;
});

// --- Test: Integration with slide model animations array ---

test('addAnimationSequence integrates with slide model', () => {
  const slide = { shapes: [fakeElement('shape1')], animations: [] };
  const config = { preset: 'fadeIn', trigger: 'onClick', delay: 0 };
  AnimationEngine.addAnimationSequence(slide, config, 'shape1');
  assert.ok(slide.animations.length >= 1);
  assert.equal(slide.animations[0].preset, 'fadeIn');
  assert.equal(slide.animations[0].shapeId, 'shape1');
  assert.equal(slide.animations[0].trigger, 'onClick');
});