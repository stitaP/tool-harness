/**
 * PortalForge Vid — pure timeline editing operations.
 *
 * Every function takes a timeline and returns a NEW timeline; the input is
 * never mutated and nothing outside this module is touched (no I/O, no
 * persistence, no globals).
 *
 * Timeline shape (see src/vid/timeline-model.mjs):
 *   { version, tracks: [{ id, type: video|overlay|audio|caption, clips: [
 *       { id, src, start, duration, trimIn, trimOut } ] }] }
 *
 * Time units are seconds.
 */

import { cloneTimeline, findClip, TimelineError } from './timeline-model.mjs';

const EPSILON = 1e-9;

function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

/** End time of a clip on the timeline. */
export function clipEnd(clip) {
  return clip.start + clip.duration;
}

/** True when `time` lies strictly inside the clip. */
export function isInsideClip(clip, time) {
  return time > clip.start + EPSILON && time < clipEnd(clip) - EPSILON;
}

/** Split one clip into two at `time` (absolute timeline time). */
function splitClipObject(clip, time, idSuffix) {
  const offset = time - clip.start;
  const left = {
    ...clip,
    duration: offset,
    trimOut: clip.trimIn + offset,
  };
  const right = {
    ...clip,
    id: `${clip.id}${idSuffix}`,
    start: time,
    duration: clip.duration - offset,
    trimIn: clip.trimIn + offset,
  };
  return [left, right];
}

/**
 * cutAt(timeline, time) — blade cut at `time` across every track.
 * Clips that span `time` become two clips; the left part keeps the original
 * id, the right part gets a deterministic derived id (`<id>-cut-<n>`).
 * Clips that do not span `time` are untouched.
 */
export function cutAt(timeline, time) {
  if (!isFiniteNumber(time)) {
    throw new TimelineError('cutAt requires a finite time');
  }
  const next = cloneTimeline(timeline);
  let cutIndex = 0;
  next.tracks.forEach((track) => {
    const clips = [];
    track.clips.forEach((clip) => {
      if (isInsideClip(clip, time)) {
        cutIndex += 1;
        clips.push(...splitClipObject(clip, time, `-cut-${cutIndex}`));
      } else {
        clips.push({ ...clip });
      }
    });
    track.clips = clips;
  });
  return next;
}

/**
 * splitClip(timeline, clipId, time) — split a single clip at `time`.
 * The clip must exist and `time` must be strictly inside it.
 */
export function splitClip(timeline, clipId, time) {
  if (!isFiniteNumber(time)) {
    throw new TimelineError('splitClip requires a finite time');
  }
  const found = findClip(timeline, clipId);
  if (!found) {
    throw new TimelineError(`Unknown clip id: ${clipId}`);
  }
  if (!isInsideClip(found.clip, time)) {
    throw new TimelineError(
      `Time ${time} is not inside clip ${clipId} (${found.clip.start}..${clipEnd(found.clip)})`,
    );
  }
  const next = cloneTimeline(timeline);
  const target = findClip(next, clipId);
  const [left, right] = splitClipObject(target.clip, time, '-split-1');
  target.track.clips.splice(target.clipIndex, 1, left, right);
  return next;
}

/**
 * trimClip(timeline, clipId, trimIn, trimOut) — change the source in/out
 * points of a clip. The timeline position (`start`) never changes; the
 * duration becomes trimOut - trimIn.
 */
export function trimClip(timeline, clipId, trimIn, trimOut) {
  if (!isFiniteNumber(trimIn) || !isFiniteNumber(trimOut)) {
    throw new TimelineError('trimClip requires finite trimIn and trimOut');
  }
  if (trimOut < trimIn) {
    throw new TimelineError('trimClip requires trimOut >= trimIn');
  }
  const found = findClip(timeline, clipId);
  if (!found) {
    throw new TimelineError(`Unknown clip id: ${clipId}`);
  }
  const next = cloneTimeline(timeline);
  const target = findClip(next, clipId);
  target.clip.trimIn = trimIn;
  target.clip.trimOut = trimOut;
  target.clip.duration = trimOut - trimIn;
  return next;
}

/**
 * rippleDelete(timeline, clipId) — remove a clip and close the gap: every
 * later clip on the SAME track moves left by the deleted duration.
 * Other tracks keep their positions.
 */
export function rippleDelete(timeline, clipId) {
  const found = findClip(timeline, clipId);
  if (!found) {
    throw new TimelineError(`Unknown clip id: ${clipId}`);
  }
  const next = cloneTimeline(timeline);
  const target = findClip(next, clipId);
  const removed = target.clip;
  const track = target.track;
  track.clips.splice(target.clipIndex, 1);
  const shift = removed.duration;
  track.clips.forEach((clip) => {
    if (clip.start >= removed.start - EPSILON) {
      clip.start = Math.max(0, clip.start - shift);
    }
  });
  return next;
}
