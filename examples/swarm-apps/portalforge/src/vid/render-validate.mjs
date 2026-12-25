/**
 * US0307 — Render output validation.
 *
 * Pure functions only: no ffmpeg/ffprobe is executed here. Each function takes
 * already-parsed ffprobe JSON (or a JSON string) plus plain data such as file
 * stats, and returns `{ pass: boolean, reason?: string }`.
 *
 * ffprobe JSON shape used (standard `ffprobe -print_format json -show_format -show_streams`):
 *   {
 *     "streams": [ { "codec_type": "video", ... }, { "codec_type": "audio", ... } ],
 *     "format":  { "duration": "12.500000", "size": "1234567" }
 *   }
 * Blank detection is read from a blackdetect-style report, e.g.
 *   { "blackdetect": { "score": 1.0, "black_duration": 12.5 } }
 *   { "filters": { "blackdetect": [ { "score": 1.0 } ] } }
 */

/** Maximum accepted difference (seconds) between rendered and expected duration. */
export const DURATION_TOLERANCE = 0.5;

/** Minimum accepted rendered file size in bytes (1KB). */
export const MIN_FILE_SIZE = 1024;

/** Blackdetect score at or above which the output counts as blank (all frames black). */
export const BLANK_SCORE_THRESHOLD = 1;

function pass() {
  return { pass: true };
}

function fail(reason) {
  return { pass: false, reason };
}

/** Accept either parsed JSON or a JSON string; never throws. */
function toObject(input) {
  if (input && typeof input === 'object') return input;
  if (typeof input === 'string') {
    try {
      const parsed = JSON.parse(input);
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch {
      return null;
    }
  }
  return null;
}

function toNumber(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

/** Duration in seconds from ffprobe JSON, or null when absent/unparsable. */
export function readDuration(ffprobeOutput) {
  const data = toObject(ffprobeOutput);
  if (!data) return null;

  const fromFormat = toNumber(data.format?.duration);
  if (fromFormat !== null) return fromFormat;

  const streams = Array.isArray(data.streams) ? data.streams : [];
  for (const stream of streams) {
    const value = toNumber(stream?.duration);
    if (value !== null) return value;
  }
  return null;
}

/**
 * Check the rendered duration against the expected duration.
 * Fails when the difference is greater than DURATION_TOLERANCE (0.5s).
 */
export function checkDuration(ffprobeOutput, expected) {
  const expectedDuration = toNumber(expected);
  if (expectedDuration === null) {
    return fail('expected duration is missing or not a number');
  }

  const actual = readDuration(ffprobeOutput);
  if (actual === null) {
    return fail('rendered duration is missing from ffprobe output');
  }

  const difference = Math.abs(actual - expectedDuration);
  if (difference > DURATION_TOLERANCE) {
    return fail(
      `duration mismatch: expected ${expectedDuration}s, got ${actual}s (difference ${difference.toFixed(3)}s > ${DURATION_TOLERANCE}s)`
    );
  }
  return pass();
}

/** Check that the output carries at least one video stream and one audio stream. */
export function hasVideoAudio(ffprobeOutput) {
  const data = toObject(ffprobeOutput);
  if (!data) return fail('ffprobe output is missing or invalid');

  const streams = Array.isArray(data.streams) ? data.streams : [];
  const hasVideo = streams.some((stream) => stream?.codec_type === 'video');
  const hasAudio = streams.some((stream) => stream?.codec_type === 'audio');

  if (!hasVideo && !hasAudio) return fail('no video or audio stream found');
  if (!hasVideo) return fail('no video stream found');
  if (!hasAudio) return fail('no audio stream found');
  return pass();
}

/**
 * Check the rendered file size.
 * `fileStats` is a plain object such as `{ size: 2048 }` (bytes).
 */
export function checkSize(fileStats) {
  const size = toNumber(fileStats?.size);
  if (size === null) return fail('file size is missing or not a number');
  if (size < MIN_FILE_SIZE) {
    return fail(`file too small: ${size} bytes < ${MIN_FILE_SIZE} bytes`);
  }
  return pass();
}

/** Collect blackdetect-style scores from the ffprobe JSON, if any. */
function readBlackScores(ffprobeOutput) {
  const data = toObject(ffprobeOutput);
  if (!data) return [];

  const scores = [];
  const push = (entry) => {
    if (!entry) return;
    if (Array.isArray(entry)) {
      entry.forEach(push);
      return;
    }
    const score = toNumber(entry.score ?? entry.black_score ?? entry.pblack);
    if (score !== null) scores.push(score);
  };

  push(data.blackdetect);
  push(data.black_detect);
  push(data.filters?.blackdetect);
  push(data.filters?.black_detect);

  const direct = toNumber(data.blackdetect_score ?? data.black_score);
  if (direct !== null) scores.push(direct);

  return scores;
}

/**
 * Check that the output is not blank (all frames black).
 * Uses a blackdetect-style score from the ffprobe JSON; a score of 1.0 means
 * every frame was black and the check fails.
 */
export function checkNotBlank(ffprobeOutput) {
  const scores = readBlackScores(ffprobeOutput);
  if (scores.length === 0) {
    // No blackdetect information available — nothing indicates a blank render.
    return pass();
  }

  const worst = Math.max(...scores);
  if (worst >= BLANK_SCORE_THRESHOLD) {
    return fail(`render is blank: blackdetect score ${worst}`);
  }
  return pass();
}

/** Run every check and return a summary. */
export function validateRender(ffprobeOutput, expectedDuration, fileStats) {
  const checks = {
    duration: checkDuration(ffprobeOutput, expectedDuration),
    streams: hasVideoAudio(ffprobeOutput),
    size: checkSize(fileStats),
    notBlank: checkNotBlank(ffprobeOutput),
  };
  const failures = Object.entries(checks)
    .filter(([, result]) => !result.pass)
    .map(([name, result]) => `${name}: ${result.reason}`);

  return {
    pass: failures.length === 0,
    checks,
    reasons: failures,
  };
}
