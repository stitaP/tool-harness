import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DURATION_TOLERANCE,
  MIN_FILE_SIZE,
  checkDuration,
  checkNotBlank,
  checkSize,
  hasVideoAudio,
  validateRender,
} from '../../src/vid/render-validate.mjs';

/** Mocked ffprobe JSON for a healthy render: one video stream, one audio stream. */
const GOOD_FFPROBE = {
  streams: [
    { index: 0, codec_type: 'video', codec_name: 'h264', width: 1920, height: 1080 },
    { index: 1, codec_type: 'audio', codec_name: 'aac', channels: 2 },
  ],
  format: {
    filename: 'render.mp4',
    duration: '12.500000',
    size: '2048000',
  },
};

const GOOD_STATS = { size: 2048000 };

test('valid ffprobe output passes all 4 checks', () => {
  assert.deepEqual(checkDuration(GOOD_FFPROBE, 12.5), { pass: true });
  assert.deepEqual(hasVideoAudio(GOOD_FFPROBE), { pass: true });
  assert.deepEqual(checkSize(GOOD_STATS), { pass: true });
  assert.deepEqual(checkNotBlank(GOOD_FFPROBE), { pass: true });

  const summary = validateRender(GOOD_FFPROBE, 12.5, GOOD_STATS);
  assert.equal(summary.pass, true);
  assert.deepEqual(summary.reasons, []);
});

test('duration 0.6s shorter fails duration check', () => {
  const short = {
    ...GOOD_FFPROBE,
    format: { ...GOOD_FFPROBE.format, duration: '11.900000' },
  };
  const result = checkDuration(short, 12.5);
  assert.equal(result.pass, false);
  assert.equal(typeof result.reason, 'string');
  assert.match(result.reason, /duration mismatch/);
});

test('duration within the 0.5s tolerance passes', () => {
  const slightlyShort = {
    ...GOOD_FFPROBE,
    format: { ...GOOD_FFPROBE.format, duration: '12.000000' },
  };
  assert.equal(checkDuration(slightlyShort, 12.5).pass, true);
  assert.equal(DURATION_TOLERANCE, 0.5);
});

test('missing audio stream fails hasVideoAudio check', () => {
  const noAudio = {
    streams: [GOOD_FFPROBE.streams[0]],
    format: GOOD_FFPROBE.format,
  };
  const result = hasVideoAudio(noAudio);
  assert.equal(result.pass, false);
  assert.match(result.reason, /audio/);
});

test('missing video stream fails hasVideoAudio check', () => {
  const noVideo = {
    streams: [GOOD_FFPROBE.streams[1]],
    format: GOOD_FFPROBE.format,
  };
  const result = hasVideoAudio(noVideo);
  assert.equal(result.pass, false);
  assert.match(result.reason, /video/);
});

test('file size 0 fails size check', () => {
  const result = checkSize({ size: 0 });
  assert.equal(result.pass, false);
  assert.match(result.reason, /too small/);
});

test('file size below 1KB fails, at 1KB passes', () => {
  assert.equal(checkSize({ size: 1023 }).pass, false);
  assert.equal(checkSize({ size: 1024 }).pass, true);
  assert.equal(MIN_FILE_SIZE, 1024);
});

test('blackdetect score 1.0 fails notBlank check', () => {
  const blank = {
    ...GOOD_FFPROBE,
    blackdetect: { score: 1.0, black_duration: 12.5 },
  };
  const result = checkNotBlank(blank);
  assert.equal(result.pass, false);
  assert.match(result.reason, /blank/);
});

test('blackdetect score below 1.0 passes notBlank check', () => {
  const mostlyVisible = {
    ...GOOD_FFPROBE,
    blackdetect: { score: 0.25, black_duration: 3.1 },
  };
  assert.equal(checkNotBlank(mostlyVisible).pass, true);
});

test('blackdetect report nested under filters is understood', () => {
  const blank = {
    ...GOOD_FFPROBE,
    filters: { blackdetect: [{ score: 1.0 }] },
  };
  assert.equal(checkNotBlank(blank).pass, false);
});

test('ffprobe JSON may be passed as a string', () => {
  const result = checkDuration(JSON.stringify(GOOD_FFPROBE), 12.5);
  assert.equal(result.pass, true);
});

test('missing duration fails the duration check', () => {
  const result = checkDuration({ streams: GOOD_FFPROBE.streams }, 12.5);
  assert.equal(result.pass, false);
  assert.match(result.reason, /duration/);
});

test('validateRender reports every failing check', () => {
  const broken = {
    streams: [GOOD_FFPROBE.streams[0]],
    format: { duration: '5.000000' },
    blackdetect: { score: 1.0 },
  };
  const summary = validateRender(broken, 12.5, { size: 0 });
  assert.equal(summary.pass, false);
  assert.equal(summary.checks.duration.pass, false);
  assert.equal(summary.checks.streams.pass, false);
  assert.equal(summary.checks.size.pass, false);
  assert.equal(summary.checks.notBlank.pass, false);
  assert.equal(summary.reasons.length, 4);
});
