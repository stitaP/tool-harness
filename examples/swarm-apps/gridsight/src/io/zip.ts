import { inflateRawSync } from 'node:zlib';

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;
const MAX_ENTRY_SIZE = 128 * 1024 * 1024;

function asBuffer(buffer: ArrayBuffer | ArrayBufferView): Buffer {
  if (buffer instanceof ArrayBuffer) return Buffer.from(buffer);
  return Buffer.from(buffer.buffer, buffer.byteOffset, buffer.byteLength);
}

/** Minimal, dependency-free ZIP reader for OOXML packages. */
export class ZipArchive {
  static readEntries(input: ArrayBuffer | ArrayBufferView): Map<string, Uint8Array> {
    const buffer = asBuffer(input);
    if (buffer.length < 22) throw new Error('Invalid ZIP: file is too short');

    let eocd = -1;
    const earliest = Math.max(0, buffer.length - 22 - 65535);
    for (let offset = buffer.length - 22; offset >= earliest; offset -= 1) {
      if (buffer.readUInt32LE(offset) === EOCD_SIGNATURE) {
        eocd = offset;
        break;
      }
    }
    if (eocd < 0) throw new Error('Invalid ZIP: end of central directory not found');

    const count = buffer.readUInt16LE(eocd + 10);
    const centralSize = buffer.readUInt32LE(eocd + 12);
    let cursor = buffer.readUInt32LE(eocd + 16);
    if (cursor + centralSize > buffer.length) throw new Error('Invalid ZIP: central directory is truncated');

    const entries = new Map<string, Uint8Array>();
    for (let index = 0; index < count; index += 1) {
      if (cursor + 46 > buffer.length || buffer.readUInt32LE(cursor) !== CENTRAL_SIGNATURE) {
        throw new Error('Invalid ZIP: malformed central directory entry');
      }
      const flags = buffer.readUInt16LE(cursor + 8);
      const method = buffer.readUInt16LE(cursor + 10);
      const compressedSize = buffer.readUInt32LE(cursor + 20);
      const uncompressedSize = buffer.readUInt32LE(cursor + 24);
      const nameLength = buffer.readUInt16LE(cursor + 28);
      const extraLength = buffer.readUInt16LE(cursor + 30);
      const commentLength = buffer.readUInt16LE(cursor + 32);
      const localOffset = buffer.readUInt32LE(cursor + 42);
      const name = buffer.toString('utf8', cursor + 46, cursor + 46 + nameLength);
      cursor += 46 + nameLength + extraLength + commentLength;

      if ((flags & 1) !== 0) throw new Error(`Unsupported encrypted ZIP entry: ${name}`);
      if (uncompressedSize > MAX_ENTRY_SIZE) throw new Error(`ZIP entry is too large: ${name}`);
      if (localOffset + 30 > buffer.length || buffer.readUInt32LE(localOffset) !== LOCAL_SIGNATURE) {
        throw new Error(`Invalid ZIP local header: ${name}`);
      }
      const localNameLength = buffer.readUInt16LE(localOffset + 26);
      const localExtraLength = buffer.readUInt16LE(localOffset + 28);
      const dataStart = localOffset + 30 + localNameLength + localExtraLength;
      const dataEnd = dataStart + compressedSize;
      if (dataEnd > buffer.length) throw new Error(`Truncated ZIP entry: ${name}`);
      const compressed = buffer.subarray(dataStart, dataEnd);

      let data: Buffer;
      if (method === 0) data = Buffer.from(compressed);
      else if (method === 8) data = inflateRawSync(compressed, { maxOutputLength: MAX_ENTRY_SIZE });
      else throw new Error(`Unsupported ZIP compression method ${method}: ${name}`);
      if (data.length !== uncompressedSize) throw new Error(`ZIP size mismatch: ${name}`);
      entries.set(name, new Uint8Array(data));
    }
    return entries;
  }

  readEntries(input: ArrayBuffer | ArrayBufferView): Map<string, Uint8Array> {
    return ZipArchive.readEntries(input);
  }
}

export default ZipArchive;
