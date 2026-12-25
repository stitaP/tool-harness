// US0277: Reference page generator dispatcher.
// `renderReference(apiModel)` picks the generator that matches `apiModel.style`.
// NO REUSE: gridsight/src/db/drivers/index.mjs is a database driver registry and
// has nothing to do with generating API reference pages.
//
// The style list mirrors `API_STYLES` in src/portal/api-model.mjs; it is kept
// local (instead of imported) so this module stays browser-safe: the front-end
// page loads it directly over HTTP. tests/portal/reference.test.mjs asserts
// that the two lists stay identical.

import { renderReference as renderRestReference } from './rest.mjs';
import { renderReference as renderSoapReference } from './soap.mjs';
import { renderReference as renderGraphqlReference } from './graphql.mjs';
import { renderReference as renderMcpReference } from './mcp.mjs';

const SUPPORTED_STYLES = ['rest', 'soap', 'graphql', 'mcp'];

const GENERATORS = {
  rest: renderRestReference,
  soap: renderSoapReference,
  graphql: renderGraphqlReference,
  mcp: renderMcpReference,
};

/**
 * Render the reference page for a normalized API model.
 * @param {Object} apiModel - Normalized API model
 * @returns {string} HTML string
 * @throws {Error} If the model has no style or an unsupported style
 */
export function renderReference(apiModel) {
  const style = apiModel?.style;
  if (!style || !SUPPORTED_STYLES.includes(style)) {
    throw new Error(`Unsupported API style: ${style}. Expected one of ${SUPPORTED_STYLES.join(', ')}.`);
  }
  return GENERATORS[style](apiModel);
}

/**
 * The API styles this dispatcher can render.
 * @returns {string[]}
 */
export function supportedStyles() {
  return [...SUPPORTED_STYLES];
}

export { SUPPORTED_STYLES };
export default renderReference;
