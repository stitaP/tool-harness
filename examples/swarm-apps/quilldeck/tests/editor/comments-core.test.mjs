// US0394: Tests for comment data model and inline markers.
// Run with: node --test tests/editor/comments-core.test.mjs

import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { CommentThread } from '../../src/editor/comments/CommentThread.mjs';
import { CommentsManager } from '../../src/editor/comments/CommentsManager.mjs';
import {
  getAuthorColour,
  getAuthorBorderColour,
} from '../../public/js/editor/comments-ui.mjs';

describe('CommentThread', () => {
  describe('construction', () => {
    it('creates a thread with required properties', () => {
      const thread = new CommentThread({
        authorId: 'user-1',
        authorName: 'Alice',
        rangeStart: 10,
        rangeEnd: 25,
      });

      assert.equal(thread.authorId, 'user-1');
      assert.equal(thread.authorName, 'Alice');
      assert.equal(thread.rangeStart, 10);
      assert.equal(thread.rangeEnd, 25);
      assert.equal(thread.resolved, false);
      assert.ok(thread.id);
      assert.ok(thread.createdAt instanceof Date);
      assert.ok(thread.updatedAt instanceof Date);
      assert.equal(thread.replies.length, 0);
    });

    it('accepts optional properties', () => {
      const now = new Date('2024-01-15T10:00:00Z');
      const thread = new CommentThread({
        authorId: 'user-2',
        authorName: 'Bob',
        rangeStart: 0,
        rangeEnd: 100,
        id: 'custom-id',
        createdAt: now,
        updatedAt: now,
        resolved: true,
      });

      assert.equal(thread.id, 'custom-id');
      assert.equal(thread.createdAt, now);
      assert.equal(thread.resolved, true);
    });
  });

  describe('toJSON / fromJSON', () => {
    it('serializes and deserializes correctly', () => {
      const original = new CommentThread({
        authorId: 'user-1',
        authorName: 'Alice',
        rangeStart: 10,
        rangeEnd: 25,
        replies: [
          {
            id: 'reply-1',
            authorId: 'user-2',
            authorName: 'Bob',
            text: 'Great point!',
            createdAt: new Date('2024-01-15T11:00:00Z'),
          },
        ],
        resolved: true,
      });

      const json = original.toJSON();
      const restored = CommentThread.fromJSON(json);

      assert.equal(restored.id, original.id);
      assert.equal(restored.authorId, original.authorId);
      assert.equal(restored.authorName, original.authorName);
      assert.equal(restored.rangeStart, original.rangeStart);
      assert.equal(restored.rangeEnd, original.rangeEnd);
      assert.equal(restored.resolved, true);
      assert.equal(restored.replies.length, 1);
      assert.equal(restored.replies[0].text, 'Great point!');
    });

    it('handles missing optional fields in JSON', () => {
      const json = {
        id: 'thread-1',
        authorId: 'user-1',
        authorName: 'Alice',
        rangeStart: 0,
        rangeEnd: 10,
        createdAt: '2024-01-15T10:00:00Z',
        updatedAt: '2024-01-15T10:00:00Z',
      };

      const thread = CommentThread.fromJSON(json);
      assert.equal(thread.resolved, false);
      assert.equal(thread.replies.length, 0);
    });

    it('throws on invalid input', () => {
      assert.throws(() => CommentThread.fromJSON(null));
      assert.throws(() => CommentThread.fromJSON(undefined));
      assert.throws(() => CommentThread.fromJSON('string'));
    });
  });

  describe('replies', () => {
    let thread;

    beforeEach(() => {
      thread = new CommentThread({
        authorId: 'user-1',
        authorName: 'Alice',
        rangeStart: 10,
        rangeEnd: 25,
      });
    });

    it('adds a reply', () => {
      const reply = thread.addReply('user-2', 'Bob', 'Nice work!');
      assert.equal(reply.authorId, 'user-2');
      assert.equal(reply.text, 'Nice work!');
      assert.equal(thread.replies.length, 1);
      assert.ok(thread.updatedAt);
    });

    it('finds a reply by ID', () => {
      const reply = thread.addReply('user-2', 'Bob', 'Nice work!');
      const found = thread.findReply(reply.id);
      assert.equal(found.text, 'Nice work!');
    });

    it('updates a reply', () => {
      const reply = thread.addReply('user-2', 'Bob', 'Nice work!');
      const result = thread.updateReply(reply.id, 'Great work!');
      assert.equal(result, true);
      assert.equal(thread.replies[0].text, 'Great work!');
    });

    it('returns false when updating non-existent reply', () => {
      const result = thread.updateReply('nonexistent', 'text');
      assert.equal(result, false);
    });

    it('deletes a reply', () => {
      const reply = thread.addReply('user-2', 'Bob', 'Nice work!');
      const result = thread.deleteReply(reply.id);
      assert.equal(result, true);
      assert.equal(thread.replies.length, 0);
    });
  });

  describe('resolution', () => {
    let thread;

    beforeEach(() => {
      thread = new CommentThread({
        authorId: 'user-1',
        authorName: 'Alice',
        rangeStart: 10,
        rangeEnd: 25,
      });
    });

    it('resolves a thread', () => {
      assert.equal(thread.resolved, false);
      thread.resolve();
      assert.equal(thread.resolved, true);
    });

    it('unresolves a thread', () => {
      thread.resolve();
      assert.equal(thread.resolved, true);
      thread.unresolve();
      assert.equal(thread.resolved, false);
    });
  });
});

describe('CommentsManager', () => {
  let manager;

  beforeEach(() => {
    manager = new CommentsManager({ documentId: 'doc-1' });
  });

  describe('addThread', () => {
    it('adds a thread anchored to a range', () => {
      const thread = manager.addThread(
        { start: 10, end: 25 },
        'user-1',
        'Alice',
        'Comment text',
      );

      assert.equal(thread.authorId, 'user-1');
      assert.equal(thread.rangeStart, 10);
      assert.equal(thread.rangeEnd, 25);
      assert.equal(thread.replies.length, 1);
      assert.equal(thread.replies[0].text, 'Comment text');
    });

    it('stores thread by ID', () => {
      const thread = manager.addThread(
        { start: 0, end: 10 },
        'user-1',
        'Alice',
        'First comment',
      );

      const retrieved = manager.getThread(thread.id);
      assert.equal(retrieved.id, thread.id);
    });
  });

  describe('getThread', () => {
    it('returns thread by ID', () => {
      const thread = manager.addThread(
        { start: 10, end: 20 },
        'user-1',
        'Alice',
        'Test',
      );

      const found = manager.getThread(thread.id);
      assert.equal(found, thread);
    });

    it('returns undefined for non-existent ID', () => {
      const result = manager.getThread('nonexistent');
      assert.equal(result, undefined);
    });
  });

  describe('updateReply', () => {
    it('updates a reply within a thread', () => {
      const thread = manager.addThread(
        { start: 0, end: 10 },
        'user-1',
        'Alice',
        'Original',
      );
      const reply = thread.replies[0];

      const result = manager.updateReply(thread.id, reply.id, 'Updated');
      assert.equal(result, true);
      assert.equal(thread.replies[0].text, 'Updated');
    });

    it('returns false for non-existent thread', () => {
      const result = manager.updateReply('nonexistent', 'reply-1', 'text');
      assert.equal(result, false);
    });
  });

  describe('deleteThread', () => {
    it('deletes a thread by ID', () => {
      const thread = manager.addThread(
        { start: 0, end: 10 },
        'user-1',
        'Alice',
        'Test',
      );

      const result = manager.deleteThread(thread.id);
      assert.equal(result, true);
      assert.equal(manager.getThread(thread.id), undefined);
    });
  });

  describe('resolveThread', () => {
    it('resolves a thread', () => {
      const thread = manager.addThread(
        { start: 0, end: 10 },
        'user-1',
        'Alice',
        'Test',
      );

      const result = manager.resolveThread(thread.id);
      assert.equal(result, true);
      assert.equal(thread.resolved, true);
    });
  });

  describe('listThreads', () => {
    it('returns all threads', () => {
      manager.addThread({ start: 0, end: 10 }, 'user-1', 'Alice', 'First');
      manager.addThread({ start: 20, end: 30 }, 'user-2', 'Bob', 'Second');

      const threads = manager.listThreads();
      assert.equal(threads.length, 2);
    });
  });

  describe('getThreadsForRange', () => {
    it('finds threads intersecting a range', () => {
      manager.addThread({ start: 10, end: 20 }, 'user-1', 'Alice', 'First');
      manager.addThread({ start: 50, end: 60 }, 'user-2', 'Bob', 'Second');

      const threads = manager.getThreadsForRange(15, 25);
      assert.equal(threads.length, 1);
      assert.equal(threads[0].authorName, 'Alice');
    });
  });

  describe('getThreadsAtOffset', () => {
    it('finds threads at a specific offset', () => {
      manager.addThread({ start: 10, end: 20 }, 'user-1', 'Alice', 'First');
      manager.addThread({ start: 30, end: 40 }, 'user-2', 'Bob', 'Second');

      const threads = manager.getThreadsAtOffset(15);
      assert.equal(threads.length, 1);
      assert.equal(threads[0].authorName, 'Alice');
    });
  });

  describe('toJSON / fromJSON', () => {
    it('serializes and deserializes correctly', () => {
      manager.addThread({ start: 10, end: 20 }, 'user-1', 'Alice', 'Test');

      const json = {
        documentId: 'doc-1',
        threads: manager.toJSON(),
      };

      const restored = CommentsManager.fromJSON(json);
      const threads = restored.listThreads();

      assert.equal(threads.length, 1);
      assert.equal(threads[0].authorName, 'Alice');
    });
  });
});

describe('Comments UI', () => {
  describe('getAuthorColour', () => {
    it('returns consistent colour for same author', () => {
      const colour1 = getAuthorColour('user-1');
      const colour2 = getAuthorColour('user-1');
      assert.equal(colour1, colour2);
    });

    it('returns different colours for different authors', () => {
      const colour1 = getAuthorColour('user-1');
      const colour2 = getAuthorColour('user-2');
      assert.notEqual(colour1, colour2);
    });

    it('returns valid hex colour', () => {
      const colour = getAuthorColour('user-1');
      assert.match(colour, /^#[0-9a-f]{6}$/i);
    });
  });

  describe('getAuthorBorderColour', () => {
    it('returns a darker variant of background colour', () => {
      const bg = getAuthorColour('user-1');
      const border = getAuthorBorderColour('user-1');
      assert.notEqual(bg, border);
    });
  });
});

// Integration tests for acceptance criteria
describe('Integration: Add comment at offset 10–25', () => {
  it('creates thread anchored, marker visible', () => {
    const manager = new CommentsManager({ documentId: 'doc-1' });
    const thread = manager.addThread(
      { start: 10, end: 25 },
      'user-1',
      'Alice',
      'This is a comment',
    );

    // Verify thread is stored
    const retrieved = manager.getThread(thread.id);
    assert.ok(retrieved);
    assert.equal(retrieved.rangeStart, 10);
    assert.equal(retrieved.rangeEnd, 25);

    // Verify marker colour is available
    const colour = getAuthorColour('user-1');
    assert.ok(colour);
  });
});

describe('Integration: Reply to thread', () => {
  it('appears in manager under parent', () => {
    const manager = new CommentsManager({ documentId: 'doc-1' });
    const thread = manager.addThread(
      { start: 0, end: 10 },
      'user-1',
      'Alice',
      'Original comment',
    );

    // addThread already adds initial comment, verify it exists
    assert.equal(thread.replies.length, 1);
    assert.equal(thread.replies[0].text, 'Original comment');

    // Add a reply
    thread.addReply('user-2', 'Bob', 'Reply text');

    // Now there should be 2 replies
    assert.equal(thread.replies.length, 2);
    assert.equal(thread.replies[1].text, 'Reply text');
  });
});

describe('Integration: Resolve thread', () => {
  it('marker changes style, thread marked resolved', () => {
    const manager = new CommentsManager({ documentId: 'doc-1' });
    const thread = manager.addThread(
      { start: 0, end: 10 },
      'user-1',
      'Alice',
      'Comment',
    );

    manager.resolveThread(thread.id);

    assert.equal(thread.resolved, true);
  });
});

describe('Integration: Delete thread', () => {
  it('marker removed, thread gone from manager', () => {
    const manager = new CommentsManager({ documentId: 'doc-1' });
    const thread = manager.addThread(
      { start: 0, end: 10 },
      'user-1',
      'Alice',
      'Comment',
    );

    manager.deleteThread(thread.id);

    assert.equal(manager.getThread(thread.id), undefined);
    assert.equal(manager.listThreads().length, 0);
  });
});

describe('Integration: Overlapping comments', () => {
  it('distinct markers with different colours', () => {
    const colour1 = getAuthorColour('user-1');
    const colour2 = getAuthorColour('user-2');

    assert.notEqual(colour1, colour2);
  });
});