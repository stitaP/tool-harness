// GridSight cell comments UI module (US0099).
// Client-side comment management: indicator, panel, thread rendering.
// Extends the functionality from grid-comments.mjs with threading support.

import {
  COMMENT_INDICATOR_COLOR,
  COMMENT_INDICATOR_SIZE,
  COMMENT_PANEL_WIDTH,
  POLLING_INTERVAL_MS,
  CSS_CLASSES,
  CommentPanel,
  addCommentIndicator,
  removeCommentIndicator,
  updateCellCommentIndicator,
  initCommentIndicators,
  createCommentPanel,
} from './grid-comments.mjs';

// Re-export constants and classes for use by other modules
export {
  COMMENT_INDICATOR_COLOR,
  COMMENT_INDICATOR_SIZE,
  COMMENT_PANEL_WIDTH,
  POLLING_INTERVAL_MS,
  CSS_CLASSES,
  CommentPanel,
  addCommentIndicator,
  removeCommentIndicator,
  updateCellCommentIndicator,
  initCommentIndicators,
  createCommentPanel,
};

/**
 * Fetch comments from the API for a specific cell.
 * @param {string} workbookId - Workbook ID
 * @param {string} sheetName - Sheet name
 * @param {string} cellRef - Cell reference (e.g., 'A1')
 * @returns {Promise<Array>} Array of comments
 */
export async function fetchComments(workbookId, sheetName, cellRef) {
  const url = `/api/workbooks/${workbookId}/comments?cell=${encodeURIComponent(cellRef)}&sheet=${encodeURIComponent(sheetName)}`;
  const response = await fetch(url, { credentials: 'include' });
  if (!response.ok) {
    throw new Error(`Failed to fetch comments: ${response.status}`);
  }
  return response.json();
}

/**
 * Create a new comment on a cell.
 * @param {string} workbookId - Workbook ID
 * @param {string} sheetName - Sheet name
 * @param {string} cellRef - Cell reference
 * @param {string} content - Comment content
 * @returns {Promise<Object>} The created comment
 */
export async function createComment(workbookId, sheetName, cellRef, content) {
  const response = await fetch(`/api/workbooks/${workbookId}/comments`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ sheet: sheetName, cell: cellRef, content }),
  });
  if (!response.ok) {
    throw new Error(`Failed to create comment: ${response.status}`);
  }
  return response.json();
}

/**
 * Update an existing comment.
 * @param {string} workbookId - Workbook ID
 * @param {string} commentId - Comment ID
 * @param {string} content - New content
 * @returns {Promise<Object>} The updated comment
 */
export async function updateComment(workbookId, commentId, content) {
  const response = await fetch(`/api/workbooks/${workbookId}/comments/${commentId}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ content }),
  });
  if (!response.ok) {
    throw new Error(`Failed to update comment: ${response.status}`);
  }
  return response.json();
}

/**
 * Delete a comment.
 * @param {string} workbookId - Workbook ID
 * @param {string} commentId - Comment ID
 * @returns {Promise<boolean>} True if deleted
 */
export async function deleteComment(workbookId, commentId) {
  const response = await fetch(`/api/workbooks/${workbookId}/comments/${commentId}`, {
    method: 'DELETE',
    credentials: 'include',
  });
  if (!response.ok) {
    throw new Error(`Failed to delete comment: ${response.status}`);
  }
  const result = await response.json();
  return result.ok === true;
}

/**
 * Format a timestamp for display.
 * @param {string} isoString - ISO timestamp
 * @returns {string} Formatted date/time string
 */
export function formatTimestamp(isoString) {
  const date = new Date(isoString);
  return date.toLocaleString();
}

/**
 * Escape HTML to prevent XSS.
 * @param {string} str - String to escape
 * @returns {string} Escaped string
 */
export function escapeHtml(str) {
  return str.replace(/[&<>"']/g, (char) => {
    const escapeMap = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    return escapeMap[char];
  });
}

/**
 * Build a comment thread tree from flat comments.
 * @param {Array} comments - Flat array of comments
 * @returns {Array} Comments with nested replies
 */
export function buildCommentTree(comments) {
  const commentMap = new Map();
  const roots = [];

  // First pass: create map of all comments
  for (const comment of comments) {
    comment._replies = [];
    commentMap.set(comment.id, comment);
  }

  // Second pass: build tree
  for (const comment of comments) {
    if (comment.parent_id) {
      const parent = commentMap.get(comment.parent_id);
      if (parent) {
        parent._replies.push(comment);
      } else {
        // Orphaned comment, treat as root
        roots.push(comment);
      }
    } else {
      roots.push(comment);
    }
  }

  return roots;
}

/**
 * Render a comment thread as HTML.
 * @param {Object} comment - Comment object
 * @param {number} depth - Nesting depth (0 = top-level)
 * @param {number} currentUserId - Current user's ID for edit/delete buttons
 * @returns {string} HTML string
 */
export function renderCommentThread(comment, depth = 0, currentUserId = null) {
  const isOwn = comment.user_id === currentUserId;
  const createdAt = formatTimestamp(comment.created_at);
  const updatedAt = comment.updated_at && comment.updated_at !== comment.created_at
    ? ` (edited ${formatTimestamp(comment.updated_at)})`
    : '';

  const replyButton = depth === 0
    ? `<button class="${CSS_CLASSES.COMMENT_REPLY_SUBMIT}" style="margin-top: 8px; padding: 4px 8px; background: #0066cc; color: white; border: none; border-radius: 4px; cursor: pointer; font-size: 12px;">Reply</button>`
    : '';

  const editDeleteButtons = isOwn
    ? `<div style="margin-top: 8px; display: flex; gap: 8px;">
        <button class="${CSS_CLASSES.COMMENT_EDIT_BTN}" style="padding: 4px 8px; background: none; border: 1px solid #ddd; border-radius: 4px; cursor: pointer; font-size: 12px;">Edit</button>
        <button class="${CSS_CLASSES.COMMENT_DELETE_BTN}" style="padding: 4px 8px; background: none; border: 1px solid #ff4444; color: #ff4444; border-radius: 4px; cursor: pointer; font-size: 12px;">Delete</button>
      </div>`
    : '';

  const indentStyle = depth > 0 ? `margin-left: ${depth * 20}px;` : '';

  let html = `
    <div class="${CSS_CLASSES.COMMENT_ITEM}" data-comment-id="${comment.id}" style="margin-bottom: 16px; padding: 12px; background: #fff; border: 1px solid #e0e0e0; border-radius: 8px; ${indentStyle}">
      <div class="${CSS_CLASSES.COMMENT_AUTHOR}" style="display: flex; justify-content: space-between; margin-bottom: 4px; font-size: 12px; color: #666;">
        <span>User ${comment.user_id}</span>
        <span class="${CSS_CLASSES.COMMENT_TIMESTAMP}">${createdAt}${updatedAt}</span>
      </div>
      <div class="${CSS_CLASSES.COMMENT_CONTENT}" style="font-size: 14px; line-height: 1.5; white-space: pre-wrap;">${escapeHtml(comment.content)}</div>
      ${editDeleteButtons}
      <div class="${CSS_CLASSES.COMMENT_REPLY_FORM}" style="display: none; margin-top: 12px;">
        <textarea class="${CSS_CLASSES.COMMENT_REPLY_INPUT}" placeholder="Add a reply..." style="width: 100%; min-height: 60px; padding: 8px; border: 1px solid #ddd; border-radius: 4px; resize: vertical; font-family: inherit; font-size: 14px;"></textarea>
        <div style="display: flex; justify-content: flex-end; gap: 8px; margin-top: 8px;">
          <button class="${CSS_CLASSES.COMMENT_REPLY_SUBMIT}" style="padding: 8px 16px; background: #0066cc; color: white; border: none; border-radius: 4px; cursor: pointer; font-size: 14px;">Reply</button>
        </div>
      </div>
    </div>
  `;

  // Render replies
  if (comment._replies && comment._replies.length > 0) {
    html += `<div class="${CSS_CLASSES.COMMENT_REPLIES}" style="margin-left: 20px; border-left: 2px solid #e0e0e0; padding-left: 12px;">`;
    for (const reply of comment._replies) {
      html += renderCommentThread(reply, depth + 1, currentUserId);
    }
    html += '</div>';
  }

  return html;
}

// Initialize comments module when loaded
if (typeof window !== 'undefined') {
  // Auto-initialize when in browser
  document.addEventListener('DOMContentLoaded', () => {
    // Comments are initialized on-demand when a cell is clicked
  });
}