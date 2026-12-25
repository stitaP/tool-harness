import test from 'node:test';
import assert from 'node:assert/strict';

import {
  TRACK_TYPES,
  createClip,
  createTimeline,
  createTrack,
  validateTimeline,
} from '../../src/vid/timeline-model.mjs';
import {
  cutAt,
  rippleDelete,
  splitClip,
  trimClip,
} from '../../src/vid/timeline-ops.mjs';

function sampleTimeline() {
  return {
    version: 1,
    tracks: [
      {
        id: 'track-video',
        type: 'video',
        clips: [
          { id: 'v1', src: 'a.mp4', start: 0, duration: 10, trimIn: 0, trimOut: 10 },
          { id: 'v2', src: 'b.mp4', start: 10, duration: 10, trimIn: 0, trimOut: 10 },
          { id: 'v3', src: 'c.mp4', start: 20, duration: 10, trimIn: 0, trimOut: 10 },
        ],
      },
      {
        id: 'track-audio',
        type: 'audio',
        clips: [
          { id: 'a1', src: 'voice.wav', start: 0, duration: 30, trimIn: 0, trimOut: 30 },
        ],
      },
    ],
  };
}

test('schema supports the four track types and clip fields', () => {
  assert.deepEqual([...TRACK_TYPES], ['video', 'overlay', 'audio', 'caption']);
  const timeline = createTimeline({
    tracks: [
      createTrack({ id: 't1', type: 'video', clips: [createClip({ id: 'c1', src: 'x.mp4', start: 0, duration: 4, trimIn: 1, trimOut: 5 })] }),
      createTrack({ id: 't2', type: 'overlay' }),
      createTrack({ id: 't3', type: 'audio' }),
      createTrack({ id: 't4', type: 'caption' }),
    ],
  });
  assert.equal(timeline.tracks.length, 4);
  assert.equal(timeline.tracks[0].clips[0].src, 'x.mp4');
  assert.equal(timeline.tracks[0].clips[0].start, 0);
  assert.equal(timeline.tracks[0].clips[0].trimIn, 1);
  assert.equal(timeline.tracks[0].clips[0].trimOut, 5);
  const { valid, errors } = validateTimeline(timeline);
  assert.deepEqual(errors, []);
  assert.equal(valid, true);
});

test('cutAt(5) on a 10s clip yields two 5s clips with adjusted trimIn/trimOut', () => {
  const timeline = sampleTimeline();
  const result = cutAt(timeline, 5);
  const clips = result.tracks[0].clips;
  assert.equal(clips.length, 4);
  const left = clips.find((c) => c.id === 'v1');
  const right = clips.find((c) => c.id !== 'v1' && c.start === 5);
  assert.ok(right, 'right half of the cut clip exists');
  assert.equal(left.duration, 5);
  assert.equal(left.trimIn, 0);
  assert.equal(left.trimOut, 5);
  assert.equal(right.duration, 5);
  assert.equal(right.start, 5);
  assert.equal(right.trimIn, 5);
  assert.equal(right.trimOut, 10);
  // untouched clips keep their boundaries
  assert.equal(clips.find((c) => c.id === 'v2').start, 10);
  assert.equal(clips.find((c) => c.id === 'v2').duration, 10);
});

test('cutAt cuts every track that spans the time', () => {
  const timeline = sampleTimeline();
  const result = cutAt(timeline, 5);
  const audio = result.tracks[1].clips;
  assert.equal(audio.length, 2);
  assert.equal(audio[0].duration, 5);
  assert.equal(audio[1].start, 5);
  assert.equal(audio[1].duration, 25);
  assert.equal(audio[1].trimIn, 5);
  assert.equal(audio[1].trimOut, 30);
});

test('splitClip splits only the requested clip', () => {
  const timeline = sampleTimeline();
  const result = splitClip(timeline, 'v2', 15);
  const clips = result.tracks[0].clips;
  assert.equal(clips.length, 4);
  const left = clips.find((c) => c.id === 'v2');
  const right = clips.find((c) => c.id !== 'v2' && c.id !== 'v1' && c.id !== 'v3' && c.start === 15);
  assert.ok(right);
  assert.equal(left.start, 10);
  assert.equal(left.duration, 5);
  assert.equal(left.trimOut, 5);
  assert.equal(right.start, 15);
  assert.equal(right.duration, 5);
  assert.equal(right.trimIn, 5);
  assert.equal(right.trimOut, 10);
  // other tracks untouched
  assert.equal(result.tracks[1].clips.length, 1);
});

test('splitClip throws for unknown clip or time outside the clip', () => {
  const timeline = sampleTimeline();
  assert.throws(() => splitClip(timeline, 'nope', 5), /Unknown clip id/);
  assert.throws(() => splitClip(timeline, 'v1', 50), /not inside clip/);
});

test('trimClip adjusts source trim without changing timeline position', () => {
  const timeline = sampleTimeline();
  const result = trimClip(timeline, 'v1', 2, 7);
  const clip = result.tracks[0].clips.find((c) => c.id === 'v1');
  assert.equal(clip.start, 0);
  assert.equal(clip.trimIn, 2);
  assert.equal(clip.trimOut, 7);
  assert.equal(clip.duration, 5);
  // other clips untouched
  assert.equal(result.tracks[0].clips.find((c) => c.id === 'v2').start, 10);
});

test('trimClip rejects invalid trim values', () => {
  const timeline = sampleTimeline();
  assert.throws(() => trimClip(timeline, 'v1', 5, 2), /trimOut >= trimIn/);
  assert.throws(() => trimClip(timeline, 'missing', 0, 1), /Unknown clip id/);
});

test('rippleDelete of a middle clip shifts later clips left by the deleted duration', () => {
  const timeline = sampleTimeline();
  const result = rippleDelete(timeline, 'v2');
  const clips = result.tracks[0].clips;
  assert.equal(clips.length, 2);
  assert.equal(clips.find((c) => c.id === 'v1').start, 0);
  const v3 = clips.find((c) => c.id === 'v3');
  assert.equal(v3.start, 10);
  assert.equal(v3.duration, 10);
  // other tracks keep their positions
  assert.equal(result.tracks[1].clips[0].start, 0);
});

test('editing functions are pure: the input timeline is never mutated', () => {
  const timeline = sampleTimeline();
  const snapshot = JSON.stringify(timeline);
  cutAt(timeline, 5);
  splitClip(timeline, 'v2', 15);
  trimClip(timeline, 'v1', 2, 7);
  rippleDelete(timeline, 'v2');
  assert.equal(JSON.stringify(timeline), snapshot);
});

test('results are valid timelines and track integrity is preserved', () => {
  const timeline = sampleTimeline();
  for (const result of [
    cutAt(timeline, 5),
    splitClip(timeline, 'v2', 15),
    trimClip(timeline, 'v1', 2, 7),
    rippleDelete(timeline, 'v2'),
  ]) {
    const { valid, errors } = validateTimeline(result);
    assert.deepEqual(errors, []);
    assert.equal(valid, true);
    assert.equal(result.tracks.length, timeline.tracks.length);
    result.tracks.forEach((track, index) => {
      assert.equal(track.type, timeline.tracks[index].type);
      assert.equal(track.id, timeline.tracks[index].id);
    });
  }
});
