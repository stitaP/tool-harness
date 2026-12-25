// US0327: Developer portal section assembly as draft pages
// Creates a portal section folder structure with overview, guide pages, videos,
// API reference, and changelog as draft pages.
//
// @param {Object} options
// @param {string} options.clientApp - Client application name or ID
// @param {string} options.overviewMd - Overview markdown content
// @param {string} options.apiVersionId - API catalog version ID
// @param {Object[]} options.guidePages - Array of guide page objects {taskName, steps, mediaIds}
// @param {string[]} options.videoMediaIds - Array of video media IDs
// @param {Object} options.portalService - Portal page service with storePage() method
// @param {Object} options.sidebarService - Sidebar service with updateSidebar() method
// @returns {Promise<Object>} Result with created pages and section info

import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORTAL_CONTENT_DIR = path.join(__dirname, '../../public/portal/content');

/**
 * Generate a URL-friendly slug from an app name.
 * @param {string} name - Application name
 * @returns {string} URL-friendly slug
 */
function generateSlug(name) {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

/**
 * Create front matter for a portal page.
 * @param {string} clientAppId - Client application ID
 * @returns {Object} Front matter object
 */
function createFrontMatter(clientAppId) {
  return {
    draft: true,
    generatedBy: 'ai',
    clientAppId
  };
}

/**
 * Format front matter as YAML string.
 * @param {Object} frontMatter - Front matter object
 * @returns {string} YAML front matter
 */
function formatFrontMatter(frontMatter) {
  const lines = ['---'];
  for (const [key, value] of Object.entries(frontMatter)) {
    if (typeof value === 'boolean') {
      lines.push(`${key}: ${value}`);
    } else if (typeof value === 'string') {
      lines.push(`${key}: "${value}"`);
    } else {
      lines.push(`${key}: ${JSON.stringify(value)}`);
    }
  }
  lines.push('---');
  return lines.join('\n');
}

/**
 * Assemble a complete portal section for a client application.
 * @param {Object} options
 * @returns {Promise<Object>}
 */
export async function assemblePortalSection({
  clientApp,
  overviewMd,
  apiVersionId,
  guidePages = [],
  videoMediaIds = [],
  portalService,
  sidebarService
}) {
  if (!clientApp) {
    throw new Error('clientApp is required');
  }
  if (!overviewMd) {
    throw new Error('overviewMd is required');
  }
  if (!apiVersionId) {
    throw new Error('apiVersionId is required');
  }

  const slug = generateSlug(clientApp);
  const sectionDir = path.join(PORTAL_CONTENT_DIR, 'client-apps', slug);
  const createdPages = [];

  // Create section directory
  await mkdir(sectionDir, { recursive: true });

  const frontMatter = createFrontMatter(clientApp);
  const frontMatterStr = formatFrontMatter(frontMatter);

  // 1. Write overview.md
  const overviewPath = path.join(sectionDir, 'overview.md');
  const overviewContent = `${frontMatterStr}\n\n${overviewMd}`;
  await writeFile(overviewPath, overviewContent, 'utf8');
  createdPages.push({
    path: overviewPath,
    type: 'overview',
    frontMatter
  });

  // 2. Write guide pages (one per task)
  for (const guidePage of guidePages) {
    const { taskName, steps, mediaIds } = guidePage;
    const guidePath = path.join(sectionDir, 'guide', `${taskName.toLowerCase().replace(/\s+/g, '-')}.md`);
    
    // Build guide content
    const guideContent = buildGuideContent({ taskName, steps, mediaIds, frontMatter });
    await mkdir(path.dirname(guidePath), { recursive: true });
    await writeFile(guidePath, guideContent, 'utf8');
    createdPages.push({
      path: guidePath,
      type: 'guide',
      taskName,
      frontMatter
    });
  }

  // 3. Write videos.md with video embeds
  const videosPath = path.join(sectionDir, 'videos.md');
  const videosContent = buildVideosContent({ videoMediaIds, frontMatter });
  await writeFile(videosPath, videosContent, 'utf8');
  createdPages.push({
    path: videosPath,
    type: 'videos',
    frontMatter
  });

  // 4. Write api-reference.md linking to catalog version
  const apiRefPath = path.join(sectionDir, 'api-reference.md');
  const apiRefContent = buildApiReferenceContent({ apiVersionId, frontMatter });
  await writeFile(apiRefPath, apiRefContent, 'utf8');
  createdPages.push({
    path: apiRefPath,
    type: 'api-reference',
    apiVersionId,
    frontMatter
  });

  // 5. Write changelog.md with initial entry
  const changelogPath = path.join(sectionDir, 'changelog.md');
  const changelogContent = buildChangelogContent({ frontMatter });
  await writeFile(changelogPath, changelogContent, 'utf8');
  createdPages.push({
    path: changelogPath,
    type: 'changelog',
    frontMatter
  });

  // 6. Store pages via portal service (E4-S1)
  if (portalService && typeof portalService.storePage === 'function') {
    for (const page of createdPages) {
      await portalService.storePage({
        path: page.path,
        content: await readFileContent(page.path),
        frontMatter: page.frontMatter,
        draft: true
      });
    }
  }

  // 7. Update sidebar (E4-S5)
  if (sidebarService && typeof sidebarService.updateSidebar === 'function') {
    await sidebarService.updateSidebar({
      section: `client-apps/${slug}`,
      title: clientApp,
      draft: true
    });
  }

  return {
    sectionPath: `client-apps/${slug}`,
    slug,
    pages: createdPages,
    pageCount: createdPages.length
  };
}

/**
 * Build guide page content with front matter.
 * @param {Object} options
 * @returns {string}
 */
function buildGuideContent({ taskName, steps, mediaIds, frontMatter }) {
  const frontMatterStr = formatFrontMatter(frontMatter);
  const lines = [];

  lines.push(`# ${taskName}`);
  lines.push('');

  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    lines.push(`## Step ${i + 1}`);
    if (step.description) {
      lines.push(step.description);
    }
    if (step.screenshotId) {
      lines.push(`![Step ${i + 1} screenshot](media:img:${step.screenshotId})`);
    }
    if (step.expectedOutcome) {
      lines.push(step.expectedOutcome);
    }
    lines.push('');
  }

  return `${frontMatterStr}\n\n${lines.join('\n')}`;
}

/**
 * Build videos page content with front matter.
 * @param {Object} options
 * @returns {string}
 */
function buildVideosContent({ videoMediaIds, frontMatter }) {
  const frontMatterStr = formatFrontMatter(frontMatter);
  const lines = ['# Video Tutorials', ''];

  for (const videoId of videoMediaIds) {
    lines.push(`<video controls>`);
    lines.push(`  <source src="media:vid:${videoId}" type="video/mp4">`);
    lines.push(`</video>`);
    lines.push('');
  }

  return `${frontMatterStr}\n\n${lines.join('\n')}`;
}

/**
 * Build API reference page content with front matter.
 * @param {Object} options
 * @returns {string}
 */
function buildApiReferenceContent({ apiVersionId, frontMatter }) {
  const frontMatterStr = formatFrontMatter(frontMatter);
  return `${frontMatterStr}\n\n# API Reference\n\nThis page links to the API catalog version: \`${apiVersionId}\`\n\n[View in API Catalog](/api-catalog/${apiVersionId})\n`;
}

/**
 * Build changelog page content with front matter.
 * @param {Object} options
 * @returns {string}
 */
function buildChangelogContent({ frontMatter }) {
  const frontMatterStr = formatFrontMatter(frontMatter);
  const timestamp = new Date().toISOString();
  return `${frontMatterStr}\n\n# Changelog\n\n## v1.0.0 - Initial Release\n\n- Generated portal section for client application\n- Created: ${timestamp}\n`;
}

/**
 * Read file content for portal service.
 * @param {string} filePath
 * @returns {Promise<string>}
 */
async function readFileContent(filePath) {
  const { readFile } = await import('node:fs/promises');
  return await readFile(filePath, 'utf8');
}

export default assemblePortalSection;