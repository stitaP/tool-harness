// US0284: User guide step component — editor toolbar button.
// Adds a "Guide Step" button to the Markdown editor toolbar that inserts
// a :::guide-step template at the cursor position.

import { MarkdownEditor } from './editor.mjs';

/** Template inserted by the Guide Step toolbar button. */
export const GUIDE_STEP_TEMPLATE = `:::guide-step
Step description
![Screenshot](media:img:)
![Video](media:vid:)
:::`;

/**
 * Add a "Guide Step" button to the editor's toolbar.
 * @param {MarkdownEditor} editor - the editor instance
 * @returns {HTMLButtonElement} the created button
 */
export function addGuideStepButton(editor) {
  const doc = editor.container.ownerDocument;
  const button = doc.createElement('button');
  button.type = 'button';
  button.className = 'editor-tool editor-tool-guide-step';
  button.dataset.action = 'guide-step';
  button.textContent = 'Guide Step';
  button.setAttribute('aria-label', 'Insert guide step template');

  button.addEventListener('click', () => {
    editor.insertTextAtCursor(GUIDE_STEP_TEMPLATE + '\n\n');
  });

  // Insert after the "Insert Media" button if it exists, otherwise at the end
  const mediaButton = editor.toolbar.querySelector('[data-action="media"]');
  if (mediaButton && mediaButton.nextSibling) {
    editor.toolbar.insertBefore(button, mediaButton.nextSibling);
  } else {
    editor.toolbar.appendChild(button);
  }

  return button;
}

/**
 * Initialize guide-step support for an editor.
 * Adds the toolbar button and returns the button element.
 * @param {MarkdownEditor} editor
 * @returns {HTMLButtonElement}
 */
export function initGuideStepEditor(editor) {
  return addGuideStepButton(editor);
}

/**
 * Mount guide-step toolbar buttons on all editors in the given root.
 * @param {ParentNode} [root] - root element to search for editors
 * @returns {Promise<HTMLButtonElement[]>} array of created buttons
 */
export async function mountGuideStepEditors(root = globalThis.document) {
  if (!root || typeof root.querySelectorAll !== 'function') return [];
  const buttons = [];
  for (const container of root.querySelectorAll('[data-editor]')) {
    // Find the editor instance attached to this container
    const editor = container._markdownEditor;
    if (editor && editor instanceof MarkdownEditor) {
      const button = addGuideStepButton(editor);
      buttons.push(button);
    }
  }
  return buttons;
}

export default { addGuideStepButton, initGuideStepEditor, mountGuideStepEditors, GUIDE_STEP_TEMPLATE };