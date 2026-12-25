// GridSight cell comments UI module (US0094).
// Provides comment indicator overlay in grid, comment panel sidebar, and integration with comments API.
// Real-time updates via 30s polling (no SSE dependency).

/**
 * Comment indicator style constants
 * TODO_OWNER: confirm comment indicator style (corner triangle color/size)
 */
export const COMMENT_INDICATOR_COLOR = '#ff0000'; // red triangle
export const COMMENT_INDICATOR_SIZE = 12; // pixels

/**
 * Comment panel width
 * TODO_OWNER: confirm comment panel width (px)
 */
export const COMMENT_PANEL_WIDTH = 360; // pixels

/**
 * Polling interval for real-time updates (30 seconds)
 */
export const POLLING_INTERVAL_MS = 30000;

/**
 * CSS class names
 */
export const CSS_CLASSES = {
  COMMENT_INDICATOR: 'cell-comment-indicator',
  COMMENT_PANEL: 'comment-panel',
  COMMENT_PANEL_OVERLAY: 'comment-panel-overlay',
  COMMENT_THREAD: 'comment-thread',
  COMMENT_ITEM: 'comment-item',
  COMMENT_AUTHOR: 'comment-author',
  COMMENT_TIMESTAMP: 'comment-timestamp',
  COMMENT_CONTENT: 'comment-content',
  COMMENT_REPLY_FORM: 'comment-reply-form',
  COMMENT_REPLY_INPUT: 'comment-reply-input',
  COMMENT_REPLY_SUBMIT: 'comment-reply-submit',
  COMMENT_EDIT_BTN: 'comment-edit-btn',
  COMMENT_DELETE_BTN: 'comment-delete-btn',
  COMMENT_SAVE_BTN: 'comment-save-btn',
  COMMENT_CANCEL_BTN: 'comment-cancel-btn',
  COMMENT_EDITING: 'comment-editing',
  HIDDEN: 'hidden',
};

/**
 * Comment panel component
 */
export class CommentPanel {
  /**
   * @param {Object} options
   * @param {string} options.workbookId - Workbook ID
   * @param {string} options.sheetName - Current sheet name
   * @param {Function} options.fetchFn - Fetch function (default: window.fetch)
   */
  constructor({ workbookId, sheetName, fetchFn = window.fetch.bind(window) }) {
    this.workbookId = workbookId;
    this.sheetName = sheetName;
    this.fetchFn = fetchFn;
    this.currentCell = null;
    this.comments = [];
    this.pollingTimer = null;
    this.panel = null;
    this.overlay = null;
    this.isOpen = false;
    this.currentUserId = null; // Will be set from session
  }

  /**
   * Initialize the comment panel in the DOM
   */
  init() {
    this.createPanelElements();
    this.bindEvents();
  }

  /**
   * Create panel DOM elements
   */
  createPanelElements() {
    // Create overlay
    this.overlay = document.createElement('div');
    this.overlay.className = CSS_CLASSES.COMMENT_PANEL_OVERLAY;
    this.overlay.style.cssText = `
      position: fixed;
      top: 0;
      left: 0;
      width: 100%;
      height: 100%;
      background: rgba(0, 0, 0, 0.3);
      z-index: 999;
      display: none;
    `;

    // Create panel
    this.panel = document.createElement('div');
    this.panel.className = CSS_CLASSES.COMMENT_PANEL;
    this.panel.style.cssText = `
      position: fixed;
      top: 0;
      right: 0;
      width: ${COMMENT_PANEL_WIDTH}px;
      height: 100%;
      background: #fff;
      box-shadow: -4px 0 12px rgba(0, 0, 0, 0.15);
      z-index: 1000;
      display: none;
      flex-direction: column;
      overflow: hidden;
    `;

    this.panel.innerHTML = `
      <div class="comment-panel-header" style="
        padding: 16px;
        border-bottom: 1px solid #e0e0e0;
        display: flex;
        justify-content: space-between;
        align-items: center;
      ">
        <h3 style="margin: 0; font-size: 16px;">Comments</h3>
        <button class="comment-panel-close" style="
          background: none;
          border: none;
          font-size: 24px;
          cursor: pointer;
          color: #666;
          padding: 0;
          line-height: 1;
        ">&times;</button>
      </div>
      <div class="comment-panel-cell-info" style="
        padding: 12px 16px;
        background: #f5f5f5;
        border-bottom: 1px solid #e0e0e0;
        font-size: 14px;
        font-weight: 500;
      "></div>
      <div class="${CSS_CLASSES.COMMENT_THREAD}" style="
        flex: 1;
        overflow-y: auto;
        padding: 16px;
      "></div>
      <div class="${CSS_CLASSES.COMMENT_REPLY_FORM}" style="
        padding: 16px;
        border-top: 1px solid #e0e0e0;
        background: #fafafa;
      ">
        <textarea class="${CSS_CLASSES.COMMENT_REPLY_INPUT}" placeholder="Add a reply..." style="
          width: 100%;
          min-height: 60px;
          padding: 8px;
          border: 1px solid #ddd;
          border-radius: 4px;
          resize: vertical;
          font-family: inherit;
          font-size: 14px;
          box-sizing: border-box;
        "></textarea>
        <div style="display: flex; justify-content: flex-end; gap: 8px; margin-top: 8px;">
          <button class="${CSS_CLASSES.COMMENT_REPLY_SUBMIT}" style="
            padding: 8px 16px;
            background: #0066cc;
            color: white;
            border: none;
            border-radius: 4px;
            cursor: pointer;
            font-size: 14px;
          ">Reply</button>
        </div>
      </div>
    `;

    document.body.appendChild(this.overlay);
    document.body.appendChild(this.panel);
  }

  /**
   * Bind event listeners
   */
  bindEvents() {
    // Close on overlay click
    this.overlay.addEventListener('click', () => this.close());

    // Close button
    this.panel.querySelector('.comment-panel-close').addEventListener('click', () => this.close());

    // ESC key to close
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.isOpen) {
        this.close();
      }
    });

    // Reply form submit
    const replyForm = this.panel.querySelector(`.${CSS_CLASSES.COMMENT_REPLY_FORM}`);
    const replyInput = replyForm.querySelector(`.${CSS_CLASSES.COMMENT_REPLY_INPUT}`);
    const replySubmit = replyForm.querySelector(`.${CSS_CLASSES.COMMENT_REPLY_SUBMIT}`);

    replySubmit.addEventListener('click', () => this.handleReply(replyInput.value.trim()));
    replyInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        this.handleReply(replyInput.value.trim());
      }
    });
  }

  /**
   * Open comment panel for a specific cell
   * @param {string} cellRef - Cell reference (e.g., 'A1')
   */
  async open(cellRef) {
    this.currentCell = cellRef;
    this.isOpen = true;

    // Update cell info
    const cellInfo = this.panel.querySelector('.comment-panel-cell-info');
    cellInfo.textContent = `${this.sheetName} • ${cellRef}`;

    // Show panel and overlay
    this.overlay.style.display = 'block';
    this.panel.style.display = 'flex';
    document.body.style.overflow = 'hidden';

    // Load comments
    await this.loadComments();

    // Start polling
    this.startPolling();
  }

  /**
   * Close comment panel
   */
  close() {
    this.isOpen = false;
    this.currentCell = null;
    this.comments = [];

    this.overlay.style.display = 'none';
    this.panel.style.display = 'none';
    document.body.style.overflow = '';

    this.stopPolling();
  }

  /**
   * Load comments from API
   */
  async loadComments() {
    if (!this.currentCell) return;

    try {
      const url = `/api/workbooks/${this.workbookId}/comments?cell=${encodeURIComponent(this.currentCell)}&sheet=${encodeURIComponent(this.sheetName)}`;
      const response = await this.fetchFn(url, {
        credentials: 'include',
      });

      if (!response.ok) {
        throw new Error(`Failed to load comments: ${response.status}`);
      }

      this.comments = await response.json();
      this.renderComments();
    } catch (error) {
      console.error('Failed to load comments:', error);
      this.renderError('Failed to load comments');
    }
  }

  /**
   * Render comments in the thread
   */
  renderComments() {
    const thread = this.panel.querySelector(`.${CSS_CLASSES.COMMENT_THREAD}`);

    if (this.comments.length === 0) {
      thread.innerHTML = '<div style="color: #999; text-align: center; padding: 20px;">No comments yet. Be the first to comment!</div>';
      return;
    }

    thread.innerHTML = this.comments.map(comment => this.renderComment(comment)).join('');
    this.bindCommentEvents();
  }

  /**
   * Render a single comment
   * @param {Object} comment - Comment object
   * @returns {string} HTML string
   */
  renderComment(comment) {
    const isOwn = comment.user_id === this.currentUserId;
    const createdAt = new Date(comment.created_at).toLocaleString();
    const updatedAt = comment.updated_at && comment.updated_at !== comment.created_at
      ? ` (edited ${new Date(comment.updated_at).toLocaleString()})`
      : '';

    return `
      <div class="${CSS_CLASSES.COMMENT_ITEM}" data-comment-id="${comment.id}" style="
        margin-bottom: 16px;
        padding: 12px;
        background: #fff;
        border: 1px solid #e0e0e0;
        border-radius: 8px;
      ">
        <div class="${CSS_CLASSES.COMMENT_AUTHOR}" style="
          display: flex;
          justify-content: space-between;
          margin-bottom: 4px;
          font-size: 12px;
          color: #666;
        ">
          <span>User ${comment.user_id}</span>
          <span class="${CSS_CLASSES.COMMENT_TIMESTAMP}">${createdAt}${updatedAt}</span>
        </div>
        <div class="${CSS_CLASSES.COMMENT_CONTENT}" style="
          font-size: 14px;
          line-height: 1.5;
          white-space: pre-wrap;
        ">${this.escapeHtml(comment.content)}</div>
        ${isOwn ? `
          <div style="margin-top: 8px; display: flex; gap: 8px;">
            <button class="${CSS_CLASSES.COMMENT_EDIT_BTN}" style="
              padding: 4px 8px;
              background: none;
              border: 1px solid #ddd;
              border-radius: 4px;
              cursor: pointer;
              font-size: 12px;
            ">Edit</button>
            <button class="${CSS_CLASSES.COMMENT_DELETE_BTN}" style="
              padding: 4px 8px;
              background: none;
              border: 1px solid #ff4444;
              color: #ff4444;
              border-radius: 4px;
              cursor: pointer;
              font-size: 12px;
            ">Delete</button>
          </div>
        ` : ''}
      </div>
    `;
  }

  /**
   * Bind events for comment actions (edit/delete)
   */
  bindCommentEvents() {
    const thread = this.panel.querySelector(`.${CSS_CLASSES.COMMENT_THREAD}`);

    // Edit buttons
    thread.querySelectorAll(`.${CSS_CLASSES.COMMENT_EDIT_BTN}`).forEach(btn => {
      btn.addEventListener('click', (e) => {
        const commentItem = e.target.closest(`.${CSS_CLASSES.COMMENT_ITEM}`);
        const commentId = commentItem.dataset.commentId;
        this.startEditing(commentId, commentItem);
      });
    });

    // Delete buttons
    thread.querySelectorAll(`.${CSS_CLASSES.COMMENT_DELETE_BTN}`).forEach(btn => {
      btn.addEventListener('click', (e) => {
        const commentItem = e.target.closest(`.${CSS_CLASSES.COMMENT_ITEM}`);
        const commentId = commentItem.dataset.commentId;
        this.handleDelete(commentId);
      });
    });
  }

  /**
   * Start editing a comment
   * @param {string} commentId - Comment ID
   * @param {HTMLElement} commentItem - Comment DOM element
   */
  startEditing(commentId, commentItem) {
    const comment = this.comments.find(c => c.id === commentId);
    if (!comment) return;

    const contentEl = commentItem.querySelector(`.${CSS_CLASSES.COMMENT_CONTENT}`);
    const originalContent = comment.content;

    contentEl.innerHTML = `
      <textarea class="${CSS_CLASSES.COMMENT_REPLY_INPUT}" style="
        width: 100%;
        min-height: 60px;
        padding: 8px;
        border: 1px solid #0066cc;
        border-radius: 4px;
        resize: vertical;
        font-family: inherit;
        font-size: 14px;
        box-sizing: border-box;
      ">${this.escapeHtml(originalContent)}</textarea>
      <div style="display: flex; justify-content: flex-end; gap: 8px; margin-top: 8px;">
        <button class="${CSS_CLASSES.COMMENT_CANCEL_BTN}" style="
          padding: 4px 8px;
          background: none;
          border: 1px solid #ddd;
          border-radius: 4px;
          cursor: pointer;
          font-size: 12px;
        ">Cancel</button>
        <button class="${CSS_CLASSES.COMMENT_SAVE_BTN}" style="
          padding: 4px 8px;
          background: #0066cc;
          color: white;
          border: none;
          border-radius: 4px;
          cursor: pointer;
          font-size: 12px;
        ">Save</button>
      </div>
    `;

    const textarea = contentEl.querySelector('textarea');
    textarea.focus();

    contentEl.querySelector(`.${CSS_CLASSES.COMMENT_SAVE_BTN}`).addEventListener('click', () => {
      this.handleEdit(commentId, textarea.value.trim());
    });

    contentEl.querySelector(`.${CSS_CLASSES.COMMENT_CANCEL_BTN}`).addEventListener('click', () => {
      this.cancelEditing(commentId, originalContent);
    });

    textarea.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        this.handleEdit(commentId, textarea.value.trim());
      } else if (e.key === 'Escape') {
        this.cancelEditing(commentId, originalContent);
      }
    });
  }

  /**
   * Cancel editing
   * @param {string} commentId - Comment ID
   * @param {string} originalContent - Original content
   */
  cancelEditing(commentId, originalContent) {
    const commentItem = this.panel.querySelector(`[data-comment-id="${commentId}"]`);
    if (!commentItem) return;

    const contentEl = commentItem.querySelector(`.${CSS_CLASSES.COMMENT_CONTENT}`);
    contentEl.textContent = originalContent;
  }

  /**
   * Handle edit comment
   * @param {string} commentId - Comment ID
   * @param {string} content - New content
   */
  async handleEdit(commentId, content) {
    if (!content) return;

    try {
      const response = await this.fetchFn(`/api/workbooks/${this.workbookId}/comments/${commentId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ content }),
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || 'Failed to update comment');
      }

      const updatedComment = await response.json();
      // Update local state
      const index = this.comments.findIndex(c => c.id === commentId);
      if (index >= 0) {
        this.comments[index] = updatedComment;
      }
      this.renderComments();
    } catch (error) {
      console.error('Failed to update comment:', error);
      alert('Failed to update comment: ' + error.message);
    }
  }

  /**
   * Handle delete comment
   * @param {string} commentId - Comment ID
   */
  async handleDelete(commentId) {
    if (!confirm('Delete this comment?')) return;

    try {
      const response = await this.fetchFn(`/api/workbooks/${this.workbookId}/comments/${commentId}`, {
        method: 'DELETE',
        credentials: 'include',
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || 'Failed to delete comment');
      }

      // Remove from local state
      this.comments = this.comments.filter(c => c.id !== commentId);
      this.renderComments();
    } catch (error) {
      console.error('Failed to delete comment:', error);
      alert('Failed to delete comment: ' + error.message);
    }
  }

  /**
   * Handle reply (add new comment)
   * @param {string} content - Reply content
   */
  async handleReply(content) {
    if (!content || !this.currentCell) return;

    const replyInput = this.panel.querySelector(`.${CSS_CLASSES.COMMENT_REPLY_INPUT}`);
    replyInput.disabled = true;

    try {
      const response = await this.fetchFn(`/api/workbooks/${this.workbookId}/comments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          sheet: this.sheetName,
          cell: this.currentCell,
          content,
        }),
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || 'Failed to add comment');
      }

      const newComment = await response.json();
      this.comments.push(newComment);
      this.renderComments();
      replyInput.value = '';
    } catch (error) {
      console.error('Failed to add comment:', error);
      alert('Failed to add comment: ' + error.message);
    } finally {
      replyInput.disabled = false;
    }
  }

  /**
   * Start polling for real-time updates
   */
  startPolling() {
    this.stopPolling();
    this.pollingTimer = setInterval(() => {
      if (this.isOpen && this.currentCell) {
        this.loadComments();
      }
    }, POLLING_INTERVAL_MS);
  }

  /**
   * Stop polling
   */
  stopPolling() {
    if (this.pollingTimer) {
      clearInterval(this.pollingTimer);
      this.pollingTimer = null;
    }
  }

  /**
   * Set current user ID for authorization checks
   * @param {number} userId - Current user ID
   */
  setCurrentUserId(userId) {
    this.currentUserId = userId;
  }

  /**
   * Render error message
   * @param {string} message - Error message
   */
  renderError(message) {
    const thread = this.panel.querySelector(`.${CSS_CLASSES.COMMENT_THREAD}`);
    thread.innerHTML = `<div style="color: #ff4444; text-align: center; padding: 20px;">${this.escapeHtml(message)}</div>`;
  }

  /**
   * Escape HTML to prevent XSS
   * @param {string} text - Text to escape
   * @returns {string} Escaped text
   */
  escapeHtml(text) {
    const amp = String.fromCharCode(38);
    const entities = {
      '&': amp + 'amp;',
      '<': amp + 'lt;',
      '>': amp + 'gt;',
      '"': amp + 'quot;',
      "'": amp + '#' + '39;',
    };
    return String(text ?? '').replace(/[&<>"']/g, (ch) => entities[ch]);
  }

  /**
   * Destroy the panel and clean up
   */
  destroy() {
    this.stopPolling();
    if (this.overlay) this.overlay.remove();
    if (this.panel) this.panel.remove();
  }
}

/**
 * Add comment indicator to a cell element
 * @param {HTMLElement} cellEl - Cell DOM element
 * @param {boolean} hasComments - Whether cell has comments
 */
export function addCommentIndicator(cellEl, hasComments) {
  // Remove existing indicator
  const existing = cellEl.querySelector(`.${CSS_CLASSES.COMMENT_INDICATOR}`);
  if (existing) existing.remove();

  if (!hasComments) return;

  const indicator = document.createElement('div');
  indicator.className = CSS_CLASSES.COMMENT_INDICATOR;
  indicator.style.cssText = `
    position: absolute;
    top: 2px;
    right: 2px;
    width: 0;
    height: 0;
    border-left: ${COMMENT_INDICATOR_SIZE}px solid transparent;
    border-bottom: ${COMMENT_INDICATOR_SIZE}px solid ${COMMENT_INDICATOR_COLOR};
    pointer-events: none;
  `;
  cellEl.style.position = 'relative';
  cellEl.appendChild(indicator);
}

/**
 * Remove comment indicator from a cell element
 * @param {HTMLElement} cellEl - Cell DOM element
 */
export function removeCommentIndicator(cellEl) {
  const existing = cellEl.querySelector(`.${CSS_CLASSES.COMMENT_INDICATOR}`);
  if (existing) existing.remove();
}

/**
 * Check if a cell has comments and update indicator
 * @param {HTMLElement} cellEl - Cell DOM element
 * @param {Array} comments - Array of comments for this cell
 */
export function updateCellCommentIndicator(cellEl, comments) {
  addCommentIndicator(cellEl, comments && comments.length > 0);
}

/**
 * Initialize comment indicators for all cells in a grid
 * @param {HTMLElement} gridEl - Grid container element
 * @param {Object} commentsByCell - Map of cellRef -> comments array
 */
export function initCommentIndicators(gridEl, commentsByCell) {
  const cells = gridEl.querySelectorAll('td[data-cell]');
  cells.forEach(cellEl => {
    const cellRef = cellEl.dataset.cell;
    const comments = commentsByCell[cellRef] || [];
    updateCellCommentIndicator(cellEl, comments);
  });
}

/**
 * Create a comment panel instance and attach to grid
 * @param {Object} options
 * @param {string} options.workbookId - Workbook ID
 * @param {string} options.sheetName - Current sheet name
 * @param {HTMLElement} options.gridEl - Grid container element
 * @param {Function} options.fetchFn - Fetch function
 * @returns {CommentPanel} Comment panel instance
 */
export function createCommentPanel({ workbookId, sheetName, gridEl, fetchFn }) {
  const panel = new CommentPanel({ workbookId, sheetName, fetchFn });
  panel.init();

  // Attach click handler to grid cells
  gridEl.addEventListener('click', async (e) => {
    const cellEl = e.target.closest('td[data-cell]');
    if (!cellEl) return;

    const cellRef = cellEl.dataset.cell;
    const indicator = cellEl.querySelector(`.${CSS_CLASSES.COMMENT_INDICATOR}`);
    
    // Only open panel if cell has comment indicator
    if (indicator) {
      await panel.open(cellRef);
    }
  });

  return panel;
}