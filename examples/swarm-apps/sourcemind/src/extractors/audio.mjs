// Audio transcript extractor supporting plain text, WebVTT (.vtt), SubRip (.srt),
// and JSON timestamped segments.

function formatSeconds(sec) {
  const total = Math.max(0, Math.floor(Number(sec) || 0));
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function parseVttOrSrt(raw) {
  const blocks = raw
    .replace(/\r\n/g, '\n')
    .replace(/^WEBVTT[^\n]*\n+/i, '')
    .split(/\n{2,}/);

  const lines = [];
  for (const block of blocks) {
    const rawLines = block.split('\n').map((l) => l.trim()).filter(Boolean);
    if (rawLines.length === 0) continue;

    // Skip numeric SRT cue index.
    let idx = 0;
    if (/^\d+$/.test(rawLines[0]) && rawLines.length > 1) idx = 1;

    const timeMatch = rawLines[idx]?.match(/^(\d{1,2}:)?(\d{2}:\d{2})[.,]\d{3}\s*-->/);
    if (timeMatch) {
      const hrs = timeMatch[1] && timeMatch[1] !== '00:' ? timeMatch[1] : '';
      const ts = `${hrs}${timeMatch[2]}`;
      const text = rawLines.slice(idx + 1).join(' ').replace(/<[^>]+>/g, '').trim();
      if (text) lines.push(`[${ts}] ${text}`);
    } else {
      const text = rawLines.join(' ').trim();
      if (text) lines.push(text);
    }
  }
  return lines.join('\n\n');
}

/**
 * Normalize an audio transcript (plain text, VTT, SRT, or JSON segments).
 * @param {string|Array|object} transcript
 * @returns {{ text: string, segmentCount: number }}
 */
export function extractAudioTranscript(transcript) {
  if (!transcript) {
    throw new Error('Audio source requires a transcript');
  }

  let parsed = transcript;
  if (typeof transcript === 'string') {
    const trimmed = transcript.trim();
    if (!trimmed) throw new Error('Audio transcript is empty');
    if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
      try {
        parsed = JSON.parse(trimmed);
      } catch {
        parsed = trimmed;
      }
    } else {
      parsed = trimmed;
    }
  }

  if (Array.isArray(parsed) || (typeof parsed === 'object' && Array.isArray(parsed.segments))) {
    const segments = Array.isArray(parsed) ? parsed : parsed.segments;
    const lines = segments
      .map((seg) => {
        const ts = seg.start !== undefined ? `[${formatSeconds(seg.start)}] ` : '';
        const speaker = seg.speaker ? `${seg.speaker}: ` : '';
        const body = String(seg.text ?? '').trim();
        return body ? `${ts}${speaker}${body}` : '';
      })
      .filter(Boolean);
    return { text: lines.join('\n\n'), segmentCount: lines.length };
  }

  const str = String(parsed);
  if (/-->/.test(str)) {
    const text = parseVttOrSrt(str);
    return { text, segmentCount: text.split('\n\n').filter(Boolean).length };
  }

  const text = str.replace(/\r\n/g, '\n').trim();
  return { text, segmentCount: text.split(/\n+/).filter(Boolean).length };
}

export default { extractAudioTranscript };
