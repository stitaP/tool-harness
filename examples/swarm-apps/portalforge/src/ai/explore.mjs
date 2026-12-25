// US0322: Playwright exploration core - navigation and network capture
// Launches Playwright, navigates within allowed hosts, records network calls,
// and outputs a structured exploration report.

import { loadPlaywright } from '../img/web-capture.mjs';
import { isHostAllowed, parseAllowList } from '../portal/try-it/proxy.mjs';

/**
 * Explore a client application using Playwright.
 * Visits pages within allowed hosts and captures all network traffic.
 *
 * @param {object} options
 * @param {string} options.clientApp - the client app URL to explore
 * @param {object} options.agent - agent configuration with allowed_hosts
 * @param {number} [options.maxPages=50] - maximum pages to visit
 * @param {number} [options.maxDepth=3] - maximum link depth to follow
 * @param {AbortSignal} [options.signal] - optional abort signal for stoppable runs
 * @returns {Promise<{report: {visitedUrls: string[], networkCalls: object[], consoleErrors: string[], failedRequests: object[]}}>}
 */
export async function exploreClientApp(options = {}) {
  const {
    clientApp,
    agent,
    maxPages = 50,
    maxDepth = 3,
    signal,
  } = options;

  // Validate inputs
  if (!clientApp) {
    throw new Error('clientApp URL is required');
  }

  // Parse allowed hosts from agent permissions
  const allowedHosts = agent?.allowed_hosts ?? [];
  const allowList = parseAllowList(allowedHosts);

  // Initialize report
  const report = {
    visitedUrls: [],
    networkCalls: [],
    consoleErrors: [],
    failedRequests: [],
  };

  // Track visited URLs to avoid duplicates
  const visited = new Set();

  // Track pages to visit (url, depth)
  const toVisit = [{ url: clientApp, depth: 0 }];

  // Load Playwright
  const playwright = await loadPlaywright();
  const browser = await playwright.chromium.launch({ headless: true });

  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });

    // Set up network request interception
    await setupNetworkCapture(page, report, allowList);

    // Set up console error capture
    await setupConsoleCapture(page, report);

    // Process pages until we've visited maxPages or run out of URLs
    while (toVisit.length > 0 && report.visitedUrls.length < maxPages) {
      // Check for abort signal
      if (signal?.aborted) {
        break;
      }

      const { url, depth } = toVisit.shift();

      // Skip if already visited
      if (visited.has(url)) {
        continue;
      }

      // Check if URL is within allowed hosts
      let hostname;
      try {
        hostname = new URL(url).hostname;
      } catch {
        report.failedRequests.push({
          url,
          error: 'Invalid URL',
        });
        continue;
      }

      if (!isHostAllowed(hostname, allowList)) {
        // Skip external links
        continue;
      }

      // Navigate to the page
      try {
        await page.goto(url, { waitUntil: 'load', timeout: 30000 });
        report.visitedUrls.push(url);
        visited.add(url);

        // Discover more links if within depth limit
        if (depth < maxDepth) {
          const newLinks = await discoverLinks(page, allowList, depth + 1);
          for (const link of newLinks) {
            if (!visited.has(link.url)) {
              toVisit.push(link);
            }
          }
        }
      } catch (error) {
        report.failedRequests.push({
          url,
          error: error.message,
        });
      }
    }
  } finally {
    await browser.close();
  }

  return { report };
}

/**
 * Set up network request/response capture on a page.
 * @param {object} page - Playwright page
 * @param {object} report - report object to populate
 * @param {string[]} allowList - list of allowed hosts
 */
async function setupNetworkCapture(page, report, allowList) {
  await page.route('**/*', async (route) => {
    const request = route.request();
    const url = request.url();
    const method = request.method();
    const headers = request.headers();
    const body = request.body();

    // Check if host is allowed
    let hostname;
    try {
      hostname = new URL(url).hostname;
    } catch {
      // Invalid URL, skip
      await route.continue();
      return;
    }

    if (!isHostAllowed(hostname, allowList)) {
      // Block requests to non-allowed hosts
      await route.abort('blockedbyclient');
      return;
    }

    // Capture request and wait for response
    try {
      const response = await route.fetch();
      const responseBody = await response.text();

      report.networkCalls.push({
        method,
        url,
        requestHeaders: headers,
        requestBody: body,
        status: response.status(),
        responseHeaders: response.headers(),
        responseBody,
        timing: {
          startTime: Date.now(),
          // timing details would be captured here in a real implementation
        },
      });

      await route.fulfill({
        status: response.status(),
        headers: response.headers(),
        body: responseBody,
      });
    } catch (error) {
      report.failedRequests.push({
        url,
        error: error.message,
      });
      await route.abort('error');
    }
  });
}

/**
 * Set up console error capture on a page.
 * @param {object} page - Playwright page
 * @param {object} report - report object to populate
 */
async function setupConsoleCapture(page, report) {
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      report.consoleErrors.push({
        message: msg.text(),
        location: msg.location(),
        stack: msg.stack(),
      });
    }
  });

  page.on('pageerror', (error) => {
    report.consoleErrors.push({
      message: error.message,
      stack: error.stack,
    });
  });
}

/**
 * Discover clickable elements on a page.
 * @param {object} page - Playwright page
 * @param {string[]} allowList - list of allowed hosts
 * @param {number} depth - current depth
 * @returns {Promise<Array<{url: string, depth: number}>>}
 */
async function discoverLinks(page, allowList, depth) {
  const links = [];

  // Find all anchor tags with href
  const anchorLinks = await page.$$eval('a[href]', (anchors) =>
    anchors.map((a) => a.href).filter(Boolean)
  );

  for (const url of anchorLinks) {
    let hostname;
    try {
      hostname = new URL(url).hostname;
    } catch {
      continue;
    }

    if (isHostAllowed(hostname, allowList)) {
      links.push({ url, depth });
    }
  }

  // Find clickable buttons
  const buttonLinks = await page.$$eval('button', (buttons) => {
    // Buttons don't have URLs, but we might want to track them
    // For now, we focus on navigation links
    return [];
  });

  // Find tabs and menu items
  const tabLinks = await page.$$eval('[role="tab"], [role="menuitem"]', (elements) => {
    // These elements might have href or data attributes
    return [];
  });

  return links;
}

export default exploreClientApp;