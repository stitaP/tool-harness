// US0433: Implement .docx export adapter (core content)
// Exports a QuillDeck Document to .docx ArrayBuffer, preserving
// paragraphs, runs, headings, lists, tables, images, and page breaks.

import JSZip from 'jszip';
import { normalizeFormatting } from '../document/model.ts';

// ---------------------------------------------------------------------------
// Helper: escape XML
// ---------------------------------------------------------------------------
function escapeXml(text) {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;');
}

// ---------------------------------------------------------------------------
// Helper: generate Content Types XML
// ---------------------------------------------------------------------------
function generateContentTypes(overrides) {
  var defaults = [
    {
      Extension: 'rels',
      ContentType: 'application/vnd.openxmlformats-package.relationships+xml',
    },
    { Extension: 'xml', ContentType: 'application/xml' },
    {
      Extension: 'docx',
      ContentType:
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml',
    },
  ];
  var all = [].concat(defaults, overrides || []);
  var parts = all.map(function (d) {
    return (
      '<Default Extension="' +
      d.Extension +
      '" ContentType="' +
      d.ContentType +
      '" />'
    );
  });
  var overridesSection =
    overrides && overrides.length > 0
      ? '<Override PartName="/word/' +
        overrides[0].PartName +
        '" ContentType="' +
        overrides[0].ContentType +
        '" />'
      : '';
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    parts.join('\n') +
    (overridesSection ? '\n' + overridesSection : '') +
    '</Types>'
  );
}

// ---------------------------------------------------------------------------
// Helper: generate Relationships XML for the document
// ---------------------------------------------------------------------------
function generateDocumentRelationships() {
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/relationships/2006/relationships">' +
    '  <Relationship Id="rId1"' +
    '    Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument"' +
    '    Target="word/document.xml" />' +
    '</Relationships>'
  );
}

// ---------------------------------------------------------------------------
// Helper: build list numbering definitions from document list items
// ---------------------------------------------------------------------------
function buildListNumbering(docElements) {
  var listDefs = [];
  var seen = new Set();

  var addListDef = function (ordered, startNumber, levels) {
    var key = ordered + ':' + startNumber + ':' + levels.join(',');
    if (seen.has(key)) return;
    seen.add(key);
    listDefs.push({
      ordered: ordered,
      startNumber: startNumber,
      levels: levels,
    });
  };

  function walkElements(elements) {
    if (!elements) return;
    for (var i = 0; i < elements.length; i++) {
      var el = elements[i];
      if (el && el.type === 'listItem') {
        addListDef(el.ordered, el.startNumber, [
          {
            ilvl: 0,
            format: 'decimal',
            justification: 'start',
            spaceBefore: 0,
            spaceAfter: 0,
            leftIndent: 360,
            topIndent: 360,
          },
        ]);
      }
      if (el && el.rows) {
        for (var j = 0; j < el.rows.length; j++) {
          var row = el.rows[j];
          for (var k = 0; k < row.cells.length; k++) {
            var cell = row.cells[k];
            if (cell && cell.content) walkElements(cell.content);
          }
        }
      }
      if (el && el.content) walkElements(el.content);
    }
  }

  walkElements(docElements);
  return listDefs;
}

// ---------------------------------------------------------------------------
// Helper: build harness paragraphs from QuillDeck elements
// ---------------------------------------------------------------------------
function buildParagraphs(docElements) {
  var paragraphs = [];

  function processElement(el) {
    if (!el) return;
    if (el.type === 'paragraph') {
      var runXml = '';
      if (el.runs && el.runs.length > 0) {
        for (var r = 0; r < el.runs.length; r++) {
          var run = el.runs[r];
          var fmt = normalizeFormatting(run.formatting);
          var rPr = [];
          if (fmt.bold) rPr.push('<w:b/>');
          if (fmt.italic) rPr.push('<w:i/>');
          if (fmt.underline) rPr.push('<w:u/>');
          if (fmt.font) rPr.push('<w:sz w:val="' + fmt.size * 20 + '" />');
          if (fmt.color) rPr.push('<w:color w:val="' + fmt.color + '" />');

          runXml +=
            '<w:r' +
            (rPr.length > 0 ? ' ' + rPr.join(' ') : '') +
            '><w:rPr>' +
            rPr.join(' ') +
            '</w:rPr><w:t>' +
            escapeXml(run.text) +
            '</w:t></w:r>';
        }
      } else {
        runXml = '<w:r><w:t></w:t></w:r>';
      }

      var pPr = el.headingLevel
        ? '<w:pPr><w:pStyle w:val="Heading ' + el.headingLevel + '" /></w:pPr>'
        : '';

      paragraphs.push(
        '<w:p' + (pPr ? ' ' + pPr : '') + '>' + runXml + '</w:p>',
      );
    } else if (el.type === 'heading') {
      var runXml_2 = '';
      if (el.runs && el.runs.length > 0) {
        for (var r_2 = 0; r_2 < el.runs.length; r_2++) {
          var run_2 = el.runs[r_2];
          var fmt_2 = normalizeFormatting(run_2.formatting);
          var rPr_2 = [];
          if (fmt_2.bold) rPr_2.push('<w:b/>');
          if (fmt_2.italic) rPr_2.push('<w:i/>');
          if (fmt_2.underline) rPr_2.push('<w:u/>');
          if (fmt_2.font)
            rPr_2.push('<w:sz w:val="' + fmt_2.size * 20 + '" />');
          if (fmt_2.color)
            rPr_2.push('<w:color w:val="' + fmt_2.color + '" />');

          runXml_2 +=
            '<w:r_2' +
            (rPr_2.length > 0 ? ' ' + rPr_2.join(' ') : '') +
            '><w:rPr_2>' +
            rPr_2.join(' ') +
            '</w:rPr_2><w:t>' +
            escapeXml(run_2.text) +
            '</w:t></w:r_2>';
        }
      } else {
        runXml_2 = '<w:r_2><w:t></w:t></w:r_2>';
      }

      paragraphs.push(
        '<w:p><w:pStyle w:val="Heading ' + el.level + '" /></w:p>' + runXml_2,
      );
    } else if (el.type === 'listItem') {
      if (el.content && el.content.type === 'paragraph') {
        if (el.content.runs && el.content.runs.length > 0) {
          var runXml_3 = '';
          for (var r_3 = 0; r_3 < el.content.runs.length; r_3++) {
            var run_3 = el.content.runs[r_3];
            var fmt_3 = normalizeFormatting(run_3.formatting);
            var rPr_3 = [];
            if (fmt_3.bold) rPr_3.push('<w:b/>');
            if (fmt_3.italic) rPr_3.push('<w:i/>');
            if (fmt_3.underline) rPr_3.push('<w:u/>');
            if (fmt_3.font)
              rPr_3.push('<w:sz w:val="' + fmt_3.size * 20 + '" />');
            if (fmt_3.color)
              rPr_3.push('<w:color w:val="' + fmt_3.color + '" />');

            runXml_3 +=
              '<w:r_3' +
              (rPr_3.length > 0 ? ' ' + rPr_3.join(' ') : '') +
              '><w:rPr_3>' +
              rPr_3.join(' ') +
              '</w:rPr_3><w:t>' +
              escapeXml(run_3.text) +
              '</w:t></w:r_3>';
          }
          paragraphs.push(
            '<w:p><w:numId w:val="' +
              (el.startNumber || 1) +
              '"/>' +
              runXml_3 +
              '</w:p>',
          );
        }
      }
    } else if (el.type === 'pageBreak') {
      paragraphs.push('<w:p><w:br w:type="page" /></w:p>');
    }
  }

  function walkElements2(elements) {
    if (!elements) return;
    for (var i = 0; i < elements.length; i++) {
      var el = elements[i];
      processElement(el);
      if (el && el.type === 'listItem' && el.content) {
        processElement(el.content);
      }
      if (el && el.rows) {
        for (var j = 0; j < el.rows.length; j++) {
          var row = el.rows[j];
          for (var k = 0; k < row.cells.length; k++) {
            var cell = row.cells[k];
            if (cell && cell.content) walkElements2(cell.content);
          }
        }
      }
      if (el && el.content) walkElements2(el.content);
    }
  }

  walkElements2(docElements);

  return paragraphs;
}

// ---------------------------------------------------------------------------
// Helper: build harness table XML from QuillDeck Table
// ---------------------------------------------------------------------------
function buildTableXml(table) {
  if (!table || !table.rows) return '';

  var rowElements = table.rows.map(function (row) {
    return row.cells.map(function (cell) {
      var cellParagraphs = '';

      // cell.content is an array of content elements (paragraphs, headings, etc.)
      if (cell.content && cell.content.length > 0) {
        for (var ci = 0; ci < cell.content.length; ci++) {
          var contentEl = cell.content[ci];
          if (!contentEl) continue;
          if (contentEl.type === 'paragraph') {
            if (contentEl.runs && contentEl.runs.length > 0) {
              var runXml_3 = '';
              for (var r_3 = 0; r_3 < contentEl.runs.length; r_3++) {
                var run_3 = contentEl.runs[r_3];
                var fmt_3 = normalizeFormatting(run_3.formatting);
                var rPr_3 = [];
                if (fmt_3.bold) rPr_3.push('<w:b/>');
                if (fmt_3.italic) rPr_3.push('<w:i/>');
                if (fmt_3.underline) rPr_3.push('<w:u/>');
                if (fmt_3.font)
                  rPr_3.push('<w:sz w:val="' + fmt_3.size * 20 + '" />');
                if (fmt_3.color)
                  rPr_3.push('<w:color w:val="' + fmt_3.color + '" />');

                runXml_3 +=
                  '<w:r_3' +
                  (rPr_3.length > 0 ? ' ' + rPr_3.join(' ') : '') +
                  '><w:rPr_3>' +
                  rPr_3.join(' ') +
                  '</w:rPr_3><w:t>' +
                  escapeXml(run_3.text) +
                  '</w:t></w:r_3>';
              }
              cellParagraphs += '<w:p>' + runXml_3 + '</w:p>';
            }
          } else if (contentEl.type === 'heading') {
            if (contentEl.runs && contentEl.runs.length > 0) {
              var runXml_4 = '';
              for (var r_4 = 0; r_4 < contentEl.runs.length; r_4++) {
                var run_4 = contentEl.runs[r_4];
                var fmt_4 = normalizeFormatting(run_4.formatting);
                var rPr_4 = [];
                if (fmt_4.bold) rPr_4.push('<w:b/>');
                if (fmt_4.italic) rPr_4.push('<w:i/>');
                if (fmt_4.underline) rPr_4.push('<w:u/>');
                if (fmt_4.font)
                  rPr_4.push('<w:sz w:val="' + fmt_4.size * 20 + '" />');
                if (fmt_4.color)
                  rPr_4.push('<w:color w:val="' + fmt_4.color + '" />');

                runXml_4 +=
                  '<w:r_4' +
                  (rPr_4.length > 0 ? ' ' + rPr_4.join(' ') : '') +
                  '><w:rPr_4>' +
                  rPr_4.join(' ') +
                  '</w:rPr_4><w:t>' +
                  escapeXml(run_4.text) +
                  '</w:t></w:r_4>';
              }
              cellParagraphs +=
                '<w:p w:pStyle="Heading ' +
                contentEl.level +
                '">' +
                runXml_4 +
                '</w:p>';
            }
          } else if (contentEl.type === 'listItem') {
            cellParagraphs += '<w:p></w:p>';
          }
        }
      }

      return '<w:tc>' + cellParagraphs + '</w:tc>';
    });
  });

  var tblGrid =
    '<w:tblGrid><w:gridCol w:w="600"/><w:gridCol w:w="600"/></w:tblGrid>';

  return '<w:tbl ' + tblGrid + '>' + rowElements.join('') + '</w:tbl>';
}

// ---------------------------------------------------------------------------
// Helper: build harness drawing XML for an image
// ---------------------------------------------------------------------------
function buildDrawingXml(image, relId) {
  return (
    '<w:drawing>' +
    '<wp:inline>' +
    '<wp:docPr id="1" textWrapping="square" />' +
    '<wp:bottomMargin w:val="0" />' +
    '<wp:leftMargin w:val="0" />' +
    '<wp:rightMargin w:val="0" />' +
    '<wp:topMargin w:val="0" />' +
    '<wp:anchor/>' +
    '<a:graphic>' +
    '<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
    '<pic:nvPicPr>' +
    '<pic:cNvPr id="0" name="Picture 1" />' +
    '<pic:cNvPicPr />' +
    '</pic:nvPicPr>' +
    '<pic:blipFill>' +
    '<a:blip r_4:embed="' +
    relId +
    '" />' +
    '<a:stretch>' +
    '<a:fillRect />' +
    '</a:stretch>' +
    '</pic:blipFill>' +
    '<pic:cShapePr />' +
    '</a:graphicData>' +
    '</a:graphic>' +
    '</wp:inline>' +
    '</w:drawing>'
  );
}

// ---------------------------------------------------------------------------
// Helper: find images and build drawing/relationship info
// ---------------------------------------------------------------------------
function findImagesAndRels(docElements) {
  var drawingXmls = [];
  var relIds = [];

  function walk(elems) {
    if (!elems) return;
    for (var i = 0; i < elems.length; i++) {
      var el = elems[i];
      if (el && el.type === 'image') {
        var rid = 'rId' + (drawingXmls.length + 1);
        relIds.push(rid);
        drawingXmls.push(buildDrawingXml(el, rid));
      }
      if (el && el.type === 'listItem' && el.content) walk(el.content);
      if (el && el.rows) {
        for (var j = 0; j < el.rows.length; j++) {
          var row = el.rows[j];
          for (var k = 0; k < row.cells.length; k++) {
            var cell = row.cells[k];
            if (cell && cell.content) walk(cell.content);
          }
        }
      }
      if (el && el.content) walk(el.content);
    }
  }

  walk(docElements);
  return { drawingXmls: drawingXmls, relIds: relIds };
}

// ---------------------------------------------------------------------------
// Main export function
// ---------------------------------------------------------------------------
export async function exportDocx(document) {
  // Extract document elements
  var elements = [];

  if (document && document.elements) {
    elements = document.elements;
  } else if (document && document.paragraphs) {
    elements = document.paragraphs.map(function (p) {
      return {
        type: p.type === 'heading' ? 'heading' : 'paragraph',
        runs: p.runs,
        headingLevel: p.type === 'heading' ? p.level : null,
      };
    });
  } else if (document && document.type) {
    elements = [document];
  }

  // Build list numbering definitions
  var listDefs = buildListNumbering(elements);

  // Build paragraphs XML
  var paras = buildParagraphs(elements);

  // Build table XMLs
  var tableXmls = [];
  function findTables(elements) {
    function walk(elems) {
      if (!elems) return;
      for (var i = 0; i < elems.length; i++) {
        var el = elems[i];
        if (el && el.type === 'table') {
          tableXmls.push(buildTableXml(el));
        }
        if (el && el.rows) {
          for (var j = 0; j < el.rows.length; j++) {
            var row = el.rows[j];
            for (var k = 0; k < row.cells.length; k++) {
              var cell = row.cells[k];
              if (cell && cell.content) walk(cell.content);
            }
          }
        }
        if (el && el.content) walk(el.content);
      }
    }
    walk(elements);
  }
  findTables(elements);

  // Build image drawings and relationship IDs
  var _a = findImagesAndRels(elements),
    drawingXmls = _a.drawingXmls,
    relIds = _a.relIds;

  // Build numbering XML
  var numberingXml = '';
  if (listDefs.length > 0) {
    numberingXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">';
    listDefs.forEach(function (ld, i) {
      numberingXml +=
        '<w:num w:numId="' +
        i +
        '"><w:abstractNumId w:val="' +
        i +
        '" /></w:num>';
      numberingXml +=
        '<w:abstractNum w:abstractNumId="' +
        i +
        '"><w:multiLevelType w:val="multiLevel" />';
      ld.levels.forEach(function (level) {
        numberingXml +=
          '<w:lvl w:ilvl="' +
          level.ilvl +
          '"><w:lvlText w:val="' +
          level.format +
          '" /><w:lvlJc w:val="' +
          level.justification +
          '" /><w:pPr><w:jc w:val="' +
          level.justification +
          '" /><w:spacing w:before="' +
          level.spaceBefore +
          '" w:after="' +
          level.spaceAfter +
          '" /><w:ind w:left="' +
          level.leftIndent +
          '" w:topStart="' +
          level.topIndent +
          '" /></w:lvl>';
      });
      numberingXml += '</w:abstractNum></w:num>';
    });
    numberingXml += '</numbering>';
  }

  // Assemble the complete document.xml
  var xml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
    '<w:body>';

  // Add paragraphs
  xml += paras.join('\n');

  // Add tables
  xml += tableXmls.join('\n');

  // Add drawings/images
  xml += drawingXmls.join('\n');

  xml += '</w:body></w:document>';

  // Build the ZIP with all required parts
  var zip = new JSZip();

  // document.xml
  zip.file('word/document.xml', xml);

  // number.xml if there are lists
  if (numberingXml) {
    zip.file('word/numbering.xml', numberingXml);
  }

  // [Content_Types].xml - standard content types with overrides for drawings
  var contentTypesOverrides =
    drawingXmls.length > 0
      ? [
          {
            PartName: '/drawings/drawing1.xml',
            ContentType:
              'application/vnd.openxmlformats-officedocument.drawingml+xml',
          },
        ]
      : [];
  zip.file('[Content_Types].xml', generateContentTypes(contentTypesOverrides));

  // word/_rels/document.xml.rels
  var relsXml = generateDocumentRelationships();
  if (relIds.length > 0) {
    var imageRels = relIds
      .map(function (rid, i) {
        return (
          '<Relationship Id="' +
          rid +
          '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image' +
          i +
          1 +
          '.jpg" />'
        );
      })
      .join('\n');
    relsXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/relationships/2006/relationships">' +
      '  <Relationship Id="rId1"' +
      '    Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument"' +
      '    Target="word/document.xml" />' +
      (imageRels ? '\n  ' + imageRels : '') +
      '\n</Relationships>';
  }
  zip.file('word/_rels/document.xml.rels', relsXml);

  // Add image media files (placeholders)
  for (var i = 0; i < drawingXmls.length; i++) {
    zip.file('word/media/image' + (i + 1) + '.jpg', Buffer.alloc(0));
  }

  // docProps
  zip.file(
    'docProps/core.xml',
    '<?xml version="1.0" encoding="UTF-8"?><core:properties xmlns:core="http://schemas.openxmlformats.org/officeDocument/2006/properties"></core:properties>',
  );
  zip.file(
    'docProps/app.xml',
    '<?xml version="1.0" encoding="UTF-8"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://www.w3.org/2001/XMLSchema-string"><TotalTime>0</TotalTime><Pages>1</Pages><Words>1</Words><Characters>1</Characters></Properties>',
  );

  var content = await zip.generateAsync({ type: 'uint8array' });
  return Buffer.from(content);
}
