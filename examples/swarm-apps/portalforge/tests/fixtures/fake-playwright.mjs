// US0292: Fake Playwright adapter used by tests/img/web-capture.test.mjs.
// Records the viewport and screenshot calls and returns a known PNG buffer.

/** A minimal but valid 1x1 PNG (8-byte signature + IHDR/IDAT/IEND). */
export const FAKE_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

/**
 * Create a fake Playwright adapter.
 *
 * @param {{error?:Error, screenshot?:Buffer}} [options]
 *   error: when set, page.goto throws it
 * @returns {{playwright:any, calls:Array}}
 */
export function createFakePlaywright(options = {}) {
  const calls = [];

  const page = {
    async goto(url, gotoOptions) {
      calls.push({ type: 'goto', url, options: gotoOptions });
      if (options.error) throw options.error;
      return { status: 200 };
    },
    async screenshot(screenshotOptions) {
      calls.push({ type: 'screenshot', options: screenshotOptions });
      return options.screenshot ?? FAKE_PNG;
    },
  };

  const browser = {
    async newPage(newPageOptions) {
      calls.push({ type: 'newPage', options: newPageOptions });
      return page;
    },
    async close() {
      calls.push({ type: 'close' });
    },
  };

  const playwright = {
    chromium: {
      async launch(launchOptions) {
        calls.push({ type: 'launch', options: launchOptions });
        return browser;
      },
    },
  };

  return { playwright, calls };
}

export default createFakePlaywright;
