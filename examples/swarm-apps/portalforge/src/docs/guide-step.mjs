// US0284: User guide step component (numbered steps with screenshot/video).
//
// Parses :::guide-step blocks from Markdown and renders them as an ordered list
// with CSS-counter-based step badges. Each step can contain text, an annotated
// screenshot (media:img:uuid), and an optional short video clip (media:vid:uuid).
//
// Step numbers are implicit (derived from order in the document), not explicit
// in the syntax. The editor toolbar inserts a template; on save the document
// is re-parsed so CSS counters renumber automatically.

import { parseInline } from './markdown.mjs';

/** Matches the opening of a guide-step block: `:::guide-step` */
const GUIDE_STEP_OPEN_RE = /^:::guide-step\s*$/;

/** Matches the closing of a guide-step block: `:::` */
const GUIDE_STEP_CLOSE_RE = /^:::\s*$/;

/**
 * Parse guide-step blocks from Markdown lines.
 * Returns an array of step nodes with index (0-based), text, and media refs.
 *
 * @param {string[]} lines - Markdown lines
 * @param {number} startIndex - line index to start parsing from
 * @param {number} stepStartIndex - starting step index (for global numbering across multiple calls)
 * @returns {{nodes: DocNode[], nextIndex: number, nextStepIndex: number}} - parsed step nodes, next line index, and next step index
 */
export function parseGuideSteps(lines, startIndex = 0, stepStartIndex = 0) {
  const steps = [];
  let i = startIndex;
  let stepIndex = stepStartIndex;

  // Find the first :::guide-step
  while (i < lines.length && !GUIDE_STEP_OPEN_RE.test(lines[i])) {
    i += 1;
  }

  if (i >= lines.length) {
    return { nodes: [], nextIndex: i, nextStepIndex: stepIndex };
  }

  // Parse consecutive guide-step blocks (allowing blank lines between them)
  while (i < lines.length) {
    // Skip blank lines
    while (i < lines.length && lines[i].trim() === '') {
      i += 1;
    }
    
    if (i >= lines.length || !GUIDE_STEP_OPEN_RE.test(lines[i])) {
      break;
    }

    i += 1; // consume opening :::guide-step
    const stepLines = [];

    // Collect lines until closing :::
    while (i < lines.length && !GUIDE_STEP_CLOSE_RE.test(lines[i])) {
      stepLines.push(lines[i]);
      i += 1;
    }

    if (i < lines.length && GUIDE_STEP_CLOSE_RE.test(lines[i])) {
      i += 1; // consume closing :::
    }

    // Parse the step content
    const stepNode = parseStepContent(stepLines, stepIndex);
    steps.push(stepNode);
    stepIndex += 1;
  }

  return { nodes: steps, nextIndex: i, nextStepIndex: stepIndex };
}

/**
 * Parse the content of a single guide-step block.
 * Extracts text, image refs (media:img:), and video refs (media:vid:).
 *
 * @param {string[]} lines - lines inside the guide-step block
 * @param {number} index - 0-based step index
 * @returns {DocNode} - step AST node
 */
function parseStepContent(lines, index) {
  const textLines = [];
  const mediaRefs = [];

  for (const line of lines) {
    const trimmed = line.trim();

    // Check for media references: ![alt](media:img:uuid) or ![alt](media:vid:uuid)
    const mediaMatch = trimmed.match(/^!\[([^\]]*)\]\((media:(img|vid):[A-Za-z0-9._-]+)\)$/);
    if (mediaMatch) {
      mediaRefs.push({
        alt: mediaMatch[1],
        url: mediaMatch[2],
        kind: mediaMatch[3], // 'img' or 'vid'
      });
    } else if (trimmed !== '') {
      textLines.push(line);
    }
  }

  // Parse inline markdown for the text content
  const textContent = textLines.join('\n').trim();
  const children = textContent ? parseInline(textContent) : [];

  return {
    type: 'guideStep',
    index,
    children,
    media: mediaRefs,
  };
}

/**
 * Render a guide-step AST node to HTML.
 * The step badge number is rendered via CSS counter (::before on .step-badge).
 *
 * @param {DocNode} node - guideStep node
 * @param {object} state - render state (unused for guide steps)
 * @returns {string} HTML for a single <li> element
 */
export function renderGuideStep(node, state) {
  const stepContent = node.children && node.children.length > 0
    ? renderInline(node.children, state)
    : '';

  let mediaHtml = '';
  if (node.media && node.media.length > 0) {
    for (const media of node.media) {
      if (media.kind === 'img') {
        mediaHtml += `<img src="${escapeHtml(media.url)}" alt="${escapeHtml(media.alt)}" class="guide-step-image">`;
      } else if (media.kind === 'vid') {
        mediaHtml += `<video src="${escapeHtml(media.url)}" controls class="guide-step-video"></video>`;
      }
    }
  }

  return (
    '<li class="guide-step">' +
    '<div class="step-badge" aria-hidden="true"></div>' +
    '<div class="step-content">' +
    (stepContent ? `<div class="step-text">${stepContent}</div>` : '') +
    (mediaHtml ? `<div class="step-media">${mediaHtml}</div>` : '') +
    '</div>' +
    '</li>'
  );
}

/**
 * Render inline AST nodes to HTML.
 * @param {DocNode[]} nodes
 * @param {object} state
 * @returns {string}
 */
function renderInline(nodes, state) {
  return nodes.map((node) => renderInlineNode(node, state)).join('');
}

function renderInlineNode(node, state) {
  switch (node.type) {
    case 'text':
      return escapeHtml(node.content);
    case 'strong':
      return `<strong>${renderInline(node.children, state)}</strong>`;
    case 'emphasis':
      return `<em>${renderInline(node.children, state)}</em>`;
    case 'inlineCode':
      return `<code>${escapeHtml(node.content)}</code>`;
    case 'link':
      return `<a href="${escapeHtml(node.url)}">${renderInline(node.children, state)}</a>`;
    case 'image': {
      const ref = parseMediaRef(node.url);
      const src = ref ? defaultMediaUrl(ref.kind, ref.id) : node.url;
      return `<img src="${escapeHtml(src)}" alt="${escapeHtml(node.alt ?? '')}">`;
    }
    case 'media': {
      const src = escapeHtml(node.url ?? '');
      const alt = escapeHtml(node.alt ?? '');
      if (node.mediaType === 'vid') {
        return `<video src="${src}" controls></video>`;
      }
      return `<img src="${src}" alt="${alt}">`;
    }
    default:
      return '';
  }
}

/**
 * Escape HTML special characters.
 * @param {string} value
 * @returns {string}
 */
function escapeHtml(value) {
  const AMP = String.fromCharCode(38);
  const LT = String.fromCharCode(60);
  const GT = String.fromCharCode(62);
  const QUOT = String.fromCharCode(34);
  return String(value)
    .replace(/&/g, AMP + 'amp;')
    .replace(/</g, AMP + 'lt;')
    .replace(/>/g, AMP + 'gt;')
    .replace(/"/g, AMP + 'quot;');
}

/**
 * Parse a media reference URL.
 * @param {string} url
 * @returns {{kind:'img'|'vid', id:string}|null}
 */
function parseMediaRef(url) {
  const match = /^media:(img|vid):([A-Za-z0-9._-]+)$/.exec(String(url ?? '').trim());
  if (!match) return null;
  return { kind: match[1], id: match[2] };
}

/**
 * Default media URL when library has no explicit URL.
 * @param {'img'|'vid'} kind
 * @param {string} id
 * @returns {string}
 */
function defaultMediaUrl(kind, id) {
  return `/media/${kind}/${id}`;
}

/**
 * Render all guide steps as an ordered list.
 * @param {DocNode[]} steps - array of guideStep nodes
 * @param {object} state - render state
 * @returns {string} HTML for <ol class="guide">...</ol>
 */
export function renderGuideSteps(steps, state) {
  if (!steps || steps.length === 0) return '';
  const itemsHtml = steps.map((step) => renderGuideStep(step, state)).join('');
  return `<ol class="guide">${itemsHtml}</ol>`;
}

/**
 * Serialize a guideStep node back to Markdown.
 * @param {DocNode} node
 * @returns {string}
 */
export function serializeGuideStep(node) {
  const lines = [':::guide-step'];

  // Serialize text content
  if (node.children && node.children.length > 0) {
    lines.push(serializeInline(node.children));
  }

  // Serialize media refs
  if (node.media && node.media.length > 0) {
    for (const media of node.media) {
      lines.push(`![${media.alt}](${media.url})`);
    }
  }

  lines.push(':::');
  return lines.join('\n');
}

function serializeInline(nodes) {
  return nodes
    .map((node) => {
      switch (node.type) {
        case 'text':
          return node.content;
        case 'strong':
          return `**${serializeInline(node.children)}**`;
        case 'emphasis':
          return `*${serializeInline(node.children)}*`;
        case 'inlineCode':
          return `\`${node.content}\``;
        case 'link':
          return `[${serializeInline(node.children)}](${node.url})`;
        case 'image':
          return `![${node.alt ?? ''}](${node.url})`;
        case 'media':
          return `![${node.alt ?? ''}](media:${node.mediaType}:${node.id})`;
        default:
          return '';
      }
    })
    .join('');
}

export default { parseGuideSteps, renderGuideSteps, renderGuideStep, serializeGuideStep };