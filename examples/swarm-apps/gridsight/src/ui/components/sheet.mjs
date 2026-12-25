// GridSight Sheet Component - JavaScript module
// Original design - no copy from Material, Fluent, or Bootstrap

/**
 * Sheet size constants
 */
export const SHEET_SIZE = {
  SMALL: 'small',
  MEDIUM: 'medium',
  LARGE: 'large',
};

/**
 * Create a bottom sheet element
 * @param {Object} options - Sheet options
 * @param {string} [options.title=''] - Sheet title
 * @param {string} [options.size='medium'] - Sheet size
 * @param {boolean} [options.closable=true] - Whether sheet has a close button
 * @param {Document} [options.document] - Document to use (for JSDOM testing)
 * @returns {Object} Sheet controller with show/hide methods
 */
export function createSheet(options = {}) {
  const {
    title = '',
    size = SHEET_SIZE.MEDIUM,
    closable = true,
    document: doc = globalThis.document,
  } = options;

  const overlay = doc.createElement('div');
  overlay.className = 'gs-sheet-overlay';

  const sheet = doc.createElement('div');
  sheet.className = `gs-sheet gs-sheet--${size}`;

  const header = doc.createElement('div');
  header.className = 'gs-sheet-header';

  const handle = doc.createElement('div');
  handle.className = 'gs-sheet-handle';

  const titleEl = doc.createElement('h2');
  titleEl.className = 'gs-sheet-title';
  titleEl.textContent = title;

  const closeBtn = doc.createElement('button');
  closeBtn.className = 'gs-sheet-close';
  closeBtn.type = 'button';
  closeBtn.innerHTML = '&times;';

  header.appendChild(handle);
  header.appendChild(titleEl);
  if (closable) {
    header.appendChild(closeBtn);
  }

  const body = doc.createElement('div');
  body.className = 'gs-sheet-body';

  const footer = doc.createElement('div');
  footer.className = 'gs-sheet-footer';

  sheet.appendChild(header);
  sheet.appendChild(body);
  sheet.appendChild(footer);
  overlay.appendChild(sheet);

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
 * Create a sheet with preset content
 * @param {Object} options - Sheet options
 * @param {string} options.title - Sheet title
 * @param {string} options.content - Sheet content HTML
 * @param {Array<{text: string, variant?: string, onClick?: Function}>} [options.buttons] - Footer buttons
 * @param {Document} [options.document] - Document to use (for JSDOM testing)
 * @returns {Object} Sheet controller
 */
export function createSheetWithContent(options = {}) {
  const { title, content, buttons = [], document: doc = globalThis.document } = options;

  const sheet = createSheet({ title, document: doc });
  sheet.setContent(content);

  if (buttons.length > 0) {
    const footerHtml = buttons.map(btn => {
      const classes = `gs-button gs-button--${btn.variant || 'secondary'}`;
      return `<button type="button" class="${classes}" data-sheet-action>${btn.text}</button>`;
    }).join('');
    sheet.setFooter(footerHtml);

    sheet.footer.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-sheet-action]');
      if (btn && btn.onclick) {
        btn.onclick();
      }
    });
  }

  return sheet;
}