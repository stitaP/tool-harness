import test from 'node:test';
import assert from 'node:assert/strict';

import { buildFilterGraph, ASPECT_PRESETS, PRESET_NAMES } from '../../src/vid/ffmpeg-filter.mjs';
import { createTimeline, createTrack, createClip } from '../../src/vid/timeline-model.mjs';

function videoTimeline(clips) {
  return createTimeline({
    tracks: [createTrack({ id: 'track-video', type: 'video', clips })],
  });
}

test('exports the two aspect presets', () => {
  assert.deepEqual(PRESET_NAMES, ['16:9', '9:16']);
  assert.deepEqual(ASPECT_PRESETS['16:9'], { width: 1920, height: 1080 });
  assert.deepEqual(ASPECT_PRESETS['9:16'], { width: 1080, height: 1920 });
});

test('16:9 timeline with one video clip produces concat + scale=1920:1080', () => {
  const timeline = videoTimeline([
    createClip({ id: 'clip-1', src: 'a.mp4', start: 0, duration: 5, trimIn: 0, trimOut: 5 }),
  ]);

  const { filterComplex, inputs } = buildFilterGraph(timeline, '16:9');

  assert.deepEqual(inputs, ['a.mp4']);
  assert.match(filterComplex, /\[0:v\]trim=start=0:end=5/);
  assert.match(filterComplex, /scale=1920:1080:force_original_aspect_ratio=decrease/);
  assert.match(filterComplex, /pad=1920:1080:\(ow-iw\)\/2:\(oh-ih\)\/2/);
  assert.match(filterComplex, /concat=n=1:v=1:a=0/);
});

test('9:16 timeline with vertical video produces scale=1080:1920 with padding', () => {
  const timeline = videoTimeline([
    createClip({ id: 'clip-v', src: 'vertical.mp4', start: 0, duration: 4, trimIn: 0, trimOut: 4 }),
  ]);

  const { filterComplex, inputs } = buildFilterGraph(timeline, '9:16');

  assert.deepEqual(inputs, ['vertical.mp4']);
  assert.ok(
    filterComplex.includes(
      'scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2',
    ),
    `expected exact 9:16 scale+pad chain in: ${filterComplex}`,
  );
  assert.match(filterComplex, /concat=n=1:v=1:a=0/);
});

test('timeline with two video clips produces concat filter with correct trim', () => {
  const timeline = videoTimeline([
    createClip({ id: 'clip-1', src: 'a.mp4', start: 0, duration: 5, trimIn: 0, trimOut: 5 }),
    createClip({ id: 'clip-2', src: 'b.mp4', start: 5, duration: 3, trimIn: 1.5, trimOut: 4.5 }),
  ]);

  const { filterComplex, inputs } = buildFilterGraph(timeline, '16:9');

  assert.deepEqual(inputs, ['a.mp4', 'b.mp4']);
  assert.match(filterComplex, /\[0:v\]trim=start=0:end=5/);
  assert.match(filterComplex, /\[1:v\]trim=start=1\.5:end=4\.5/);
  assert.match(filterComplex, /\[v0\]\[v1\]concat=n=2:v=1:a=0/);
});

test('static overlays are composited with the overlay filter and an enable window', () => {
  const timeline = createTimeline({
    tracks: [
      createTrack({
        id: 'track-video',
        type: 'video',
        clips: [createClip({ id: 'clip-1', src: 'a.mp4', start: 0, duration: 10, trimIn: 0, trimOut: 10 })],
      }),
      createTrack({
        id: 'track-overlay',
        type: 'overlay',
        clips: [
          {
            id: 'ov-1',
            src: 'logo.png',
            start: 2,
            duration: 3,
            trimIn: 0,
            trimOut: 3,
            overlayType: 'text',
            props: { x: 10, y: 20 },
            keyframes: [],
          },
        ],
      }),
    ],
  });

  const { filterComplex, inputs } = buildFilterGraph(timeline, '16:9');

  assert.deepEqual(inputs, ['a.mp4', 'logo.png']);
  assert.match(filterComplex, /overlay=x=10:y=20/);
  assert.match(filterComplex, /enable='between\(t,2,5\)'/);
});

test('unknown preset throws a TimelineError', () => {
  const timeline = videoTimeline([
    createClip({ id: 'clip-1', src: 'a.mp4', start: 0, duration: 1, trimIn: 0, trimOut: 1 }),
  ]);
  assert.throws(() => buildFilterGraph(timeline, '4:3'), /Unknown aspect preset/);
});

test('empty timeline returns an empty filter complex and no inputs', () => {
  const { filterComplex, inputs } = buildFilterGraph(createTimeline({ tracks: [] }), '16:9');
  assert.equal(filterComplex, '');
  assert.deepEqual(inputs, []);
});
