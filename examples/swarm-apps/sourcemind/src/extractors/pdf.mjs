// Pure-Node PDF text extractor.
// Parses PDF streams, decompresses FlateDecode via node:zlib, and decodes
// BT...ET text operators (Tj, TJ, ', ") with literal and hex strings.

import { inflateSync, inflateRawSync } from 'node:zlib';

function decodePdfLiteralString(raw) {
  let out = '';
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (ch !== '\\') {
      out += ch;
      continue;
    }
    i += 1;
    if (i >= raw.length) break;
    const esc = raw[i];
    if (esc === 'n') out += '\n';
    else if (esc === 'r') out += '\r';
    else if (esc === 't') out += '\t';
    else if (esc === 'b') out += '\b';
    else if (esc === 'f') out += '\f';
    else if (esc === '(' || esc === ')' || esc === '\\') out += esc;
    else if (esc === '\n' || esc === '\r') {
      if (esc === '\r' && raw[i + 1] === '\n') i += 1;
    } else if (/[0-7]/.test(esc)) {
      let oct = esc;
      for (let k = 0; k < 2 && i + 1 < raw.length && /[0-7]/.test(raw[i + 1]); k += 1) {
        i += 1;
        oct += raw[i];
      }
      out += String.fromCharCode(parseInt(oct, 8));
    } else {
      out += esc;
    }
  }
  return out;
}

function decodePdfHexString(hex) {
  const clean = hex.replace(/\s+/g, '');
  if (!clean) return '';
  const padded = clean.length % 2 === 1 ? `${clean}0` : clean;
  const bytes = Buffer.from(padded, 'hex');
  // UTF-16BE BOM
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    let out = '';
    for (let i = 2; i + 1 < bytes.length; i += 2) {
      out += String.fromCharCode((bytes[i] << 8) | bytes[i + 1]);
    }
    return out;
  }
  return bytes.toString('latin1');
}

function extractTextFromContentStream(streamText) {
  const lines = [];
  const btRegex = /BT\b([\s\S]*?)\bET\b/g;

  for (const block of streamText.matchAll(btRegex)) {
    const body = block[1];
    let currentLine = [];

    // Scan tokens inside BT...ET sequentially so Td/TD/T*/'/" line breaks are respected.
    let i = 0;
    while (i < body.length) {
      const ch = body[i];
      if (/\s/.test(ch)) {
        i += 1;
        continue;
      }

      // Literal string (...)
      if (ch === '(') {
        let depth = 1;
        let start = i + 1;
        let j = start;
        while (j < body.length && depth > 0) {
          if (body[j] === '\\') {
            j += 2;
            continue;
          }
          if (body[j] === '(') depth += 1;
          else if (body[j] === ')') depth -= 1;
          j += 1;
        }
        const literal = decodePdfLiteralString(body.slice(start, j - 1));
        i = j;
        // Look ahead for operator Tj / ' / "
        const rest = body.slice(i).match(/^\s*(Tj|'|")/);
        if (rest) {
          if (rest[1] === "'" || rest[1] === '"') {
            if (currentLine.length) {
              lines.push(currentLine.join(''));
              currentLine = [];
            }
          }
          currentLine.push(literal);
          i += rest[0].length;
        }
        continue;
      }

      // Hex string <...> (skip << dict >>)
      if (ch === '<' && body[i + 1] !== '<') {
        const end = body.indexOf('>', i + 1);
        if (end !== -1) {
          const hexText = decodePdfHexString(body.slice(i + 1, end));
          i = end + 1;
          const rest = body.slice(i).match(/^\s*(Tj|'|")/);
          if (rest) {
            if (rest[1] === "'" || rest[1] === '"') {
              if (currentLine.length) {
                lines.push(currentLine.join(''));
                currentLine = [];
              }
            }
            currentLine.push(hexText);
            i += rest[0].length;
          }
          continue;
        }
      }

      // Array [ ... ] TJ
      if (ch === '[') {
        const end = findMatchingBracket(body, i);
        const arrContent = body.slice(i + 1, end);
        i = end + 1;
        const rest = body.slice(i).match(/^\s*TJ/);
        if (rest) {
          currentLine.push(extractTjArray(arrContent));
          i += rest[0].length;
        }
        continue;
      }

      // Operator token
      const opMatch = body.slice(i).match(/^([^\s()<>[\]/]+)/);
      if (opMatch) {
        const op = opMatch[1];
        if ((op === 'T*' || op === 'Td' || op === 'TD') && currentLine.length) {
          lines.push(currentLine.join(''));
          currentLine = [];
        }
        i += op.length;
      } else {
        i += 1;
      }
    }

    if (currentLine.length) {
      lines.push(currentLine.join(''));
    }
  }

  return lines.map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
}

function findMatchingBracket(str, openIdx) {
  let i = openIdx + 1;
  let inParen = false;
  while (i < str.length) {
    const ch = str[i];
    if (inParen) {
      if (ch === '\\') {
        i += 2;
        continue;
      }
      if (ch === ')') inParen = false;
    } else {
      if (ch === '(') inParen = true;
      else if (ch === ']') return i;
    }
    i += 1;
  }
  return str.length;
}

function extractTjArray(arrContent) {
  const parts = [];
  let i = 0;
  while (i < arrContent.length) {
    const ch = arrContent[i];
    if (ch === '(') {
      let depth = 1;
      const start = i + 1;
      let j = start;
      while (j < arrContent.length && depth > 0) {
        if (arrContent[j] === '\\') {
          j += 2;
          continue;
        }
        if (arrContent[j] === '(') depth += 1;
        else if (arrContent[j] === ')') depth -= 1;
        j += 1;
      }
      parts.push(decodePdfLiteralString(arrContent.slice(start, j - 1)));
      i = j;
    } else if (ch === '<') {
      const end = arrContent.indexOf('>', i + 1);
      if (end === -1) break;
      parts.push(decodePdfHexString(arrContent.slice(i + 1, end)));
      i = end + 1;
    } else {
      // Negative kerning <= -120 in PDF TJ arrays typically indicates a space between words.
      const numMatch = arrContent.slice(i).match(/^(-?\d+(?:\.\d+)?)/);
      if (numMatch) {
        const kern = Number(numMatch[1]);
        if (kern <= -120 && parts.length > 0 && !parts[parts.length - 1].endsWith(' ')) {
          parts.push(' ');
        }
        i += numMatch[1].length;
      } else {
        i += 1;
      }
    }
  }
  return parts.join('');
}

function decompressStream(dictStr, rawBytes) {
  if (!/\/FlateDecode\b/.test(dictStr)) {
    return rawBytes;
  }
  try {
    return inflateSync(rawBytes);
  } catch {
    try {
      return inflateRawSync(rawBytes);
    } catch {
      return rawBytes;
    }
  }
}

/**
 * Extract readable text by page from a PDF Buffer.
 * @param {Buffer|Uint8Array} input
 * @returns {{ text: string, pageCount: number }}
 */
export function extractPdf(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(input);
  const head = buf.subarray(0, 16).toString('latin1');
  if (!head.includes('%PDF-')) {
    throw new Error('Invalid PDF: missing %PDF- header');
  }

  const rawLatin = buf.toString('latin1');
  const objects = new Map();

  // Parse numbered PDF objects (`<num> <gen> obj ... endobj`).
  const objRegex = /(\d+)\s+(\d+)\s+obj\b([\s\S]*?)endobj/g;
  for (const m of rawLatin.matchAll(objRegex)) {
    const objNum = Number(m[1]);
    const body = m[3];
    const objStartInDoc = m.index + m[0].indexOf(body);

    const streamIdx = body.indexOf('stream');
    if (streamIdx !== -1 && /<<[\s\S]*>>/.test(body.slice(0, streamIdx))) {
      const dictStr = body.slice(0, streamIdx);
      let dataStart = objStartInDoc + streamIdx + 'stream'.length;
      if (buf[dataStart] === 0x0d && buf[dataStart + 1] === 0x0a) dataStart += 2;
      else if (buf[dataStart] === 0x0a || buf[dataStart] === 0x0d) dataStart += 1;

      const endStreamRel = body.indexOf('endstream', streamIdx);
      let dataEnd = objStartInDoc + (endStreamRel !== -1 ? endStreamRel : body.length);
      if (buf[dataEnd - 1] === 0x0a) dataEnd -= 1;
      if (buf[dataEnd - 1] === 0x0d) dataEnd -= 1;

      const rawStream = buf.subarray(dataStart, Math.max(dataStart, dataEnd));
      const decoded = decompressStream(dictStr, rawStream);
      objects.set(objNum, { dict: dictStr, streamText: decoded.toString('latin1'), body });
    } else {
      objects.set(objNum, { dict: body, streamText: null, body });
    }
  }

  // Group content streams by /Type /Page when page objects reference /Contents.
  const pageSections = [];
  const usedContentIds = new Set();

  for (const [, obj] of objects.entries()) {
    if (/\/Type\s*\/Page\b/.test(obj.body) && !/\/Type\s*\/Pages\b/.test(obj.body)) {
      const singleRef = obj.body.match(/\/Contents\s+(\d+)\s+\d+\s+R/);
      const arrRef = obj.body.match(/\/Contents\s*\[([\s\S]*?)\]/);
      const ids = [];
      if (singleRef) ids.push(Number(singleRef[1]));
      else if (arrRef) {
        for (const r of arrRef[1].matchAll(/(\d+)\s+\d+\s+R/g)) {
          ids.push(Number(r[1]));
        }
      }
      const lines = [];
      for (const id of ids) {
        usedContentIds.add(id);
        const contentObj = objects.get(id);
        if (contentObj?.streamText) {
          lines.push(...extractTextFromContentStream(contentObj.streamText));
        }
      }
      if (lines.length > 0) {
        pageSections.push(lines);
      }
    }
  }

  // Fallback if /Page objects weren't linked cleanly: collect any remaining BT..ET streams.
  if (pageSections.length === 0) {
    for (const [id, obj] of objects.entries()) {
      if (usedContentIds.has(id) || !obj.streamText) continue;
      const lines = extractTextFromContentStream(obj.streamText);
      if (lines.length > 0) pageSections.push(lines);
    }
  }

  if (pageSections.length === 0) {
    // Last-resort scan across uncompressed literal strings if BT/ET wasn't present.
    const fallbackLines = extractTextFromContentStream(rawLatin);
    if (fallbackLines.length > 0) pageSections.push(fallbackLines);
  }

  const formatted = pageSections.map((lines, idx) => `## Page ${idx + 1}\n\n${lines.join('\n')}`);
  return {
    text: formatted.join('\n\n').trim(),
    pageCount: pageSections.length || 1,
  };
}

export default { extractPdf };
