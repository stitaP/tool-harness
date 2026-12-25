// GridSight Button Component - JavaScript module
// Original design - no copy from Material, Fluent, or Bootstrap

/**
 * Button variant constants
 */
export const BUTTON_VARIANT = {
  PRIMARY: 'primary',
  SECONDARY: 'secondary',
  DANGER: 'danger',
  SUCCESS: 'success',
  GHOST: 'ghost',
};

/**
 * Button size constants
 */
export const BUTTON_SIZE = {
  SMALL: 'small',
  MEDIUM: 'medium',
  LARGE: 'large',
};

/**
 * Create a button element
 * @param {Object} options - Button options
 * @param {string} [options.variant='secondary'] - Button variant
 * @param {string} [options.size='medium'] - Button size
 * @param {string} [options.text=''] - Button text
 * @param {Function} [options.onClick] - Click handler
 * @param {boolean} [options.disabled=false] - Whether button is disabled
 * @param {Document} [options.document] - Document to use (for JSDOM testing)
 * @returns {HTMLButtonElement}
 */
export function createButton(options = {}) {
  const {
    variant = BUTTON_VARIANT.SECONDARY,
    size = BUTTON_SIZE.MEDIUM,
    text = '',
    onClick,
    disabled = false,
    document: doc = globalThis.document,
  } = options;

  const button = doc.createElement('button');
  button.className = `gs-button gs-button--${variant} gs-button--${size}`;
  button.textContent = text;
  button.disabled = disabled;

  if (onClick) {
    button.addEventListener('click', onClick);
  }

  return button;
}

/**
 * Create a primary button
 * @param {Object} options - Button options
 * @param {string} [options.text=''] - Button text
 * @param {Function} [options.onClick] - Click handler
 * @param {boolean} [options.disabled=false] - Whether button is disabled
 * @param {Document} [options.document] - Document to use (for JSDOM testing)
 * @returns {HTMLButtonElement}
 */
export function createPrimaryButton(options = {}) {
  return createButton({ ...options, variant: BUTTON_VARIANT.PRIMARY });
}

/**
 * Create a secondary button
 * @param {Object} options - Button options
 * @param {string} [options.text=''] - Button text
 * @param {Function} [options.onClick] - Click handler
 * @param {boolean} [options.disabled=false] - Whether button is disabled
 * @param {Document} [options.document] - Document to use (for JSDOM testing)
 * @returns {HTMLButtonElement}
 */
export function createSecondaryButton(options = {}) {
  return createButton({ ...options, variant: BUTTON_VARIANT.SECONDARY });
}

/**
 * Create a danger button
 * @param {Object} options - Button options
 * @param {string} [options.text=''] - Button text
 * @param {Function} [options.onClick] - Click handler
 * @param {boolean} [options.disabled=false] - Whether button is disabled
 * @param {Document} [options.document] - Document to use (for JSDOM testing)
 * @returns {HTMLButtonElement}
 */
export function createDangerButton(options = {}) {
  return createButton({ ...options, variant: BUTTON_VARIANT.DANGER });
}

/**
 * Create a success button
 * @param {Object} options - Button options
 * @param {string} [options.text=''] - Button text
 * @param {Function} [options.onClick] - Click handler
 * @param {boolean} [options.disabled=false] - Whether button is disabled
 * @param {Document} [options.document] - Document to use (for JSDOM testing)
 * @returns {HTMLButtonElement}
 */
export function createSuccessButton(options = {}) {
  return createButton({ ...options, variant: BUTTON_VARIANT.SUCCESS });
}

/**
 * Create a button with icon
 * @param {Object} options - Button options
 * @param {string} [options.variant='secondary'] - Button variant
 * @param {string} [options.size='medium'] - Button size
 * @param {string} [options.text=''] - Button text
 * @param {string} [options.icon=''] - Icon HTML/SVG
 * @param {Function} [options.onClick] - Click handler
 * @param {boolean} [options.disabled=false] - Whether button is disabled
 * @param {Document} [options.document] - Document to use (for JSDOM testing)
 * @returns {HTMLButtonElement}
 */
export function createButtonWithIcon(options = {}) {
  const {
    variant = BUTTON_VARIANT.SECONDARY,
    size = BUTTON_SIZE.MEDIUM,
    text = '',
    icon = '',
    onClick,
    disabled = false,
    document: doc = globalThis.document,
  } = options;

  const button = createButton({
    variant,
    size,
    text,
    onClick,
    disabled,
    document: doc,
  });

  if (icon) {
    const iconEl = doc.createElement('span');
    iconEl.className = 'gs-button__icon gs-button__icon--left';
    iconEl.innerHTML = icon;
    button.insertBefore(iconEl, button.firstChild);
  }

  return button;
}