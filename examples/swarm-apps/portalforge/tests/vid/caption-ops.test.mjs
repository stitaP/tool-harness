// US0305: tests for caption track operations (SRT/VTT parse, serialize,
// caption clips on the timeline).
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createTimeline,
  createTrack,
  validateTimeline,
  TRACK_TYPES,
} from '../../src/vid/timeline-model.mjs';
import {
  parseTimestamp,
  formatTimestamp,
  parseSRT,
  parseVTT,
  serializeToSRT,
  serializeToVTT,
  addCaptionClip,
  editCaptionOnTimeline,
  removeCaptionClip,
  captionCues,
  timelineToSRT,
  timelineToVTT,
  importCaptions,
  findCaptionTrack,
} from '../../src/vid/caption-ops.mjs';

test('parseSRT: card test case — clip at 1s-3s with text Hello', () => {
  const cues = parseSRT('1\n00:00:01,000 --> 00:00:03,000\nHello');
  assert.equal(cues.length, 1);
  assert.equal(cues[0].start, 1);
  assert.equal(cues[0].end, 3);
  assert.equal(cues[0].text, 'Hello');
});

test('parseSRT handles multiple cues and multi-line text', () => {
  const srt = [
    '1',
    '00:00:01,000 --> 00:00:03,000',
    'Hello',
    '',
    '2',
    '00:00:04,500 --> 00:00:06,000',
    'Second caption',
    'continues here',
  ].join('\n');
  const cues = parseSRT(srt);
  assert.equal(cues.length, 2);
  assert.equal(cues[1].start, 4.5);
  assert.equal(cues[1].end, 6);
  assert.equal(cues[1].text, 'Second caption continues here');
});

test('parseVTT parses WEBVTT with dot milliseconds and cue ids', () => {
  const vtt = [
    'WEBVTT',
    '',
    'intro-cue',
    '00:00:01.000 --> 00:00:03.000',
    'Hello',
    '',
    '00:00:04.000 --> 00:00:05.500',
    'Next',
  ].join('\n');
  const cues = parseVTT(vtt);
  assert.equal(cues.length, 2);
  assert.equal(cues[0].start, 1);
  assert.equal(cues[0].end, 3);
  assert.equal(cues[0].text, 'Hello');
  assert.equal(cues[1].start, 4);
  assert.equal(cues[1].end, 5.5);
});

test('parseSRT skips VTT NOTE blocks without timing lines', () => {
  const vtt = 'WEBVTT\n\nNOTE this is a note\n\n00:00:00.000 --> 00:00:01.000\nHi';
  const cues = parseSRT(vtt);
  assert.equal(cues.length, 1);
  assert.equal(cues[0].text, 'Hi');
});

test('parseTimestamp accepts comma and dot milliseconds and rejects junk', () => {
  assert.equal(parseTimestamp('00:00:01,500'), 1.5);
  assert.equal(parseTimestamp('01:02:03.250'), 3723.25);
  assert.throws(() => parseTimestamp('not-a-time'), /Invalid timestamp/);
});

test('formatTimestamp round-trips through parseTimestamp (SRT and VTT styles)', () => {
  for (const style of ['srt', 'vtt']) {
    const t = 3723.25;
    const formatted = formatTimestamp(t, style);
    assert.equal(parseTimestamp(formatted), t);
  }
  assert.equal(formatTimestamp(1, 'srt'), '00:00:01,000');
  assert.equal(formatTimestamp(1, 'vtt'), '00:00:01.000');
});

test('SRT round-trip: parse -> serialize -> parse is stable', () => {
  const srt = '1\n00:00:01,000 --> 00:00:03,000\nHello\n\n2\n00:00:04,000 --> 00:00:06,250\nWorld';
  const cues = parseSRT(srt);
  const again = parseSRT(serializeToSRT(cues));
  assert.deepEqual(again, cues);
});

test('VTT round-trip: parse -> serialize -> parse is stable', () => {
  const vtt = 'WEBVTT\n\n00:00:01.000 --> 00:00:03.000\nHello\n\n00:00:04.000 --> 00:00:06.250\nWorld';
  const cues = parseVTT(vtt);
  const again = parseVTT(serializeToVTT(cues));
  assert.deepEqual(again, cues);
});

test('serializeToSRT emits index, comma milliseconds and text', () => {
  const srt = serializeToSRT([{ start: 1, end: 3, text: 'Hello' }]);
  assert.equal(srt, '1\n00:00:01,000 --> 00:00:03,000\nHello\n');
});

test('serializeToVTT emits WEBVTT header and dot milliseconds', () => {
  const vtt = serializeToVTT([{ start: 1, end: 3, text: 'Hello' }]);
  assert.equal(vtt, 'WEBVTT\n\n1\n00:00:01.000 --> 00:00:03.000\nHello\n');
});

test('addCaptionClip creates a caption track and positions the clip at start..end', () => {
  const timeline = createTimeline();
  const clip = addCaptionClip(timeline, { text: 'Hello', start: 1, end: 3 });
  assert.equal(findCaptionTrack(timeline)?.type, 'caption');
  assert.ok(TRACK_TYPES.includes('caption'));
  assert.equal(clip.start, 1);
  assert.equal(clip.duration, 2);
  assert.equal(clip.text, 'Hello');
  assert.equal(clip.trimIn, 1);
  assert.equal(clip.trimOut, 3);
  assert.equal(validateTimeline(timeline).valid, true);
});

test('addCaptionClip reuses an existing caption track', () => {
  const timeline = createTimeline({
    tracks: [{ type: 'caption', clips: [] }],
  });
  addCaptionClip(timeline, { text: 'A', start: 0, end: 1 });
  addCaptionClip(timeline, { text: 'B', start: 2, end: 4 });
  const track = findCaptionTrack(timeline);
  assert.equal(track.clips.length, 2);
  assert.equal(timeline.tracks.length, 1);
});

test('addCaptionClip rejects empty text and inverted ranges', () => {
  const timeline = createTimeline();
  assert.throws(() => addCaptionClip(timeline, { text: '', start: 0, end: 1 }), /text is required/);
  assert.throws(() => addCaptionClip(timeline, { text: 'x', start: 3, end: 1 }), /end > start/);
});

test('editCaptionOnTimeline changes text and moves the clip', () => {
  const timeline = createTimeline();
  const clip = addCaptionClip(timeline, { text: 'Hello', start: 1, end: 3 });
  const updated = editCaptionOnTimeline(timeline, clip.id, { text: 'Hi', start: 5, end: 7 });
  assert.equal(updated.text, 'Hi');
  assert.equal(updated.start, 5);
  assert.equal(updated.duration, 2);
  assert.equal(updated.trimIn, 5);
  assert.equal(updated.trimOut, 7);
  assert.equal(validateTimeline(timeline).valid, true);
});

test('editCaptionOnTimeline rejects unknown clips and non-caption clips', () => {
  const timeline = createTimeline({
    tracks: [{ type: 'video', clips: [{ id: 'v1', src: 'a.mp4', start: 0, duration: 5, trimIn: 0, trimOut: 5 }] }],
  });
  assert.throws(() => editCaptionOnTimeline(timeline, 'nope', { text: 'x' }), /not found/);
  assert.throws(() => editCaptionOnTimeline(timeline, 'v1', { text: 'x' }), /not on a caption track/);
});

test('removeCaptionClip removes only caption clips', () => {
  const timeline = createTimeline();
  const clip = addCaptionClip(timeline, { text: 'Hello', start: 1, end: 3 });
  assert.equal(removeCaptionClip(timeline, clip.id), true);
  assert.equal(findCaptionTrack(timeline).clips.length, 0);
  assert.equal(removeCaptionClip(timeline, clip.id), false);
});

test('captionCues sorts by start and renumbers', () => {
  const timeline = createTimeline();
  addCaptionClip(timeline, { text: 'B', start: 4, end: 6 });
  addCaptionClip(timeline, { text: 'A', start: 1, end: 3 });
  const cues = captionCues(timeline);
  assert.deepEqual(cues.map((c) => c.text), ['A', 'B']);
  assert.deepEqual(cues.map((c) => c.index), [1, 2]);
});

test('SRT import creates caption clips at correct timeline positions', () => {
  const timeline = createTimeline();
  const clips = importCaptions(
    timeline,
    '1\n00:00:01,000 --> 00:00:03,000\nHello\n\n2\n00:00:04,000 --> 00:00:06,000\nWorld'
  );
  assert.equal(clips.length, 2);
  const track = findCaptionTrack(timeline);
  assert.equal(track.clips[0].start, 1);
  assert.equal(track.clips[0].duration, 2);
  assert.equal(track.clips[0].text, 'Hello');
  assert.equal(track.clips[1].start, 4);
  assert.equal(track.clips[1].duration, 2);
  assert.equal(validateTimeline(timeline).valid, true);
});

test('timeline caption track serializes to valid SRT and VTT', () => {
  const timeline = createTimeline();
  addCaptionClip(timeline, { text: 'Hello', start: 1, end: 3 });
  addCaptionClip(timeline, { text: 'World', start: 4, end: 6 });
  const srt = timelineToSRT(timeline);
  assert.match(srt, /^1\n00:00:01,000 --> 00:00:03,000\nHello\n\n2\n00:00:04,000 --> 00:00:06,000\nWorld\n$/);
  const vtt = timelineToVTT(timeline);
  assert.match(vtt, /^WEBVTT\n\n1\n00:00:01\.000 --> 00:00:03\.000\nHello\n\n2\n00:00:04\.000 --> 00:00:06\.000\nWorld\n$/);
  // And the serialized forms parse back to the same cues.
  assert.deepEqual(parseSRT(srt), captionCues(timeline));
  assert.deepEqual(parseVTT(vtt), captionCues(timeline));
});

test('caption clips coexist with video clips on other tracks', () => {
  const timeline = createTimeline({
    tracks: [{ type: 'video', clips: [{ id: 'v1', src: 'rec.mp4', start: 0, duration: 10, trimIn: 0, trimOut: 10 }] }],
  });
  addCaptionClip(timeline, { text: 'Hello', start: 1, end: 3 });
  assert.equal(timeline.tracks.length, 2);
  assert.equal(validateTimeline(timeline).valid, true);
});
