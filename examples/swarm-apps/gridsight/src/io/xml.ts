import { DOMParser, XMLSerializer } from '@xmldom/xmldom';

/** Parse an XML document, rejecting malformed input instead of recovering silently. */
export function parseXML(text: string): Document {
  let parseError = '';
  const document = new DOMParser({
    onError: (level, message) => {
      if (level === 'error' || level === 'fatalError') parseError = String(message);
    },
  }).parseFromString(text, 'application/xml');
  const parserError = document.getElementsByTagName('parsererror')[0];
  if (parseError || parserError || !document.documentElement) {
    throw new Error(`Invalid XML: ${parseError || parserError?.textContent || 'missing document element'}`);
  }
  return document;
}

export function serializeXML(document: Document): string {
  return new XMLSerializer().serializeToString(document);
}
