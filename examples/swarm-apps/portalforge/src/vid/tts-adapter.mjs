// US0305: TTS narration adapter — builds the OS text-to-speech command for
// macOS `say`, Windows SAPI (PowerShell System.Speech) and Linux espeak.
// Pure string building only: nothing is executed here. The caller (render
// pipeline, E6-S5b audio ducking / audio panel UI) runs the command itself.
// Mirrors the command-builder pattern of src/vid/recording-adapter.mjs
// (platform injected in the constructor, no I/O), but returns a full command
// string plus the output file path, as the card requires.

/**
 * Detect the current OS from a platform string (defaults to process.platform).
 * @param {string} [platform]
 * @returns {'macos'|'windows'|'linux'}
 */
export function detectOS(platform = process.platform) {
  switch (platform) {
    case 'darwin':
      return 'macos';
    case 'win32':
      return 'windows';
    case 'linux':
      return 'linux';
    default:
      throw new Error(`Unsupported platform: ${platform}`);
  }
}

/** Default output file per OS (macOS `say` writes AIFF, espeak writes WAV). */
export function defaultOutputPath(os, baseName = 'narration') {
  if (os === 'macos') return `${baseName}.aiff`;
  return `${baseName}.wav`;
}

/** Quote a shell argument safely (double quotes, escape embedded quotes). */
export function shellQuote(value) {
  return `"${String(value).replace(/"/g, '\\"')}"`;
}

/**
 * Build the TTS command string for one OS.
 * @param {string} os 'macos' | 'windows' | 'linux'
 * @param {object} opts { text, voice, rate, outputPath }
 * @returns {{command: string, outputPath: string}}
 */
export function buildTtsCommand(os, { text, voice, rate, outputPath } = {}) {
  if (typeof text !== 'string' || text.length === 0) {
    throw new Error('text is required');
  }
  const out = outputPath || defaultOutputPath(os);
  const quotedText = shellQuote(text);

  switch (os) {
    case 'macos': {
      // macOS `say`: -v voice, -r words per minute, -o output file.
      const parts = ['say'];
      if (voice) parts.push('-v', voice);
      if (rate) parts.push('-r', String(rate));
      parts.push('-o', out);
      parts.push(quotedText);
      return { command: parts.join(' '), outputPath: out };
    }
    case 'windows': {
      // Windows SAPI via PowerShell System.Speech. The text is embedded in the
      // PowerShell -Command string, so single quotes are escaped for PS.
      const psText = String(text).replace(/'/g, "''");
      const script =
        "Add-Type -AssemblyName System.Speech; " +
        "$s = New-Object System.Speech.Synthesis.SpeechSynthesizer; " +
        (voice ? `$s.SelectVoice('${voice}'); ` : '') +
        (rate ? `$s.Rate = ${Number(rate)}; ` : '') +
        `$s.SetOutputToWaveFile('${out}'); ` +
        `$s.Speak('${psText}')`;
      return {
        command: `powershell -Command "${script.replace(/"/g, '\\"')}"`,
        outputPath: out,
      };
    }
    case 'linux': {
      // Linux espeak: -w writes a WAV file.
      const parts = ['espeak'];
      if (voice) parts.push('-v', voice);
      if (rate) parts.push('-s', String(rate));
      parts.push('-w', out);
      parts.push(quotedText);
      return { command: parts.join(' '), outputPath: out };
    }
    default:
      throw new Error(`Unsupported OS: ${os}`);
  }
}

/**
 * Generate a narration clip description: build the OS TTS command for `text`
 * and return it together with the output file path. Never executes anything —
 * tests use it as a fake by inspecting the returned command string.
 *
 * @param {string} text narration text
 * @param {object} [opts] { voice, rate, outputPath, platform, baseName }
 * @returns {{os, platform, command, args, outputPath}}
 */
export function generateNarration(text, opts = {}) {
  const {
    voice,
    rate,
    outputPath,
    platform = process.platform,
    baseName = 'narration',
  } = opts;
  const os = detectOS(platform);
  const built = buildTtsCommand(os, { text, voice, rate, outputPath });
  return {
    os,
    platform,
    command: built.command,
    args: built.command.split(' '), // convenience for spawn(command, args)
    outputPath: built.outputPath || defaultOutputPath(os, baseName),
  };
}

export default { detectOS, defaultOutputPath, shellQuote, buildTtsCommand, generateNarration };
