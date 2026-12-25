import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';

import {
    INSTALL_BUTTON_ID,
    INSTALL_PROMPT_DELAY_MS,
    OFFLINE_BANNER_ID,
    OFFLINE_MESSAGE,
    OfflineIndicator,
    initOfflineIndicator,
} from '../public/js/offline-indicator.mjs';

function createDom() {
    const dom = new JSDOM('<!DOCTYPE html><html><body><div id="app"></div></body></html>', {
        url: 'https://gridsight.test/',
    });
    return dom;
}

function setOnline(window, value) {
    Object.defineProperty(window.navigator, 'onLine', {
        configurable: true,
        get: () => value,
    });
}

test('offline event shows the banner and online event hides it', () => {
    const dom = createDom();
    const { window } = dom;
    setOnline(window, true);

    const indicator = new OfflineIndicator({ document: window.document, window });
    indicator.init();

    const banner = window.document.getElementById(OFFLINE_BANNER_ID);
    assert.ok(banner, 'offline banner element is rendered');
    assert.equal(banner.textContent, OFFLINE_MESSAGE);
    assert.equal(indicator.isBannerVisible(), false, 'banner starts hidden while online');

    window.dispatchEvent(new window.Event('offline'));
    assert.equal(indicator.isBannerVisible(), true, 'offline event shows the banner');
    assert.equal(banner.hasAttribute('hidden'), false);

    window.dispatchEvent(new window.Event('online'));
    assert.equal(indicator.isBannerVisible(), false, 'online event hides the banner');
    assert.equal(banner.hasAttribute('hidden'), true);
});

test('banner is visible on init when the browser is already offline', () => {
    const dom = createDom();
    const { window } = dom;
    setOnline(window, false);

    const indicator = initOfflineIndicator({ document: window.document, window });
    assert.equal(indicator.isBannerVisible(), true);
});

test('beforeinstallprompt shows the install button after the delay', async () => {
    const dom = createDom();
    const { window } = dom;
    setOnline(window, true);

    const indicator = new OfflineIndicator({
        document: window.document,
        window,
        installDelay: 20,
    });
    indicator.init();

    const button = window.document.getElementById(INSTALL_BUTTON_ID);
    assert.ok(button, 'install button element is rendered');
    assert.equal(button.textContent, 'Install');
    assert.equal(indicator.isInstallButtonVisible(), false, 'button hidden before the event');

    let prevented = false;
    const event = new window.Event('beforeinstallprompt');
    event.preventDefault = () => {
        prevented = true;
    };
    window.dispatchEvent(event);

    assert.equal(prevented, true, 'the default browser prompt is prevented');
    assert.equal(indicator.isInstallButtonVisible(), false, 'button not shown immediately');

    await new Promise((resolve) => setTimeout(resolve, 60));
    assert.equal(indicator.isInstallButtonVisible(), true, 'button appears after the delay');
});

test('clicking the install button calls prompt() and hides the button', async () => {
    const dom = createDom();
    const { window } = dom;
    setOnline(window, true);

    const indicator = new OfflineIndicator({
        document: window.document,
        window,
        installDelay: 0,
    });
    indicator.init();

    let promptCalls = 0;
    const event = new window.Event('beforeinstallprompt');
    event.prompt = async () => {
        promptCalls += 1;
        return { outcome: 'accepted' };
    };
    window.dispatchEvent(event);

    const button = window.document.getElementById(INSTALL_BUTTON_ID);
    assert.equal(indicator.isInstallButtonVisible(), true);

    button.dispatchEvent(new window.Event('click'));
    await new Promise((resolve) => setTimeout(resolve, 0));

    assert.equal(promptCalls, 1, 'the native prompt was triggered once');
    assert.equal(indicator.isInstallButtonVisible(), false, 'the install button is hidden after clicking');
});

test('the CSS file styles the banner and the install button', async () => {
    const css = await readFile(new URL('../public/css/offline-indicator.css', import.meta.url), 'utf8');
    assert.match(css, /\.offline-banner\s*\{/);
    assert.match(css, /\.offline-install-button\s*\{/);
    assert.match(css, /position:\s*fixed/);
});

test('the default install delay is exported and positive', () => {
    assert.equal(typeof INSTALL_PROMPT_DELAY_MS, 'number');
    assert.ok(INSTALL_PROMPT_DELAY_MS > 0);
});
