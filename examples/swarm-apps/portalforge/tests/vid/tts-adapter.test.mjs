// US0305: tests for the TTS narration adapter (command building only —
// nothing is executed).
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  detectOS,
  buildTtsCommand,
  generateNarration,
  defaultOutputPath,
  shellQuote,
} from '../../src/vid/tts-adapter.mjs';

test('detectOS maps process platforms to OS names', () => {
  assert.equal(detectOS('darwin'), 'macos');
  assert.equal(detectOS('win32'), 'windows');
  assert.equal(detectOS('linux'), 'linux');
  assert.throws(() => detectOS('sunos'), /Unsupported platform/);
});

test('macOS command: say -v Samantha -r 180 -o output.aiff "text"', () => {
  const { command, outputPath } = buildTtsCommand('macos', {
    text: 'text',
    voice: 'Samantha',
    rate: 180,
    outputPath: 'output.aiff',
  });
  assert.equal(command, 'say -v Samantha -r 180 -o output.aiff "text"');
  assert.equal(outputPath, 'output.aiff');
});

test('macOS generateNarration returns command and output file path (fake, no execution)', () => {
  const result = generateNarration('Welcome to the tutorial', {
    voice: 'Samantha',
    rate: 180,
    outputPath: 'output.aiff',
    platform: 'darwin',
  });
  assert.equal(result.os, 'macos');
  assert.equal(result.command, 'say -v Samantha -r 180 -o output.aiff "Welcome to the tutorial"');
  assert.equal(result.outputPath, 'output.aiff');
  assert.ok(Array.isArray(result.args));
});

test('Windows command uses PowerShell System.Speech (SAPI)', () => {
  const { command, outputPath } = buildTtsCommand('windows', {
    text: 'text',
    voice: 'Microsoft Zira Desktop',
    rate: 2,
    outputPath: 'output.wav',
  });
  assert.match(command, /^powershell -Command "/);
  assert.match(command, /Add-Type -AssemblyName System\.Speech/);
  assert.match(command, /New-Object System\.Speech\.Synthesis\.SpeechSynthesizer/);
  assert.match(command, /\$s\.SelectVoice\('Microsoft Zira Desktop'\)/);
  assert.match(command, /\$s\.Rate = 2/);
  assert.match(command, /\$s\.SetOutputToWaveFile\('output\.wav'\)/);
  assert.match(command, /\$s\.Speak\('text'\)/);
  assert.equal(outputPath, 'output.wav');
});

test('Linux command: espeak -w output.wav "text"', () => {
  const { command, outputPath } = buildTtsCommand('linux', {
    text: 'text',
    outputPath: 'output.wav',
  });
  assert.equal(command, 'espeak -w output.wav "text"');
  assert.equal(outputPath, 'output.wav');
});

test('Linux espeak accepts voice and rate flags', () => {
  const { command } = buildTtsCommand('linux', {
    text: 'hello',
    voice: 'en-us',
    rate: 160,
    outputPath: 'out.wav',
  });
  assert.equal(command, 'espeak -v en-us -s 160 -w out.wav "hello"');
});

test('default output path is .aiff on macOS and .wav elsewhere', () => {
  assert.equal(defaultOutputPath('macos'), 'narration.aiff');
  assert.equal(defaultOutputPath('windows'), 'narration.wav');
  assert.equal(defaultOutputPath('linux'), 'narration.wav');
});

test('shellQuote escapes embedded double quotes', () => {
  assert.equal(shellQuote('say "hi"'), '"say \\"hi\\""');
});

test('generateNarration rejects empty text', () => {
  assert.throws(() => generateNarration(''), /text is required/);
});

test('generateNarration falls back to the OS default output extension', () => {
  const mac = generateNarration('hi', { platform: 'darwin' });
  assert.match(mac.outputPath, /\.aiff$/);
  const linux = generateNarration('hi', { platform: 'linux' });
  assert.match(linux.outputPath, /\.wav$/);
});
