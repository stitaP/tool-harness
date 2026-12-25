// US0397: .docx export with comments and WordprocessingML styles.
//
// Writes a QuillDeck document to a .docx package that carries:
//   * word/comments.xml - one w:comment per comment thread (with its replies)
//   * word/document.xml - the w:commentRangeStart / w:commentRangeEnd markers
//     (plus a w:commentReference run) that anchor the comments
//   * word/styles.xml  - the paragraph style definitions and their applications
//
// Offset space (shared with src/io/docx/import.mjs and the converter):
//   the text of the top-level paragraphs that carry text, joined by "\n";
//   a w:br counts as one character.

import JSZip from 'jszip';
import {
  Document,
  Heading,
  Image,
  ListItem,
  PageBreak,
  Paragraph,
  Run,
  Table,
} from '../../document/model.ts';
import { registry as defaultRegistry } from '../../editor/styles/registry.mjs';
import {
  COMMENTS_CONTENT_TYPE,
  COMMENTS_PART,
  COMMENTS_RELATIONSHIP,
  W_NS,
  buildCommentsXml,
  escapeXml,
  threadToOOXML,
} from './comment-converter.mjs';
import { styleId, stylesToOOXML } from './style-converter.mjs';

const R_NS =
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const EMU_PER_PIXEL = 9525;

/**
 * Export a document with its comment threads.
 * @param {Document} document - the QuillDeck document
 * @param {Array} [threads] - CommentThread objects (or plain objects with the
 *   same fields) to write into the package
 * @param {{styleRegistry?: object}} [options] - export options
 * @returns {Promise<Buffer>} the .docx bytes
 */
export async function exportDocxWithComments(
  document,
  threads = [],
  options = {},
) {
  const zip = new JSZip();
  const media = [];
  const rels = [];
  let relCounter = 1;

  const elements = document?.elements ?? [];
  const list = Array.isArray(threads) ? threads : [];
  const styleRegistry = options.styleRegistry ?? defaultRegistry;

  // 1. Work out the text paragraphs and the offset space.
  const paragraphs = [];
  let offset = 0;
  for (const element of elements) {
    const runs = runsOf(element);
    if (runs === null) continue; // tables, images, page breaks: not in the text
    const text = runs.map((run) => run.text ?? '').join('');
    if (text.length === 0) continue;
    paragraphs.push({
      element,
      runs,
      text,
      start: offset,
      end: offset + text.length,
    });
    offset += text.length + 1; // the "\n" that joins paragraphs
  }

  // 2. Place every thread's markers.
  const markers = new Map(); // paragraph index -> [{offset, kind, id}]
  list.forEach((thread, index) => {
    const start = Number(thread?.rangeStart ?? 0);
    const end = Number(thread?.rangeEnd ?? start);
    const startPlacement = placeMarker(paragraphs, start, 'start');
    const endPlacement = placeMarker(paragraphs, end, 'end');
    if (startPlacement) addMarker(markers, startPlacement, 'start', index);
    if (endPlacement) addMarker(markers, endPlacement, 'end', index);
  });

  // 3. Build the body.
  const bodyXml = [];
  let paragraphIndex = 0;
  for (const element of elements) {
    const runs = runsOf(element);
    if (runs === null) {
      if (element instanceof Table) {
        bodyXml.push(tableXml(element));
      } else if (element instanceof Image) {
        const relId = `rId${relCounter++}`;
        const name = imageFileName(element, media.length);
        if (element.blob) zip.file(`word/media/${name}`, element.blob);
        media.push(name);
        rels.push({ id: relId, target: `media/${name}` });
        bodyXml.push(imageParagraphXml(relId, element));
      } else if (element instanceof PageBreak) {
        bodyXml.push('<w:p><w:r><w:br w:type="page"/></w:r></w:p>');
      }
      continue;
    }

    const text = runs.map((run) => run.text ?? '').join('');
    if (text.length === 0) continue;

    const paragraphMarkers = markers.get(paragraphIndex) ?? [];
    bodyXml.push(paragraphXml(element, runs, paragraphMarkers));
    paragraphIndex += 1;
  }

  const documentXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    `<w:document xmlns:w="${W_NS}" xmlns:r="${R_NS}" ` +
    'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ' +
    'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing">' +
    `<w:body>${bodyXml.join('')}</w:body></w:document>`;

  zip.file('word/document.xml', documentXml);
  zip.file('[Content_Types].xml', contentTypesXml(media, list.length > 0));
  zip.file('_rels/.rels', rootRelsXml());
  zip.file(
    'word/_rels/document.xml.rels',
    documentRelsXml(rels, list.length > 0),
  );
  zip.file('word/numbering.xml', numberingXml());
  zip.file('word/styles.xml', stylesToOOXML(styleRegistry));

  if (list.length > 0) {
    zip.file(COMMENTS_PART, buildCommentsXml(list));
  }

  const content = await zip.generateAsync({ type: 'uint8array' });
  return Buffer.from(content);
}

/**
 * Export a document (optionally with comments) to .docx bytes.
 * @param {Document} document - the QuillDeck document
 * @param {{styleRegistry?: object, threads?: Array}} [options] - options
 * @returns {Promise<Buffer>} the .docx bytes
 */
export async function exportDocx(document, options = {}) {
  return exportDocxWithComments(document, options.threads ?? [], options);
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** The runs of a text element, or null when the element is not a text element. */
function runsOf(element) {
  if (element instanceof Paragraph) return element.runs ?? [];
  if (element instanceof Heading) return element.runs ?? [];
  if (element instanceof ListItem) return element.content?.runs ?? [];
  return null;
}

/** The paragraph style name of an element. */
function paragraphStyle(element) {
  if (element?.styleName) return element.styleName;
  if (typeof element?.style === 'string') return element.style;
  if (element instanceof Heading) return `Heading ${element.level}`;
  return 'Normal';
}

function addMarker(markers, placement, kind, id) {
  const list = markers.get(placement.paragraphIndex) ?? [];
  list.push({ offset: placement.offset, kind, id });
  markers.set(placement.paragraphIndex, list);
}

/**
 * Find the paragraph and local offset a global offset falls in.
 * @param {Array} paragraphs - the text paragraphs
 * @param {number} globalOffset - the offset in the document text
 * @param {string} kind - 'start' or 'end'
 * @returns {{paragraphIndex: number, offset: number}|null}
 */
function placeMarker(paragraphs, globalOffset, kind) {
  if (paragraphs.length === 0) return null;

  if (kind === 'start') {
    for (let i = 0; i < paragraphs.length; i += 1) {
      const paragraph = paragraphs[i];
      if (globalOffset >= paragraph.start && globalOffset <= paragraph.end) {
        return { paragraphIndex: i, offset: globalOffset - paragraph.start };
      }
    }
    const last = paragraphs[paragraphs.length - 1];
    return {
      paragraphIndex: paragraphs.length - 1,
      offset: last.text.length,
    };
  }

  // An end offset sits just after the last character it covers.
  const target = Math.max(0, globalOffset - 1);
  for (let i = 0; i < paragraphs.length; i += 1) {
    const paragraph = paragraphs[i];
    if (target >= paragraph.start && target < paragraph.end) {
      return { paragraphIndex: i, offset: globalOffset - paragraph.start };
    }
  }
  const last = paragraphs[paragraphs.length - 1];
  return {
    paragraphIndex: paragraphs.length - 1,
    offset: last.text.length,
  };
}

/**
 * Build one paragraph's XML, splitting runs where markers fall.
 */
function paragraphXml(element, runs, markers) {
  let pPr = '';
  if (element instanceof ListItem) {
    const numId = element.ordered ? 1 : 2;
    const ilvl = Math.max(0, (element.level ?? 1) - 1);
    pPr = `<w:numPr><w:ilvl w:val="${ilvl}"/><w:numId w:val="${numId}"/></w:numPr>`;
  }
  const style = paragraphStyle(element);
  const styleXml = `<w:pStyle w:val="${escapeXml(styleId(style))}"/>`;
  const pPrXml = `<w:pPr>${styleXml}${pPr}</w:pPr>`;

  const sorted = [...markers].sort((a, b) => {
    if (a.offset !== b.offset) return a.offset - b.offset;
    // ends close before starts at the same offset
    if (a.kind !== b.kind) return a.kind === 'end' ? -1 : 1;
    return a.id - b.id;
  });

  let xml = '';
  let offset = 0;
  let markerIndex = 0;

  const emitMarkersAt = (position) => {
    while (
      markerIndex < sorted.length &&
      sorted[markerIndex].offset === position
    ) {
      const marker = sorted[markerIndex];
      markerIndex += 1;
      if (marker.kind === 'start') {
        xml += `<w:commentRangeStart w:id="${marker.id}"/>`;
      } else {
        xml += `<w:commentRangeEnd w:id="${marker.id}"/>`;
        xml += referenceRunXml(marker.id);
      }
    }
  };

  for (const run of runs) {
    const text = String(run.text ?? '');
    if (text.length === 0) continue;
    const runStart = offset;
    const runEnd = offset + text.length;

    // Split the run where markers fall inside it.
    const cuts = [runStart];
    for (const marker of sorted) {
      if (marker.offset > runStart && marker.offset < runEnd) {
        cuts.push(marker.offset);
      }
    }
    cuts.push(runEnd);
    cuts.sort((a, b) => a - b);

    for (let i = 0; i < cuts.length - 1; i += 1) {
      const from = cuts[i];
      const to = cuts[i + 1];
      emitMarkersAt(from);
      xml += runToXml(run, text.slice(from - runStart, to - runStart));
      offset = to;
    }
    emitMarkersAt(runEnd);
  }

  // Markers that fall past the end of the last run (empty paragraph).
  emitMarkersAt(offset);

  return `<w:p>${pPrXml}${xml}</w:p>`;
}

function referenceRunXml(id) {
  return (
    `<w:r><w:rPr><w:rStyle w:val="CommentReference"/></w:rPr>` +
    `<w:commentReference w:id="${id}"/></w:r>`
  );
}

function runToXml(run, text) {
  const f = run?.formatting ?? {};
  const characterStyle = run?.styleName ?? run?.characterStyle ?? run?.style;
  let rPr = '';
  if (characterStyle) {
    rPr += `<w:rStyle w:val="${escapeXml(styleId(characterStyle))}"/>`;
  }
  if (f.bold) rPr += '<w:b/>';
  if (f.italic) rPr += '<w:i/>';
  if (f.underline) rPr += '<w:u w:val="single"/>';
  if (f.font)
    rPr += `<w:rFonts w:ascii="${escapeXml(f.font)}" w:hAnsi="${escapeXml(f.font)}"/>`;
  if (f.size) rPr += `<w:sz w:val="${Math.round(f.size * 2)}"/>`;
  if (f.color)
    rPr += `<w:color w:val="${escapeXml(f.color.replace(/^#/, ''))}"/>`;
  const rPrXml = rPr ? `<w:rPr>${rPr}</w:rPr>` : '';
  // A line break inside a run is a w:br element, not escaped text.
  const body = String(text ?? '')
    .split('\n')
    .map((part) => `<w:t xml:space="preserve">${escapeXml(part)}</w:t>`)
    .join('<w:br/>');
  return `<w:r>${rPrXml}${body}</w:r>`;
}

/** One paragraph as OOXML, without comment markers. */
export function paragraphToOOXML(paragraph) {
  const name = paragraphStyle(paragraph);
  const pPr = `<w:pPr><w:pStyle w:val="${escapeXml(styleId(name))}"/></w:pPr>`;
  return `<w:p>${pPr}${(paragraph.runs ?? []).map((r) => runToXml(r, r.text)).join('')}</w:p>`;
}

function tableXml(table) {
  const rows = (table.rows ?? [])
    .map((row) => {
      const cells = (row.cells ?? [])
        .map((cell) => {
          const tcPr = `<w:tcPr><w:gridSpan w:val="${cell.colspan ?? 1}"/></w:tcPr>`;
          const content = (cell.content ?? [])
            .map(
              (p) =>
                `<w:p>${(p.runs ?? []).map((r) => runToXml(r, r.text)).join('')}</w:p>`,
            )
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
    '"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>' +
    '</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>'
  );
}

function imageFileName(image, index) {
  const src = String(image.src ?? '');
  const base = src.split('/').pop() || `image${index + 1}.png`;
  return base.replace(/[^A-Za-z0-9._-]/g, '_');
}

function contentTypesXml(media, withComments) {
  let xml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>';
  for (const name of media) {
    xml += `<Default Extension="${name.split('.').pop()}" ContentType="image/png"/>`;
  }
  xml +=
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
    '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
    '<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>';
  if (withComments) {
    xml += `<Override PartName="/${COMMENTS_PART}" ContentType="${COMMENTS_CONTENT_TYPE}"/>`;
  }
  xml += '</Types>';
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

function documentRelsXml(rels, withComments) {
  let xml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
    '<Relationship Id="rIdNumbering" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>';
  if (withComments) {
    xml +=
      '<Relationship Id="rIdComments" ' +
      `Type="${COMMENTS_RELATIONSHIP}" Target="comments.xml"/>`;
  }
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

export { threadToOOXML };
export default exportDocx;
