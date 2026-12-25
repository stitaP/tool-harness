// US0278: Variable substitution for the Try-It console.
// Replaces {{var}} placeholders in strings, and applies that substitution to
// every part of a try-it request (path, query, headers, body).

/**
 * Substitute {{var}} placeholders in a string.
 * Unknown placeholders are left untouched so the caller can see what is missing.
 * @param {string} template
 * @param {Record<string, any>} [vars]
 * @returns {string}
 */
export function substituteVariables(template, vars) {
  if (typeof template !== 'string') return template;
  const map = vars && typeof vars === 'object' ? vars : {};
  return template.replace(/\{\{\s*([A-Za-z0-9_.-]+)\s*\}\}/g, (match, name) => {
    if (!Object.prototype.hasOwnProperty.call(map, name)) return match;
    const value = map[name];
    if (value === null || value === undefined) return '';
    if (typeof value === 'object') return JSON.stringify(value);
    return String(value);
  });
}

/**
 * Substitute variables inside an arbitrary value (strings, arrays, objects).
 * @param {any} value
 * @param {Record<string, any>} [vars]
 * @returns {any}
 */
export function substituteValue(value, vars) {
  if (typeof value === 'string') return substituteVariables(value, vars);
  if (Array.isArray(value)) return value.map((item) => substituteValue(item, vars));
  if (value && typeof value === 'object') {
    const out = {};
    for (const [key, item] of Object.entries(value)) {
      out[key] = substituteValue(item, vars);
    }
    return out;
  }
  return value;
}

/**
 * Apply variable substitution to a try-it request.
 * @param {{path?:string, query?:object, headers?:object, body?:any}} [request]
 * @param {Record<string, any>} [vars]
 * @returns {object} a new request object with substitutions applied
 */
export function substituteRequest(request = {}, vars = {}) {
  const out = { ...request };
  if (typeof out.path === 'string') out.path = substituteVariables(out.path, vars);
  if (out.query && typeof out.query === 'object') {
    out.query = substituteValue(out.query, vars);
  }
  if (out.headers && typeof out.headers === 'object') {
    out.headers = substituteValue(out.headers, vars);
  }
  if ('body' in out) out.body = substituteValue(out.body, vars);
  return out;
}

export default { substituteVariables, substituteValue, substituteRequest };
