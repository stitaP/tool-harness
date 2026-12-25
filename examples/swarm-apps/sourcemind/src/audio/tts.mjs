// Two-voice TTS adapter (macOS say / Linux espeak / Windows SAPI / synthetic WAV)
// and ffmpeg MP3 mixer with embedded ID3 chapter marks.

import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export function detectOS(platform = process.platform) {
  if (platform === 'darwin') return 'macos';
  if (platform === 'win32') return 'windows';
  if (platform === 'linux') return 'linux';
  return 'unknown';
}

/**
 * Build an OS-specific TTS invocation (command + args) for one voice clip.
 */
export function buildTtsInvocation(os, { text, voice, rate, outputPath }) {
  if (!text) throw new Error('TTS text is required');
  if (!outputPath) throw new Error('TTS outputPath is required');

  if (os === 'macos') {
    const args = [];
    if (voice) args.push('-v', voice);
    if (rate) args.push('-r', String(rate));
    args.push('-o', outputPath, String(text));
    return { command: 'say', args, outputPath };
  }

  if (os === 'linux') {
    const args = [];
    if (voice) args.push('-v', voice);
    if (rate) args.push('-s', String(rate));
    args.push('-w', outputPath, String(text));
    return { command: 'espeak', args, outputPath };
  }

  if (os === 'windows') {
    const psText = String(text).replace(/'/g, "''");
    const script =
      "Add-Type -AssemblyName System.Speech; " +
      "$s = New-Object System.Speech.Synthesis.SpeechSynthesizer; " +
      (voice ? `$s.SelectVoice('${voice}'); ` : '') +
      (rate ? `$s.Rate = ${Number(rate)}; ` : '') +
      `$s.SetOutputToWaveFile('${outputPath}'); ` +
      `$s.Speak('${psText}')`;
    return { command: 'powershell', args: ['-Command', script], outputPath };
  }

  throw new Error(`Unsupported OS for system TTS: ${os}`);
}

/**
 * Write a valid mono 16-bit PCM WAV file (used for silence gaps or synthetic test voice clips).
 */
export function writePcmWav(filePath, { durationSec = 0.25, freqHz = 0, sampleRate = 22050, amplitude = 0.18 } = {}) {
  const numSamples = Math.max(1, Math.floor(durationSec * sampleRate));
  const dataSize = numSamples * 2;
  const buf = Buffer.alloc(44 + dataSize);

  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16); // PCM
  buf.writeUInt16LE(1, 20);  // linear PCM
  buf.writeUInt16LE(1, 22);  // mono
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataSize, 40);

  if (freqHz > 0) {
    for (let i = 0; i < numSamples; i += 1) {
      const t = i / sampleRate;
      const env = Math.min(1, i / 400) * Math.min(1, (numSamples - i) / 400);
      const sample = Math.round(Math.sin(2 * Math.PI * freqHz * t) * amplitude * env * 32767);
      buf.writeInt16LE(sample, 44 + i * 2);
    }
  }
  writeFileSync(filePath, buf);
}

/**
 * Read exact duration of a WAV or AIFF file from headers or fallback to ffprobe.
 */
export async function probeDurationSec(filePath, execImpl = execFileAsync) {
  try {
    const buf = readFileSync(filePath);
    if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WAVE') {
      let offset = 12;
      let byteRate = 0;
      while (offset + 8 <= buf.length) {
        const chunkId = buf.subarray(offset, offset + 4).toString('ascii');
        const chunkSize = buf.readUInt32LE(offset + 4);
        if (chunkId === 'fmt ' && offset + 20 <= buf.length) {
          byteRate = buf.readUInt32LE(offset + 16);
        } else if (chunkId === 'data' && byteRate > 0) {
          return chunkSize / byteRate;
        }
        offset += 8 + chunkSize + (chunkSize % 2);
      }
    }
  } catch {
    // Fallback to ffprobe
  }
  try {
    const { stdout } = await execImpl('ffprobe', [
      '-v', 'error',
      '-show_entries', 'format=duration',
      '-of', 'default=noprint_wrappers=1:nokey=1',
      filePath,
    ]);
    const dur = Number.parseFloat(stdout.trim());
    if (Number.isFinite(dur) && dur > 0) return dur;
  } catch {
    // Fallback estimate
  }
  return 1.2;
}

export function buildFfmetadata({ title = 'SourceMind Audio Overview', chapters = [] }) {
  const lines = [';FFMETADATA1', `title=${String(title).replace(/[=;\n\r]/g, ' ')}`, 'artist=SourceMind'];
  for (const ch of chapters) {
    const startMs = Math.max(0, Math.round((ch.startSec ?? 0) * 1000));
    const endMs = Math.max(startMs + 100, Math.round((ch.endSec ?? ch.startSec + 1) * 1000));
    lines.push(
      '[CHAPTER]',
      'TIMEBASE=1/1000',
      `START=${startMs}`,
      `END=${endMs}`,
      `title=${String(ch.title || 'Chapter').replace(/[=;\n\r]/g, ' ')}`,
    );
  }
  return `${lines.join('\n')}\n`;
}

async function resolveMacVoices(execImpl) {
  try {
    const { stdout } = await execImpl('say', ['-v', '?']);
    const lines = stdout.split('\n').filter(Boolean);
    const names = lines.map((l) => l.split(/\s{2,}/)[0].trim());
    const enNames = lines
      .filter((l) => /\ben_/.test(l))
      .map((l) => l.split(/\s{2,}/)[0].trim());

    const alex = names.includes('Samantha')
      ? 'Samantha'
      : names.includes('Flo (English (US))')
        ? 'Flo (English (US))'
        : enNames[0] || names[0] || '';
    const sam = names.includes('Daniel')
      ? 'Daniel'
      : enNames.find((n) => n !== alex) || names.find((n) => n !== alex) || alex;
    return { Alex: alex, Sam: sam };
  } catch {
    return { Alex: 'Samantha', Sam: 'Daniel' };
  }
}

/**
 * Render a two-voice MP3 audio overview with chapter marks.
 *
 * @param {object} params
 * @param {string} params.title
 * @param {Array<{index:number, speaker:string, text:string, chapterIndex:number}>} params.turns
 * @param {Array<{index:number, title:string, startTurn:number}>} params.chapters
 * @param {string} params.outputPath
 * @param {'auto'|'system'|'synth'|'fake'} [params.provider]
 * @param {string} [params.platform]
 * @param {Function} [params.execImpl]
 * @returns {Promise<{ outputPath: string, durationSec: number, byteSize: number, chapters: Array, voices: object, providerUsed: string }>}
 */
export async function renderAudioOverview({
  title,
  turns,
  chapters,
  outputPath,
  provider = process.env.SOURCEMIND_TTS_PROVIDER ?? 'auto',
  platform = process.platform,
  execImpl = execFileAsync,
}) {
  if (!Array.isArray(turns) || turns.length === 0) {
    throw new Error('Audio overview requires at least one dialogue turn');
  }
  mkdirSync(dirname(outputPath), { recursive: true });

  const os = detectOS(platform);
  const workDir = mkdtempSync(join(tmpdir(), 'sourcemind-audio-'));

  try {
    // Fake mode for pure unit tests without invoking ffmpeg/TTS binaries.
    if (provider === 'fake') {
      let cursor = 0;
      const timedTurns = turns.map((t) => {
        const dur = Math.max(0.8, Math.min(8, t.text.split(/\s+/).length * 0.35));
        const startSec = cursor;
        cursor += dur + 0.25;
        return { ...t, startSec, endSec: startSec + dur };
      });
      const timedChapters = computeChapterTimings(chapters, timedTurns, cursor);
      // Minimal valid ID3v2 header + MP3 frame header bytes for fake tests.
      const fakeMp3 = Buffer.concat([
        Buffer.from('ID3\x03\x00\x00\x00\x00\x00\x00'),
        Buffer.from([0xff, 0xfb, 0x90, 0x00]),
        Buffer.from(JSON.stringify({ title, chapters: timedChapters })),
      ]);
      writeFileSync(outputPath, fakeMp3);
      return {
        outputPath,
        durationSec: Number(cursor.toFixed(2)),
        byteSize: fakeMp3.length,
        chapters: timedChapters,
        voices: { Alex: 'fake-voice-a', Sam: 'fake-voice-b' },
        providerUsed: 'fake',
      };
    }

    let voices = { Alex: 'Alex', Sam: 'Sam' };
    let providerUsed = provider;

    if (provider === 'auto' || provider === 'system') {
      if (os === 'macos') {
        voices = await resolveMacVoices(execImpl);
        providerUsed = 'system';
      } else if (os === 'linux' || os === 'windows') {
        voices = { Alex: 'en+f3', Sam: 'en+m3' };
        providerUsed = 'system';
      } else {
        providerUsed = 'synth';
      }
    }

    const gapPath = join(workDir, 'gap.wav');
    writePcmWav(gapPath, { durationSec: 0.25, freqHz: 0 });
    const gapSec = 0.25;

    const clipFiles = [];
    const timedTurns = [];
    let cursorSec = 0;

    for (let i = 0; i < turns.length; i += 1) {
      const turn = turns[i];
      const ext = providerUsed === 'system' && os === 'macos' ? 'aiff' : 'wav';
      const rawClipPath = join(workDir, `turn-${String(i).padStart(3, '0')}.${ext}`);
      const voice = voices[turn.speaker] ?? voices.Alex;

      if (providerUsed === 'system') {
        try {
          const inv = buildTtsInvocation(os, {
            text: turn.text,
            voice,
            rate: turn.speaker === 'Sam' ? 185 : 190,
            outputPath: rawClipPath,
          });
          await execImpl(inv.command, inv.args);
        } catch {
          // Graceful fallback to synthetic voiced tone clip if system TTS fails.
          providerUsed = 'synth';
          const wavPath = join(workDir, `turn-${String(i).padStart(3, '0')}.wav`);
          const words = Math.max(3, turn.text.split(/\s+/).length);
          writePcmWav(wavPath, {
            durationSec: Math.min(2.5, Math.max(0.4, words * 0.08)),
            freqHz: turn.speaker === 'Sam' ? 220 : 330,
          });
          const dur = await probeDurationSec(wavPath, execImpl);
          timedTurns.push({ ...turn, startSec: cursorSec, endSec: cursorSec + dur });
          clipFiles.push(wavPath);
          cursorSec += dur;
          if (i + 1 < turns.length) {
            clipFiles.push(gapPath);
            cursorSec += gapSec;
          }
          continue;
        }
      } else {
        const words = Math.max(3, turn.text.split(/\s+/).length);
        writePcmWav(rawClipPath, {
          durationSec: Math.min(2.5, Math.max(0.4, words * 0.08)),
          freqHz: turn.speaker === 'Sam' ? 220 : 330,
        });
      }

      // Normalize clip to uniform 22050Hz mono WAV so ffmpeg concat demuxer is rock-solid.
      const normWavPath = join(workDir, `norm-${String(i).padStart(3, '0')}.wav`);
      await execImpl('ffmpeg', [
        '-y',
        '-i', rawClipPath,
        '-ar', '22050',
        '-ac', '1',
        '-c:a', 'pcm_s16le',
        normWavPath,
      ]);

      const dur = await probeDurationSec(normWavPath, execImpl);
      timedTurns.push({ ...turn, startSec: cursorSec, endSec: cursorSec + dur });
      clipFiles.push(normWavPath);
      cursorSec += dur;

      if (i + 1 < turns.length) {
        clipFiles.push(gapPath);
        cursorSec += gapSec;
      }
    }

    const timedChapters = computeChapterTimings(chapters, timedTurns, cursorSec);
    const metaPath = join(workDir, 'chapters.ffmeta');
    writeFileSync(metaPath, buildFfmetadata({ title, chapters: timedChapters }), 'utf8');

    const concatListPath = join(workDir, 'concat.txt');
    const concatBody = clipFiles.map((f) => `file '${f.replace(/'/g, "'\\''")}'`).join('\n');
    writeFileSync(concatListPath, concatBody, 'utf8');

    await execImpl('ffmpeg', [
      '-y',
      '-f', 'concat',
      '-safe', '0',
      '-i', concatListPath,
      '-i', metaPath,
      '-map_metadata', '1',
      '-codec:a', 'libmp3lame',
      '-b:a', '128k',
      outputPath,
    ]);

    const stat = statSync(outputPath);
    return {
      outputPath,
      durationSec: Number(cursorSec.toFixed(2)),
      byteSize: stat.size,
      chapters: timedChapters,
      voices,
      providerUsed,
    };
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

function computeChapterTimings(chapters, timedTurns, totalDurationSec) {
  const result = [];
  for (let i = 0; i < chapters.length; i += 1) {
    const ch = chapters[i];
    const startTurn = timedTurns[ch.startTurn] ?? timedTurns[0];
    const nextChapter = chapters[i + 1];
    const nextTurn = nextChapter ? timedTurns[nextChapter.startTurn] : null;
    const startSec = Number((startTurn?.startSec ?? 0).toFixed(2));
    const endSec = Number((nextTurn ? nextTurn.startSec : totalDurationSec).toFixed(2));
    result.push({
      index: ch.index,
      title: ch.title,
      startTurn: ch.startTurn,
      startSec,
      endSec: Math.max(startSec + 0.1, endSec),
    });
  }
  return result;
}

export default {
  detectOS,
  buildTtsInvocation,
  writePcmWav,
  probeDurationSec,
  buildFfmetadata,
  renderAudioOverview,
};
