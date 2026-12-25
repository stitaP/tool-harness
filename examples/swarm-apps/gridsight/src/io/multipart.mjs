// Minimal multipart/form-data parser (US0027).
// Extracts the first file part (name, filename, content type and bytes) from
// a multipart/form-data request body. No dependency on an external package.

/**
 * @param {Buffer} body raw request body
 * @param {string} contentType the request content-type header
 * @returns {{ name: string, filename: string, contentType: string, data: Buffer } | null}
 */
export function parseMultipartFile(body, contentType) {
  const match = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(String(contentType ?? ''));
  if (!match) return null;
  const boundary = (match[1] ?? match[2] ?? '').trim();
  if (!boundary) return null;

  const delimiter = Buffer.from(`--${boundary}`);
  const parts = [];
  let cursor = body.indexOf(delimiter);
  if (cursor === -1) return null;
  cursor += delimiter.length;

  while (cursor < body.length) {
    // End of the multipart body?
    if (body[cursor] === 0x2d && body[cursor + 1] === 0x2d) break;
    // Skip the CRLF after the boundary.
    if (body[cursor] === 0x0d && body[cursor + 1] === 0x0a) cursor += 2;
    else if (body[cursor] === 0x0a) cursor += 1;

    const next = body.indexOf(delimiter, cursor);
    const end = next === -1 ? body.length : next;
    let partEnd = end;
    // Remove the CRLF that precedes the next boundary.
    if (partEnd >= 2 && body[partEnd - 2] === 0x0d && body[partEnd - 1] === 0x0a) partEnd -= 2;
    else if (partEnd >= 1 && body[partEnd - 1] === 0x0a) partEnd -= 1;

    const part = body.subarray(cursor, partEnd);
    const headerEnd = part.indexOf('\r\n\r\n');
    const separatorLength = 4;
    let headers = '';
    let data = part;
    if (headerEnd !== -1) {
      headers = part.subarray(0, headerEnd).toString('utf8');
      data = part.subarray(headerEnd + separatorLength);
    } else {
      const altEnd = part.indexOf('\n\n');
      if (altEnd !== -1) {
        headers = part.subarray(0, altEnd).toString('utf8');
        data = part.subarray(altEnd + 2);
      }
    }

    const disposition = /content-disposition:\s*([^\r\n]+)/i.exec(headers)?.[1] ?? '';
    const name = /name="([^"]*)"/i.exec(disposition)?.[1] ?? '';
    const filename = /filename="([^"]*)"/i.exec(disposition)?.[1] ?? '';
    const partType = /content-type:\s*([^\r\n]+)/i.exec(headers)?.[1]?.trim() ?? 'application/octet-stream';

    if (filename || name) {
      parts.push({ name, filename, contentType: partType, data: Buffer.from(data) });
    }

    if (next === -1) break;
    cursor = next + delimiter.length;
  }

  const file = parts.find((part) => part.filename) ?? parts[0];
  return file ?? null;
}

export default { parseMultipartFile };
