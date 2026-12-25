// US0334: Vid end-to-end test - timeline creation and 16:9 render
// Tests timeline editing and 16:9 MP4 render using fake-ffmpeg
// Run with: node --test tests/e2e/vid-core.test.mjs

import assert from 'node:assert/strict';
import { describe, test, before, after } from 'node:test';
import { createTimeline, createTrack, createClip, TIMELINE_VERSION } from '../../src/vid/timeline-model.mjs';
import { buildFilterGraph, ASPECT_PRESETS, PRESET_NAMES } from '../../src/vid/ffmpeg-filter.mjs';
import { DURATION_TOLERANCE, checkDuration, validateRender } from '../../src/vid/render-validate.mjs';

// Fake FFmpeg adapter for testing
function createFakeFFmpeg() {
  return {
    name: 'fake-ffmpeg',
    async renderVideo(timeline, preset = '16:9') {
      // Build filter graph
      const { filterComplex, inputs } = buildFilterGraph(timeline, preset);
      
      // Calculate duration from timeline
      const duration = calculateTimelineDuration(timeline);
      
      // Return fake buffer with duration metadata
      return {
        buffer: Buffer.from(`fake-video-${preset}-${duration}s`),
        duration,
        preset,
        filterComplex,
        inputs,
        format: 'mp4'
      };
    }
  };
}

// Calculate total duration from timeline clips
function calculateTimelineDuration(timeline) {
  const tracks = timeline?.tracks ?? [];
  let maxEnd = 0;
  
  for (const track of tracks) {
    if (track?.type !== 'video') continue;
    for (const clip of (track.clips ?? [])) {
      const end = (clip.start ?? 0) + (clip.duration ?? 0);
      if (end > maxEnd) maxEnd = end;
    }
  }
  
  return maxEnd;
}

describe('US0334 vid-core e2e', () => {
  let fakeFfmpeg;

  before(() => {
    fakeFfmpeg = createFakeFFmpeg();
  });

  describe('Timeline creation', () => {
    test('creates timeline from tutorial template with tracks and default clips', () => {
      // Create a timeline with a single video track and clip
      const timeline = createTimeline({
        version: TIMELINE_VERSION,
        tracks: [
          createTrack({
            id: 'track-video-1',
            type: 'video',
            clips: [
              createClip({
                id: 'clip-1',
                src: 'testsrc.mp4',
                start: 0,
                duration: 10,
                trimIn: 0,
                trimOut: 10
              })
            ]
          })
        ]
      });

      // Verify timeline structure
      assert.equal(timeline.version, 1, 'timeline version should be 1');
      assert.ok(Array.isArray(timeline.tracks), 'tracks should be an array');
      assert.equal(timeline.tracks.length, 1, 'should have 1 track');
      assert.equal(timeline.tracks[0].type, 'video', 'track type should be video');
      assert.equal(timeline.tracks[0].clips.length, 1, 'should have 1 clip');
    });

    test('verifies clip metadata is correct', () => {
      const timeline = createTimeline({
        tracks: [
          createTrack({
            id: 'track-video-1',
            type: 'video',
            clips: [
              createClip({
                id: 'clip-testsrc',
                src: 'testsrc.mp4',
                start: 0,
                duration: 10,
                trimIn: 0,
                trimOut: 10
              })
            ]
          })
        ]
      });

      const clip = timeline.tracks[0].clips[0];
      
      assert.equal(clip.id, 'clip-testsrc', 'clip id should match');
      assert.equal(clip.src, 'testsrc.mp4', 'clip src should match');
      assert.equal(clip.start, 0, 'clip start should be 0');
      assert.equal(clip.duration, 10, 'clip duration should be 10');
      assert.equal(clip.trimIn, 0, 'clip trimIn should be 0');
      assert.equal(clip.trimOut, 10, 'clip trimOut should be 10');
    });
  });

  describe('Filter graph generation', () => {
    test('buildFilterGraph receives correct structure for 16:9 render preset', () => {
      const timeline = createTimeline({
        tracks: [
          createTrack({
            id: 'track-video-1',
            type: 'video',
            clips: [
              createClip({
                id: 'clip-1',
                src: 'testsrc.mp4',
                start: 0,
                duration: 10,
                trimIn: 0,
                trimOut: 10
              })
            ]
          })
        ]
      });

      const { filterComplex, inputs } = buildFilterGraph(timeline, '16:9');

      // Verify inputs
      assert.deepEqual(inputs, ['testsrc.mp4'], 'inputs should contain testsrc.mp4');
      
      // Verify filter complex contains expected elements
      assert.ok(filterComplex.includes('trim='), 'filterComplex should contain trim filter');
      assert.ok(filterComplex.includes('scale=1920:1080'), 'filterComplex should contain 16:9 scale');
      assert.ok(filterComplex.includes('concat=n=1'), 'filterComplex should contain concat filter');
    });

    test('exports correct aspect presets', () => {
      assert.deepEqual(PRESET_NAMES, ['16:9', '9:16'], 'preset names should be 16:9 and 9:16');
      assert.deepEqual(ASPECT_PRESETS['16:9'], { width: 1920, height: 1080 }, '16:9 preset should be 1920x1080');
      assert.deepEqual(ASPECT_PRESETS['9:16'], { width: 1080, height: 1920 }, '9:16 preset should be 1080x1920');
    });
  });

  describe('16:9 Render', () => {
    test('render MP4 16:9 returns buffer with correct duration', async () => {
      const timeline = createTimeline({
        tracks: [
          createTrack({
            id: 'track-video-1',
            type: 'video',
            clips: [
              createClip({
                id: 'clip-1',
                src: 'testsrc.mp4',
                start: 0,
                duration: 10,
                trimIn: 0,
                trimOut: 10
              })
            ]
          })
        ]
      });

      const result = await fakeFfmpeg.renderVideo(timeline, '16:9');

      // Verify result structure
      assert.ok(result.buffer, 'result should have buffer');
      assert.equal(result.duration, 10, 'duration should be 10 seconds');
      assert.equal(result.preset, '16:9', 'preset should be 16:9');
      assert.equal(result.format, 'mp4', 'format should be mp4');
    });

    test('duration 10.0s ± 0.1s for single 10s clip', async () => {
      const timeline = createTimeline({
        tracks: [
          createTrack({
            id: 'track-video-1',
            type: 'video',
            clips: [
              createClip({
                id: 'clip-1',
                src: 'testsrc.mp4',
                start: 0,
                duration: 10,
                trimIn: 0,
                trimOut: 10
              })
            ]
          })
        ]
      });

      const result = await fakeFfmpeg.renderVideo(timeline, '16:9');
      const expectedDuration = 10.0;
      const tolerance = 0.1;

      assert.ok(
        Math.abs(result.duration - expectedDuration) <= tolerance,
        `duration ${result.duration}s should be within ${tolerance}s of ${expectedDuration}s`
      );
    });

    test('validateRender checks duration matches timeline duration', () => {
      const timeline = createTimeline({
        tracks: [
          createTrack({
            id: 'track-video-1',
            type: 'video',
            clips: [
              createClip({
                id: 'clip-1',
                src: 'testsrc.mp4',
                start: 0,
                duration: 10,
                trimIn: 0,
                trimOut: 10
              })
            ]
          })
        ]
      });

      const expectedDuration = calculateTimelineDuration(timeline);
      const ffprobeOutput = {
        format: { duration: '10.000000' },
        streams: [
          { codec_type: 'video', duration: '10.000000' },
          { codec_type: 'audio', duration: '10.000000' }
        ]
      };
      const fileStats = { size: 1024 * 1024 }; // 1MB

      const validation = validateRender(ffprobeOutput, expectedDuration, fileStats);

      assert.ok(validation.pass, `validation should pass: ${validation.reasons?.join(', ')}`);
      assert.ok(validation.checks.duration.pass, 'duration check should pass');
      assert.ok(validation.checks.streams.pass, 'streams check should pass');
      assert.ok(validation.checks.size.pass, 'size check should pass');
    });
  });
});