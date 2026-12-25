// US0438: office file service tests
//
// The adapters are mocked so the service boundary (format detection, MIME
// validation, model wrapping, ArrayBuffer normalisation) is tested in
// isolation from the .docx/.pptx readers and writers.

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createOfficeFileService,
  importOfficeFile,
  exportOfficeFile,
  SlideDeck,
  DOCX_MIME_TYPE,
  PPTX_MIME_TYPE,
  OFFICE_MIME_TYPES,
} from '../../src/services/office-file-service.mjs';
import { Document, Paragraph, Run } from '../../src/document/model.ts';

function makeDocxBuffer() {
  // "PK\x03\x04" — a zip signature, enough for the mocked adapters.
  return new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]);
}

function makePptxBuffer() {
  return new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x28, 0x00]);
}

function makeMocks(overrides = {}) {
  const calls = { importDocx: [], importPptx: [], exportDocx: [], exportPptx: [] };
  const mocks = {
    calls,
    importDocx: async (buffer) => {
      calls.importDocx.push(buffer);
      return new Document([new Paragraph([new Run('hello')])]);
    },
    importPptx: async (buffer) => {
      calls.importPptx.push(buffer);
      return { slides: [{ id: 'slide-1' }], layouts: [{ id: 'layout-1' }] };
    },
    exportDocx: async (document) => {
      calls.exportDocx.push(document);
      return Buffer.from('docx-bytes');
    },
    exportPptx: async (deck) => {
      calls.exportPptx.push(deck);
      return new Uint8Array([1, 2, 3, 4]).buffer;
    },
    ...overrides,
  };
  return mocks;
}

test('importOfficeFile returns a Document for the .docx MIME type', async () => {
  const mocks = makeMocks();
  const service = createOfficeFileService(mocks);

  const buffer = makeDocxBuffer();
  const result = await service.importOfficeFile(buffer, DOCX_MIME_TYPE);

  assert.ok(result instanceof Document);
  assert.equal(result.elements.length, 1);
  assert.equal(mocks.calls.importDocx.length, 1);
  assert.equal(mocks.calls.importDocx[0], buffer);
  assert.equal(mocks.calls.importPptx.length, 0);
});

test('importOfficeFile returns a SlideDeck for the .pptx MIME type', async () => {
  const mocks = makeMocks();
  const service = createOfficeFileService(mocks);

  const buffer = makePptxBuffer();
  const result = await service.importOfficeFile(buffer, PPTX_MIME_TYPE);

  assert.ok(result instanceof SlideDeck);
  assert.equal(result.slides.length, 1);
  assert.equal(result.layouts.length, 1);
  assert.equal(mocks.calls.importPptx.length, 1);
  assert.equal(mocks.calls.importDocx.length, 0);
});

test('importOfficeFile throws a descriptive error for an unsupported MIME type', async () => {
  const mocks = makeMocks();
  const service = createOfficeFileService(mocks);

  await assert.rejects(
    () => service.importOfficeFile(makeDocxBuffer(), 'application/pdf'),
    (error) => {
      assert.ok(error instanceof Error);
      assert.match(error.message, /unsupported MIME type/i);
      assert.match(error.message, /application\/pdf/);
      return true;
    },
  );
  assert.equal(mocks.calls.importDocx.length, 0);
  assert.equal(mocks.calls.importPptx.length, 0);
});

test('importOfficeFile throws when no buffer is given', async () => {
  const service = createOfficeFileService(makeMocks());
  await assert.rejects(
    () => service.importOfficeFile(null, DOCX_MIME_TYPE),
    /buffer is required/i,
  );
});

test('exportOfficeFile returns an ArrayBuffer for the docx format', async () => {
  const mocks = makeMocks();
  const service = createOfficeFileService(mocks);

  const document = new Document([new Paragraph([new Run('hello')])]);
  const result = await service.exportOfficeFile(document, 'docx');

  assert.ok(result instanceof ArrayBuffer);
  assert.equal(result.byteLength, 'docx-bytes'.length);
  assert.equal(
    Buffer.from(result).toString('utf8'),
    'docx-bytes',
  );
  assert.equal(mocks.calls.exportDocx.length, 1);
  assert.equal(mocks.calls.exportDocx[0], document);
  assert.equal(mocks.calls.exportPptx.length, 0);
});

test('exportOfficeFile returns an ArrayBuffer for the pptx format', async () => {
  const mocks = makeMocks();
  const service = createOfficeFileService(mocks);

  const deck = new SlideDeck({ slides: [{ id: 'slide-1' }], layouts: [] });
  const result = await service.exportOfficeFile(deck, 'pptx');

  assert.ok(result instanceof ArrayBuffer);
  assert.equal(result.byteLength, 4);
  assert.deepEqual([...new Uint8Array(result)], [1, 2, 3, 4]);
  assert.equal(mocks.calls.exportPptx.length, 1);
  assert.equal(mocks.calls.exportPptx[0], deck);
  assert.equal(mocks.calls.exportDocx.length, 0);
});

test('exportOfficeFile throws for an unsupported format', async () => {
  const service = createOfficeFileService(makeMocks());
  await assert.rejects(
    () => service.exportOfficeFile(new Document([]), 'pdf'),
    (error) => {
      assert.match(error.message, /unsupported format/i);
      assert.match(error.message, /docx, pptx/);
      return true;
    },
  );
});

test('exportOfficeFile throws when the model does not match the format', async () => {
  const service = createOfficeFileService(makeMocks());
  await assert.rejects(
    () => service.exportOfficeFile({ slides: [] }, 'docx'),
    /Document model is required/i,
  );
  await assert.rejects(
    () => service.exportOfficeFile(new Document([]), 'pptx'),
    /SlideDeck model is required/i,
  );
});

test('the default service exposes importOfficeFile and exportOfficeFile', () => {
  assert.equal(typeof importOfficeFile, 'function');
  assert.equal(typeof exportOfficeFile, 'function');
  assert.equal(OFFICE_MIME_TYPES.docx, DOCX_MIME_TYPE);
  assert.equal(OFFICE_MIME_TYPES.pptx, PPTX_MIME_TYPE);
});
