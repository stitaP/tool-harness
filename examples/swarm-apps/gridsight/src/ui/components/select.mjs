// GridSight Select Component - JavaScript module
// Original design - no copy from Material, Fluent, or Bootstrap

/**
 * Select size constants
 */
export const SELECT_SIZE = {
  SMALL: 'small',
  MEDIUM: 'medium',
  LARGE: 'large',
};

/**
 * Create a select element
 * @param {Object} options - Select options
 * @param {Array<{value: string, label: string}>} [options.options=[]] - Select options
 * @param {string} [options.placeholder='Select...'] - Placeholder text
 * @param {string} [options.value=''] - Selected value
 * @param {boolean} [options.disabled=false] - Whether select is disabled
 * @param {Function} [options.onChange] - Change handler
 * @param {string} [options.size='medium'] - Select size
 * @param {Document} [options.document] - Document to use (for JSDOM testing)
 * @returns {HTMLSelectElement}
 */
export function createSelect(options = {}) {
  const {
    options: selectOptions = [],
    placeholder = 'Select...',
    value = '',
    disabled = false,
    onChange,
    size = SELECT_SIZE.MEDIUM,
    document: doc = globalThis.document,
  } = options;

  const select = doc.createElement('select');
  select.className = `gs-select gs-select--${size}`;
  select.disabled = disabled;

  const placeholderOption = doc.createElement('option');
  placeholderOption.value = '';
  placeholderOption.textContent = placeholder;
  placeholderOption.disabled = true;
  placeholderOption.selected = !value;
  select.appendChild(placeholderOption);

  for (const opt of selectOptions) {
    const option = doc.createElement('option');
    option.value = opt.value;
    option.textContent = opt.label;
    if (opt.value === value) {
      option.selected = true;
    }
    select.appendChild(option);
  }

  if (onChange) {
    select.addEventListener('change', onChange);
  }

  return select;
}

/**
 * Create a select wrapper with label
 * @param {Object} options - Select wrapper options
 * @param {string} options.label - Select label
 * @param {Array<{value: string, label: string}>} [options.options=[]] - Select options
 * @param {string} [options.placeholder='Select...'] - Placeholder text
 * @param {string} [options.value=''] - Selected value
 * @param {boolean} [options.disabled=false] - Whether select is disabled
 * @param {Function} [options.onChange] - Change handler
 * @param {string} [options.size='medium'] - Select size
 * @param {Document} [options.document] - Document to use (for JSDOM testing)
 * @returns {HTMLDivElement}
 */
export function createSelectWrapper(options = {}) {
  const {
    label,
    options: selectOptions = [],
    placeholder = 'Select...',
    value = '',
    disabled = false,
    onChange,
    size = SELECT_SIZE.MEDIUM,
    document: doc = globalThis.document,
  } = options;

  const wrapper = doc.createElement('div');
  wrapper.className = 'gs-select-wrapper';

  const labelEl = doc.createElement('label');
  labelEl.className = 'gs-select-label';
  labelEl.textContent = label;

  const select = createSelect({
    options: selectOptions,
    placeholder,
    value,
    disabled,
    onChange,
    size,
    document: doc,
  });
  select.id = `gs-select-${Math.random().toString(36).substr(2, 9)}`;
  labelEl.setAttribute('for', select.id);

  wrapper.appendChild(labelEl);
  wrapper.appendChild(select);

  return wrapper;
}