// US0432: .docx import adapter (core content)
//
// Bridges the harness office reader (src/office/office-docx.mjs) to the QuillDeck
// document model (src/document/model.ts): paragraphs, runs, headings, lists, tables,
// images and page breaks. Styles, track changes and comments are deferred to a later story.

import JSZip from 'jszip';
import { parseDocx } from '../office/office-docx.mjs';
import {
  Document,
  Heading,
  Image,
  ListItem,
  PageBreak,
  Paragraph,
  Run,
  Table,
  TableCell,
  TableRow,
} from '../document/model.ts';

const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const R_NS =
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const EMU_PER_PIXEL = 9525;

/**
 * Import a .docx file into a QuillDeck Document.
 * @param {ArrayBuffer|Uint8Array|Buffer} arrayBuffer - the .docx bytes
 * @returns {Promise<Document>} QuillDeck document instance
 */
export async function importDocx(arrayBuffer) {
  const bytes = toUint8Array(arrayBuffer);
  const zip = await JSZip.loadAsync(bytes);

  // The harness reader is the canonical entry point for the .docx package.
  let harnessModel = null;
  try {
    harnessModel = await parseDocx(bytes);
  } catch {
    harnessModel = null;
  }

  const documentXml = await readText(zip, 'word/document.xml');
  if (!documentXml) {
    // Fall back to the harness model (plain paragraphs only).
    const elements = (harnessModel?.paragraphs ?? []).map(
      (p) => new Paragraph([new Run(p.text ?? '')]),
    );
    return new Document(elements);
  }

  const styles = await parseStyles(zip);
  const numbering = await parseNumbering(zip);
  const rels = await parseRelationships(zip);

  const body = extractBody(documentXml);
  const elements = await buildElements(body, { styles, numbering, rels, zip });

  if (elements.length === 0 && harnessModel?.paragraphs?.length) {
    return new Document(
      harnessModel.paragraphs.map(
        (p) => new Paragraph([new Run(p.text ?? '')]),
      ),
    );
  }
  return new Document(elements);
}

/**
 * Export a QuillDeck Document back to a .docx buffer (core elements).
 * @param {Document} document - QuillDeck document
 * @returns {Promise<Buffer>} .docx bytes
 */
export async function exportDocx(document) {
  const zip = new JSZip();
  const media = [];
  const rels = [];
  let relCounter = 1;

  const bodyXml = [];
  for (const element of document.elements ?? []) {
    if (element instanceof Heading) {
      bodyXml.push(
        paragraphXml(element.runs, { style: `Heading${element.level}` }),
      );
    } else if (element instanceof ListItem) {
      const numId = element.ordered ? 1 : 2;
      bodyXml.push(
        paragraphXml(element.content?.runs ?? [], {
          numPr: { ilvl: Math.max(0, (element.level ?? 1) - 1), numId },
        }),
      );
    } else if (element instanceof Table) {
      bodyXml.push(tableXml(element));
    } else if (element instanceof Image) {
      const relId = `rId${relCounter++}`;
      const name = imageFileName(element, media.length);
      if (element.blob) {
        zip.file(`word/media/${name}`, element.blob);
      }
      media.push(name);
      rels.push({ id: relId, target: `media/${name}` });
      bodyXml.push(imageParagraphXml(relId, element));
    } else if (element instanceof PageBreak) {
      bodyXml.push('<w:p><w:r><w:br w:type="page"/></w:r></w:p>');
    } else if (element instanceof Paragraph) {
      bodyXml.push(paragraphXml(element.runs, {}));
    }
  }

  const documentXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    `<w:document xmlns:w="${W_NS}" xmlns:r="${R_NS}" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ` +
    'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing">' +
    `<w:body>${bodyXml.join('')}</w:body></w:document>`;

  zip.file('word/document.xml', documentXml);
  zip.file('[Content_Types].xml', contentTypesXml(media));
  zip.file('_rels/.rels', rootRelsXml());
  zip.file('word/_rels/document.xml.rels', documentRelsXml(rels));
  zip.file('word/numbering.xml', numberingXml());
  zip.file('word/styles.xml', stylesXml());

  const content = await zip.generateAsync({ type: 'uint8array' });
  return Buffer.from(content);
}

// ---------------------------------------------------------------------------
// Import helpers
// ---------------------------------------------------------------------------

function toUint8Array(input) {
  if (input instanceof Uint8Array) return input;
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  if (ArrayBuffer.isView(input))
    return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  if (typeof input === 'string')
    return new Uint8Array(Buffer.from(input, 'binary'));
  throw new TypeError(
    'importDocx expects an ArrayBuffer, Uint8Array or Buffer',
  );
}

async function readText(zip, path) {
  const file = zip.file(path);
  if (!file) return null;
  return file.async('text');
}

function extractBody(documentXml) {
  const start = documentXml.indexOf('<w:body');
  if (start === -1) return documentXml;
  const bodyStart = documentXml.indexOf('>', start) + 1;
  const end = documentXml.lastIndexOf('</w:body>');
  return end === -1
    ? documentXml.slice(bodyStart)
    : documentXml.slice(bodyStart, end);
}

/** Split the body into top-level blocks (paragraphs and tables), in order. */
function splitBlocks(body) {
  const blocks = [];
  let index = 0;
  while (index < body.length) {
    const pIdx = body.indexOf('<w:p', index);
    const tIdx = body.indexOf('<w:tbl', index);
    if (pIdx === -1 && tIdx === -1) break;
    const useTable = tIdx !== -1 && (pIdx === -1 || tIdx < pIdx);
    if (useTable) {
      const end = body.indexOf('</w:tbl>', tIdx);
      const stop = end === -1 ? body.length : end + '</w:tbl>'.length;
      blocks.push({ type: 'table', xml: body.slice(tIdx, stop) });
      index = stop;
    } else {
      const end = body.indexOf('</w:p>', pIdx);
      const stop = end === -1 ? body.length : end + '</w:p>'.length;
      blocks.push({ type: 'paragraph', xml: body.slice(pIdx, stop) });
      index = stop;
    }
  }
  return blocks;
}

async function buildElements(body, ctx) {
  const elements = [];
  for (const block of splitBlocks(body)) {
    if (block.type === 'table') {
      elements.push(await buildTable(block.xml, ctx));
      continue;
    }
    const built = await buildParagraph(block.xml, ctx);
    for (const el of built) elements.push(el);
  }
  return elements;
}

async function buildParagraph(xml, ctx) {
  const pPr = matchTag(xml, 'w:pPr');
  const styleId = pPr ? attrValue(matchTag(pPr, 'w:pStyle'), 'w:val') : null;
  const headingLevel = headingLevelFor(styleId, ctx.styles);
  const numPr = pPr ? matchTag(pPr, 'w:numPr') : null;

  const before = [];
  const after = [];
  let sawPageBreak = false;

  const runMatches = xml.match(/<w:r(?:\s[^>]*)?>[\s\S]*?<\/w:r>/g) ?? [];
  for (const runXml of runMatches) {
    const formatting = parseRunFormatting(runXml);
    const texts = [];
    const tokenRe =
      /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:br(?:\s[^>]*)?\/>|<w:drawing>[\s\S]*?<\/w:drawing>/g;
    let token;
    while ((token = tokenRe.exec(runXml)) !== null) {
      if (token[1] !== undefined) {
        texts.push(decodeXml(token[1]));
      } else if (token[0].startsWith('<w:br')) {
        const type = attrValue(token[0], 'w:type');
        if (type === 'page') {
          sawPageBreak = true;
        } else {
          texts.push('\n');
        }
      } else {
        const image = await buildImage(token[0], ctx);
        if (image) {
          const target = sawPageBreak ? after : before;
          target.push(image);
        }
      }
    }
    if (texts.length) {
      const run = new Run(texts.join(''), formatting);
      (sawPageBreak ? after : before).push(run);
    }
  }

  const elements = [];
  const contentRuns = before.filter((r) => r instanceof Run);
  const imageRuns = before.filter((r) => !(r instanceof Run));

  if (sawPageBreak && contentRuns.length === 0 && imageRuns.length === 0) {
    elements.push(new PageBreak());
    return elements;
  }

  if (numPr) {
    const ilvl = Number(attrValue(matchTag(numPr, 'w:ilvl'), 'w:val') ?? '0');
    const numId = Number(attrValue(matchTag(numPr, 'w:numId'), 'w:val') ?? '0');
    const info = ctx.numbering.get(numId) ?? { ordered: true, start: 1 };
    const level = Math.max(1, ilvl + 1);
    const content = headingLevel
      ? new Heading(headingLevel, contentRuns)
      : new Paragraph(contentRuns);
    elements.push(new ListItem(level, info.ordered, content, info.start));
  } else if (headingLevel) {
    elements.push(new Heading(headingLevel, contentRuns));
  } else if (contentRuns.length > 0 || imageRuns.length === 0) {
    elements.push(new Paragraph(contentRuns));
  }

  for (const image of imageRuns) elements.push(image);

  if (sawPageBreak) {
    elements.push(new PageBreak());
    const afterRuns = after.filter((r) => r instanceof Run);
    if (afterRuns.length) elements.push(new Paragraph(afterRuns));
  }
  return elements;
}

async function buildImage(drawingXml, ctx) {
  const embed = attrValue(drawingXml, 'r:embed');
  const rel = embed ? ctx.rels.get(embed) : null;
  if (!rel) return null;
  const path = rel.target.startsWith('media/')
    ? `word/${rel.target}`
    : rel.target;
  const file = ctx.zip.file(path);
  if (!file) return null;
  const blob = await file.async('uint8array');
  const image = new Image(path, altText(drawingXml), undefined, undefined);
  image.blob = blob;
  image.contentType = contentTypeFor(path);
  const extent = matchTag(drawingXml, 'wp:extent');
  if (extent) {
    const cx = Number(attrValue(extent, 'cx') ?? '0');
    const cy = Number(attrValue(extent, 'cy') ?? '0');
    if (cx > 0) image.width = Math.round(cx / EMU_PER_PIXEL);
    if (cy > 0) image.height = Math.round(cy / EMU_PER_PIXEL);
  }
  return image;
}

async function buildTable(tableXml, ctx) {
  const rowMatches =
    tableXml.match(/<w:tr(?:\s[^>]*)?>[\s\S]*?<\/w:tr>/g) ?? [];
  const rows = [];
  const pendingRowspan = [];
  for (const rowXml of rowMatches) {
    const cellMatches =
      rowXml.match(/<w:tc(?:\s[^>]*)?>[\s\S]*?<\/w:tc>/g) ?? [];
    const cells = [];
    let column = 0;
    for (const cellXml of cellMatches) {
      while (pendingRowspan[column] > 0) {
        pendingRowspan[column] -= 1;
        column += 1;
      }
      const tcPr = matchTag(cellXml, 'w:tcPr');
      const gridSpan = tcPr
        ? Number(attrValue(matchTag(tcPr, 'w:gridSpan'), 'w:val') ?? '1')
        : 1;
      const vMerge = tcPr ? matchTag(tcPr, 'w:vMerge') : null;
      const vMergeVal = vMerge ? attrValue(vMerge, 'w:val') : null;
      let rowspan = 1;
      if (vMerge && vMergeVal !== 'restart') {
        rowspan = 2;
        pendingRowspan[column] = 1;
      }
      const paragraphs = [];
      for (const pXml of cellXml.match(/<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g) ??
        []) {
        const built = await buildParagraph(pXml, ctx);
        for (const el of built) {
          if (el instanceof Paragraph) paragraphs.push(el);
        }
      }
      cells.push(new TableCell(gridSpan, rowspan, paragraphs));
      column += gridSpan;
    }
    rows.push(new TableRow(cells));
  }
  return new Table(rows);
}

function parseRunFormatting(runXml) {
  const rPr = matchTag(runXml, 'w:rPr');
  const formatting = {};
  if (!rPr) return formatting;
  if (
    /<w:b(?:\s[^>]*)?\/?>/.test(rPr) &&
    !/<w:b(?:\s[^>]*)?w:val="(?:0|false)"/.test(rPr)
  ) {
    formatting.bold = true;
  }
  if (
    /<w:i(?:\s[^>]*)?\/?>/.test(rPr) &&
    !/<w:i(?:\s[^>]*)?w:val="(?:0|false)"/.test(rPr)
  ) {
    formatting.italic = true;
  }
  if (/<w:u(?:\s[^>]*)?\/?>/.test(rPr)) {
    formatting.underline = true;
  }
  const fonts = matchTag(rPr, 'w:rFonts');
  if (fonts) {
    const font = attrValue(fonts, 'w:ascii') ?? attrValue(fonts, 'w:hAnsi');
    if (font) formatting.font = font;
  }
  const size = matchTag(rPr, 'w:sz');
  if (size) {
    const halfPoints = Number(attrValue(size, 'w:val') ?? '0');
    if (halfPoints > 0) formatting.size = halfPoints / 2;
  }
  const color = matchTag(rPr, 'w:color');
  if (color) {
    const value = attrValue(color, 'w:val');
    if (value && value !== 'auto') formatting.color = value;
  }
  return formatting;
}

async function parseStyles(zip) {
  const xml = await readText(zip, 'word/styles.xml');
  const styles = new Map();
  if (!xml) return styles;
  const styleMatches = xml.match(/<w:style\b[\s\S]*?<\/w:style>/g) ?? [];
  for (const styleXml of styleMatches) {
    const id = attrValue(matchTag(styleXml, 'w:style'), 'w:styleId');
    const name = attrValue(matchTag(styleXml, 'w:name'), 'w:val');
    if (id) styles.set(id, { name: name ?? id });
  }
  return styles;
}

async function parseNumbering(zip) {
  const xml = await readText(zip, 'word/numbering.xml');
  const numbering = new Map();
  if (!xml) return numbering;
  const abstract = new Map();
  for (const abstractXml of xml.match(
    /<w:abstractNum\b[\s\S]*?<\/w:abstractNum>/g,
  ) ?? []) {
    const id = attrValue(
      matchTag(abstractXml, 'w:abstractNum'),
      'w:abstractNumId',
    );
    if (!id) continue;
    const levels = new Map();
    for (const lvlXml of abstractXml.match(/<w:lvl\b[\s\S]*?<\/w:lvl>/g) ??
      []) {
      const ilvl = Number(
        attrValue(matchTag(lvlXml, 'w:lvl'), 'w:ilvl') ?? '0',
      );
      const fmt = attrValue(matchTag(lvlXml, 'w:numFmt'), 'w:val') ?? 'decimal';
      const start = Number(
        attrValue(matchTag(lvlXml, 'w:start'), 'w:val') ?? '1',
      );
      levels.set(ilvl, { ordered: fmt !== 'bullet', start });
    }
    abstract.set(id, levels);
  }
  for (const numXml of xml.match(/<w:num\b[\s\S]*?<\/w:num>/g) ?? []) {
    const numId = Number(
      attrValue(matchTag(numXml, 'w:num'), 'w:numId') ?? '0',
    );
    const abstractId = attrValue(matchTag(numXml, 'w:abstractNumId'), 'w:val');
    const levels = abstract.get(abstractId) ?? new Map();
    numbering.set(numId, {
      ordered: levels.get(0)?.ordered ?? true,
      start: levels.get(0)?.start ?? 1,
      levels,
    });
  }
  return numbering;
}

async function parseRelationships(zip) {
  const xml = await readText(zip, 'word/_rels/document.xml.rels');
  const rels = new Map();
  if (!xml) return rels;
  for (const relXml of xml.match(/<Relationship\b[^>]*\/>/g) ?? []) {
    const id = attrValue(relXml, 'Id');
    const target = attrValue(relXml, 'Target');
    if (id && target) rels.set(id, { target });
  }
  return rels;
}

function headingLevelFor(styleId, styles) {
  if (!styleId) return null;
  const candidates = [styleId];
  const style = styles.get(styleId);
  if (style?.name) candidates.push(style.name);
  for (const candidate of candidates) {
    const match = /heading\s*([1-3])/i.exec(String(candidate));
    if (match) return Number(match[1]);
  }
  return null;
}

/** Return the first matching tag with its content (self-closing tags return themselves). */
function matchTag(xml, tag) {
  const open = new RegExp(`<${tag}(?:\\s[^>]*)?/?>`);
  const match = open.exec(xml);
  if (!match) return null;
  if (match[0].endsWith('/>')) return match[0];
  const start = match.index;
  const contentStart = match.index + match[0].length;
  const close = `</${tag}>`;
  const end = xml.indexOf(close, contentStart);
  if (end === -1) return null;
  return xml.slice(start, end + close.length);
}

function attrValue(xml, name) {
  if (!xml) return null;
  const match = new RegExp(`${name}="([^"]*)"`).exec(xml);
  return match ? match[1] : null;
}

function altText(drawingXml) {
  const docPr = matchTag(drawingXml, 'wp:docPr');
  return attrValue(docPr, 'descr') ?? attrValue(docPr, 'name') ?? undefined;
}

function contentTypeFor(path) {
  const ext = path.split('.').pop().toLowerCase();
  const map = {
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    gif: 'image/gif',
    bmp: 'image/bmp',
    svg: 'image/svg+xml',
    webp: 'image/webp',
  };
  return map[ext] ?? 'application/octet-stream';
}

const AMP = '\u0026';

function decodeXml(text) {
  return text
    .replace(new RegExp(`${AMP}lt;`, 'g'), '<')
    .replace(new RegExp(`${AMP}gt;`, 'g'), '>')
    .replace(new RegExp(`${AMP}quot;`, 'g'), '"')
    .replace(new RegExp(`${AMP}apos;`, 'g'), "'")
    .replace(new RegExp(`${AMP}#(\\d+);`, 'g'), (_, code) =>
      String.fromCodePoint(Number(code)),
    )
    .replace(new RegExp(`${AMP}amp;`, 'g'), AMP);
}

// ---------------------------------------------------------------------------
// Export helpers
// ---------------------------------------------------------------------------

function paragraphXml(runs, { style, numPr } = {}) {
  let pPr = '';
  if (style) pPr += `<w:pStyle w:val="${style}"/>`;
  if (numPr) {
    pPr += `<w:numPr><w:ilvl w:val="${numPr.ilvl}"/><w:numId w:val="${numPr.numId}"/></w:numPr>`;
  }
  const pPrXml = pPr ? `<w:pPr>${pPr}</w:pPr>` : '';
  const runXml = (runs ?? [])
    .filter((run) => run instanceof Run)
    .map((run) => runToXml(run))
    .join('');
  return `<w:p>${pPrXml}${runXml}</w:p>`;
}

function runToXml(run) {
  const f = run.formatting ?? {};
  let rPr = '';
  if (f.bold) rPr += '<w:b/>';
  if (f.italic) rPr += '<w:i/>';
  if (f.underline) rPr += '<w:u w:val="single"/>';
  if (f.font)
    rPr += `<w:rFonts w:ascii="${escapeXml(f.font)}" w:hAnsi="${escapeXml(f.font)}"/>`;
  if (f.size) rPr += `<w:sz w:val="${Math.round(f.size * 2)}"/>`;
  if (f.color) rPr += `<w:color w:val="${escapeXml(f.color)}"/>`;
  const rPrXml = rPr ? `<w:rPr>${rPr}</w:rPr>` : '';
  const text = String(run.text ?? '')
    .split('\n')
    .map((part, index) => (index === 0 ? part : `<w:br/>${part}`))
    .join('');
  return `<w:r>${rPrXml}<w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r>`;
}

function tableXml(table) {
  const rows = (table.rows ?? [])
    .map((row) => {
      const cells = (row.cells ?? [])
        .map((cell) => {
          const tcPr = `<w:tcPr><w:gridSpan w:val="${cell.colspan ?? 1}"/></w:tcPr>`;
          const content = (cell.content ?? [])
            .map((p) => paragraphXml(p.runs, {}))
            .join('');
          return `<w:tc>${tcPr}${content || '<w:p/>'}</w:tc>`;
        })
        .join('');
      return `<w:tr>${cells}</w:tr>`;
    })
    .join('');
  return `<w:tbl>${rows}</w:tbl>`;
}

function imageParagraphXml(relId, image) {
  const cx = (image.width ?? 100) * EMU_PER_PIXEL;
  const cy = (image.height ?? 100) * EMU_PER_PIXEL;
  const name = escapeXml(image.alt ?? 'image');
  return (
    '<w:p><w:r><w:drawing>' +
    `<wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/>` +
    `<wp:docPr id="1" name="${name}" descr="${name}"/>` +
    '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
    '<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
    '<pic:nvPicPr><pic:cNvPr id="1" name="' +
    name +
    '"/><pic:cNvPicPr/></pic:nvPicPr>' +
    '<pic:blipFill><a:blip r:embed="' +
    relId +
    '"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>' +
    '<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="' +
    cx +
    '" cy="' +
    cy +
    '"/></a:xfrm>' +
    '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>' +
    '</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>'
  );
}

function imageFileName(image, index) {
  const src = String(image.src ?? '');
  const base = src.split('/').pop() || `image${index + 1}.png`;
  return base.replace(/[^A-Za-z0-9._-]/g, '_');
}

function escapeXml(text) {
  return String(text)
    .replace(new RegExp(AMP, 'g'), `${AMP}amp;`)
    .replace(/</g, `${AMP}lt;`)
    .replace(/>/g, `${AMP}gt;`)
    .replace(/"/g, `${AMP}quot;`)
    .replace(/'/g, `${AMP}apos;`);
}

function contentTypesXml(media) {
  let xml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>';
  for (const name of media) {
    xml += `<Default Extension="${name.split('.').pop()}" ContentType="${contentTypeFor(name)}"/>`;
  }
  xml +=
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
    '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
    '<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>' +
    '</Types>';
  return xml;
}

function rootRelsXml() {
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
    '</Relationships>'
  );
}

function documentRelsXml(rels) {
  let xml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
    '<Relationship Id="rIdNumbering" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>';
  for (const rel of rels) {
    xml += `<Relationship Id="${rel.id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="${rel.target}"/>`;
  }
  xml += '</Relationships>';
  return xml;
}

function numberingXml() {
  const levels = (fmt) =>
    [0, 1, 2]
      .map(
        (ilvl) =>
          `<w:lvl w:ilvl="${ilvl}"><w:start w:val="1"/><w:numFmt w:val="${fmt}"/>` +
          `<w:lvlText w:val="${fmt === 'bullet' ? '•' : `%${ilvl + 1}.`}"/>` +
          '<w:lvlJc w:val="left"/></w:lvl>',
      )
      .join('');
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    `<w:numbering xmlns:w="${W_NS}">` +
    `<w:abstractNum w:abstractNumId="0">${levels('decimal')}</w:abstractNum>` +
    `<w:abstractNum w:abstractNumId="1">${levels('bullet')}</w:abstractNum>` +
    '<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>' +
    '<w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num>' +
    '</w:numbering>'
  );
}

function stylesXml() {
  const heading = (level) =>
    `<w:style w:type="paragraph" w:styleId="Heading${level}"><w:name w:val="heading ${level}"/>` +
    `<w:pPr><w:outlineLvl w:val="${level - 1}"/></w:pPr></w:style>`;
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    `<w:styles xmlns:w="${W_NS}">` +
    heading(1) +
    heading(2) +
    heading(3) +
    '</w:styles>'
  );
}
