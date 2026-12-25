// GridSight Modal Component - JavaScript module
// Original design - no copy from Material, Fluent, or Bootstrap

/**
 * Modal size constants
 */
export const MODAL_SIZE = {
  SMALL: 'small',
  MEDIUM: 'medium',
  LARGE: 'large',
  FULL: 'full',
};

/**
 * Create a modal element
 * @param {Object} options - Modal options
 * @param {string} [options.title=''] - Modal title
 * @param {string} [options.size='medium'] - Modal size
 * @param {boolean} [options.closable=true] - Whether modal has a close button
 * @param {Document} [options.document] - Document to use (for JSDOM testing)
 * @returns {Object} Modal controller with show/hide methods
 */
export function createModal(options = {}) {
  const {
    title = '',
    size = MODAL_SIZE.MEDIUM,
    closable = true,
    document: doc = globalThis.document,
  } = options;

  const overlay = doc.createElement('div');
  overlay.className = 'gs-modal-overlay';

  const modal = doc.createElement('div');
  modal.className = `gs-modal gs-modal--${size}`;

  const header = doc.createElement('div');
  header.className = 'gs-modal-header';

  const titleEl = doc.createElement('h2');
  titleEl.className = 'gs-modal-title';
  titleEl.textContent = title;

  const closeBtn = doc.createElement('button');
  closeBtn.className = 'gs-modal-close';
  closeBtn.type = 'button';
  closeBtn.innerHTML = '&times;';

  header.appendChild(titleEl);
  if (closable) {
    header.appendChild(closeBtn);
  }

  const body = doc.createElement('div');
  body.className = 'gs-modal-body';

  const footer = doc.createElement('div');
  footer.className = 'gs-modal-footer';

  modal.appendChild(header);
  modal.appendChild(body);
  modal.appendChild(footer);
  overlay.appendChild(modal);

  let isOpen = false;

  return {
    element: overlay,
    body: body,
    footer: footer,
    header: header,
    isOpen() {
      return isOpen;
    },
    show() {
      if (!isOpen) {
        doc.body.appendChild(overlay);
        overlay.classList.add('active');
        isOpen = true;
      }
    },
    hide() {
      if (isOpen) {
        overlay.classList.remove('active');
        setTimeout(() => {
          overlay.remove();
        }, 150);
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
      titleEl.textContent = text;
    },
    setContent(html) {
      body.innerHTML = html;
    },
    setFooter(html) {
      footer.innerHTML = html;
    },
  };
}

/**
 * Create a modal with preset content
 * @param {Object} options - Modal options
 * @param {string} options.title - Modal title
 * @param {string} options.content - Modal content HTML
 * @param {Array<{text: string, variant?: string, onClick?: Function}>} [options.buttons] - Footer buttons
 * @param {Document} [options.document] - Document to use (for JSDOM testing)
 * @returns {Object} Modal controller
 */
export function createModalWithContent(options = {}) {
  const { title, content, buttons = [], document: doc = globalThis.document } = options;

  const modal = createModal({ title, document: doc });
  modal.setContent(content);

  if (buttons.length > 0) {
    const footerHtml = buttons.map(btn => {
      const classes = `gs-button gs-button--${btn.variant || 'secondary'}`;
      return `<button type="button" class="${classes}" data-modal-action>${btn.text}</button>`;
    }).join('');
    modal.setFooter(footerHtml);

    modal.footer.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-modal-action]');
      if (btn && btn.onclick) {
        btn.onclick();
      }
    });
  }

  return modal;
}