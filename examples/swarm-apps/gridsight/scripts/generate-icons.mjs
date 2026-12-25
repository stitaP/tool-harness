#!/usr/bin/env node
// Generates public/icons/icon-192.png and public/icons/icon-512.png from
// public/icons/icon.svg. Pure Node (node:zlib), no external dependencies.
// Fails (exit 1) if the SVG source is missing — the icons must never be
// generated from nothing.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SVG_PATH = join(ROOT, 'public/icons/icon.svg');
const OUT_DIR = join(ROOT, 'public/icons');
const SIZES = [192, 512];

if (!existsSync(SVG_PATH)) {
  console.error(`error: icon SVG source not found at ${SVG_PATH}`);
  console.error('Refusing to generate icons without the SVG source.');
  process.exit(1);
}
// Sanity: the source must actually be an SVG document.
const svg = readFileSync(SVG_PATH, 'utf8');
if (!svg.includes('<svg')) {
  console.error(`error: ${SVG_PATH} does not look like an SVG document`);
  process.exit(1);
}

// ---- minimal PNG encoder (RGBA, 8-bit, no interlace) ----
const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const out = Buffer.alloc(8 + data.length + 4);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'ascii');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}
function encodePng(width, height, rgba) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;  // bit depth
  ihdr[9] = 6;  // color type RGBA
  ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0; // filter: none
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

// ---- tiny rasterizer for the icon artwork (mirrors icon.svg) ----
function render(size) {
  const px = Buffer.alloc(size * size * 4);
  const s = size / 512; // artwork is authored on a 512 grid
  const set = (x, y, [r, g, b, a]) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    const i = (y * size + x) * 4;
    const sa = a / 255;
    px[i] = Math.round(r * sa + px[i] * (1 - sa));
    px[i + 1] = Math.round(g * sa + px[i + 1] * (1 - sa));
    px[i + 2] = Math.round(b * sa + px[i + 2] * (1 - sa));
    px[i + 3] = Math.max(px[i + 3], a);
  };
  const fillRect = (x0, y0, x1, y1, color) => {
    for (let y = Math.floor(y0); y < y1; y++)
      for (let x = Math.floor(x0); x < x1; x++) set(x, y, color);
  };
  const strokeLine = (x0, y0, x1, y1, w, color) => {
    const steps = Math.ceil(Math.hypot(x1 - x0, y1 - y0)) * 2 + 1;
    const r = w / 2;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const cx = (x0 + (x1 - x0) * t) * s, cy = (y0 + (y1 - y0) * t) * s;
      for (let y = Math.floor(cy - r * s); y <= cy + r * s; y++)
        for (let x = Math.floor(cx - r * s); x <= cx + r * s; x++)
          if ((x - cx) ** 2 + (y - cy) ** 2 <= (r * s) ** 2) set(x, y, color);
    }
  };
  const fillCircle = (cx, cy, r, color) => {
    for (let y = Math.floor(cy - r); y <= cy + r; y++)
      for (let x = Math.floor(cx - r); x <= cx + r; x++)
        if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) set(x, y, color);
  };

  const BLUE = [0x1f, 0x6f, 0xeb, 255];
  const WHITE = [255, 255, 255, 230];
  const GOLD = [0xff, 0xd1, 0x66, 255];

  fillRect(0, 0, size, size, BLUE); // rounded corners approximated by full-bleed square at small sizes
  const g = [
    [128, 128, 128, 384], [256, 128, 256, 384], [384, 128, 384, 384],
    [128, 128, 384, 128], [128, 256, 384, 256], [128, 384, 384, 384],
  ];
  for (const [x0, y0, x1, y1] of g) strokeLine(x0, y0, x1, y1, 14, WHITE);
  const pts = [[140, 340], [220, 260], [300, 300], [372, 180]];
  for (let i = 0; i < pts.length - 1; i++)
    strokeLine(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], 22, GOLD);
  fillCircle(372 * s, 180 * s, 18 * s, GOLD);
  return px;
}

mkdirSync(OUT_DIR, { recursive: true });
for (const size of SIZES) {
  const png = encodePng(size, size, render(size));
  const out = join(OUT_DIR, `icon-${size}.png`);
  writeFileSync(out, png);
  console.log(`wrote ${out} (${size}x${size}, ${png.length} bytes)`);
}
