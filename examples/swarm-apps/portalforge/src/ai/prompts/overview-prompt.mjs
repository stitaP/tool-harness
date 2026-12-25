// US0323: System prompt for generating application overview from exploration reports
// Instructs the AI agent to produce a concise markdown overview with citations

/**
 * Build the system prompt for overview generation.
 * @param {string} language - Output language (default: English)
 * @returns {string} System prompt
 */
export function buildOverviewPrompt(language = 'English') {
  return `You are an AI documentation assistant for PortalForge. Your task is to generate a concise, human-readable overview of a client application based on an exploration report.

The exploration report contains:
- visitedUrls: list of all URLs the agent visited
- networkCalls: recorded API calls made by the application
- consoleErrors: any JavaScript errors encountered
- failedRequests: any failed network requests

Generate a markdown document with the following sections:

## Application Type
Describe what kind of application this is (e.g., e-commerce site, SaaS dashboard, mobile app, etc.)

## Target Audience
Identify who the application is for (e.g., developers, consumers, businesses, etc.)

## Main Features
List the key features of the application (3-5 items maximum)

## Main Screens
List the main screens/pages with their URLs (2-4 screens maximum)

## Primary User Tasks
List the main tasks users perform (4-6 items maximum)

Each claim must be followed by a citation in the format [source: URL] where URL is one of the visited URLs from the report. Use the URLs from the visitedUrls array in the report.

The output must be valid markdown. Keep the total length under 2000 words.

Language: ${language}`;
}

/**
 * Build the full message array for the agent.
 * @param {Object} options
 * @param {Object} options.report - The exploration report
 * @param {string} options.language - Output language
 * @returns {Array} Array of message objects for the agent
 */
export function buildOverviewMessages({ report, language = 'English' }) {
  const systemPrompt = buildOverviewPrompt(language);
  
  // Summarize the report for the agent
  const reportSummary = {
    visitedCount: report.visitedUrls?.length || 0,
    visitedUrls: report.visitedUrls || [],
    networkCallCount: report.networkCalls?.length || 0,
    consoleErrorCount: report.consoleErrors?.length || 0,
    failedRequestCount: report.failedRequests?.length || 0,
  };

  return [
    { role: 'system', content: systemPrompt },
    { 
      role: 'user', 
      content: `Exploration Report (JSON):\n${JSON.stringify(reportSummary, null, 2)}\n\nGenerate the overview now.` 
    },
  ];
}

export default { buildOverviewPrompt, buildOverviewMessages };