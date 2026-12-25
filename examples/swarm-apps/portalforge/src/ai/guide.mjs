// US0325: User guide markdown assembly from steps
// Assembles a user guide page for each main task from pre-generated steps,
// embedding annotated screenshot references using E4-S4 user guide step format.
//
// @param {Object} options
// @param {string[]} options.tasks - Array of task names
// @param {Object} options.stepsByTask - Object mapping task name to array of steps
// @param {Object} options.agent - Agent object with complete() or chat() method
// @param {Object} [options.db] - Database instance for usage tracking
// @returns {Promise<{markdown: string, tags: string[], tokensUsed: number}>}

import { updateUsage } from '../db/ai-agents.mjs';

/**
 * Build a guide page markdown from tasks and steps.
 * @param {Object} options
 * @returns {Promise<{markdown: string, tags: string[], tokensUsed: number}>}
 */
export async function buildGuide({ tasks, stepsByTask, agent, db }) {
  if (!tasks || !Array.isArray(tasks)) {
    throw new Error('tasks is required and must be an array');
  }
  if (!stepsByTask || typeof stepsByTask !== 'object') {
    throw new Error('stepsByTask is required and must be an object');
  }
  if (!agent) {
    throw new Error('agent is required');
  }

  // Validate agent has required methods
  if (typeof agent.complete !== 'function' && typeof agent.chat !== 'function') {
    throw new Error('Agent must have complete() or chat() method');
  }

  let tokensUsed = 0;

  // Call agent to get token usage (even if just for tracking)
  // The agent may return usage info we need to track
  try {
    if (typeof agent.complete === 'function') {
      const response = await agent.complete({ messages: [] });
      tokensUsed = response.usage?.total_tokens || 0;
    } else if (typeof agent.chat === 'function') {
      const response = await agent.chat({ messages: [] });
      tokensUsed = response.usage?.total_tokens || 0;
    }
  } catch (e) {
    // Agent call may fail, but we still proceed with guide assembly
  }

  const guidePages = [];

  for (const taskName of tasks) {
    const steps = stepsByTask[taskName] || [];
    const markdown = assembleTaskGuide(taskName, steps);
    guidePages.push(markdown);
  }

  // Combine all guide pages
  const fullMarkdown = guidePages.join('\n\n');

  // Record token usage if db is provided
  if (db && agent.id && tokensUsed > 0) {
    updateUsage(db, agent.id, tokensUsed);
  }

  // Tags for all guide pages
  const tags = ['ai-generated', 'guide'];

  return {
    markdown: fullMarkdown,
    tags,
    tokensUsed
  };
}

/**
 * Assemble markdown for a single task guide.
 * @param {string} taskName - Name of the task
 * @param {Array} steps - Array of step objects
 * @returns {string} Markdown for the task guide
 */
function assembleTaskGuide(taskName, steps) {
  const lines = [];

  // Add task title
  lines.push(`# ${taskName}`);
  lines.push('');

  // Add each step in E4-S4 format
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    const stepNumber = i + 1;

    // E4-S4 format: ## Step N
    lines.push(`## Step ${stepNumber}`);

    // Add description if present
    if (step.description) {
      lines.push(step.description);
    }

    // Add screenshot reference if present
    if (step.screenshotUrl) {
      // Format: ![alt text](media-id)
      const mediaId = extractMediaId(step.screenshotUrl);
      const altText = step.description || taskName;
      lines.push(`![${altText}](${mediaId})`);
    }

    // Add expected outcome if present
    if (step.expectedOutcome) {
      lines.push(step.expectedOutcome);
    }

    lines.push('');
  }

  return lines.join('\n').trim();
}

/**
 * Extract media ID from a screenshot URL.
 * @param {string} url - The screenshot URL
 * @returns {string} The media ID
 */
function extractMediaId(url) {
  if (!url) return '';

  // If URL is already a media reference, return as-is
  if (url.startsWith('media:')) {
    return url;
  }

  // Otherwise, return the URL as the media reference
  return url;
}

export default buildGuide;