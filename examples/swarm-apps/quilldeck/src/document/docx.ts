/**
 * US0388: .docx import/export (round-trip)
 *
 * Thin wrapper around the existing docx-import.mjs module.
 * Re-exports importDocx and exportDocx for use by the document editor.
 */

import { importDocx, exportDocx } from '../import/docx-import.mjs';
import type { Document } from './model.ts';

/**
 * Import a .docx file into a QuillDeck Document.
 * @param {ArrayBuffer|Uint8Array|Buffer} arrayBuffer - the .docx bytes
 * @returns {Promise<Document>} QuillDeck document instance
 */
export async function parseDocx(arrayBuffer: ArrayBuffer | Uint8Array | Buffer): Promise<Document> {
  return importDocx(arrayBuffer);
}

/**
 * Export a QuillDeck Document to a .docx buffer.
 * @param {Document} document - QuillDeck document
 * @returns {Promise<Buffer>} .docx bytes
 */
export async function serializeDocx(document: Document): Promise<Buffer> {
  return exportDocx(document);
}

// Re-export the original functions for compatibility
export { importDocx, exportDocx };