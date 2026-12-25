// US0394: CommentsManager for CRUD operations on comment threads.
// Manages threads anchored to document text ranges.

import { CommentThread } from './CommentThread.mjs';

/**
 * Manager for comment threads in a document.
 * Provides CRUD operations and range anchoring.
 */
export class CommentsManager {
  /** @type {Map<string, CommentThread>} Threads indexed by ID */
  #threads;
  /** @type {string} Document ID this manager belongs to */
  #documentId;

  /**
   * Create a new CommentsManager.
   * @param {Object} options
   * @param {string} options.documentId - The document this manager belongs to
   */
  constructor({ documentId }) {
    this.#threads = new Map();
    this.#documentId = documentId;
  }

  /**
   * Get the document ID.
   * @returns {string}
   */
  get documentId() {
    return this.#documentId;
  }

  /**
   * Add a new comment thread at the specified range.
   * @param {Object} range - Text range
   * @param {number} range.start - Start offset
   * @param {number} range.end - End offset
   * @param {string} authorId - Author's user ID
   * @param {string} authorName - Author's display name
   * @param {string} text - Initial comment text
   * @returns {CommentThread} The created thread
   */
  addThread(range, authorId, authorName, text) {
    const thread = new CommentThread({
      authorId,
      authorName,
      rangeStart: range.start,
      rangeEnd: range.end,
    });

    // Add initial comment as first reply
    thread.addReply(authorId, authorName, text);

    this.#threads.set(thread.id, thread);
    return thread;
  }

  /**
   * Get a thread by ID.
   * @param {string} id - Thread ID
   * @returns {CommentThread|undefined} The thread or undefined
   */
  getThread(id) {
    return this.#threads.get(id);
  }

  /**
   * Update a reply within a thread.
   * @param {string} threadId - Thread ID
   * @param {string} replyId - Reply ID
   * @param {string} text - New text
   * @returns {boolean} Whether the reply was updated
   */
  updateReply(threadId, replyId, text) {
    const thread = this.getThread(threadId);
    if (!thread) return false;
    return thread.updateReply(replyId, text);
  }

  /**
   * Delete a thread by ID.
   * @param {string} id - Thread ID
   * @returns {boolean} Whether the thread was deleted
   */
  deleteThread(id) {
    return this.#threads.delete(id);
  }

  /**
   * Resolve a thread.
   * @param {string} id - Thread ID
   * @returns {boolean} Whether the thread was resolved
   */
  resolveThread(id) {
    const thread = this.getThread(id);
    if (!thread) return false;
    thread.resolve();
    return true;
  }

  /**
   * Unresolve a thread.
   * @param {string} id - Thread ID
   * @returns {boolean} Whether the thread was unresolved
   */
  unresolveThread(id) {
    const thread = this.getThread(id);
    if (!thread) return false;
    thread.unresolve();
    return true;
  }

  /**
   * List all threads.
   * @returns {CommentThread[]} Array of all threads
   */
  listThreads() {
    return Array.from(this.#threads.values());
  }

  /**
   * Get threads for a specific range.
   * @param {number} start - Range start offset
   * @param {number} end - Range end offset
   * @returns {CommentThread[]} Threads that intersect the range
   */
  getThreadsForRange(start, end) {
    return this.listThreads().filter(
      (thread) =>
        (start >= thread.rangeStart && start < thread.rangeEnd) ||
        (end > thread.rangeStart && end <= thread.rangeEnd) ||
        (thread.rangeStart >= start && thread.rangeEnd <= end),
    );
  }

  /**
   * Get threads that overlap with the given offset.
   * @param {number} offset - Text offset
   * @returns {CommentThread[]} Overlapping threads
   */
  getThreadsAtOffset(offset) {
    return this.listThreads().filter(
      (thread) => offset >= thread.rangeStart && offset < thread.rangeEnd,
    );
  }

  /**
   * Clear all threads.
   */
  clear() {
    this.#threads.clear();
  }

  /**
   * Serialize all threads to JSON.
   * @returns {Array} Array of thread JSON objects
   */
  toJSON() {
    return this.listThreads().map((t) => t.toJSON());
  }

  /**
   * Create a CommentsManager from JSON data.
   * @param {Object} data - JSON data
   * @param {string} data.documentId - Document ID
   * @param {Array} data.threads - Array of thread JSON objects
   * @returns {CommentsManager} The restored manager
   */
  static fromJSON(data) {
    if (!data || typeof data !== 'object') {
      throw new TypeError('CommentsManager.fromJSON expects an object');
    }

    const manager = new CommentsManager({ documentId: data.documentId });
    const threads = Array.isArray(data.threads) ? data.threads : [];

    for (const threadData of threads) {
      const thread = CommentThread.fromJSON(threadData);
      manager.#threads.set(thread.id, thread);
    }

    return manager;
  }
}

/**
 * Create a CommentsManager for a document.
 * @param {string} documentId - Document ID
 * @returns {CommentsManager} The manager
 */
export function createCommentsManager(documentId) {
  return new CommentsManager({ documentId });
}