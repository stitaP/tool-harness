import test from 'node:test';
import assert from 'node:assert/strict';

import { Heading, Paragraph, Run } from '../../src/document/model.ts';

test('Run defaults formatting and serializes to JSON', () => {
  const run = new Run('hello');
  assert.equal(run.text, 'hello');
  assert.equal(run.formatting.bold, false);
  assert.equal(run.formatting.italic, false);
  assert.equal(run.formatting.underline, false);
  assert.deepEqual(run.toJSON(), {
    type: 'run',
    text: 'hello',
    formatting: { bold: false, italic: false, underline: false },
  });
});

test('Run keeps font, size and color formatting', () => {
  const run = new Run('styled', {
    bold: true,
    italic: true,
    underline: true,
    font: 'Georgia',
    size: 14,
    color: '#ff0000',
  });
  assert.deepEqual(run.toJSON().formatting, {
    bold: true,
    italic: true,
    underline: true,
    font: 'Georgia',
    size: 14,
    color: '#ff0000',
  });
});

test('Run.fromJSON round-trips without loss', () => {
  const run = new Run('round trip', { bold: true, font: 'Arial', size: 12, color: '#123456' });
  const restored = Run.fromJSON(JSON.parse(JSON.stringify(run.toJSON())));
  assert.equal(restored.text, 'round trip');
  assert.deepEqual(restored.formatting, run.formatting);
});

test('Heading level 1 with a bold run serializes and deserializes with matching properties', () => {
  const heading = new Heading(1, [new Run('Title', { bold: true })]);
  const json = heading.toJSON();
  assert.equal(json.type, 'heading');
  assert.equal(json.level, 1);
  assert.equal(json.runs.length, 1);
  assert.equal(json.runs[0].text, 'Title');
  assert.equal(json.runs[0].formatting.bold, true);

  const restored = Heading.fromJSON(JSON.parse(JSON.stringify(json)));
  assert.ok(restored instanceof Heading);
  assert.equal(restored.level, 1);
  assert.equal(restored.text, 'Title');
  assert.equal(restored.runs.length, 1);
  assert.equal(restored.runs[0].formatting.bold, true);
  assert.deepEqual(restored.toJSON(), json);
});

test('Heading supports levels 1, 2 and 3 and rejects others', () => {
  for (const level of [1, 2, 3] as const) {
    const heading = new Heading(level, [new Run(`H${level}`)]);
    assert.equal(heading.level, level);
    assert.equal(Heading.fromJSON(heading.toJSON()).level, level);
  }
  assert.throws(() => new Heading(0 as never), RangeError);
  assert.throws(() => new Heading(4 as never), RangeError);
  assert.throws(() => new Heading(1.5 as never), RangeError);
  assert.throws(() => Heading.fromJSON({ type: 'heading', level: 9, runs: [] }), RangeError);
});

test('Paragraph with multiple runs of different formatting preserves run boundaries', () => {
  const paragraph = new Paragraph([
    new Run('plain '),
    new Run('bold', { bold: true }),
    new Run('italic', { italic: true }),
    new Run('under', { underline: true }),
  ]);
  assert.equal(paragraph.runCount, 4);
  assert.equal(paragraph.text, 'plain bolditalicunder');

  const json = paragraph.toJSON();
  assert.equal(json.type, 'paragraph');
  assert.equal(json.runs.length, 4);
  assert.deepEqual(
    json.runs.map((run) => run.formatting.bold),
    [false, true, false, false],
  );

  const restored = Paragraph.fromJSON(JSON.parse(JSON.stringify(json)));
  assert.equal(restored.runCount, 4);
  assert.equal(restored.text, 'plain bolditalicunder');
  assert.deepEqual(
    restored.runs.map((run) => run.text),
    ['plain ', 'bold', 'italic', 'under'],
  );
  assert.deepEqual(
    restored.runs.map((run) => run.formatting.italic),
    [false, false, true, false],
  );
  assert.deepEqual(
    restored.runs.map((run) => run.formatting.underline),
    [false, false, false, true],
  );
  assert.deepEqual(restored.toJSON(), json);
});

test('Paragraph.addRun appends and is reflected in serialization', () => {
  const paragraph = new Paragraph();
  paragraph.addRun(new Run('one'));
  paragraph.addRun(new Run('two', { bold: true }));
  assert.equal(paragraph.runCount, 2);
  assert.equal(paragraph.toJSON().runs.length, 2);
  assert.equal(paragraph.toJSON().runs[1].formatting.bold, true);
});

test('Paragraph.fromJSON rejects non-object input', () => {
  assert.throws(() => Paragraph.fromJSON(null as never), TypeError);
  assert.throws(() => Run.fromJSON(undefined as never), TypeError);
});
