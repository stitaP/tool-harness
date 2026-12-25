// WordprocessingML paragraph-style conversion for QuillDeck's style registry.
import { Style } from '../../editor/styles/Style.mjs';
import { StyleRegistry } from '../../editor/styles/registry.mjs';

export const WORDPROCESSINGML_NS =
  'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

const BUILTIN_IDS = {
  Normal: 'Normal',
  'Heading 1': 'Heading1',
  'Heading 2': 'Heading2',
  'Heading 3': 'Heading3',
  Title: 'Title',
  Quote: 'Quote',
  Code: 'Code',
};

export function escapeXml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

export function decodeXml(value) {
  return String(value)
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replaceAll('&amp;', '&');
}

/** Stable Word style id; built-ins use Word's customary ids. */
export function styleId(style) {
  const name = typeof style === 'string' ? style : style?.name;
  if (!name) throw new TypeError('A style name is required');
  return BUILTIN_IDS[name] ?? name.trim().replace(/[^A-Za-z0-9_-]+/g, '');
}

function attr(xml, name) {
  const match = new RegExp(`(?:w:)?${name}="([^"]*)"`).exec(xml ?? '');
  return match ? decodeXml(match[1]) : null;
}

function tag(xml, name) {
  const match = new RegExp(`<w:${name}(?:\\s[^>]*)?/?>`).exec(xml ?? '');
  if (!match) return null;
  if (match[0].endsWith('/>')) return match[0];
  const end = xml.indexOf(`</w:${name}>`, match.index + match[0].length);
  return end < 0
    ? null
    : xml.slice(match.index, end + `</w:${name}>`.length);
}

function boolTag(xml, name) {
  const element = tag(xml, name);
  if (!element) return undefined;
  return !['0', 'false', 'off'].includes(attr(element, 'val'));
}

function runPropertiesXml(properties = {}) {
  let xml = '';
  if (properties.bold !== undefined)
    xml += `<w:b${properties.bold ? '' : ' w:val="0"'}/>`;
  if (properties.italic !== undefined)
    xml += `<w:i${properties.italic ? '' : ' w:val="0"'}/>`;
  if (properties.underline !== undefined)
    xml += `<w:u w:val="${properties.underline ? 'single' : 'none'}"/>`;
  if (properties.background)
    xml += `<w:shd w:val="clear" w:color="auto" w:fill="${escapeXml(properties.background.replace(/^#/, ''))}"/>`;
  return xml;
}

/** Convert a Style to one complete w:style element. */
export function toOOXML(style) {
  const instance = style instanceof Style ? style : new Style(style);
  const id = styleId(instance);
  const own = instance.ownProperties();
  const properties = { ...instance.toJSON(), ...own };
  let xml = `<w:style w:type="paragraph" w:styleId="${escapeXml(id)}">`;
  xml += `<w:name w:val="${escapeXml(instance.name)}"/>`;
  if (instance.basedOn)
    xml += `<w:basedOn w:val="${escapeXml(styleId(instance.basedOn))}"/>`;
  if (instance.nextStyle)
    xml += `<w:next w:val="${escapeXml(styleId(instance.nextStyle))}"/>`;
  xml += '<w:pPr>';
  if (own.alignment !== undefined)
    xml += `<w:jc w:val="${properties.alignment === 'justify' ? 'both' : properties.alignment}"/>`;
  if (own.lineSpacing !== undefined)
    xml += `<w:spacing w:line="${Math.round(properties.lineSpacing * 240)}" w:lineRule="auto"/>`;
  const heading = /^Heading ([1-3])$/.exec(instance.name);
  if (heading) xml += `<w:outlineLvl w:val="${Number(heading[1]) - 1}"/>`;
  xml += '</w:pPr><w:rPr>';
  if (own.fontFamily !== undefined)
    xml += `<w:rFonts w:ascii="${escapeXml(properties.fontFamily)}" w:hAnsi="${escapeXml(properties.fontFamily)}"/>`;
  if (own.fontSize !== undefined)
    xml += `<w:sz w:val="${Math.round(properties.fontSize * 2)}"/><w:szCs w:val="${Math.round(properties.fontSize * 2)}"/>`;
  if (own.color !== undefined)
    xml += `<w:color w:val="${escapeXml(properties.color.replace(/^#/, ''))}"/>`;
  xml += runPropertiesXml(properties.runProperties);
  return `${xml}</w:rPr></w:style>`;
}

/** Convert one w:style element to a Style, retaining only explicit formatting. */
export function fromOOXML(styleXml) {
  if (typeof styleXml !== 'string' || !/<w:style\b/.test(styleXml))
    throw new TypeError('fromOOXML expects a w:style XML element');
  const id = attr(styleXml, 'styleId');
  const name = attr(tag(styleXml, 'name'), 'val') ?? id;
  if (!name) throw new TypeError('w:style requires w:styleId or w:name');
  const pPr = tag(styleXml, 'pPr') ?? '';
  const rPr = tag(styleXml, 'rPr') ?? '';
  const props = { name, type: 'paragraph', basedOn: null, nextStyle: null };
  const basedOn = attr(tag(styleXml, 'basedOn'), 'val');
  const next = attr(tag(styleXml, 'next'), 'val');
  if (basedOn) props.basedOn = basedOn;
  if (next) props.nextStyle = next;
  const fonts = tag(rPr, 'rFonts');
  if (fonts) props.fontFamily = attr(fonts, 'ascii') ?? attr(fonts, 'hAnsi');
  const size = Number(attr(tag(rPr, 'sz'), 'val'));
  if (size > 0) props.fontSize = size / 2;
  const color = attr(tag(rPr, 'color'), 'val');
  if (color && color !== 'auto') props.color = `#${color.replace(/^#/, '')}`;
  const alignment = attr(tag(pPr, 'jc'), 'val');
  if (alignment)
    props.alignment = alignment === 'both' ? 'justify' : alignment;
  const spacing = tag(pPr, 'spacing');
  const line = Number(attr(spacing, 'line'));
  if (line > 0) props.lineSpacing = line / 240;
  const runProperties = {};
  for (const [key, element] of [
    ['bold', 'b'],
    ['italic', 'i'],
  ]) {
    const value = boolTag(rPr, element);
    if (value !== undefined) runProperties[key] = value;
  }
  const underline = tag(rPr, 'u');
  if (underline) runProperties.underline = attr(underline, 'val') !== 'none';
  const background = attr(tag(rPr, 'shd'), 'fill');
  if (background && background !== 'auto') runProperties.background = `#${background.replace(/^#/, '')}`;
  if (Object.keys(runProperties).length) props.runProperties = runProperties;
  const style = new Style(props);
  style.styleId = id ?? styleId(name);
  return style;
}

export function stylesToOOXML(styles, { latentStyles = true } = {}) {
  const list = typeof styles?.list === 'function' ? styles.list() : styles;
  const body = [...list].map(toOOXML).join('');
  const latent = latentStyles
    ? '<w:latentStyles w:defLockedState="0" w:defUIPriority="99" w:defSemiHidden="0" w:defUnhideWhenUsed="0"/>'
    : '';
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="${WORDPROCESSINGML_NS}">${latent}${body}</w:styles>`;
}

/** Parse styles.xml into an independent StyleRegistry and an id-to-name map. */
export function stylesFromOOXML(xml) {
  const styleRegistry = new StyleRegistry();
  const ids = new Map();
  for (const match of String(xml ?? '').matchAll(/<w:style\b[\s\S]*?<\/w:style>/g)) {
    if (attr(match[0], 'type') !== 'paragraph') continue;
    const style = fromOOXML(match[0]);
    styleRegistry.register(style);
    ids.set(style.styleId, style.name);
  }
  // Word references parent styles by id; the registry resolves them by name.
  for (const style of styleRegistry.list()) {
    if (style.basedOn && ids.has(style.basedOn)) style.basedOn = ids.get(style.basedOn);
    if (style.nextStyle && ids.has(style.nextStyle)) style.nextStyle = ids.get(style.nextStyle);
  }
  return { registry: styleRegistry, ids };
}
