// US0302: tests for the screen recording adapter (OS capture abstraction).
// Uses fake command builders — no real OS commands are executed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import {
  RecordingAdapter,
  CaptureCommandBuilder,
  DefaultCommandBuilder,
} from '../../src/vid/recording-adapter.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));

/** Fake builder that records every call and returns canned argv. */
function makeFakeBuilder(overrides = {}) {
  const calls = [];
  const builder = {
    buildStart: (opts) => {
      calls.push(['buildStart', opts]);
      return { command: 'fake-rec', args: ['--out', opts.filePath, ...(opts.region ? ['--region', JSON.stringify(opts.region)] : [])] };
    },
    buildPause: () => {
      calls.push(['buildPause']);
      return { command: 'fake-rec', args: ['--pause'] };
    },
    buildResume: () => {
      calls.push(['buildResume']);
      return { command: 'fake-rec', args: ['--resume'] };
    },
    buildStop: (ctx) => {
      calls.push(['buildStop', ctx]);
      return { command: 'fake-rec', args: ['--stop', '--out', ctx.filePath] };
    },
    ...overrides,
  };
  return { builder, calls };
}

/** Adapter with a no-op executor and a stubbed statFile. */
function makeAdapter(builder, options = {}) {
  const executed = [];
  return {
    executed,
    adapter: new RecordingAdapter(builder, {
      filePath: '/tmp/videos/out.mp4',
      ...options,
      deps: {
        execute: async (cmd) => {
          executed.push(cmd);
          return 0;
        },
        statFile: async (p) => ({ size: 12345, path: p }),
        ...(options.deps || {}),
      },
    }),
  };
}

test('start returns {state:"recording", filePath} after invoking builder.buildStart', async () => {
  const { builder, calls } = makeFakeBuilder();
  const { adapter, executed } = makeAdapter(builder);
  const result = await adapter.start();
  assert.equal(result.state, 'recording');
  assert.equal(result.filePath, '/tmp/videos/out.mp4');
  assert.equal(adapter.state, 'recording');
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], 'buildStart');
  assert.equal(calls[0][1].filePath, '/tmp/videos/out.mp4');
  assert.equal(executed.length, 1);
  assert.deepEqual(executed[0], { command: 'fake-rec', args: ['--out', '/tmp/videos/out.mp4'] });
});

test('start with region option passes correct args to builder.buildStart', async () => {
  const { builder, calls } = makeFakeBuilder();
  const region = { x: 10, y: 20, width: 300, height: 200 };
  const { adapter, executed } = makeAdapter(builder, { region });
  await adapter.start();
  assert.equal(calls[0][0], 'buildStart');
  assert.deepEqual(calls[0][1].region, region);
  // argv carries the region through to the OS command
  assert.equal(executed.length, 1);
  assert.ok(executed[0].args.includes('--region'), 'region flag in start argv');
  assert.ok(
    executed[0].args.includes(JSON.stringify(region)),
    'region serialized into start argv'
  );
});

test('pause then resume calls builder.buildPause then builder.buildResume', async () => {
  const { builder, calls } = makeFakeBuilder();
  const { adapter } = makeAdapter(builder);
  await adapter.start();
  await adapter.pause();
  assert.equal(adapter.state, 'paused');
  await adapter.resume();
  assert.equal(adapter.state, 'recording');
  const names = calls.map((c) => c[0]);
  assert.deepEqual(names, ['buildStart', 'buildPause', 'buildResume']);
});

test('stop finalizes and returns filePath from builder.buildStop', async () => {
  const { builder, calls } = makeFakeBuilder();
  const { adapter } = makeAdapter(builder);
  await adapter.start();
  const result = await adapter.stop();
  assert.equal(result.state, 'stopped');
  assert.equal(result.filePath, '/tmp/videos/out.mp4');
  assert.equal(calls.at(-1)[0], 'buildStop');
  assert.deepEqual(calls.at(-1)[1], { filePath: '/tmp/videos/out.mp4' });
  assert.equal(result.fileSize, 12345);
  assert.equal(typeof result.durationMs, 'number');
});

test('adapter emits status events with duration and fileSize', async () => {
  const { builder } = makeFakeBuilder();
  const events = [];
  const { adapter } = makeAdapter(builder);
  adapter.on('status', (s) => events.push(s));
  await adapter.start();
  await adapter.pause();
  await adapter.resume();
  await adapter.stop();
  assert.ok(events.length >= 4, `expected >=4 status events, got ${events.length}`);
  for (const s of events) {
    assert.equal(typeof s.durationMs, 'number');
    assert.equal(typeof s.duration, 'number');
    assert.ok(['recording', 'paused', 'stopped'].includes(s.state));
  }
  const last = events.at(-1);
  assert.equal(last.state, 'stopped');
  assert.equal(last.fileSize, 12345);
  assert.equal(last.filePath, '/tmp/videos/out.mp4');
});

test('duration excludes paused time', async () => {
  const { builder } = makeFakeBuilder();
  let now = 1000;
  const { adapter } = makeAdapter(builder, {
    deps: {
      // deterministic clock via startedAt override after start
      execute: async () => 0,
      statFile: async () => ({ size: 1 }),
    },
  });
  await adapter.start();
  adapter.startedAt = 1000;
  const realNow = Date.now;
  Date.now = () => now;
  try {
    now = 3000;
    await adapter.pause(); // pause at t=3000
    now = 6000;
    await adapter.resume(); // 3000ms paused
    now = 7000;
    assert.equal(adapter.durationMs(), 3000); // 7000-1000-3000
    now = 8000;
    await adapter.stop();
    assert.equal(adapter.lastDurationMs, 4000); // 8000-1000-3000
  } finally {
    Date.now = realNow;
  }
});

test('state machine rejects invalid transitions', async () => {
  const { builder } = makeFakeBuilder();
  const { adapter } = makeAdapter(builder);
  await assert.rejects(() => adapter.pause(), /Cannot pause in state "idle"/);
  await assert.rejects(() => adapter.resume(), /Cannot resume in state "idle"/);
  await assert.rejects(() => adapter.stop(), /Cannot stop in state "idle"/);
  await adapter.start();
  await assert.rejects(() => adapter.start(), /Cannot start in state "recording"/);
  await adapter.pause();
  await assert.rejects(() => adapter.pause(), /Cannot pause in state "paused"/);
  await adapter.resume();
  await adapter.stop();
  await assert.rejects(() => adapter.stop(), /Cannot stop in state "stopped"/);
  await assert.rejects(() => adapter.start(), /Cannot start in state "stopped"/);
});

test('requires an injected builder with buildStart', () => {
  assert.throws(() => new RecordingAdapter(null), /requires a CaptureCommandBuilder/);
  assert.throws(() => new RecordingAdapter({}), /requires a CaptureCommandBuilder/);
});

test('CaptureCommandBuilder base throws for buildStart and returns null for pause/resume/stop', () => {
  const b = new CaptureCommandBuilder();
  assert.throws(() => b.buildStart({}), /buildStart not implemented/);
  assert.equal(b.buildPause(), null);
  assert.equal(b.buildResume(), null);
  assert.equal(b.buildStop({}), null);
});

test('DefaultCommandBuilder builds per-OS argv (darwin/linux/win32)', () => {
  const mac = new DefaultCommandBuilder('darwin').buildStart({ filePath: 'r.mp4', mic: true });
  assert.equal(mac.command, 'screencapture');
  assert.ok(mac.args.includes('-v'));
  assert.ok(mac.args.includes('r.mp4'));

  const lin = new DefaultCommandBuilder('linux').buildStart({ filePath: 'r.mp4', region: '100,100 640x480' });
  assert.equal(lin.command, 'wf-recorder');
  assert.ok(lin.args.includes('-g'));

  const win = new DefaultCommandBuilder('win32').buildStart({ filePath: 'r.mp4' });
  assert.ok(win.command.length > 0); // TODO_OWNER: Windows Game Bar argv
});

test('adapter never executes OS commands directly (no child_process import in adapter source)', () => {
  const src = readFileSync(path.join(here, '../../src/vid/recording-adapter.mjs'), 'utf8');
  assert.ok(!/from 'node:child_process'/.test(src), 'adapter must not statically import child_process');
  assert.ok(!/require\('child_process'\)/.test(src));
  // all execution goes through the injected executor
  assert.ok(/_execute\(cmd\)/.test(src));
});

test('generated file path when filePath option omitted', async () => {
  const { builder, calls } = makeFakeBuilder();
  const { adapter } = makeAdapter(builder, { filePath: undefined });
  const result = await adapter.start();
  assert.match(result.filePath, /recording-.*\.mp4$/);
  assert.equal(calls[0][1].filePath, result.filePath);
});
