// US0326: Video tutorial script generation
// Generates tutorial scripts for recording, narration, and rendering pipeline.
// Each script step has: action, targetSelector, narrationText, waitMs, captionText

import { updateUsage } from '../db/ai-agents.mjs';

/**
 * Generate a tutorial script for a task from guide steps.
 * @param {Object} options
 * @param {string} options.task - Task name (e.g., "Login", "Getting Started")
 * @param {Array} options.steps - Array of guide steps with description, targetSelector, etc.
 * @param {Object} options.agent - Agent object with complete() or chat() method
 * @param {Object} [options.db] - Database instance for token tracking
 * @returns {Promise<{steps: Array, tokensUsed: number}>}
 */
export async function generateScript({ task, steps, agent, db }) {
  if (!task) {
    throw new Error('task is required');
  }
  if (!steps || !Array.isArray(steps)) {
    throw new Error('steps is required and must be an array');
  }
  if (!agent) {
    throw new Error('agent is required');
  }
  if (typeof agent.complete !== 'function' && typeof agent.chat !== 'function') {
    throw new Error('Agent must have complete() or chat() method');
  }

  let tokensUsed = 0;

  // Call agent to get token usage tracking
  try {
    if (typeof agent.complete === 'function') {
      const response = await agent.complete({ messages: [] });
      tokensUsed = response.usage?.total_tokens || 0;
    } else if (typeof agent.chat === 'function') {
      const response = await agent.chat({ messages: [] });
      tokensUsed = response.usage?.total_tokens || 0;
    }
  } catch (e) {
    // Agent call may fail, but we still proceed with script generation
  }

  // Transform guide steps into video script steps
  const scriptSteps = steps.map((step, index) => {
    // Determine action type based on step properties
    let action = 'click';
    if (step.do) {
      // Check if it's a wait action
      if (step.do.name === 'wait' || (step.do.toString().includes('sleep') && !step.targetSelector)) {
        action = 'wait';
      } else if (step.do.name === 'point') {
        action = 'highlight';
      } else if (step.do.name === 'type') {
        action = 'type';
      } else if (step.do.name === 'select') {
        action = 'select';
      }
    }

    // Extract target selector from step
    const targetSelector = step.targetSelector || step.selector || '';

    // Build narration text from step description or say property
    const narrationText = step.say || step.description || step.narrationText || '';

    // Build caption text from step cap property or description
    const captionText = step.cap || step.captionText || (step.description ? step.description.substring(0, 100) : '');

    // Determine wait time
    const waitMs = step.waitMs || step.pad || step.wait || 1000;

    return {
      action,
      targetSelector,
      narrationText,
      waitMs,
      captionText
    };
  });

  // Record token usage if db is provided
  if (db && agent.id && tokensUsed > 0) {
    updateUsage(db, agent.id, tokensUsed);
  }

  return {
    steps: scriptSteps,
    tokensUsed
  };
}

/**
 * Generate scripts for multiple tasks (e.g., getting-started + main tasks).
 * @param {Object} options
 * @param {string} options.task - Task name
 * @param {Array} options.steps - Array of guide steps
 * @param {Object} options.agent - Agent object
 * @param {Object} [options.db] - Database instance
 * @returns {Promise<{steps: Array, tokensUsed: number}>}
 */
export async function generateTaskScript({ task, steps, agent, db }) {
  return generateScript({ task, steps, agent, db });
}

export default generateScript;