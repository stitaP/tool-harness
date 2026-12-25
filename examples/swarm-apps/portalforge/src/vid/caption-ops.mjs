// US0305: Caption track operations — parse/serialize SRT and WebVTT and manage
// caption clips on the Vid timeline (the 'caption' track type from
// src/vid/timeline-model.mjs). Pure functions: no I/O, no UI.
// Caption clip shape: { id, src: '', start, duration, trimIn, trimOut, text }
// where start/duration are timeline seconds (duration = end - start).

import {
  createClip,
  createTrack,
  findClip,
  TimelineError,
} from './timeline-model.mjs';

/** Parse "HH:MM:SS,mmm" (SRT) or "HH:MM:SS.mmm" / "HH:MM:SS.mmm" (VTT) to seconds. */
export function parseTimestamp(value) {
  const m = /^(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})$/.exec(String(value).trim());
  if (!m) throw new TimelineError(`Invalid timestamp: ${value}`);
  const [, h, min, s, ms] = m;
  return (
    Number(h) * 3600 + Number(min) * 60 + Number(s) + Number(ms.padEnd(3, '0')) / 1000
  );
}

/** Format seconds as "HH:MM:SS,mmm" (SRT) or "HH:MM:SS.mmm" (vtt). */
export function formatTimestamp(seconds, style = 'srt') {
  const total = Math.max(0, Number(seconds) || 0);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = Math.floor(total % 60);
  const ms = Math.round((total - Math.floor(total)) * 1000);
  const sep = style === 'vtt' ? '.' : ',';
  const pad = (n, w = 2) => String(n).padStart(w, '0');
  return `${pad(h)}:${pad(m)}:${pad(s)}${sep}${pad(ms, 3)}`;
}

/** Split a caption block body into a single-line text (newlines -> space). */
function blockToText(lines) {
  return lines.join(' ').replace(/\s+/g, ' ').trim();
}

/**
 * Parse SRT or WebVTT subtitle text into caption cue objects.
 * Accepts both formats (VTT is detected by its WEBVTT header and ' --> ').
 * @returns {Array<{index, start, end, text}>} start/end in seconds
 */
export function parseSRT(input) {
  const raw = String(input ?? '');
  const isVtt = /^\uFEFF?WEBVTT/.test(raw.trimStart());
  const blocks = raw
    .replace(/\r\n?/g, '\n')
    .trim()
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);

  const cues = [];
  for (const block of blocks) {
    const lines = block.split('\n');
    let i = 0;
    // Optional index line (SRT always has one; VTT cue identifiers may too).
    let index = cues.length + 1;
    if (!lines[i].includes('-->')) {
      const asNum = Number(lines[i]);
      if (Number.isInteger(asNum) && String(asNum) === lines[i].trim()) {
        index = asNum;
      }
      i += 1;
    }
    const timing = lines[i];
    if (!timing || !timing.includes('-->')) {
      continue; // WEBVTT header block or NOTE/STYLE blocks: skip
    }
    const [startRaw, endRaw] = timing.split('-->').map((s) => s.trim().split(/\s+/)[0]);
    const start = parseTimestamp(startRaw);
    const end = parseTimestamp(endRaw);
    const text = blockToText(lines.slice(i + 1));
    if (text) cues.push({ index, start, end, text });
  }
  return isVtt ? cues : cues;
}

/** Parse WebVTT (same engine as parseSRT; kept as an explicit alias). */
export function parseVTT(input) {
  return parseSRT(input);
}

/**
 * Serialize cue objects ({start, end, text}) to SRT.
 * @param {Array<{start:number,end:number,text:string}>} cues
 */
export function serializeToSRT(cues) {
  const list = Array.isArray(cues) ? cues : [];
  return (
    list
      .map((cue, i) => {
        const text = String(cue.text ?? '').replace(/\s+/g, ' ').trim();
        return `${i + 1}\n${formatTimestamp(cue.start, 'srt')} --> ${formatTimestamp(cue.end, 'srt')}\n${text}`;
      })
      .join('\n\n') + (list.length ? '\n' : '')
  );
}

/** Serialize cue objects to WebVTT (with WEBVTT header). */
export function serializeToVTT(cues) {
  const list = Array.isArray(cues) ? cues : [];
  const body = list
    .map((cue, i) => {
      const text = String(cue.text ?? '').replace(/\s+/g, ' ').trim();
      return `${i + 1}\n${formatTimestamp(cue.start, 'vtt')} --> ${formatTimestamp(cue.end, 'vtt')}\n${text}`;
    })
    .join('\n\n');
  return body ? `WEBVTT\n\n${body}\n` : 'WEBVTT\n';
}

/** True when the track is a caption track. */
export function isCaptionTrack(track) {
  return track?.type === 'caption';
}

/** Find the first caption track, or null. */
export function findCaptionTrack(timeline) {
  return (timeline?.tracks ?? []).find(isCaptionTrack) ?? null;
}

/**
 * Add a caption clip with `text` from `start` to `end` (seconds) to the
 * timeline's caption track (created if missing). Returns the new clip.
 */
export function addCaptionClip(timeline, { text, start, end, id } = {}) {
  if (typeof text !== 'string' || text.length === 0) {
    throw new TimelineError('caption text is required');
  }
  const s = Number(start);
  const e = Number(end);
  if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s) {
    throw new TimelineError(`caption needs end > start (got ${start}..${end})`);
  }
  let track = findCaptionTrack(timeline);
  if (!track) {
    track = createTrack({ type: 'caption' });
    timeline.tracks.push(track);
  }
  const clip = createClip({
    id,
    src: '',
    start: s,
    duration: e - s,
    trimIn: s,
    trimOut: e,
    text,
  });
  track.clips.push(clip);
  return clip;
}

/**
 * Edit a caption clip on the timeline: change its text and/or move/resize it
 * (start/end in seconds). Returns the updated clip. Throws TimelineError when
 * the clip does not exist or is not a caption clip.
 */
export function editCaptionOnTimeline(timeline, clipId, { text, start, end } = {}) {
  const found = findClip(timeline, clipId);
  if (!found) throw new TimelineError(`clip not found: ${clipId}`);
  const { clip } = found;
  if (!isCaptionTrack(found.track)) {
    throw new TimelineError(`clip ${clipId} is not on a caption track`);
  }
  if (text !== undefined) {
    if (typeof text !== 'string' || text.length === 0) {
      throw new TimelineError('caption text must be a non-empty string');
    }
    clip.text = text;
  }
  const s = start !== undefined ? Number(start) : clip.start;
  const e = end !== undefined ? Number(end) : clip.start + clip.duration;
  if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s) {
    throw new TimelineError(`caption needs end > start (got ${s}..${e})`);
  }
  clip.start = s;
  clip.duration = e - s;
  clip.trimIn = s;
  clip.trimOut = e;
  return clip;
}

/** Remove a caption clip by id. Returns true when it was removed. */
export function removeCaptionClip(timeline, clipId) {
  const found = findClip(timeline, clipId);
  if (!found || !isCaptionTrack(found.track)) return false;
  found.track.clips.splice(found.clipIndex, 1);
  return true;
}

/** All caption clips of a timeline, in start order, as cue objects. */
export function captionCues(timeline) {
  const track = findCaptionTrack(timeline);
  const clips = track?.clips ?? [];
  return clips
    .map((clip) => ({ index: 0, start: clip.start, end: clip.start + clip.duration, text: clip.text ?? '' }))
    .sort((a, b) => a.start - b.start)
    .map((cue, i) => ({ ...cue, index: i + 1 }));
}

/** Serialize the timeline's caption track to SRT. */
export function timelineToSRT(timeline) {
  return serializeToSRT(captionCues(timeline));
}

/** Serialize the timeline's caption track to WebVTT. */
export function timelineToVTT(timeline) {
  return serializeToVTT(captionCues(timeline));
}

/**
 * Import SRT/VTT text into the timeline: one caption clip per cue, positioned
 * at the cue's start/end. Returns the created clips.
 */
export function importCaptions(timeline, subtitleText) {
  const cues = parseSRT(subtitleText);
  return cues.map((cue) =>
    addCaptionClip(timeline, { text: cue.text, start: cue.start, end: cue.end })
  );
}

export default {
  parseTimestamp,
  formatTimestamp,
  parseSRT,
  parseVTT,
  serializeToSRT,
  serializeToVTT,
  isCaptionTrack,
  findCaptionTrack,
  addCaptionClip,
  editCaptionOnTimeline,
  removeCaptionClip,
  captionCues,
  timelineToSRT,
  timelineToVTT,
  importCaptions,
};
