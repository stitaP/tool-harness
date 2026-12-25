// GridSight Input Component - JavaScript module
// Original design - no copy from Material, Fluent, or Bootstrap

/**
 * Input type constants
 */
export const INPUT_TYPE = {
  TEXT: 'text',
  PASSWORD: 'password',
  EMAIL: 'email',
  NUMBER: 'number',
  URL: 'url',
  SEARCH: 'search',
  TEL: 'tel',
};

/**
 * Input size constants
 */
export const INPUT_SIZE = {
  SMALL: 'small',
  MEDIUM: 'medium',
  LARGE: 'large',
};

/**
 * Create an input element
 * @param {Object} options - Input options
 * @param {string} [options.type='text'] - Input type
 * @param {string} [options.placeholder=''] - Placeholder text
 * @param {string} [options.value=''] - Initial value
 * @param {boolean} [options.disabled=false] - Whether input is disabled
 * @param {boolean} [options.readonly=false] - Whether input is readonly
 * @param {Function} [options.onChange] - Change handler
 * @param {Function} [options.onInput] - Input event handler
 * @param {string} [options.size='medium'] - Input size
 * @param {Document} [options.document] - Document to use (for JSDOM testing)
 * @returns {HTMLInputElement}
 */
export function createInput(options = {}) {
  const {
    type = INPUT_TYPE.TEXT,
    placeholder = '',
    value = '',
    disabled = false,
    readonly = false,
    onChange,
    onInput,
    size = INPUT_SIZE.MEDIUM,
    document: doc = globalThis.document,
  } = options;

  const input = doc.createElement('input');
  input.type = type;
  input.className = `gs-input gs-input--${size}`;
  input.placeholder = placeholder;
  input.value = value;
  input.disabled = disabled;
  input.readOnly = readonly;

  if (onChange) {
    input.addEventListener('change', onChange);
  }

  if (onInput) {
    input.addEventListener('input', onInput);
  }

  return input;
}

/**
 * Create a textarea element
 * @param {Object} options - Textarea options
 * @param {string} [options.placeholder=''] - Placeholder text
 * @param {string} [options.value=''] - Initial value
 * @param {number} [options.rows=4] - Number of rows
 * @param {boolean} [options.disabled=false] - Whether textarea is disabled
 * @param {boolean} [options.readonly=false] - Whether textarea is readonly
 * @param {Function} [options.onChange] - Change handler
 * @param {Function} [options.onInput] - Input event handler
 * @param {string} [options.size='medium'] - Textarea size
 * @param {Document} [options.document] - Document to use (for JSDOM testing)
 * @returns {HTMLTextAreaElement}
 */
export function createTextarea(options = {}) {
  const {
    placeholder = '',
    value = '',
    rows = 4,
    disabled = false,
    readonly = false,
    onChange,
    onInput,
    size = INPUT_SIZE.MEDIUM,
    document: doc = globalThis.document,
  } = options;

  const textarea = doc.createElement('textarea');
  textarea.className = `gs-input gs-input--${size}`;
  textarea.placeholder = placeholder;
  textarea.value = value;
  textarea.rows = rows;
  textarea.disabled = disabled;
  textarea.readOnly = readonly;

  if (onChange) {
    textarea.addEventListener('change', onChange);
  }

  if (onInput) {
    textarea.addEventListener('input', onInput);
  }

  return textarea;
}

/**
 * Create an input wrapper with label
 * @param {Object} options - Input wrapper options
 * @param {string} options.label - Input label
 * @param {string} [options.type='text'] - Input type
 * @param {string} [options.placeholder=''] - Placeholder text
 * @param {string} [options.value=''] - Initial value
 * @param {boolean} [options.disabled=false] - Whether input is disabled
 * @param {boolean} [options.readonly=false] - Whether input is readonly
 * @param {Function} [options.onChange] - Change handler
 * @param {Function} [options.onInput] - Input event handler
 * @param {string} [options.size='medium'] - Input size
 * @param {Document} [options.document] - Document to use (for JSDOM testing)
 * @returns {HTMLDivElement}
 */
export function createInputWithLabel(options = {}) {
  const {
    label,
    type = INPUT_TYPE.TEXT,
    placeholder = '',
    value = '',
    disabled = false,
    readonly = false,
    onChange,
    onInput,
    size = INPUT_SIZE.MEDIUM,
    document: doc = globalThis.document,
  } = options;

  const wrapper = doc.createElement('div');
  wrapper.className = 'gs-input-wrapper';

  const labelEl = doc.createElement('label');
  labelEl.className = 'gs-input-label';
  labelEl.textContent = label;

  const input = createInput({
    type,
    placeholder,
    value,
    disabled,
    readonly,
    onChange,
    onInput,
    size,
    document: doc,
  });
  input.id = `gs-input-${Math.random().toString(36).substr(2, 9)}`;
  labelEl.setAttribute('for', input.id);

  wrapper.appendChild(labelEl);
  wrapper.appendChild(input);

  return wrapper;
}

/**
 * Alias for createInputWithLabel
 * @param {Object} options - Input wrapper options
 * @returns {HTMLDivElement}
 */
export const createInputWrapper = createInputWithLabel;