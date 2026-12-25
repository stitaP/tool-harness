import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildAudioScript } from '../src/audio/script.mjs';
import { buildFfmetadata, buildTtsInvocation, detectOS, renderAudioOverview } from '../src/audio/tts.mjs';

describe('audio overview script & TTS mixer', () => {
  it('builds a two-host script with chapters grounded in sources', () => {
    const script = buildAudioScript({
      notebookTitle: 'Fusion Lab',
      sources: [
        { id: 's1', title: 'Tokamak Brief', kind: 'text' },
        { id: 's2', title: 'Magnet Design', kind: 'pdf' },
      ],
      chunks: [
        { chunkId: 'c1', sourceId: 's1', heading: 'Confinement', text: 'High-temperature superconductors shrink tokamak volume significantly.' },
        { chunkId: 'c2', sourceId: 's2', heading: 'Coils', text: 'REBCO tapes operate at 20 Tesla magnetic fields.' },
      ],
    });

    assert.ok(script.chapters.length >= 4);
    assert.ok(script.turns.some((t) => t.speaker === 'Alex'));
    assert.ok(script.turns.some((t) => t.speaker === 'Sam'));
    assert.ok(script.turns.some((t) => t.text.includes('REBCO tapes')));
  });

  it('builds OS TTS commands and FFmpeg chapter metadata accurately', () => {
    assert.equal(detectOS('darwin'), 'macos');
    const mac = buildTtsInvocation('macos', { text: 'Hello world', voice: 'Daniel', outputPath: 'clip.aiff' });
    assert.equal(mac.command, 'say');
    assert.deepEqual(mac.args, ['-v', 'Daniel', '-o', 'clip.aiff', 'Hello world']);

    const meta = buildFfmetadata({
      title: 'Overview',
      chapters: [{ title: 'Intro', startSec: 0, endSec: 3.5 }],
    });
    assert.match(meta, /\[CHAPTER\]/);
    assert.match(meta, /START=0/);
    assert.match(meta, /END=3500/);
  });

  it('renders a real MP3 file with chapter marks using ffmpeg', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sourcemind-audio-test-'));
    try {
      const outPath = join(dir, 'overview.mp3');
      const res = await renderAudioOverview({
        title: 'Test Overview',
        turns: [
          { index: 0, speaker: 'Alex', text: 'Welcome to SourceMind.', chapterIndex: 0 },
          { index: 1, speaker: 'Sam', text: 'Here are the key source highlights.', chapterIndex: 1 },
        ],
        chapters: [
          { index: 0, title: 'Introduction', startTurn: 0 },
          { index: 1, title: 'Highlights', startTurn: 1 },
        ],
        outputPath: outPath,
        provider: 'synth',
      });

      assert.equal(existsSync(outPath), true);
      assert.ok(res.byteSize > 500);
      assert.ok(res.durationSec > 0.5);
      assert.equal(res.chapters.length, 2);
      assert.ok(res.chapters[1].startSec > 0);
      const bytes = readFileSync(outPath);
      assert.equal(bytes.subarray(0, 3).toString('ascii'), 'ID3');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
