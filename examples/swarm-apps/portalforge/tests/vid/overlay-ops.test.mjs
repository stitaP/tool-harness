import test from 'node:test';
import assert from 'node:assert/strict';

import {
  OVERLAY_TYPES,
  TRANSFORM_PROPERTIES,
  createOverlayClip,
  createOverlayTimeline,
  findOverlayClip,
  isOverlayType,
  serializeOverlay,
  validateOverlayClip,
} from '../../src/vid/overlay-model.mjs';

import {
  addKeyframe,
  addOverlay,
  interpolateKeyframes,
  serializeOverlayClip,
  serializeOverlayClipJson,
} from '../../src/vid/overlay-ops.mjs';

function baseTimeline() {
  return createOverlayTimeline();
}

test('overlay track accepts the 7 overlay types with type-specific properties', () => {
  assert.deepEqual([...OVERLAY_TYPES], [
    'zoom-pan',
    'cursor-highlight',
    'click-ring',
    'callout',
    'text',
    'lower-third',
    'blur-region',
  ]);
  for (const type of OVERLAY_TYPES) {
    assert.equal(isOverlayType(type), true);
  }

  const timeline = baseTimeline();
  const withText = addOverlay(timeline, 'text', { text: 'Hello', x: 10, y: 20, duration: 2 });
  const textClip = withText.tracks.find((t) => t.type === 'overlay').clips[0];
  assert.equal(textClip.overlayType, 'text');
  assert.equal(textClip.props.text, 'Hello');
  assert.equal(validateOverlayClip(textClip).valid, true);

  const withCursor = addOverlay(timeline, 'cursor-highlight', {
    x: 100,
    y: 200,
    radius: 12,
    duration: 1.5,
  });
  const cursorClip = withCursor.tracks.find((t) => t.type === 'overlay').clips[0];
  assert.deepEqual(
    { x: cursorClip.props.x, y: cursorClip.props.y, radius: cursorClip.props.radius, duration: cursorClip.props.duration },
    { x: 100, y: 200, radius: 12, duration: 1.5 },
  );
  assert.equal(validateOverlayClip(cursorClip).valid, true);

  const withBlur = addOverlay(timeline, 'blur-region', { x: 100, y: 100, w: 200, h: 50 });
  const blurClip = withBlur.tracks.find((t) => t.type === 'overlay').clips[0];
  assert.equal(validateOverlayClip(blurClip).valid, true);

  assert.throws(() => addOverlay(timeline, 'not-a-type', {}), /Unknown overlay type/);
});

test('two keyframes at 0s (scale 1) and 5s (scale 2) interpolate to 1.5 at 2.5s', () => {
  let timeline = baseTimeline();
  timeline = addOverlay(timeline, 'zoom-pan', { start: 0, duration: 5 });
  const clipId = timeline.tracks.find((t) => t.type === 'overlay').clips[0].id;

  timeline = addKeyframe(timeline, clipId, 0, { scale: 1 });
  timeline = addKeyframe(timeline, clipId, 5, { scale: 2 });

  const transform = interpolateKeyframes(timeline, clipId, 2.5);
  assert.equal(transform.scale, 1.5);
  assert.equal(transform.x, 0);
  assert.equal(transform.y, 0);
  assert.equal(transform.rotation, 0);
  assert.equal(transform.opacity, 1);
  for (const key of TRANSFORM_PROPERTIES) {
    assert.equal(typeof transform[key], 'number');
  }
});

test('interpolation is linear at any timeline time and clamps outside the keyframe range', () => {
  let timeline = baseTimeline();
  timeline = addOverlay(timeline, 'zoom-pan', { start: 0, duration: 10 });
  const clipId = timeline.tracks.find((t) => t.type === 'overlay').clips[0].id;
  timeline = addKeyframe(timeline, clipId, 0, { x: 0, y: 0, scale: 1, rotation: 0, opacity: 0 });
  timeline = addKeyframe(timeline, clipId, 10, { x: 100, y: 50, scale: 3, rotation: 90, opacity: 1 });

  assert.equal(interpolateKeyframes(timeline, clipId, 0).scale, 1);
  assert.equal(interpolateKeyframes(timeline, clipId, 2.5).scale, 1.5);
  assert.equal(interpolateKeyframes(timeline, clipId, 5).scale, 2);
  assert.equal(interpolateKeyframes(timeline, clipId, 7.5).scale, 2.5);
  assert.equal(interpolateKeyframes(timeline, clipId, 10).scale, 3);
  assert.equal(interpolateKeyframes(timeline, clipId, 2.5).x, 25);
  assert.equal(interpolateKeyframes(timeline, clipId, 2.5).y, 12.5);
  assert.equal(interpolateKeyframes(timeline, clipId, 2.5).rotation, 22.5);
  assert.equal(interpolateKeyframes(timeline, clipId, 2.5).opacity, 0.25);

  // Before the first keyframe the first keyframe's values are used.
  assert.equal(interpolateKeyframes(timeline, clipId, -1).scale, 1);
  // After the last keyframe the last values are used.
  assert.equal(interpolateKeyframes(timeline, clipId, 99).scale, 3);
});

test('zoom-pan keyframes set via API produce smooth animation data', () => {
  let timeline = baseTimeline();
  timeline = addOverlay(timeline, 'zoom-pan', { start: 0, duration: 4 });
  const clipId = timeline.tracks.find((t) => t.type === 'overlay').clips[0].id;
  timeline = addKeyframe(timeline, clipId, 0, { x: 0, y: 0, scale: 1 });
  timeline = addKeyframe(timeline, clipId, 2, { x: 200, y: 100, scale: 2 });
  timeline = addKeyframe(timeline, clipId, 4, { x: 400, y: 200, scale: 4 });

  const clip = findOverlayClip(timeline, clipId).clip;
  assert.equal(clip.keyframes.length, 3);
  assert.deepEqual(clip.keyframes.map((kf) => kf.time), [0, 2, 4]);
  assert.deepEqual(clip.keyframes[1].props, { x: 200, y: 100, scale: 2 });

  const mid = interpolateKeyframes(timeline, clipId, 1);
  assert.equal(mid.scale, 1.5);
  assert.equal(mid.x, 100);
  assert.equal(mid.y, 50);

  const mid2 = interpolateKeyframes(timeline, clipId, 3);
  assert.equal(mid2.scale, 3);
  assert.equal(mid2.x, 300);
  assert.equal(mid2.y, 150);
});

test('click ring added at 3s creates overlay clip with expanding ring animation keyframes', () => {
  let timeline = baseTimeline();
  timeline = addOverlay(timeline, 'click-ring', { x: 400, y: 250, radius: 20, duration: 0.6, start: 3 });
  const clip = timeline.tracks.find((t) => t.type === 'overlay').clips[0];

  assert.equal(clip.overlayType, 'click-ring');
  assert.equal(clip.start, 3);
  assert.equal(clip.props.x, 400);
  assert.equal(clip.props.y, 250);
  assert.equal(clip.keyframes.length, 2);
  assert.equal(clip.keyframes[0].time, 3);
  assert.equal(clip.keyframes[0].props.scale, 1);
  assert.equal(clip.keyframes[0].props.opacity, 1);
  assert.equal(clip.keyframes[1].props.scale, 2);
  assert.equal(clip.keyframes[1].props.opacity, 0);

  const mid = interpolateKeyframes(timeline, clip.id, 3.3);
  assert.equal(mid.scale, 1.5);
  assert.equal(mid.opacity, 0.5);
});

test('blur region at x:100,y:100,w:200,h:50 serializes to correct JSON', () => {
  let timeline = baseTimeline();
  timeline = addOverlay(timeline, 'blur-region', { x: 100, y: 100, w: 200, h: 50, duration: 2 });
  const clip = timeline.tracks.find((t) => t.type === 'overlay').clips[0];

  const serialized = serializeOverlay(clip);
  assert.equal(serialized.type, 'blur-region');
  assert.deepEqual(serialized.props.rect, { x: 100, y: 100, w: 200, h: 50 });
  assert.equal(serialized.props.x, 100);
  assert.equal(serialized.props.y, 100);
  assert.equal(serialized.props.w, 200);
  assert.equal(serialized.props.h, 50);

  const json = JSON.parse(serializeOverlayClipJson(timeline, clip.id));
  assert.deepEqual(json.props.rect, { x: 100, y: 100, w: 200, h: 50 });
  assert.deepEqual(json.props, {
    x: 100,
    y: 100,
    w: 200,
    h: 50,
    rect: { x: 100, y: 100, w: 200, h: 50 },
  });
  assert.deepEqual(serializeOverlayClip(timeline, clip.id).props.rect, { x: 100, y: 100, w: 200, h: 50 });
});

test('overlay operations do not mutate the input timeline', () => {
  const timeline = baseTimeline();
  const before = JSON.stringify(timeline);
  const withOverlay = addOverlay(timeline, 'text', { text: 'x', duration: 1 });
  const clipId = withOverlay.tracks.find((t) => t.type === 'overlay').clips[0].id;
  addKeyframe(withOverlay, clipId, 0, { scale: 1 });
  assert.equal(JSON.stringify(timeline), before);
});

test('unknown clip ids and invalid input raise TimelineError', () => {
  const timeline = baseTimeline();
  assert.throws(() => addKeyframe(timeline, 'nope', 0, { scale: 1 }), /Unknown overlay clip id/);
  assert.throws(() => interpolateKeyframes(timeline, 'nope', 0), /Unknown overlay clip id/);
  assert.throws(() => addKeyframe(timeline, 'nope', 'x', {}), /finite time/);
});

test('createOverlayClip validates the overlay type', () => {
  assert.throws(() => createOverlayClip({ type: 'bogus' }), /Unknown overlay type/);
  const clip = createOverlayClip({ type: 'callout', props: { x: 1, y: 2, shape: 'arrow' } });
  assert.equal(clip.overlayType, 'callout');
  assert.equal(clip.type, 'callout');
});
