// US0291: Img Editor - integrates capture panel into toolbar.
// Imports and initializes the capture panel from capture-panel.mjs.
// US0292: mounts the web capture panel (capture a page of a website).
// US0356: shows the captured screenshot behind the annotation layers.

import { createCapturePanel } from './capture-panel.mjs';
import { createWebCapturePanel } from './web-capture-panel.mjs';
import { createCanvasEditor } from './canvas-editor.mjs';
import { createLayerPanel } from './layer-panel.mjs';
import { createStylePanel } from './style-panel.mjs';

/** Load the media row of a capture and show it behind the annotations. */
async function showCapture(editor, mediaId) {
  if (!editor || !mediaId) return;
  const response = await fetch(`/api/media/${encodeURIComponent(mediaId)}`, {
    credentials: 'include',
  });
  if (!response.ok) return;
  const { media } = await response.json();
  const path = String(media?.path ?? '');
  if (!path) return;
  const url = path.startsWith('/') ? path : `/uploads/${path}`;
  try {
    await editor.setBackground(url);
  } catch {
    // A missing file must not break the editor.
  }
  const hint = document.getElementById('canvas-hint');
  if (hint) hint.hidden = true;
}

/**
 * Initialize the Img Editor with capture panel integration.
 */
export function initImgEditor() {
  const canvas = document.getElementById('editor-canvas');
  if (canvas && !globalThis.imgCanvasEditor) {
    const editor = createCanvasEditor(canvas);
    globalThis.imgCanvasEditor = editor;
    createLayerPanel(document.getElementById('layers-list'), editor);
    createStylePanel(editor);
    for (const button of document.querySelectorAll('.canvas-tool')) {
      button.addEventListener('click', () => {
        editor.setTool(button.dataset.tool);
        for (const item of document.querySelectorAll('.canvas-tool')) {
          item.setAttribute('aria-pressed', String(item === button));
        }
      });
    }
    document.getElementById('undo-button').addEventListener('click', () => editor.undo());
    document.getElementById('redo-button').addEventListener('click', () => editor.redo());

    // Show the capture the editor was opened with (?mediaId=...).
    const mediaId = new URLSearchParams(location.search).get('mediaId');
    if (mediaId) showCapture(editor, mediaId);
  }
  // Initialize capture panel in the toolbar container
  const captureContainer = document.getElementById('capture-panel-container');
  if (captureContainer) {
    createCapturePanel(captureContainer, async (delay) => {
      const response = await fetch(`/api/img/capture?delay=${delay}`, {
        method: 'POST',
        credentials: 'include',
      });
      if (!response.ok) {
        const error = await response.json().catch(() => ({ error: 'Capture failed' }));
        throw new Error(error.error || `HTTP ${response.status}`);
      }
      const data = await response.json();
      return data.mediaId;
    });
  }
  // US0292: the web capture panel captures a page of a website.
  const webContainer = document.getElementById('web-capture-panel-container');
  if (webContainer) {
    createWebCapturePanel(webContainer);
  }
}

// Auto-initialize when DOM is ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initImgEditor);
} else {
  initImgEditor();
}
