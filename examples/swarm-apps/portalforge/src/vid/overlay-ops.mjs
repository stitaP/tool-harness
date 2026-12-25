// NO REUSE: module:gridsight/src/model/measure-engine.mjs is a DAX measure expression
// evaluator for spreadsheet data models; it has no overlay/keyframe concepts.
// This module builds on the PortalForge Vid timeline model and overlay model instead.

/**
 * PortalForge Vid — overlay editing operations.
 *
 * Pure operations over a timeline that carries an overlay track. Every function
 * returns a NEW timeline; the input is never mutated.
 *
 * The card specifies the API as `addOverlay(type, props)`, `addKeyframe(clipId, time, props)`
 * and `interpolateKeyframes(clipId, time)`. Because the timeline is the state being
 * edited, each function also accepts the timeline as an argument. Both argument
 * orders are supported:
 *
 *   addOverlay(timeline, type, props)        addOverlay(type, props, timeline)
 *   addKeyframe(timeline, clipId, time, props)  addKeyframe(clipId, time, props, timeline)
 *   interpolateKeyframes(timeline, clipId, time) interpolateKeyframes(clipId, time, timeline)
 *
 * Time units are seconds. Keyframe times are absolute timeline times.
 */

import { cloneTimeline, TimelineError } from './timeline-model.mjs';
import {
  DEFAULT_TRANSFORM,
  OVERLAY_TYPES,
  TRANSFORM_PROPERTIES,
  createKeyframe,
  createOverlayClip,
  findOverlayClip,
  findOverlayTrack,
  isOverlayType,
  serializeOverlay,
  serializeOverlayJson,
} from './overlay-model.mjs';

export {
  DEFAULT_TRANSFORM,
  OVERLAY_TYPES,
  TRANSFORM_PROPERTIES,
  createKeyframe,
  createOverlayClip,
  findOverlayClip,
  findOverlayTrack,
  isOverlayType,
  serializeOverlay,
  serializeOverlayJson,
};

const EPSILON = 1e-9;

function isTimeline(value) {
  return Boolean(value) && typeof value === 'object' && Array.isArray(value.tracks);
}

function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

/** Round away binary floating point noise (e.g. 1.4999999999999996 -> 1.5). */
function roundFloat(value) {
  return Math.round(value * 1e12) / 1e12;
}

/** Normalize the flexible argument orders into { timeline, ...rest }. */
function normalizeArgs(args, expectedRest) {
  if (isTimeline(args[0])) {
    const [timeline, ...rest] = args;
    return { timeline, rest };
  }
  const rest = args.slice(0, expectedRest);
  const timeline = args[expectedRest];
  if (!isTimeline(timeline)) {
    throw new TimelineError('A timeline argument is required');
  }
  return { timeline, rest };
}

/**
 * addOverlay(timeline, type, props) — append a new overlay clip to the overlay
 * track of the timeline and return the new timeline.
 *
 * Type-specific defaults:
 *  - click-ring: gets an expanding ring animation (scale 1 -> 2, opacity 1 -> 0)
 *  - cursor-highlight: props {x, y, radius, duration}
 *  - blur-region: props {x, y, w, h}
 */
export function addOverlay(...args) {
  const { timeline, rest } = normalizeArgs(args, 2);
  const [type, props = {}] = rest;
  if (!isOverlayType(type)) {
    throw new TimelineError(`Unknown overlay type: ${type}`);
  }
  const next = cloneTimeline(timeline);
  let track = findOverlayTrack(next);
  if (!track) {
    track = { id: `track-overlay-${next.tracks.length + 1}`, type: 'overlay', clips: [] };
    next.tracks.push(track);
  }

  const start = isFiniteNumber(props.start) ? props.start : 0;
  const duration = isFiniteNumber(props.duration)
    ? props.duration
    : isFiniteNumber(props.durationSeconds)
      ? props.durationSeconds
      : 0;

  const { id: clipId, start: _s, durationSeconds: _ds, ...typeProps } = props;
  if (type === 'blur-region') {
    // The blur rect is { x, y, w, h }; the clip length lives on the clip itself.
    delete typeProps.duration;
  }
  const clip = createOverlayClip({
    id: clipId,
    type,
    start,
    duration,
    props: { ...typeProps },
  });

  if (type === 'click-ring') {
    // Expanding ring animation: the ring grows while it fades out.
    const ringDuration = isFiniteNumber(props.duration) ? props.duration : 0.6;
    clip.keyframes = [
      createKeyframe({ time: start, props: { scale: 1, opacity: 1 } }),
      createKeyframe({ time: start + ringDuration, props: { scale: 2, opacity: 0 } }),
    ];
  }

  track.clips.push(clip);
  return next;
}

/**
 * addKeyframe(timeline, clipId, time, props) — add (or replace) a keyframe on an
 * overlay clip. Keyframes are kept sorted by time.
 */
export function addKeyframe(...args) {
  const { timeline, rest } = normalizeArgs(args, 3);
  const [clipId, time, props = {}] = rest;
  if (!isFiniteNumber(time)) {
    throw new TimelineError('addKeyframe requires a finite time');
  }
  const next = cloneTimeline(timeline);
  const found = findOverlayClip(next, clipId);
  if (!found) {
    throw new TimelineError(`Unknown overlay clip id: ${clipId}`);
  }
  const keyframe = createKeyframe({ time, props });
  const existingIndex = found.clip.keyframes.findIndex(
    (kf) => Math.abs(kf.time - keyframe.time) <= EPSILON,
  );
  if (existingIndex >= 0) {
    found.clip.keyframes[existingIndex] = keyframe;
  } else {
    found.clip.keyframes.push(keyframe);
    found.clip.keyframes.sort((a, b) => a.time - b.time);
  }
  return next;
}

/**
 * interpolateKeyframes(timeline, clipId, time) — return the transform object
 * ({ x, y, scale, rotation, opacity }) at `time` using linear interpolation
 * between the surrounding keyframes.
 *
 * Before the first keyframe the first keyframe's values are used; after the last
 * keyframe the last keyframe's values are used. A property missing from a
 * keyframe keeps the value carried forward from the previous keyframe, or the
 * default transform value.
 */
export function interpolateKeyframes(...args) {
  const { timeline, rest } = normalizeArgs(args, 2);
  const [clipId, time] = rest;
  if (!isFiniteNumber(time)) {
    throw new TimelineError('interpolateKeyframes requires a finite time');
  }
  const found = findOverlayClip(timeline, clipId);
  if (!found) {
    throw new TimelineError(`Unknown overlay clip id: ${clipId}`);
  }
  const keyframes = found.clip.keyframes ?? [];
  if (keyframes.length === 0) {
    return { ...DEFAULT_TRANSFORM };
  }

  const sorted = [...keyframes].sort((a, b) => a.time - b.time);

  // Values carried forward from the keyframes at or before `time`.
  const carried = { ...DEFAULT_TRANSFORM };
  let before = null;
  let after = null;
  for (const kf of sorted) {
    if (kf.time <= time + EPSILON) {
      before = kf;
      Object.assign(carried, kf.props);
    } else {
      after = kf;
      break;
    }
  }

  if (!before) {
    // Before the first keyframe: use the first keyframe's values.
    const first = sorted[0];
    const result = { ...DEFAULT_TRANSFORM, ...first.props };
    return result;
  }

  if (!after) {
    // After the last keyframe: use the last carried values.
    return { ...carried };
  }

  const span = after.time - before.time;
  const ratio = span <= EPSILON ? 0 : (time - before.time) / span;

  const result = { ...carried };
  for (const key of TRANSFORM_PROPERTIES) {
    const fromValue = before.props[key] ?? carried[key] ?? DEFAULT_TRANSFORM[key];
    const toValue = after.props[key] ?? fromValue;
    result[key] = roundFloat(fromValue + (toValue - fromValue) * ratio);
  }
  return result;
}

/**
 * serializeOverlayClip(timeline, clipId) — JSON-safe serialization of one
 * overlay clip (blur regions keep their { x, y, w, h } rect).
 */
export function serializeOverlayClip(...args) {
  const { timeline, rest } = normalizeArgs(args, 1);
  const [clipId] = rest;
  const found = findOverlayClip(timeline, clipId);
  if (!found) {
    throw new TimelineError(`Unknown overlay clip id: ${clipId}`);
  }
  return serializeOverlay(found.clip);
}

/** JSON string of a serialized overlay clip. */
export function serializeOverlayClipJson(...args) {
  const { timeline, rest } = normalizeArgs(args, 1);
  const [clipId] = rest;
  const found = findOverlayClip(timeline, clipId);
  if (!found) {
    throw new TimelineError(`Unknown overlay clip id: ${clipId}`);
  }
  return serializeOverlayJson(found.clip);
}
