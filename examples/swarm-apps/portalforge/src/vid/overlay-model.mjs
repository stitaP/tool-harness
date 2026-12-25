// NO REUSE: module:gridsight/src/model/measure-engine.mjs is a DAX measure expression
// evaluator for spreadsheet data models; it has no overlay, keyframe or timeline concepts.
// This module extends the PortalForge Vid timeline model (src/vid/timeline-model.mjs) instead.

/**
 * PortalForge Vid — overlay clip model.
 *
 * An overlay clip extends the plain timeline clip (see src/vid/timeline-model.mjs)
 * with an overlay element type, type-specific properties and a keyframe array.
 *
 * {
 *   id: "clip-1",
 *   src: "",
 *   start: 0,          // timeline position (seconds)
 *   duration: 5,       // length on the timeline (seconds)
 *   trimIn: 0,
 *   trimOut: 5,
 *   overlayType: "zoom-pan",
 *   type: "zoom-pan",  // alias of overlayType
 *   props: { ... },    // type-specific properties
 *   keyframes: [ { time: 0, props: { scale: 1 } }, ... ]
 * }
 *
 * Keyframe `time` is absolute timeline time in seconds. Keyframe `props` hold any
 * subset of the transform properties: x, y, scale, rotation, opacity.
 */

import {
  TIMELINE_VERSION,
  TRACK_TYPES,
  TimelineError,
  nextId,
  createClip,
  createTrack,
  createTimeline,
  findClip,
} from './timeline-model.mjs';

export { TIMELINE_VERSION, TRACK_TYPES, TimelineError, nextId, createClip, createTrack, createTimeline, findClip };

/** The seven overlay element types supported by the Vid overlay track. */
export const OVERLAY_TYPES = Object.freeze([
  'zoom-pan',
  'cursor-highlight',
  'click-ring',
  'callout',
  'text',
  'lower-third',
  'blur-region',
]);

/** Transform properties that can be keyframed (linear interpolation). */
export const TRANSFORM_PROPERTIES = Object.freeze(['x', 'y', 'scale', 'rotation', 'opacity']);

/** Default transform values used when a keyframe omits a property. */
export const DEFAULT_TRANSFORM = Object.freeze({
  x: 0,
  y: 0,
  scale: 1,
  rotation: 0,
  opacity: 1,
});

/** Type-specific property names (used for validation and serialization). */
export const OVERLAY_TYPE_PROPERTIES = Object.freeze({
  'zoom-pan': ['from', 'to'],
  'cursor-highlight': ['x', 'y', 'radius', 'duration'],
  'click-ring': ['x', 'y', 'radius', 'duration', 'color'],
  callout: ['x', 'y', 'width', 'height', 'shape', 'text'],
  text: ['text', 'x', 'y', 'fontSize', 'color'],
  'lower-third': ['text', 'subtitle', 'x', 'y', 'width'],
  'blur-region': ['x', 'y', 'w', 'h'],
});

function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

/** True when `type` is one of the seven supported overlay element types. */
export function isOverlayType(type) {
  return OVERLAY_TYPES.includes(type);
}

/**
 * Create a keyframe: { time, props }.
 * Only transform properties are kept; unknown keys are dropped.
 */
export function createKeyframe({ time = 0, props = {} } = {}) {
  if (!isFiniteNumber(time)) {
    throw new TimelineError('createKeyframe requires a finite time');
  }
  const kept = {};
  for (const key of TRANSFORM_PROPERTIES) {
    if (props[key] !== undefined) {
      if (!isFiniteNumber(props[key])) {
        throw new TimelineError(`Keyframe property ${key} must be a finite number`);
      }
      kept[key] = props[key];
    }
  }
  return { time: Number(time), props: kept };
}

/**
 * Create an overlay clip extending the timeline clip schema.
 * `props` holds the type-specific properties; `keyframes` is an array of
 * { time, props } entries.
 */
export function createOverlayClip({
  id = nextId('overlay'),
  type = 'text',
  start = 0,
  duration = 0,
  props = {},
  keyframes = [],
  ...rest
} = {}) {
  if (!isOverlayType(type)) {
    throw new TimelineError(`Unknown overlay type: ${type}`);
  }
  const clip = createClip({
    id,
    src: '',
    start,
    duration,
    trimIn: 0,
    trimOut: duration,
    ...rest,
  });
  return {
    ...clip,
    overlayType: type,
    type,
    props: { ...props },
    keyframes: keyframes.map((kf) => createKeyframe(kf)),
  };
}

/** Create a timeline with a single overlay track. */
export function createOverlayTimeline({ version = TIMELINE_VERSION, tracks = [] } = {}) {
  const base = createTimeline({ version, tracks });
  if (!base.tracks.some((track) => track.type === 'overlay')) {
    base.tracks.push(createTrack({ type: 'overlay' }));
  }
  return base;
}

/** Find the overlay track of a timeline (the first one), or null. */
export function findOverlayTrack(timeline) {
  const tracks = timeline?.tracks ?? [];
  return tracks.find((track) => track.type === 'overlay') ?? null;
}

/** Find an overlay clip by id across all tracks. */
export function findOverlayClip(timeline, clipId) {
  const found = findClip(timeline, clipId);
  if (!found || !isOverlayType(found.clip.overlayType)) return null;
  return found;
}

/**
 * Validate an overlay clip.
 * Returns { valid: boolean, errors: string[] }.
 */
export function validateOverlayClip(clip) {
  const errors = [];
  if (!clip || typeof clip !== 'object') {
    return { valid: false, errors: ['overlay clip must be an object'] };
  }
  if (!isOverlayType(clip.overlayType)) {
    errors.push(`overlayType must be one of ${OVERLAY_TYPES.join(', ')}`);
  }
  if (!isFiniteNumber(clip.start) || clip.start < 0) {
    errors.push('start must be a finite number >= 0');
  }
  if (!isFiniteNumber(clip.duration) || clip.duration < 0) {
    errors.push('duration must be a finite number >= 0');
  }
  if (!Array.isArray(clip.keyframes)) {
    errors.push('keyframes must be an array');
  } else {
    clip.keyframes.forEach((kf, index) => {
      if (!kf || typeof kf !== 'object') {
        errors.push(`keyframes[${index}] must be an object`);
        return;
      }
      if (!isFiniteNumber(kf.time)) {
        errors.push(`keyframes[${index}].time must be a finite number`);
      }
      if (!kf.props || typeof kf.props !== 'object') {
        errors.push(`keyframes[${index}].props must be an object`);
      }
    });
  }
  if (clip.overlayType === 'blur-region') {
    for (const field of ['x', 'y', 'w', 'h']) {
      if (!isFiniteNumber(clip.props?.[field])) {
        errors.push(`blur-region props.${field} must be a finite number`);
      }
    }
  }
  if (clip.overlayType === 'cursor-highlight') {
    for (const field of ['x', 'y', 'radius', 'duration']) {
      if (!isFiniteNumber(clip.props?.[field])) {
        errors.push(`cursor-highlight props.${field} must be a finite number`);
      }
    }
  }
  return { valid: errors.length === 0, errors };
}

/**
 * Serialize an overlay clip to plain JSON-safe data.
 * The blur region rect is kept as { x, y, w, h } for later ffmpeg filter generation.
 */
export function serializeOverlay(clip) {
  if (!clip || typeof clip !== 'object') {
    throw new TimelineError('serializeOverlay requires an overlay clip');
  }
  const type = clip.overlayType ?? clip.type;
  const props = { ...(clip.props ?? {}) };
  if (type === 'blur-region') {
    props.rect = { x: props.x, y: props.y, w: props.w, h: props.h };
  }
  return {
    id: clip.id,
    type,
    start: clip.start,
    duration: clip.duration,
    props,
    keyframes: (clip.keyframes ?? []).map((kf) => ({
      time: kf.time,
      props: { ...kf.props },
    })),
  };
}

/** JSON string of a serialized overlay clip. */
export function serializeOverlayJson(clip, space = 2) {
  return JSON.stringify(serializeOverlay(clip), null, space);
}
