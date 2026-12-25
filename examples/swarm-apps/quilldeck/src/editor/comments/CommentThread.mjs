// US0394: CommentThread class for document comments.
// Represents a threaded comment anchored to a text range.

/**
 * Generate a unique comment ID.
 * @returns {string} A unique identifier
 */
function generateId() {
  return `comment-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
}

/**
 * A comment thread anchored to a text range in a document.
 * Supports replies, resolution status, and author information.
 */
export class CommentThread {
  /** @type {string} Unique identifier for this thread */
  id;
  /** @type {string} Author's user ID */
  authorId;
  /** @type {string} Author's display name */
  authorName;
  /** @type {Date} When the thread was created */
  createdAt;
  /** @type {Date} When the thread was last updated */
  updatedAt;
  /** @type {number} Start offset in document text */
  rangeStart;
  /** @type {number} End offset in document text */
  rangeEnd;
  /** @type {Array<{id: string, authorId: string, authorName: string, text: string, createdAt: Date}>} Replies to this thread */
  replies;
  /** @type {boolean} Whether this thread is resolved */
  resolved;

  /**
   * Create a new CommentThread.
   * @param {Object} options
   * @param {string} options.authorId - Author's user ID
   * @param {string} options.authorName - Author's display name
   * @param {number} options.rangeStart - Start offset in document
   * @param {number} options.rangeEnd - End offset in document
   * @param {string} [options.id] - Optional ID (auto-generated if not provided)
   * @param {Date} [options.createdAt] - Creation date (defaults to now)
   * @param {Date} [options.updatedAt] - Update date (defaults to now)
   * @param {Array} [options.replies] - Initial replies
   * @param {boolean} [options.resolved] - Resolution status (default false)
   */
  constructor({
    authorId,
    authorName,
    rangeStart,
    rangeEnd,
    id,
    createdAt,
    updatedAt,
    replies,
    resolved,
  }) {
    this.id = id ?? generateId();
    this.authorId = authorId;
    this.authorName = authorName;
    this.rangeStart = rangeStart;
    this.rangeEnd = rangeEnd;
    this.createdAt = createdAt ?? new Date();
    this.updatedAt = updatedAt ?? new Date();
    this.replies = replies ?? [];
    this.resolved = resolved ?? false;
  }

  /**
   * Serialize the thread to a JSON-compatible object.
   * @returns {Object} JSON representation
   */
  toJSON() {
    return {
      id: this.id,
      authorId: this.authorId,
      authorName: this.authorName,
      createdAt: this.createdAt.toISOString(),
      updatedAt: this.updatedAt.toISOString(),
      rangeStart: this.rangeStart,
      rangeEnd: this.rangeEnd,
      replies: this.replies.map((reply) => ({
        id: reply.id,
        authorId: reply.authorId,
        authorName: reply.authorName,
        text: reply.text,
        createdAt: reply.createdAt.toISOString(),
      })),
      resolved: this.resolved,
    };
  }

  /**
   * Create a CommentThread from a JSON object.
   * @param {Object} data - JSON data
   * @returns {CommentThread} The restored thread
   */
  static fromJSON(data) {
    if (!data || typeof data !== 'object') {
      throw new TypeError('CommentThread.fromJSON expects an object');
    }

    const replies = (data.replies ?? []).map((reply) => ({
      id: reply.id,
      authorId: reply.authorId,
      authorName: reply.authorName,
      text: reply.text,
      createdAt: new Date(reply.createdAt),
    }));

    return new CommentThread({
      id: data.id,
      authorId: data.authorId,
      authorName: data.authorName,
      createdAt: new Date(data.createdAt),
      updatedAt: new Date(data.updatedAt),
      rangeStart: data.rangeStart,
      rangeEnd: data.rangeEnd,
      replies,
      resolved: data.resolved ?? false,
    });
  }

  /**
   * Add a reply to this thread.
   * @param {string} authorId - Reply author's user ID
   * @param {string} authorName - Reply author's display name
   * @param {string} text - Reply text
   * @returns {Object} The created reply
   */
  addReply(authorId, authorName, text) {
    const reply = {
      id: generateId(),
      authorId,
      authorName,
      text,
      createdAt: new Date(),
    };
    this.replies.push(reply);
    this.updatedAt = new Date();
    return reply;
  }

  /**
   * Find a reply by ID.
   * @param {string} replyId - Reply ID
   * @returns {Object|undefined} The reply or undefined
   */
  findReply(replyId) {
    return this.replies.find((r) => r.id === replyId);
  }

  /**
   * Update a reply's text.
   * @param {string} replyId - Reply ID
   * @param {string} text - New text
   * @returns {boolean} Whether the reply was found and updated
   */
  updateReply(replyId, text) {
    const reply = this.findReply(replyId);
    if (reply) {
      reply.text = text;
      this.updatedAt = new Date();
      return true;
    }
    return false;
  }

  /**
   * Delete a reply by ID.
   * @param {string} replyId - Reply ID
   * @returns {boolean} Whether the reply was found and deleted
   */
  deleteReply(replyId) {
    const index = this.replies.findIndex((r) => r.id === replyId);
    if (index >= 0) {
      this.replies.splice(index, 1);
      this.updatedAt = new Date();
      return true;
    }
    return false;
  }

  /**
   * Mark the thread as resolved.
   */
  resolve() {
    this.resolved = true;
    this.updatedAt = new Date();
  }

  /**
   * Mark the thread as unresolved.
   */
  unresolve() {
    this.resolved = false;
    this.updatedAt = new Date();
  }
}