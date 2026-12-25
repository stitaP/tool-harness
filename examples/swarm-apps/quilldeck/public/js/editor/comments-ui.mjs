// US0394: Comments UI module for inline markers.
// Renders highlighted ranges for comment threads.

import { CommentsManager } from '../../../src/editor/comments/CommentsManager.mjs';

/**
 * Author colour palette for comment markers.
 * Each author gets a unique colour based on their ID hash.
 */
const AUTHOR_COLOURS = [
  '#e3f2fd', // light blue
  '#ffebee', // light red
  '#f3e5f5', // light purple
  '#e8f5e9', // light green
  '#fff3e0', // light orange
  '#fce4ec', // light pink
  '#f1f8e9', // light lime
  '#e0f7fa', // light cyan
];

/**
 * Get a deterministic colour for an author.
 * @param {string} authorId - Author's user ID
 * @returns {string} CSS colour
 */
export function getAuthorColour(authorId) {
  let hash = 0;
  for (let i = 0; i < authorId.length; i++) {
    hash = (hash << 5) - hash + authorId.charCodeAt(i);
    hash |= 0; // Convert to 32bit integer
  }
  const index = Math.abs(hash) % AUTHOR_COLOURS.length;
  return AUTHOR_COLOURS[index];
}

/**
 * Get a border colour for an author (darker variant).
 * @param {string} authorId - Author's user ID
 * @returns {string} CSS colour
 */
export function getAuthorBorderColour(authorId) {
  const bg = getAuthorColour(authorId);
  // Darken the background colour for the border
  const rgb = hexToRgb(bg);
  const darker = rgbToHex(
    Math.max(0, rgb.r * 0.6),
    Math.max(0, rgb.g * 0.6),
    Math.max(0, rgb.b * 0.6),
  );
  return darker;
}

/**
 * Convert hex colour to RGB.
 * @param {string} hex - Hex colour string
 * @returns {{r: number, g: number, b: number}} RGB object
 */
function hexToRgb(hex) {
  const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  return result
    ? {
        r: parseInt(result[1], 16),
        g: parseInt(result[2], 16),
        b: parseInt(result[3], 16),
      }
    : { r: 0, g: 0, b: 0 };
}

/**
 * Convert RGB to hex colour.
 * @param {number} r - Red (0-255)
 * @param {number} g - Green (0-255)
 * @param {number} b - Blue (0-255)
 * @returns {string} Hex colour string
 */
function rgbToHex(r, g, b) {
  return (
    '#' +
    [r, g, b]
      .map((x) => x.toString(16).padStart(2, '0'))
      .join('')
  );
}

/**
 * Render inline markers for all comment threads.
 * @param {CommentsManager} manager - The comments manager
 * @param {HTMLElement} surface - The document surface element
 * @param {string} documentText - The full document text for offset calculation
 */
export function renderInlineMarkers(manager, surface, documentText) {
  // Remove existing markers
  clearInlineMarkers(surface);

  const threads = manager.listThreads();
  if (threads.length === 0) return;

  // Find all text nodes in the surface
  const textNodes = getTextNodes(surface);

  // For each thread, find the range and add a marker
  for (const thread of threads) {
    addThreadMarker(thread, textNodes, surface, documentText);
  }
}

/**
 * Clear all existing comment markers from the surface.
 * @param {HTMLElement} surface - The document surface element
 */
export function clearInlineMarkers(surface) {
  const existing = surface.querySelectorAll('.comment-marker');
  existing.forEach((el) => el.remove());
}

/**
 * Get all text nodes within an element.
 * @param {HTMLElement} element - The element to search
 * @returns {Node[]} Array of text nodes
 */
function getTextNodes(element) {
  const textNodes = [];
  const walker = document.createTreeWalker(
    element,
    NodeFilter.SHOW_TEXT,
    null,
    false,
  );

  let node;
  while ((node = walker.nextNode())) {
    textNodes.push(node);
  }

  return textNodes;
}

/**
 * Add a marker for a comment thread.
 * @param {CommentThread} thread - The thread to mark
 * @param {Node[]} textNodes - Array of text nodes
 * @param {HTMLElement} surface - The document surface
 * @param {string} documentText - Full document text
 */
function addThreadMarker(thread, textNodes, surface, documentText) {
  const startOffset = thread.rangeStart;
  const endOffset = thread.rangeEnd;

  if (startOffset < 0 || endOffset <= startOffset) return;

  // Find the text node and position for the start
  let currentOffset = 0;
  let startNode = null;
  let startPos = 0;
  let endNode = null;
  let endPos = 0;

  for (const node of textNodes) {
    const nodeLength = node.textContent.length;

    if (startNode === null && currentOffset + nodeLength > startOffset) {
      startNode = node;
      startPos = startOffset - currentOffset;
    }

    if (endNode === null && currentOffset + nodeLength >= endOffset) {
      endNode = node;
      endPos = endOffset - currentOffset;
      break;
    }

    currentOffset += nodeLength;
  }

  if (!startNode || !endNode) return;

  // Create the marker span
  const marker = createMarkerElement(thread);

  // Wrap the text
  wrapRange(startNode, startPos, endNode, endPos, marker);
}

/**
 * Create a marker element for a thread.
 * @param {CommentThread} thread - The thread
 * @returns {HTMLSpanElement} The marker element
 */
function createMarkerElement(thread) {
  const marker = document.createElement('span');
  marker.className = 'comment-marker';
  marker.dataset.commentId = thread.id;
  marker.dataset.authorId = thread.authorId;

  const bgColour = getAuthorColour(thread.authorId);
  const borderColour = getAuthorBorderColour(thread.authorId);

  marker.style.backgroundColor = `${bgColour}80`; // 50% opacity
  marker.style.borderBottom = `2px solid ${borderColour}`;
  marker.style.borderRadius = '2px';
  marker.style.cursor = 'pointer';
  marker.style.padding = '1px 2px';
  marker.style.margin = '0 1px';
  marker.style.borderRadius = '3px';

  // Add click handler (logs thread ID, sidebar opening deferred)
  marker.addEventListener('click', (event) => {
    event.stopPropagation();
    console.log(`Comment thread ${thread.id} clicked`);
    // TODO: Open sidebar with thread details
  });

  return marker;
}

/**
 * Wrap a range of text with a marker.
 * @param {Text} startNode - Starting text node
 * @param {number} startOffset - Start offset in node
 * @param {Text} endNode - Ending text node
 * @param {number} endOffset - End offset in node
 * @param {HTMLSpanElement} marker - The marker element
 */
function wrapRange(startNode, startOffset, endNode, endOffset, marker) {
  // If same node, split and wrap
  if (startNode === endNode) {
    const text = startNode.textContent;
    const before = text.slice(0, startOffset);
    const middle = text.slice(startOffset, endOffset);
    const after = text.slice(endOffset);

    if (before) {
      const beforeNode = document.createTextNode(before);
      startNode.parentNode.insertBefore(beforeNode, startNode);
    }

    const wrapped = marker.cloneNode();
    wrapped.textContent = middle;
    startNode.parentNode.insertBefore(wrapped, startNode);

    if (after) {
      const afterNode = document.createTextNode(after);
      startNode.parentNode.insertBefore(afterNode, wrapped.nextSibling);
    }

    startNode.remove();
    return;
  }

  // Different nodes - wrap start portion
  const startText = startNode.textContent.slice(startOffset);
  const startBefore = startNode.textContent.slice(0, startOffset);

  if (startBefore) {
    const beforeNode = document.createTextNode(startBefore);
    startNode.parentNode.insertBefore(beforeNode, startNode);
  }

  const startMarker = marker.cloneNode();
  startMarker.textContent = startText;
  startNode.parentNode.insertBefore(startMarker, startNode);
  startNode.remove();

  // For end node, wrap the end portion
  const endText = endNode.textContent.slice(0, endOffset);
  const endAfter = endNode.textContent.slice(endOffset);

  const endMarker = marker.cloneNode();
  endMarker.textContent = endText;
  endNode.parentNode.insertBefore(endMarker, endNode);

  if (endAfter) {
    const afterNode = document.createTextNode(endAfter);
    endNode.parentNode.insertBefore(afterNode, endMarker.nextSibling);
  }

  endNode.remove();
}

/**
 * Update marker style for a resolved thread.
 * @param {string} threadId - Thread ID
 * @param {HTMLElement} surface - The document surface
 */
export function updateResolvedMarker(threadId, surface) {
  const marker = surface.querySelector(`.comment-marker[data-comment-id="${threadId}"]`);
  if (marker) {
    marker.style.textDecoration = 'line-through';
    marker.style.opacity = '0.6';
  }
}

/**
 * Remove marker for a resolved thread.
 * @param {string} threadId - Thread ID
 * @param {HTMLElement} surface - The document surface
 */
export function removeResolvedMarker(threadId, surface) {
  const marker = surface.querySelector(`.comment-marker[data-comment-id="${threadId}"]`);
  if (marker) {
    marker.style.textDecoration = 'none';
    marker.style.opacity = '1';
  }
}

export default {
  renderInlineMarkers,
  clearInlineMarkers,
  getAuthorColour,
  getAuthorBorderColour,
  updateResolvedMarker,
  removeResolvedMarker,
};