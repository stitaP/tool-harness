#!/usr/bin/env node
/*
 * US0363: setup script for the QuillDeck PWA icons.
 *
 * The card's icons (public/icons/icon-192.png, public/icons/icon-512.png) are
 * binary files, so they are produced by this script instead of being written
 * by hand.
 *
 * Two modes:
 *   1. Download mode (needs the owner's approval — the artwork is not ours to
 *      fetch yet): `node scripts/setup-icons.mjs --download`
 *      Fetches the pinned URLs in ICON_SOURCES and verifies the byte size and
 *      SHA-256 checksum before writing the file.
 *   2. Placeholder mode (default, offline, deterministic): generates a real
 *      PNG of the requested size with the QuillDeck brand colour, so the
 *      manifest icons exist and the PWA is installable. The owner replaces
 *      these files with the final artwork later.
 *
 * Usage:
 *   node scripts/setup-icons.mjs [--out public/icons] [--download]
 */

import { createHash } from 'node:crypto';
import { deflateSync } from 'node:zlib';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(HERE, '..');

/** Icons the manifest points at (kept for US0363 compatibility). */
export const ICON_SIZES = [192, 512];

/**
 * Full installability icon set required by the card / web.dev install criteria:
 * 72, 96, 128, 144, 152, 192, 384, 512 px.
 */
export const ALL_ICON_SIZES = [72, 96, 128, 144, 152, 192, 384, 512];

/** Maskable icon sizes (purpose "maskable" in the manifest). */
export const MASKABLE_SIZES = [192, 512];

/**
 * Safe-zone ratio for maskable icons: the glyph is drawn inside the central
 * 80% of the canvas (the maskable safe zone is a circle of 80% diameter).
 */
export const MASKABLE_SAFE_ZONE = 0.8;

/**
 * Pinned download sources for the final artwork.
 * TODO_OWNER: replace these placeholder URLs with the owner's artwork
 * (and the matching size/checksum) before shipping. Downloading needs the
 * owner's approval, so the default run does not fetch anything.
 */
export const ICON_SOURCES = {
  192: {
    url: 'https://quilldeck.example/icons/icon-192.png',
    bytes: 0,
    sha256: '',
  },
  512: {
    url: 'https://quilldeck.example/icons/icon-512.png',
    bytes: 0,
    sha256: '',
  },
};

/** Brand colour used for the generated placeholder icon (matches theme_color). */
export const ICON_BACKGROUND = [0x1f, 0x29, 0x37];

/** Foreground colour of the placeholder "Q" glyph. */
export const ICON_FOREGROUND = [0xff, 0xff, 0xff];

function crc32(buf) {
  let c;
  const table = [];
  for (let n = 0; n < 256; n++) {
    c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++)
    crc = table[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

/**
 * Build a valid PNG of the given size with a simple "Q" glyph.
 * @param {number} size - width and height in pixels
 * @returns {Buffer} the PNG bytes
 */
export function generatePlaceholderPng(size) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type: truecolour
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const raw = Buffer.alloc(size * (size * 3 + 1));
  const cx = size / 2;
  const cy = size / 2;
  const outer = size * 0.3;
  const inner = size * 0.2;
  const stroke = Math.max(2, Math.round(size * 0.06));

  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 3 + 1);
    raw[rowStart] = 0; // filter: none
    for (let x = 0; x < size; x++) {
      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.sqrt(dx * dx + dy * dy);
      const onRing = dist <= outer && dist >= inner;
      const onStem = x >= cx && x <= cx + stroke && y >= cy && y <= cy + outer;
      const colour = onRing || onStem ? ICON_FOREGROUND : ICON_BACKGROUND;
      const p = rowStart + 1 + x * 3;
      raw[p] = colour[0];
      raw[p + 1] = colour[1];
      raw[p + 2] = colour[2];
    }
  }

  const idat = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/**
 * Build a valid maskable PNG of the given size: the brand background fills the
 * whole canvas and the "Q" glyph is scaled into the central safe zone, so any
 * OS mask (circle, squircle, rounded square) keeps the glyph fully visible.
 * @param {number} size - width and height in pixels
 * @returns {Buffer} the PNG bytes
 */
export function generateMaskablePng(size) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type: truecolour
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const raw = Buffer.alloc(size * (size * 3 + 1));
  const cx = size / 2;
  const cy = size / 2;
  // Glyph geometry inside the safe zone (central MASKABLE_SAFE_ZONE of canvas).
  const outer = (size * MASKABLE_SAFE_ZONE) / 2 * 0.75;
  const inner = outer * (0.2 / 0.3);
  const stroke = Math.max(2, Math.round(size * MASKABLE_SAFE_ZONE * 0.06));

  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 3 + 1);
    raw[rowStart] = 0; // filter: none
    for (let x = 0; x < size; x++) {
      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.sqrt(dx * dx + dy * dy);
      const onRing = dist <= outer && dist >= inner;
      const onStem = x >= cx && x <= cx + stroke && y >= cy && y <= cy + outer;
      const colour = onRing || onStem ? ICON_FOREGROUND : ICON_BACKGROUND;
      const p = rowStart + 1 + x * 3;
      raw[p] = colour[0];
      raw[p + 1] = colour[1];
      raw[p + 2] = colour[2];
    }
  }

  const idat = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/**
 * Download one icon and verify it against the pinned size/checksum.
 * @param {number} size
 * @returns {Promise<Buffer>}
 */
export async function downloadIcon(size) {
  const source = ICON_SOURCES[size];
  if (!source) throw new Error(`No pinned source for icon-${size}.png`);
  const response = await fetch(source.url);
  if (!response.ok)
    throw new Error(`Download failed for ${source.url}: ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (source.bytes && bytes.length !== source.bytes) {
    throw new Error(
      `Size mismatch for ${source.url}: expected ${source.bytes}, got ${bytes.length}`,
    );
  }
  if (source.sha256) {
    const digest = createHash('sha256').update(bytes).digest('hex');
    if (digest !== source.sha256) {
      throw new Error(
        `Checksum mismatch for ${source.url}: expected ${source.sha256}, got ${digest}`,
      );
    }
  }
  return bytes;
}

/**
 * Write the icons into the output directory.
 * @param {{outDir?: string, download?: boolean, sizes?: number[], maskable?: boolean}} [options]
 *   - sizes: icon sizes to write (default ICON_SIZES, the US0363 pair)
 *   - maskable: also write icon-maskable-<size>.png for each MASKABLE_SIZES entry
 * @returns {Promise<{path: string, size: number, mode: string, kind: string, bytes: number}[]>}
 */
export async function setupIcons(options = {}) {
  const outDir = path.resolve(
    options.outDir ?? path.join(PROJECT_ROOT, 'public', 'icons'),
  );
  const download = options.download === true;
  const sizes = options.sizes ?? ICON_SIZES;
  const maskable = options.maskable === true;
  await mkdir(outDir, { recursive: true });

  const written = [];
  for (const size of sizes) {
    let bytes;
    let mode;
    if (download) {
      bytes = await downloadIcon(size);
      mode = 'downloaded';
    } else {
      bytes = generatePlaceholderPng(size);
      mode = 'placeholder';
    }
    const file = path.join(outDir, `icon-${size}.png`);
    await writeFile(file, bytes);
    written.push({ path: file, size, mode, kind: 'any', bytes: bytes.length });
  }
  if (maskable) {
    for (const size of MASKABLE_SIZES) {
      const bytes = generateMaskablePng(size);
      const file = path.join(outDir, `icon-maskable-${size}.png`);
      await writeFile(file, bytes);
      written.push({ path: file, size, mode: 'placeholder', kind: 'maskable', bytes: bytes.length });
    }
  }
  return written;
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const download = process.argv.includes('--download');
  const outIndex = process.argv.indexOf('--out');
  const outDir = outIndex !== -1 ? process.argv[outIndex + 1] : undefined;
  // CLI default: generate the full installability set (all sizes + maskable).
  setupIcons({ outDir, download, sizes: ALL_ICON_SIZES, maskable: true })
    .then((written) => {
      for (const item of written) {
        console.log(`${item.mode} ${item.kind} ${item.path} (${item.size}x${item.size}, ${item.bytes} bytes)`);      }
    })
    .catch((err) => {
      console.error(err.message);
      process.exitCode = 1;
    });
}
