// GridSight Toolbar Component - JavaScript module
// Original design - no copy from Material, Fluent, or Bootstrap

/**
 * Create a toolbar element
 * @param {Object} options - Toolbar options
 * @param {string} [options.title=''] - Toolbar title
 * @param {boolean} [options.closable=true] - Whether toolbar has a close button
 * @param {Document} [options.document] - Document to use (for JSDOM testing)
 * @returns {Object} Toolbar controller
 */
export function createToolbar(options = {}) {
  const {
    title = '',
    closable = true,
    document: doc = globalThis.document,
  } = options;

  const toolbar = doc.createElement('div');
  toolbar.className = 'gs-toolbar';

  const group = doc.createElement('div');
  group.className = 'gs-toolbar-group';

  if (title) {
    const titleEl = doc.createElement('span');
    titleEl.className = 'gs-toolbar-title';
    titleEl.textContent = title;
    group.appendChild(titleEl);
  }

  const separator = doc.createElement('div');
  separator.className = 'gs-toolbar-separator';

  const actions = doc.createElement('div');
  actions.className = 'gs-toolbar-group';

  toolbar.appendChild(group);
  toolbar.appendChild(separator);
  toolbar.appendChild(actions);

  let isOpen = true;

  return {
    element: toolbar,
    actions: actions,
    group: group,
    isOpen() {
      return isOpen;
    },
    show() {
      if (!isOpen) {
        toolbar.classList.add('active');
        isOpen = true;
      }
    },
    hide() {
      if (isOpen) {
        toolbar.classList.remove('active');
        isOpen = false;
      }
    },
    toggle() {
      if (isOpen) {
        this.hide();
      } else {
        this.show();
      }
    },
    setTitle(text) {
      const titleEl = toolbar.querySelector('.gs-toolbar-title');
      if (titleEl) {
        titleEl.textContent = text;
      }
    },
    addButton(button) {
      actions.insertBefore(button, actions.firstChild);
    },
    addAction(action) {
      actions.appendChild(action);
    },
  };
}

/**
 * Create a toolbar button
 * @param {Object} options - Button options
 * @param {string} options.text - Button text
 * @param {string} [options.variant='default'] - Button variant
 * @param {Function} [options.onClick] - Click handler
 * @param {Document} [options.document] - Document to use (for JSDOM testing)
 * @returns {HTMLButtonElement}
 */
export function createToolbarButton(options = {}) {
  const { text, variant = 'default', onClick, document: doc = globalThis.document } = options;

  const button = doc.createElement('button');
  button.type = 'button';
  button.className = `gs-toolbar-button gs-toolbar-button--${variant}`;
  button.textContent = text;

  if (onClick) {
    button.addEventListener('click', onClick);
  }

  return button;
}

/**
 * Create a toolbar with common actions
 * @param {Object} options - Toolbar options
 * @param {Array<{text: string, variant?: string, onClick?: Function}>} [options.buttons] - Buttons
 * @param {Document} [options.document] - Document to use (for JSDOM testing)
 * @returns {Object} Toolbar controller
 */
export function createToolbarWithActions(options = {}) {
  const { buttons = [], document: doc = globalThis.document } = options;

  const toolbar = createToolbar({ document: doc });

  for (const btn of buttons) {
    const button = createToolbarButton({ ...btn, document: doc });
    toolbar.addAction(button);
  }

  return toolbar;
}