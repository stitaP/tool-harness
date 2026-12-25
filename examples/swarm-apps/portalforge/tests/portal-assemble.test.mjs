// US0327: Tests for developer portal section assembly
// Run with: node --test tests/portal-assemble.test.mjs

import assert from 'node:assert/strict';
import { describe, test, before, after } from 'node:test';
import { tmpdir } from 'node:os';
import { mkdir, rm, readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assemblePortalSection } from '../src/ai/portal-assemble.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TEST_CONTENT_DIR = path.join(tmpdir(), `portalforge-test-${Date.now()}`);

// Fake portal page service
function createFakePortalService() {
  const storedPages = [];
  return {
    storedPages,
    storePage: async (pageData) => {
      storedPages.push(pageData);
      return { success: true, id: `page-${storedPages.length}` };
    }
  };
}

// Fake sidebar service
function createFakeSidebarService() {
  const sections = [];
  return {
    sections,
    updateSidebar: async (sectionData) => {
      sections.push(sectionData);
      return { success: true };
    }
  };
}

describe('assemblePortalSection', () => {
  let portalService;
  let sidebarService;

  before(async () => {
    // Create test content directory
    await mkdir(TEST_CONTENT_DIR, { recursive: true });
  });

  after(async () => {
    // Clean up test directory
    await rm(TEST_CONTENT_DIR, { recursive: true, force: true });
  });

  test('Assemble with 3 tasks creates 1 overview + 3 guide + 1 videos + 1 api-ref + 1 changelog = 7 pages', async () => {
    portalService = createFakePortalService();
    sidebarService = createFakeSidebarService();

    const result = await assemblePortalSection({
      clientApp: 'TestApp',
      overviewMd: '# Test App\n\nThis is a test application.',
      apiVersionId: 'api-v1',
      guidePages: [
        {
          taskName: 'Login',
          steps: [
            { description: 'Navigate to login', screenshotId: 'img123' },
            { description: 'Enter credentials', screenshotId: 'img456' }
          ],
          mediaIds: ['img123', 'img456']
        },
        {
          taskName: 'Search',
          steps: [
            { description: 'Open search', screenshotId: 'img789' }
          ],
          mediaIds: ['img789']
        },
        {
          taskName: 'Checkout',
          steps: [
            { description: 'Add to cart', screenshotId: 'img111' },
            { description: 'Complete purchase', screenshotId: 'img222' },
            { description: 'Confirm order', screenshotId: 'img333' }
          ],
          mediaIds: ['img111', 'img222', 'img333']
        }
      ],
      videoMediaIds: ['vid001', 'vid002'],
      portalService,
      sidebarService
    });

    // Check page count: 1 overview + 3 guide + 1 videos + 1 api-ref + 1 changelog = 7
    assert.equal(result.pageCount, 7, 'should create 7 pages total');
    assert.equal(result.pages.length, 7, 'pages array should have 7 entries');
  });

  test('All pages stored with draft=true', async () => {
    portalService = createFakePortalService();
    sidebarService = createFakeSidebarService();

    await assemblePortalSection({
      clientApp: 'DraftTestApp',
      overviewMd: '# Overview',
      apiVersionId: 'api-v2',
      guidePages: [
        { taskName: 'Task1', steps: [], mediaIds: [] }
      ],
      videoMediaIds: [],
      portalService,
      sidebarService
    });

    // Check all stored pages have draft: true
    for (const page of portalService.storedPages) {
      assert.equal(page.draft, true, `page ${page.path} should have draft=true`);
    }
  });

  test('Sidebar index includes client-apps section', async () => {
    portalService = createFakePortalService();
    sidebarService = createFakeSidebarService();

    await assemblePortalSection({
      clientApp: 'SidebarTestApp',
      overviewMd: '# Overview',
      apiVersionId: 'api-v3',
      guidePages: [],
      videoMediaIds: [],
      portalService,
      sidebarService
    });

    // Check sidebar was updated
    assert.ok(sidebarService.sections.length > 0, 'sidebar should have sections');
    
    const section = sidebarService.sections.find(s => s.section === 'client-apps/sidebartestapp');
    assert.ok(section, 'should have client-apps section');
    assert.equal(section.title, 'SidebarTestApp', 'section title should match app name');
    assert.equal(section.draft, true, 'section should be marked as draft');
  });

  test('API reference page contains link to catalog version ID', async () => {
    portalService = createFakePortalService();
    sidebarService = createFakeSidebarService();

    const apiVersionId = 'catalog-api-v42';
    
    await assemblePortalSection({
      clientApp: 'ApiRefTestApp',
      overviewMd: '# Overview',
      apiVersionId,
      guidePages: [],
      videoMediaIds: [],
      portalService,
      sidebarService
    });

    // Find the API reference page
    const apiRefPage = portalService.storedPages.find(p => p.path.includes('api-reference.md'));
    assert.ok(apiRefPage, 'should have api-reference page');
    assert.ok(apiRefPage.content.includes(apiVersionId), 'content should contain apiVersionId');
    assert.ok(apiRefPage.content.includes('/api-catalog/'), 'content should link to API catalog');
  });

  test('Changelog has initial entry with timestamp', async () => {
    portalService = createFakePortalService();
    sidebarService = createFakeSidebarService();

    await assemblePortalSection({
      clientApp: 'ChangelogTestApp',
      overviewMd: '# Overview',
      apiVersionId: 'api-v5',
      guidePages: [],
      videoMediaIds: [],
      portalService,
      sidebarService
    });

    const changelogPage = portalService.storedPages.find(p => p.path.includes('changelog.md'));
    assert.ok(changelogPage, 'should have changelog page');
    assert.ok(changelogPage.content.includes('## v1.0.0'), 'should have initial version entry');
    assert.ok(changelogPage.content.includes('Initial Release'), 'should mention initial release');
    assert.ok(changelogPage.content.includes('Created:'), 'should have timestamp');
  });

  test('Videos page embeds tutorial video media IDs', async () => {
    portalService = createFakePortalService();
    sidebarService = createFakeSidebarService();

    const videoIds = ['vid-abc123', 'vid-def456', 'vid-ghi789'];
    
    await assemblePortalSection({
      clientApp: 'VideosTestApp',
      overviewMd: '# Overview',
      apiVersionId: 'api-v6',
      guidePages: [],
      videoMediaIds: videoIds,
      portalService,
      sidebarService
    });

    const videosPage = portalService.storedPages.find(p => p.path.includes('videos.md'));
    assert.ok(videosPage, 'should have videos page');
    
    for (const vidId of videoIds) {
      assert.ok(videosPage.content.includes(`media:vid:${vidId}`), `should embed video ${vidId}`);
    }
  });

  test('Guide pages reference annotated screenshot media IDs', async () => {
    portalService = createFakePortalService();
    sidebarService = createFakeSidebarService();

    const mediaIds = ['img-001', 'img-002', 'img-003'];
    
    await assemblePortalSection({
      clientApp: 'GuideTestApp',
      overviewMd: '# Overview',
      apiVersionId: 'api-v7',
      guidePages: [
        {
          taskName: 'Configure Settings',
          steps: [
            { description: 'Open settings', screenshotId: 'img-001' },
            { description: 'Select option', screenshotId: 'img-002' },
            { description: 'Save changes', screenshotId: 'img-003' }
          ],
          mediaIds
        }
      ],
      videoMediaIds: [],
      portalService,
      sidebarService
    });

    const guidePage = portalService.storedPages.find(p => p.path.includes('guide') && p.path.includes('configure-settings.md'));
    assert.ok(guidePage, 'should have guide page');
    
    for (const mediaId of mediaIds) {
      assert.ok(guidePage.content.includes(`media:img:${mediaId}`), `should reference media ${mediaId}`);
    }
  });

  test('All pages have front matter: draft=true, generatedBy="ai", clientAppId', async () => {
    portalService = createFakePortalService();
    sidebarService = createFakeSidebarService();

    const clientAppId = 'FrontMatterTestApp';
    
    await assemblePortalSection({
      clientApp: clientAppId,
      overviewMd: '# Overview',
      apiVersionId: 'api-v8',
      guidePages: [
        { taskName: 'Task1', steps: [{ description: 'Step 1', screenshotId: 'img1' }], mediaIds: ['img1'] }
      ],
      videoMediaIds: ['vid1'],
      portalService,
      sidebarService
    });

    for (const page of portalService.storedPages) {
      assert.ok(page.content.includes('draft: true'), `page ${path.basename(page.path)} should have draft: true`);
      assert.ok(page.content.includes('generatedBy: "ai"'), `page ${path.basename(page.path)} should have generatedBy: "ai"`);
      assert.ok(page.content.includes(`clientAppId: "${clientAppId}"`), `page ${path.basename(page.path)} should have clientAppId`);
    }
  });

  test('Slug is generated from app name', async () => {
    portalService = createFakePortalService();
    sidebarService = createFakeSidebarService();

    const result = await assemblePortalSection({
      clientApp: 'My Test App Name',
      overviewMd: '# Overview',
      apiVersionId: 'api-v9',
      guidePages: [],
      videoMediaIds: [],
      portalService,
      sidebarService
    });

    assert.equal(result.slug, 'my-test-app-name', 'slug should be lowercase with hyphens');
  });

  test('Throws error when clientApp is missing', async () => {
    portalService = createFakePortalService();
    sidebarService = createFakeSidebarService();

    await assert.rejects(
      async () => await assemblePortalSection({
        overviewMd: '# Overview',
        apiVersionId: 'api-v10',
        guidePages: [],
        videoMediaIds: [],
        portalService,
        sidebarService
      }),
      /clientApp is required/
    );
  });

  test('Throws error when overviewMd is missing', async () => {
    portalService = createFakePortalService();
    sidebarService = createFakeSidebarService();

    await assert.rejects(
      async () => await assemblePortalSection({
        clientApp: 'TestApp',
        apiVersionId: 'api-v11',
        guidePages: [],
        videoMediaIds: [],
        portalService,
        sidebarService
      }),
      /overviewMd is required/
    );
  });

  test('Throws error when apiVersionId is missing', async () => {
    portalService = createFakePortalService();
    sidebarService = createFakeSidebarService();

    await assert.rejects(
      async () => await assemblePortalSection({
        clientApp: 'TestApp',
        overviewMd: '# Overview',
        guidePages: [],
        videoMediaIds: [],
        portalService,
        sidebarService
      }),
      /apiVersionId is required/
    );
  });

  test('Works without portal service (no storage)', async () => {
    sidebarService = createFakeSidebarService();

    const result = await assemblePortalSection({
      clientApp: 'NoPortalServiceApp',
      overviewMd: '# Overview',
      apiVersionId: 'api-v12',
      guidePages: [],
      videoMediaIds: [],
      portalService: null,
      sidebarService
    });

    // 4 pages: overview, videos, api-ref, changelog (no guide pages, no videos)
    assert.equal(result.pageCount, 4, 'should still create pages without portal service');
  });

  test('Works without sidebar service (no navigation update)', async () => {
    portalService = createFakePortalService();

    const result = await assemblePortalSection({
      clientApp: 'NoSidebarServiceApp',
      overviewMd: '# Overview',
      apiVersionId: 'api-v13',
      guidePages: [],
      videoMediaIds: [],
      portalService,
      sidebarService: null
    });

    // 4 pages: overview, videos, api-ref, changelog (no guide pages, no videos)
    assert.equal(result.pageCount, 4, 'should still create pages without sidebar service');
  });
});