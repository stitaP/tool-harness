/**
 * PortalForge Vid — timeline data model.
 *
 * Pure data helpers for the Vid timeline JSON schema:
 *
 * {
 *   version: 1,
 *   tracks: [
 *     {
 *       id: "track-1",
 *       type: "video" | "overlay" | "audio" | "caption",
 *       clips: [
 *         {
 *           id: "clip-1",
 *           src: "recording.mp4",
 *           start: 0,        // timeline position (seconds)
 *           duration: 10,    // length on the timeline (seconds)
 *           trimIn: 0,       // source in point (seconds)
 *           trimOut: 10      // source out point (seconds)
 *         }
 *       ]
 *     }
 *   ]
 * }
 *
 * No I/O, no persistence, no external dependencies.
 */

export const TIMELINE_VERSION = 1;

/** The four track types supported by the Vid timeline. */
export const TRACK_TYPES = Object.freeze(['video', 'overlay', 'audio', 'caption']);

export class TimelineError extends Error {
  constructor(message) {
    super(message);
    this.name = 'TimelineError';
  }
}

let idCounter = 0;

/** Deterministic-ish unique id helper (pure callers pass their own ids when needed). */
export function nextId(prefix = 'id') {
  idCounter += 1;
  return `${prefix}-${idCounter}`;
}

/** Reset the id counter (used by tests to keep ids predictable). */
export function resetIds() {
  idCounter = 0;
}

/**
 * Create a clip. `start` is the timeline position, `trimIn`/`trimOut` are
 * source in/out points, `duration` is the length on the timeline.
 */
export function createClip({
  id = nextId('clip'),
  src = '',
  start = 0,
  duration = 0,
  trimIn = 0,
  trimOut = duration,
  ...rest
} = {}) {
  return {
    id: String(id),
    src: String(src),
    start: Number(start),
    duration: Number(duration),
    trimIn: Number(trimIn),
    trimOut: Number(trimOut),
    ...rest,
  };
}

/** Create a track of one of the four supported types. */
export function createTrack({
  id = nextId('track'),
  type = 'video',
  clips = [],
} = {}) {
  if (!TRACK_TYPES.includes(type)) {
    throw new TimelineError(`Unknown track type: ${type}`);
  }
  return {
    id: String(id),
    type,
    clips: clips.map((clip) => ({ ...clip })),
  };
}

/** Create an empty timeline. */
export function createTimeline({ version = TIMELINE_VERSION, tracks = [] } = {}) {
  return {
    version: Number(version),
    tracks: tracks.map((track) => createTrack(track)),
  };
}

/** Deep clone of a timeline (plain JSON-safe data). */
export function cloneTimeline(timeline) {
  return {
    version: timeline?.version ?? TIMELINE_VERSION,
    tracks: (timeline?.tracks ?? []).map((track) => ({
      ...track,
      clips: (track.clips ?? []).map((clip) => ({ ...clip })),
    })),
  };
}

/** Find a clip by id. Returns { track, clip, trackIndex, clipIndex } or null. */
export function findClip(timeline, clipId) {
  const tracks = timeline?.tracks ?? [];
  for (let trackIndex = 0; trackIndex < tracks.length; trackIndex += 1) {
    const track = tracks[trackIndex];
    const clips = track.clips ?? [];
    for (let clipIndex = 0; clipIndex < clips.length; clipIndex += 1) {
      if (clips[clipIndex].id === clipId) {
        return { track, clip: clips[clipIndex], trackIndex, clipIndex };
      }
    }
  }
  return null;
}

/** All clips of a timeline, flattened, in track order. */
export function allClips(timeline) {
  return (timeline?.tracks ?? []).flatMap((track) => track.clips ?? []);
}

/**
 * Validate a timeline against the schema.
 * Returns { valid: boolean, errors: string[] }.
 */
export function validateTimeline(timeline) {
  const errors = [];
  if (!timeline || typeof timeline !== 'object') {
    return { valid: false, errors: ['timeline must be an object'] };
  }
  if (!Array.isArray(timeline.tracks)) {
    return { valid: false, errors: ['timeline.tracks must be an array'] };
  }
  const seenIds = new Set();
  timeline.tracks.forEach((track, trackIndex) => {
    if (!track || typeof track !== 'object') {
      errors.push(`tracks[${trackIndex}] must be an object`);
      return;
    }
    if (!TRACK_TYPES.includes(track.type)) {
      errors.push(`tracks[${trackIndex}].type must be one of ${TRACK_TYPES.join(', ')}`);
    }
    if (!Array.isArray(track.clips)) {
      errors.push(`tracks[${trackIndex}].clips must be an array`);
      return;
    }
    track.clips.forEach((clip, clipIndex) => {
      const where = `tracks[${trackIndex}].clips[${clipIndex}]`;
      if (!clip || typeof clip !== 'object') {
        errors.push(`${where} must be an object`);
        return;
      }
      if (typeof clip.id !== 'string' || clip.id === '') {
        errors.push(`${where}.id must be a non-empty string`);
      } else if (seenIds.has(clip.id)) {
        errors.push(`${where}.id duplicates clip id ${clip.id}`);
      } else {
        seenIds.add(clip.id);
      }
      if (typeof clip.src !== 'string') {
        errors.push(`${where}.src must be a string`);
      }
      for (const field of ['start', 'duration', 'trimIn', 'trimOut']) {
        if (typeof clip[field] !== 'number' || !Number.isFinite(clip[field])) {
          errors.push(`${where}.${field} must be a finite number`);
        }
      }
      if (clip.duration < 0) {
        errors.push(`${where}.duration must not be negative`);
      }
      if (clip.trimOut < clip.trimIn) {
        errors.push(`${where}.trimOut must not be smaller than trimIn`);
      }
    });
  });
  return { valid: errors.length === 0, errors };
}

/** Throw a TimelineError when the timeline is invalid. */
export function assertValidTimeline(timeline) {
  const { valid, errors } = validateTimeline(timeline);
  if (!valid) {
    throw new TimelineError(`Invalid timeline: ${errors.join('; ')}`);
  }
  return timeline;
}
