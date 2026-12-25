// HTTP body parsing, multipart form parsing, JSON responses, and Range audio streaming.

import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';

export async function readRawBody(req, maxBytes = 25 * 1024 * 1024) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) {
      const err = new Error('Request payload too large');
      err.status = 413;
      throw err;
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export async function readJsonBody(req) {
  const buf = await readRawBody(req);
  const raw = buf.toString('utf8');
  if (!raw.trim()) return {};
  try {
    return JSON.parse(raw);
  } catch {
    const err = new Error('invalid JSON body');
    err.status = 400;
    throw err;
  }
}

/**
 * Parse multipart/form-data cleanly in pure Node without external deps.
 */
export async function readMultipartBody(req) {
  const contentType = String(req.headers?.['content-type'] ?? '');
  const boundaryMatch = contentType.match(/boundary=(?:"([^"]+)"|([^;\s]+))/i);
  if (!boundaryMatch) {
    const err = new Error('Missing multipart boundary');
    err.status = 400;
    throw err;
  }
  const boundary = boundaryMatch[1] || boundaryMatch[2];
  const buf = await readRawBody(req);
  const boundaryBuf = Buffer.from(`--${boundary}`, 'latin1');

  const fields = {};
  const files = {};
  let pos = buf.indexOf(boundaryBuf);
  while (pos !== -1) {
    const afterBoundary = pos + boundaryBuf.length;
    if (buf.subarray(afterBoundary, afterBoundary + 2).toString('latin1') === '--') break;

    // Skip CRLF after boundary
    let headerStart = afterBoundary;
    if (buf[headerStart] === 0x0d && buf[headerStart + 1] === 0x0a) headerStart += 2;

    const headerEnd = buf.indexOf(Buffer.from('\r\n\r\n', 'latin1'), headerStart);
    if (headerEnd === -1) break;

    const headerStr = buf.subarray(headerStart, headerEnd).toString('utf8');
    const bodyStart = headerEnd + 4;
    const nextBoundary = buf.indexOf(boundaryBuf, bodyStart);
    if (nextBoundary === -1) break;

    // Trim trailing CRLF before next boundary
    let bodyEnd = nextBoundary;
    if (buf[bodyEnd - 2] === 0x0d && buf[bodyEnd - 1] === 0x0a) bodyEnd -= 2;
    const bodyBuf = buf.subarray(bodyStart, bodyEnd);

    const nameMatch = headerStr.match(/name="([^"]+)"/i);
    const filenameMatch = headerStr.match(/filename="([^"]*)"/i);
    if (nameMatch) {
      const fieldName = nameMatch[1];
      if (filenameMatch) {
        files[fieldName] = { filename: filenameMatch[1], buffer: Buffer.from(bodyBuf) };
      } else {
        fields[fieldName] = bodyBuf.toString('utf8');
      }
    }

    pos = nextBoundary;
  }

  return { fields, files };
}

export function sendJson(res, status, payload, headers = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    ...headers,
  });
  res.end(body);
}

export function sendError(res, err) {
  const status = Number(err?.status) || 500;
  const message = status >= 500 ? (err?.message || 'Internal Server Error') : err.message;
  sendJson(res, status, { error: message });
}

export function appendCookie(res, cookie) {
  const existing = res.getHeader('set-cookie');
  if (!existing) {
    res.setHeader('set-cookie', [cookie]);
    return;
  }
  const list = Array.isArray(existing) ? existing : [existing];
  res.setHeader('set-cookie', [...list, cookie]);
}

export async function serveAudioRange(req, res, filePath) {
  const st = await stat(filePath);
  const total = st.size;
  const rangeHeader = req.headers?.range;

  if (rangeHeader) {
    const m = String(rangeHeader).match(/bytes=(\d*)-(\d*)/);
    if (m) {
      const start = m[1] ? Number(m[1]) : 0;
      const end = m[2] ? Math.min(total - 1, Number(m[2])) : total - 1;
      if (start <= end && start < total) {
        res.writeHead(206, {
          'content-type': 'audio/mpeg',
          'content-range': `bytes ${start}-${end}/${total}`,
          'accept-ranges': 'bytes',
          'content-length': end - start + 1,
        });
        if (req.method === 'HEAD') return res.end();
        createReadStream(filePath, { start, end }).pipe(res);
        return;
      }
    }
  }

  res.writeHead(200, {
    'content-type': 'audio/mpeg',
    'content-length': total,
    'accept-ranges': 'bytes',
    'cache-control': 'no-cache',
  });
  if (req.method === 'HEAD') return res.end();
  createReadStream(filePath).pipe(res);
}
