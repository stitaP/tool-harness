// US0438: Office file service
//
// Clean boundary between the Office format adapters and the workspace
// persistence layer (E7). The workspace file routes call importOfficeFile()
// to open a .docx/.pptx upload and exportOfficeFile() to save a model back
// to disk. HTTP routing, MIME detection at the HTTP layer, multipart upload
// and versioning stay in E7.
//
// The adapters are injected through createOfficeFileService() so the service
// can be unit tested with mocks.

import JSZip from 'jszip';
import { importDocx } from '../import/docx-import.mjs';
import { importPptx } from '../import/pptx-import.mjs';
import { exportDocx } from '../export/docx-export.mjs';
import { exportPptx } from '../export/pptx-export.mjs';
import { Document } from '../document/model.ts';

/** MIME type of a Word (.docx) package. */
export const DOCX_MIME_TYPE =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/** MIME type of a PowerPoint (.pptx) package. */
export const PPTX_MIME_TYPE =
  'application/vnd.openxmlformats-officedocument.presentationml.presentation';

/** MIME types accepted by importOfficeFile(), keyed by format. */
export const OFFICE_MIME_TYPES = Object.freeze({
  docx: DOCX_MIME_TYPE,
  pptx: PPTX_MIME_TYPE,
});

/** Export formats accepted by exportOfficeFile(). */
export const OFFICE_FORMATS = Object.freeze(['docx', 'pptx']);

/**
 * A slide deck model: slides plus the layouts they reference.
 *
 * The slide model module (src/slides/model.mjs) has no SlideDeck class, so
 * the service defines the container it returns for imported .pptx files.
 */
export class SlideDeck {
  constructor({ slides = [], layouts = [] } = {}) {
    this.slides = slides;
    this.layouts = layouts;
  }
}

/**
 * Create an office file service with the given adapters.
 *
 * @param {object} adapters
 * @param {Function} [adapters.importDocx]
 * @param {Function} [adapters.importPptx]
 * @param {Function} [adapters.exportDocx]
 * @param {Function} [adapters.exportPptx]
 * @returns {{importOfficeFile: Function, exportOfficeFile: Function}}
 */
export function createOfficeFileService(adapters = {}) {
  const {
    importDocx: importDocxAdapter = importDocx,
    importPptx: importPptxAdapter = importPptx,
    exportDocx: exportDocxAdapter = exportDocx,
    exportPptx: exportPptxAdapter = exportPptx,
  } = adapters;

  /**
   * Import an Office file into a QuillDeck model.
   *
   * @param {ArrayBuffer|Uint8Array|Buffer} buffer - the file bytes
   * @param {string} [mimeType] - MIME type of the file; when omitted the
   *   format is detected from the package contents
   * @returns {Promise<Document|SlideDeck>}
   */
  async function importOfficeFile(buffer, mimeType) {
    if (!buffer) {
      throw new Error('importOfficeFile: a file buffer is required');
    }

    const format = await resolveImportFormat(buffer, mimeType);

    if (format === 'docx') {
      const document = await importDocxAdapter(buffer);
      if (!(document instanceof Document)) {
        throw new Error(
          'importOfficeFile: the .docx adapter did not return a Document',
        );
      }
      return document;
    }

    const deck = await importPptxAdapter(buffer);
    if (deck instanceof SlideDeck) return deck;
    if (!deck || typeof deck !== 'object') {
      throw new Error(
        'importOfficeFile: the .pptx adapter did not return a slide deck',
      );
    }
    return new SlideDeck({
      slides: deck.slides ?? [],
      layouts: deck.layouts ?? [],
    });
  }

  /**
   * Export a QuillDeck model to an Office file.
   *
   * @param {Document|object} model - the model to export
   * @param {string} format - 'docx' or 'pptx'
   * @returns {Promise<ArrayBuffer>}
   */
  async function exportOfficeFile(model, format) {
    if (!model) {
      throw new Error('exportOfficeFile: a model is required');
    }
    const normalized = typeof format === 'string' ? format.trim().toLowerCase() : '';
    if (!OFFICE_FORMATS.includes(normalized)) {
      throw new Error(
        `exportOfficeFile: unsupported format "${format}". Expected one of: ${OFFICE_FORMATS.join(', ')}`,
      );
    }

    if (normalized === 'docx') {
      if (!Array.isArray(model.elements) && !Array.isArray(model.paragraphs)) {
        throw new Error(
          'exportOfficeFile: a Document model is required to export .docx',
        );
      }
      return toArrayBuffer(await exportDocxAdapter(model));
    }

    if (!Array.isArray(model.slides)) {
      throw new Error(
        'exportOfficeFile: a SlideDeck model is required to export .pptx',
      );
    }
    return toArrayBuffer(await exportPptxAdapter(model));
  }

  return { importOfficeFile, exportOfficeFile };
}

/** The default service, wired to the real adapters. */
const defaultService = createOfficeFileService();

/**
 * Import an Office file into a QuillDeck model (default service).
 * @param {ArrayBuffer|Uint8Array|Buffer} buffer
 * @param {string} [mimeType]
 * @returns {Promise<Document|SlideDeck>}
 */
export function importOfficeFile(buffer, mimeType) {
  return defaultService.importOfficeFile(buffer, mimeType);
}

/**
 * Export a QuillDeck model to an Office file (default service).
 * @param {Document|object} model
 * @param {string} format
 * @returns {Promise<ArrayBuffer>}
 */
export function exportOfficeFile(model, format) {
  return defaultService.exportOfficeFile(model, format);
}

/**
 * Work out the format of an incoming file.
 * @param {ArrayBuffer|Uint8Array|Buffer} buffer
 * @param {string} [mimeType]
 * @returns {Promise<'docx'|'pptx'>}
 */
async function resolveImportFormat(buffer, mimeType) {
  if (mimeType !== undefined && mimeType !== null && mimeType !== '') {
    const normalized = String(mimeType).trim().toLowerCase();
    if (normalized === DOCX_MIME_TYPE) return 'docx';
    if (normalized === PPTX_MIME_TYPE) return 'pptx';
    throw new Error(
      `importOfficeFile: unsupported MIME type "${mimeType}". Expected one of: ${DOCX_MIME_TYPE}, ${PPTX_MIME_TYPE}`,
    );
  }

  // No MIME type given: sniff the OOXML package contents.
  const detected = await detectFormatFromBuffer(buffer);
  if (!detected) {
    throw new Error(
      'importOfficeFile: could not detect the Office file format; provide a MIME type',
    );
  }
  return detected;
}

/**
 * Detect docx/pptx by looking at the entries of the OOXML zip package.
 * @param {ArrayBuffer|Uint8Array|Buffer} buffer
 * @returns {Promise<'docx'|'pptx'|null>}
 */
async function detectFormatFromBuffer(buffer) {
  try {
    const zip = await JSZip.loadAsync(toUint8Array(buffer));
    if (zip.file('word/document.xml')) return 'docx';
    if (zip.file('ppt/presentation.xml')) return 'pptx';
  } catch {
    return null;
  }
  return null;
}

/**
 * Normalise an adapter result to an ArrayBuffer.
 * @param {ArrayBuffer|ArrayBufferView|Buffer} value
 * @returns {ArrayBuffer}
 */
function toArrayBuffer(value) {
  if (value instanceof ArrayBuffer) return value;
  if (ArrayBuffer.isView(value)) {
    return value.buffer.slice(
      value.byteOffset,
      value.byteOffset + value.byteLength,
    );
  }
  if (value && typeof value.buffer === 'object') {
    return toArrayBuffer(value.buffer);
  }
  throw new Error(
    'exportOfficeFile: the export adapter did not return binary data',
  );
}

/**
 * Convert any accepted input to a Uint8Array.
 * @param {ArrayBuffer|Uint8Array|Buffer} input
 * @returns {Uint8Array}
 */
function toUint8Array(input) {
  if (input instanceof Uint8Array) return input;
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  if (ArrayBuffer.isView(input)) {
    return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  }
  if (typeof input === 'string') {
    return new Uint8Array(Buffer.from(input, 'binary'));
  }
  throw new Error('importOfficeFile: unsupported buffer type');
}
