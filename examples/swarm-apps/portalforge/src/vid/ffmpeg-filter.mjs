/**
 * PortalForge Vid — pure FFmpeg filter-graph builder.
 *
 * `buildFilterGraph(timeline, preset)` turns a Vid timeline (see
 * src/vid/timeline-model.mjs) into an ffmpeg `-filter_complex` string plus the
 * ordered list of input files it references.
 *
 * Supported presets:
 *   '16:9' -> 1920x1080 (landscape)
 *   '9:16' -> 1080x1920 (vertical / short)
 *
 * Handled here:
 *   - video track clips concatenated with `concat` (each clip trimmed with
 *     `trim=start=..:end=..` from its trimIn / trimOut points)
 *   - aspect fitting with `scale=...:force_original_aspect_ratio=decrease`
 *     followed by `pad=...:(ow-iw)/2:(oh-ih)/2`
 *   - static overlays (image overlays with a `src`) composited with the
 *     `overlay` filter, gated by an `enable='between(t,start,end)'` expression
 *
 * Deliberately deferred to later stories (E6-S6b / E6-S6c):
 *   - keyframe animation (zoompan), caption burn-in (drawtext),
 *     audio mixing / ducking, transitions, GIF and WebM output formats.
 *
 * No I/O, no ffmpeg invocation, no external dependencies.
 */

import { TimelineError } from './timeline-model.mjs';
import { clipEnd } from './timeline-ops.mjs';

/** The two aspect presets supported by the builder. */
export const ASPECT_PRESETS = Object.freeze({
  '16:9': Object.freeze({ width: 1920, height: 1080 }),
  '9:16': Object.freeze({ width: 1080, height: 1920 }),
});

/** Preset names in a stable order. */
export const PRESET_NAMES = Object.freeze(Object.keys(ASPECT_PRESETS));

/**
 * The scale + pad chain used to fit any source into the preset canvas.
 * e.g. `scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2`
 */
export function buildAspectChain(preset) {
  const size = ASPECT_PRESETS[preset];
  if (!size) {
    throw new TimelineError(`Unknown aspect preset: ${preset}`);
  }
  const { width, height } = size;
  return `scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2`;
}

/** Format a number for ffmpeg output: integers stay bare, fractions keep 3 decimals. */
function num(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '0';
  if (Number.isInteger(n)) return String(n);
  return String(Number(n.toFixed(3)));
}

/** Video clips of the timeline, ordered by timeline start (then track order). */
function videoClips(timeline) {
  const tracks = timeline?.tracks ?? [];
  const clips = [];
  tracks.forEach((track, trackIndex) => {
    if (track?.type !== 'video') return;
    (track.clips ?? []).forEach((clip, clipIndex) => {
      clips.push({ clip, trackIndex, clipIndex });
    });
  });
  clips.sort((a, b) => {
    const byStart = (a.clip.start ?? 0) - (b.clip.start ?? 0);
    if (byStart !== 0) return byStart;
    if (a.trackIndex !== b.trackIndex) return a.trackIndex - b.trackIndex;
    return a.clipIndex - b.clipIndex;
  });
  return clips.map((entry) => entry.clip);
}

/** Overlay clips that can be composited as a static image overlay. */
function staticOverlayClips(timeline) {
  const tracks = timeline?.tracks ?? [];
  const clips = [];
  tracks.forEach((track) => {
    if (track?.type !== 'overlay') return;
    (track.clips ?? []).forEach((clip) => {
      if (clip && typeof clip.src === 'string' && clip.src !== '') {
        clips.push(clip);
      }
    });
  });
  clips.sort((a, b) => (a.start ?? 0) - (b.start ?? 0));
  return clips;
}

/** Source in/out points of a clip: trimIn .. trimOut, falling back to duration. */
function trimRange(clip) {
  const trimIn = Number.isFinite(clip.trimIn) ? Number(clip.trimIn) : 0;
  let trimOut = Number.isFinite(clip.trimOut) ? Number(clip.trimOut) : NaN;
  if (!Number.isFinite(trimOut) || trimOut <= trimIn) {
    trimOut = trimIn + (Number.isFinite(clip.duration) ? Number(clip.duration) : 0);
  }
  return { trimIn, trimOut };
}

/**
 * Build the ffmpeg filter complex and input list for a timeline.
 *
 * @param {object} timeline Vid timeline ({ version, tracks })
 * @param {'16:9'|'9:16'} preset aspect preset
 * @returns {{ filterComplex: string, inputs: string[] }}
 */
export function buildFilterGraph(timeline, preset = '16:9') {
  if (!ASPECT_PRESETS[preset]) {
    throw new TimelineError(
      `Unknown aspect preset: ${preset}. Expected one of ${PRESET_NAMES.join(', ')}`,
    );
  }
  if (!timeline || typeof timeline !== 'object') {
    throw new TimelineError('buildFilterGraph requires a timeline object');
  }

  const aspectChain = buildAspectChain(preset);
  const videos = videoClips(timeline);
  const overlays = staticOverlayClips(timeline);
  const inputs = [];
  const chains = [];

  // 1. One trimmed + aspect-fitted chain per video clip.
  videos.forEach((clip, index) => {
    const { trimIn, trimOut } = trimRange(clip);
    inputs.push(clip.src);
    chains.push(
      `[${index}:v]trim=start=${num(trimIn)}:end=${num(trimOut)},setpts=PTS-STARTPTS,${aspectChain}[v${index}]`,
    );
  });

  // 2. Concatenate the video chains (concat is emitted even for a single clip).
  let baseLabel = 'vbase';
  if (videos.length > 0) {
    const labels = videos.map((_, index) => `[v${index}]`).join('');
    chains.push(`${labels}concat=n=${videos.length}:v=1:a=0[${baseLabel}]`);
  } else {
    baseLabel = null;
  }

  // 3. Composite static overlays with an enable window on the timeline.
  let current = baseLabel;
  overlays.forEach((clip, index) => {
    const inputIndex = inputs.length;
    inputs.push(clip.src);
    const props = clip.props ?? {};
    const x = num(props.x ?? 0);
    const y = num(props.y ?? 0);
    const start = num(clip.start ?? 0);
    const end = num(clipEnd(clip));
    const overlayLabel = `ov${index}`;
    const outLabel = `vout${index}`;
    chains.push(
      `[${inputIndex}:v]format=rgba[${overlayLabel}]`,
    );
    chains.push(
      `[${current}][${overlayLabel}]overlay=x=${x}:y=${y}:enable='between(t,${start},${end})'[${outLabel}]`,
    );
    current = outLabel;
  });

  // 4. Final output label.
  if (current) {
    chains.push(`[${current}]null[outv]`);
  }

  return {
    filterComplex: chains.join(';'),
    inputs,
  };
}

export default buildFilterGraph;
