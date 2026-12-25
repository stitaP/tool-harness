// US0323: Application overview generation from exploration report
// Takes an exploration report, prompts an AI agent to synthesize an overview,
// and returns {overviewMarkdown, citations[]} with validated citations.

import { buildOverviewMessages } from './prompts/overview-prompt.mjs';
import { updateUsage } from '../db/ai-agents.mjs';

/**
 * Count words in a string.
 * @param {string} text
 * @returns {number}
 */
function countWords(text) {
  return text.split(/\s+/).filter(w => w.length > 0).length;
}

/**
 * Extract citations from markdown text.
 * Looks for [source: URL] patterns.
 * @param {string} markdown
 * @returns {string[]} Array of URLs found in citations
 */
function extractCitations(markdown) {
  const citations = [];
  const pattern = /\[source:\s*([^\]]+)\]/gi;
  let match;
  while ((match = pattern.exec(markdown)) !== null) {
    citations.push(match[1].trim());
  }
  return citations;
}

/**
 * Validate that all citations exist in the report's visited URLs.
 * @param {string[]} citations - URLs extracted from the markdown
 * @param {string[]} visitedUrls - URLs from the exploration report
 * @returns {boolean} True if all citations are valid
 */
function validateCitations(citations, visitedUrls) {
  const urlSet = new Set(visitedUrls);
  for (const citation of citations) {
    if (!urlSet.has(citation)) {
      return false;
    }
  }
  return true;
}

/**
 * Parse markdown response and extract sections.
 * @param {string} markdown
 * @returns {Object} Parsed sections
 */
function parseMarkdownSections(markdown) {
  const sections = {};
  const sectionPattern = /^##\s+(.+)$/gm;
  let match;
  let lastSection = null;
  let lastIndex = 0;

  while ((match = sectionPattern.exec(markdown)) !== null) {
    if (lastSection && match.index > lastIndex) {
      sections[lastSection] = markdown.slice(lastIndex, match.index).trim();
    }
    lastSection = match[1].trim();
    lastIndex = match.index;
  }

  // Add the last section
  if (lastSection && lastIndex < markdown.length) {
    sections[lastSection] = markdown.slice(lastIndex).trim();
  }

  return sections;
}

/**
 * Generate an application overview from an exploration report.
 * 
 * @param {Object} options
 * @param {Object} options.report - Exploration report from exploreClientApp
 * @param {Object} options.agent - Agent object with complete() or chat() method
 * @param {string} [options.language='English'] - Output language
 * @param {Object} [options.db] - Database instance for usage tracking
 * @returns {Promise<{overviewMarkdown: string, citations: string[]}>}
 * @throws {Error} If citation validation fails or agent call fails
 */
export async function generateOverview({ report, agent, language = 'English', db }) {
  // Validate inputs
  if (!report) {
    throw new Error('report is required');
  }
  if (!agent) {
    throw new Error('agent is required');
  }

  // Build the prompt messages
  const messages = buildOverviewMessages({ report, language });

  // Call the agent
  let response;
  let tokensUsed = 0;

  if (typeof agent.complete === 'function') {
    // OpenAI-compatible agent with complete() method
    response = await agent.complete({ messages });
    // Estimate tokens (response.choices[0].message.content is the markdown)
    tokensUsed = response.usage?.total_tokens || 0;
  } else if (typeof agent.chat === 'function') {
    // Agent with chat() method
    response = await agent.chat({ messages });
    tokensUsed = response.usage?.total_tokens || 0;
  } else {
    throw new Error('Agent must have complete() or chat() method');
  }

  // Extract the markdown content
  let markdown;
  if (response.choices && response.choices[0]?.message?.content) {
    markdown = response.choices[0].message.content;
  } else if (response.content) {
    markdown = response.content;
  } else {
    throw new Error('Invalid agent response format');
  }

  // Strip optional code fences if present
  // Handle content that may start with newline before the fence
  const fenceMatch = markdown.match(/```\w*\n([\s\S]*?)\n?```/);
  if (fenceMatch) {
    markdown = fenceMatch[1];
  }

  // Extract and validate citations
  const citations = extractCitations(markdown);
  const visitedUrls = report.visitedUrls || [];
  
  if (!validateCitations(citations, visitedUrls)) {
    const invalidCitations = citations.filter(c => !visitedUrls.includes(c));
    throw new Error(`Invalid citations found: ${invalidCitations.join(', ')}`);
  }

  // Validate word count
  const wordCount = countWords(markdown);
  if (wordCount >= 2000) {
    throw new Error(`Overview exceeds 2000 words (${wordCount} words)`);
  }

  // Record token usage if db is provided
  if (db && agent.id && tokensUsed > 0) {
    updateUsage(db, agent.id, tokensUsed);
  }

  return { overviewMarkdown: markdown, citations };
}

export default generateOverview;