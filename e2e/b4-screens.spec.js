// @ts-check
/**
 * Takes the screenshots of the four pages (light and dark, every main state) into
 * design/screens/b4/. Not part of the normal run: set THIMBLE_SCREENS=1.
 */

import {
  COPY_ID,
  DEFAULT_COMMANDS,
  NEWER_ID,
  makeLast,
  pageUrl,
  sampleDoc,
  seedStorage,
  stubChrome,
} from './b4-helpers.js';
import { expect, test } from './fixtures.js';

test.skip(!process.env['THIMBLE_SCREENS'], 'set THIMBLE_SCREENS=1 to take screenshots');

const OUT = 'design/screens/b4';
const GOOD_TAB = { id: 1, index: 1, url: 'https://fernway.coffee/products/ethiopia-guji-hambela' };

/** @type {Array<['light' | 'dark']>} */
const SCHEMES = [['light'], ['dark']];

for (const [scheme] of SCHEMES) {
  test.describe(scheme, () => {
    test.use({ colorScheme: scheme, deviceScaleFactor: 1 });

    /**
     * @param {import('@playwright/test').Page} page
     * @param {string} name
     */
    async function shot(page, name) {
      await page.screenshot({ path: `${OUT}/${name}-${scheme}.png`, fullPage: true });
    }

    /** @param {any} summaryOverrides */
    function copiedReply(summaryOverrides = {}) {
      const last = makeLast();
      return { ok: true, summary: { ...last.summary, ...summaryOverrides } };
    }

    /**
     * @param {import('@playwright/test').BrowserContext} context
     * @param {string} extensionId
     * @param {import('./b4-helpers.js').StubConfig} stub
     * @param {string} name
     * @param {(page: import('@playwright/test').Page) => Promise<void>} [after]
     */
    async function popupShot(context, extensionId, stub, name, after) {
      const page = await context.newPage();
      await page.setViewportSize({ width: 340, height: 400 });
      await stubChrome(page, { commands: DEFAULT_COMMANDS, tab: GOOD_TAB, ...stub });
      await page.goto(pageUrl(extensionId, 'popup/popup.html'));
      await page.waitForTimeout(350);
      if (after) await after(page);
      await shot(page, `popup-${name}`);
      await page.close();
    }

    test('popup states', async ({ context, extensionId, serviceWorker }) => {
      await seedStorage(serviceWorker, {});
      await popupShot(context, extensionId, { replies: { 'ui/copy-page': copiedReply() } }, 'copied');
      await popupShot(
        context,
        extensionId,
        {
          replies: {
            'ui/copy-page': copiedReply({
              warnings: ['W_SECRETS_HIDDEN', 'W_ROWS_OFFSCREEN', 'W_TRUNCATED'],
              secretsHidden: 3,
            }),
          },
        },
        'copied-warnings',
      );
      await popupShot(context, extensionId, { replies: { 'ui/copy-page': copiedReply() }, delayMs: 60_000 }, 'copying');
      await popupShot(
        context,
        extensionId,
        { replies: { 'ui/copy-page': { ok: false, error: { code: 'E_EMPTY', message: '' } } } },
        'error',
      );
      await popupShot(
        context,
        extensionId,
        { replies: { 'ui/copy-page': copiedReply({ copied: false }) }, clipboardBlocked: true },
        'blocked',
        async (page) => {
          await page.getByRole('button', { name: 'Copy', exact: true }).click();
          await page.waitForTimeout(250);
        },
      );
      await popupShot(
        context,
        extensionId,
        { tab: { id: 2, index: 1, url: 'chrome://settings' } },
        'cant-read',
      );
      await popupShot(context, extensionId, { tab: { id: 2, index: 1, url: 'file:///C:/notes.html' }, fileAccess: false }, 'file-access');
      await seedStorage(serviceWorker, { session: { last: makeLast({ at: new Date(Date.now() - 40_000).toISOString() }) } });
      await popupShot(context, extensionId, {}, 'recent');
      const withWarnings = makeLast({
        at: new Date(Date.now() - 40_000).toISOString(),
        warnings: ['W_SECRETS_HIDDEN', 'W_ROWS_OFFSCREEN', 'W_TRUNCATED'],
      });
      withWarnings.summary.secretsHidden = 3;
      await seedStorage(serviceWorker, { session: { last: withWarnings } });
      await popupShot(context, extensionId, {}, 'recent-warnings');
      await seedStorage(serviceWorker, { local: { settings: { copyOnOpen: false } } });
      await popupShot(context, extensionId, {}, 'idle');
    });

    test('result states', async ({ context, extensionId, serviceWorker }) => {
      /**
       * @param {string} name
       * @param {Record<string, unknown>} session
       * @param {(page: import('@playwright/test').Page) => Promise<void>} [after]
       * @param {import('./b4-helpers.js').StubConfig} [stub]
       */
      async function resultShot(name, session, after, stub = {}) {
        await seedStorage(serviceWorker, { session });
        const page = await context.newPage();
        await page.setViewportSize({ width: 1280, height: 860 });
        await stubChrome(page, { commands: DEFAULT_COMMANDS, ...stub });
        await page.goto(pageUrl(extensionId, 'result/result.html', `?id=${COPY_ID}`));
        await page.locator('#app > *').first().waitFor();
        if (after) await after(page);
        await page.waitForTimeout(250);
        await shot(page, `result-${name}`);
        await page.close();
      }
      await resultShot('normal', { last: makeLast() });
      await resultShot('links-off', { last: makeLast() }, async (page) => {
        await page.getByRole('switch', { name: 'Links' }).uncheck();
      });
      await resultShot(
        'warnings',
        { last: makeLast({ warnings: ['W_SECRETS_HIDDEN', 'W_AI_INSTRUCTIONS', 'W_TRUNCATED', 'W_ROWS_OFFSCREEN'] }) },
        async (page) => {
          await page.getByRole('switch', { name: 'Hide secrets' }).uncheck();
        },
      );
      await resultShot(
        'facts-open',
        { last: makeLast() },
        async (page) => {
          await page.getByRole('button', { name: /Page facts at the top/ }).click();
        },
      );
      await resultShot('too-large', { last: makeLast({ doc: null, warnings: ['W_NOT_STORED'] }) });
      await resultShot('nothing', {});
      await resultShot('blocked', { last: makeLast() }, async (page) => {
        await page.getByRole('switch', { name: 'Images' }).uncheck();
      }, { clipboardBlocked: true });
      await resultShot('newer', { last: makeLast() }, async (page) => {
        await page.evaluate(
          async ([next]) => chrome.storage.session.set({ last: next }),
          [makeLast({ id: NEWER_ID, doc: sampleDoc() })],
        );
        await expect(page.getByText('You copied something newer.').first()).toBeVisible();
      });
      await resultShot('narrow', { last: makeLast() }, async (page) => {
        await page.setViewportSize({ width: 560, height: 860 });
      });
    });

    test('options and welcome', async ({ context, extensionId, serviceWorker }) => {
      await seedStorage(serviceWorker, {});
      let page = await context.newPage();
      await page.setViewportSize({ width: 1100, height: 900 });
      await stubChrome(page, { commands: DEFAULT_COMMANDS, debuggerAllowed: true });
      await page.goto(pageUrl(extensionId, 'options/options.html'));
      await expect(page.locator('#access-pill')).toHaveText('Allowed');
      await shot(page, 'options-allowed');
      await page.close();

      page = await context.newPage();
      await page.setViewportSize({ width: 1100, height: 900 });
      await stubChrome(page, { commands: DEFAULT_COMMANDS, debuggerAllowed: false });
      await page.goto(pageUrl(extensionId, 'options/options.html'));
      await page.getByRole('switch', { name: 'Show a message on the page' }).uncheck();
      await expect(page.locator('#set-toastStays')).toBeDisabled();
      await page.getByRole('switch', { name: 'Hide secrets' }).focus();
      await shot(page, 'options');
      await page.close();

      page = await context.newPage();
      await page.setViewportSize({ width: 1100, height: 900 });
      await stubChrome(page, { commands: DEFAULT_COMMANDS });
      await page.goto(pageUrl(extensionId, 'welcome/welcome.html'));
      await expect(page.locator('h1')).toHaveText('Point. Click. Paste.');
      await shot(page, 'welcome');
      await page.close();

      page = await context.newPage();
      await page.setViewportSize({ width: 1100, height: 900 });
      await stubChrome(page, { commands: [{ name: 'copy-page', shortcut: '' }, { name: 'copy-part', shortcut: 'Alt+Shift+X' }] });
      await page.goto(pageUrl(extensionId, 'welcome/welcome.html'));
      await expect(page.locator('.notices .n-notice')).toHaveCount(1);
      await shot(page, 'welcome-key-not-set');
      await page.close();
    });
  });
}
