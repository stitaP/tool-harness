// US0302: Screen recording adapter with OS capture abstraction.
// Wraps OS capture commands behind a common interface so the UI can
// start, pause, resume and stop recordings without OS specifics.
// No OS command execution happens here: command argv is produced by an
// injected CaptureCommandBuilder (E5-S1 builders) and executed by the
// injected executor (default: child_process.spawn).

import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';

/**
 * CaptureCommandBuilder interface (E6-S2a).
 * A builder produces argv arrays for the OS recording commands; it never
 * spawns anything itself. Implementations cover macOS screencapture,
 * Windows Game Bar and Linux wf-recorder/ffmpeg (E5-S1).
 */
export class CaptureCommandBuilder {
  /**
   * @param {object} opts - recording options (region, window, camera, mic, filePath, ...)
   * @returns {{command: string, args: string[]}} argv for the start command
   */
  buildStart(_opts) {
    throw new Error('buildStart not implemented');
  }

  /** @returns {{command: string, args: string[]}|null} argv to pause, or null if unsupported */
  buildPause() {
    return null;
  }

  /** @returns {{command: string, args: string[]}|null} argv to resume, or null if unsupported */
  buildResume() {
    return null;
  }

  /**
   * @param {object} ctx - {filePath}
   * @returns {{command: string, args: string[]}|null} argv to stop/finalize, or null
   */
  buildStop(_ctx) {
    return null;
  }
}

/**
 * Default command builders per OS (video recording).
 * TODO_OWNER: the exact Windows Game Bar argv is not provided by the card/spec;
 * the win32 branch is a placeholder that must be replaced with the owner value.
 */
export class DefaultCommandBuilder extends CaptureCommandBuilder {
  constructor(platform = process.platform) {
    super();
    this.platform = platform;
  }

  buildStart(opts = {}) {
    const { region, window, camera, mic, filePath } = opts;
    switch (this.platform) {
      case 'darwin': {
        // macOS: screencapture -v (video), -R region, -V window title
        const args = ['-v'];
        if (region) args.push('-R', region);
        if (window) args.push('-V', window);
        if (camera) args.push('--camera');
        if (mic) args.push('--audio');
        args.push(filePath);
        return { command: 'screencapture', args };
      }
      case 'linux': {
        // Linux: wf-recorder with optional geometry and audio
        const args = [];
        if (region) args.push('-g', region);
        if (mic) args.push('--audio');
        args.push('-o', filePath);
        return { command: 'wf-recorder', args };
      }
      case 'win32':
        // TODO_OWNER: exact Windows Game Bar argv not provided by card/spec.
        return { command: 'powershell', args: ['-NoProfile', '-Command', 'Start-ScreenRecording'] };
      default:
        throw new Error(`Unsupported platform: ${this.platform}`);
    }
  }
}

/**
 * RecordingAdapter: common start/pause/resume/stop interface over OS capture.
 * Emits 'status' events: { state, filePath, durationMs, duration, fileSize }.
 */
export class RecordingAdapter extends EventEmitter {
  /**
   * @param {CaptureCommandBuilder} builder - injected command builder (required)
   * @param {object} [options]
   * @param {object} [options.region] - region option passed to buildStart
   * @param {string} [options.window] - window option passed to buildStart
   * @param {boolean} [options.camera] - camera option passed to buildStart
   * @param {boolean} [options.mic] - microphone option passed to buildStart
   * @param {string} [options.filePath] - output file path
   * @param {string} [options.outputDir] - directory for generated file names
   * @param {object} [options.deps] - injectable dependencies for tests
   * @param {(cmd: {command: string, args: string[]}) => Promise<unknown>} [options.deps.execute]
   *   executes a built command (default: child_process.spawn, resolves on exit 0)
   * @param {(p: string) => Promise<{size: number}>} [options.deps.statFile]
   *   file size lookup (default: fs.promises.stat)
   */
  constructor(builder, options = {}) {
    super();
    if (!builder || typeof builder.buildStart !== 'function') {
      throw new TypeError('RecordingAdapter requires a CaptureCommandBuilder with buildStart');
    }
    this.builder = builder;
    this.options = options;
    this.state = 'idle';
    this.filePath = options.filePath || null;
    this.startedAt = null;
    this.pausedMs = 0;
    this.pauseStartedAt = null;
    this.lastDurationMs = 0;
    this.lastFileSize = null;
    this._execute = options.deps?.execute || defaultExecute;
    this._statFile = options.deps?.statFile || defaultStatFile;
  }

  /** Start recording. Returns {state:'recording', filePath}. */
  async start() {
    if (this.state !== 'idle') {
      throw new Error(`Cannot start in state "${this.state}"`);
    }
    if (!this.filePath) {
      this.filePath = defaultFilePath(this.options.outputDir);
    }
    const cmd = this.builder.buildStart({ ...this.options, filePath: this.filePath });
    await this._execute(cmd);
    this.startedAt = Date.now();
    this.pausedMs = 0;
    this.pauseStartedAt = null;
    this.state = 'recording';
    this.emit('status', this.status());
    return { state: this.state, filePath: this.filePath };
  }

  /** Pause recording. Invokes builder.buildPause when provided. */
  async pause() {
    if (this.state !== 'recording') {
      throw new Error(`Cannot pause in state "${this.state}"`);
    }
    const cmd = this.builder.buildPause ? this.builder.buildPause() : null;
    if (cmd) await this._execute(cmd);
    this.pauseStartedAt = Date.now();
    this.state = 'paused';
    this.emit('status', this.status());
    return { state: this.state, filePath: this.filePath };
  }

  /** Resume recording. Invokes builder.buildResume when provided. */
  async resume() {
    if (this.state !== 'paused') {
      throw new Error(`Cannot resume in state "${this.state}"`);
    }
    if (this.pauseStartedAt) {
      this.pausedMs += Date.now() - this.pauseStartedAt;
      this.pauseStartedAt = null;
    }
    const cmd = this.builder.buildResume ? this.builder.buildResume() : null;
    if (cmd) await this._execute(cmd);
    this.state = 'recording';
    this.emit('status', this.status());
    return { state: this.state, filePath: this.filePath };
  }

  /** Stop recording. Invokes builder.buildStop and returns final info. */
  async stop() {
    if (this.state === 'idle' || this.state === 'stopped') {
      throw new Error(`Cannot stop in state "${this.state}"`);
    }
    if (this.state === 'paused' && this.pauseStartedAt) {
      this.pausedMs += Date.now() - this.pauseStartedAt;
      this.pauseStartedAt = null;
    }
    const cmd = this.builder.buildStop ? this.builder.buildStop({ filePath: this.filePath }) : null;
    if (cmd) await this._execute(cmd);
    this.lastDurationMs = this.durationMs();
    const stat = await this._statFile(this.filePath);
    this.lastFileSize = stat.size;
    this.state = 'stopped';
    this.emit('status', this.status());
    return {
      state: this.state,
      filePath: this.filePath,
      durationMs: this.lastDurationMs,
      fileSize: this.lastFileSize,
    };
  }

  /** Accumulated recording time in ms (excludes paused time). */
  durationMs() {
    if (!this.startedAt) return this.lastDurationMs;
    let elapsed = Date.now() - this.startedAt - this.pausedMs;
    if (this.state === 'paused' && this.pauseStartedAt) {
      elapsed -= Date.now() - this.pauseStartedAt;
    }
    return Math.max(0, elapsed);
  }

  /** Current status snapshot, also emitted on 'status' events. */
  status() {
    return {
      state: this.state,
      filePath: this.filePath,
      durationMs: this.durationMs(),
      duration: this.durationMs() / 1000,
      fileSize: this.lastFileSize,
    };
  }
}

/** Default executor: spawn the built command, resolve on exit code 0. */
async function defaultExecute(cmd) {
  const { spawn } = await import('node:child_process');
  const child = spawn(cmd.command, cmd.args, { stdio: 'ignore' });
  return new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('exit', (code) => {
      if (code === 0) resolve(code);
      else reject(new Error(`${cmd.command} exited with code ${code}`));
    });
  });
}

/** Default file-size lookup. */
async function defaultStatFile(p) {
  const st = await fs.promises.stat(p);
  return { size: st.size };
}

/** Generate a timestamped output file path. */
function defaultFilePath(outputDir) {
  const dir = outputDir || 'recordings';
  const name = `recording-${new Date().toISOString().replace(/[:.]/g, '-')}.mp4`;
  return path.join(dir, name);
}

export default { RecordingAdapter, CaptureCommandBuilder, DefaultCommandBuilder };
