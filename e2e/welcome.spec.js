// @ts-check
/** Welcome page (docs/product/screens.md S7; story T-12). */

import { DEFAULT_COMMANDS, pageUrl, stubChrome } from './b4-helpers.js';
import { expect, test } from './fixtures.js';

/**
 * @param {import('@playwright/test').BrowserContext} context
 * @param {string} extensionId
 * @param {import('./b4-helpers.js').StubConfig} [stub]
 */
async function openWelcome(context, extensionId, stub = {}) {
  const page = await context.newPage();
  await stubChrome(page, { commands: DEFAULT_COMMANDS, ...stub });
  await page.goto(pageUrl(extensionId, 'welcome/welcome.html'));
  return page;
}

test('T-12.3 the heading and every string are those of the screens file', async ({ context, extensionId }) => {
  const page = await openWelcome(context, extensionId);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Point. Click. Paste.');
  await expect(page.getByText('Thimble turns any web page into clean text for your AI in one click. Nothing leaves your browser.')).toBeVisible();
  const titles = page.locator('.step-title');
  await expect(titles).toHaveText(['Pin Thimble', 'Copy a page', 'Copy just a part', 'Give an agent everything']);
  const desc = await page.locator('.step-desc').allInnerTexts();
  expect(desc[0]).toBe('Click the puzzle piece next to the address bar, then the pin next to Thimble.');
  /** @param {string} text */
  const flat = (text) => text.replace(/\s+/g, ' ').replace(/ ([.,])/g, '$1');
  expect(flat(desc[1])).toBe('Click the Thimble button, or press Alt Shift C. The text is on your clipboard.');
  expect(flat(desc[2])).toBe('Press Alt Shift X, point at the part you want and click. Arrow keys make it wider or smaller. Shift-click adds more.');
  expect(desc[3]).toBe('Copy for agent saves a zip file with the page, what it loaded and a screenshot, and puts a short index on your clipboard.');
  await expect(page.getByText('Nothing leaves your browser.', { exact: true })).toBeVisible();
  await expect(page.getByText('Thimble has no account, no tracking and never connects to the internet. Your settings stay on this computer.')).toBeVisible();
  await expect(page.locator('.step .n-kbd')).toHaveText(['Alt', 'Shift', 'C', 'Alt', 'Shift', 'X']);
  await expect(page.locator('.notices .n-notice')).toHaveCount(0);
});

test('T-12 a key Chrome did not assign says the shortcut is not set and offers one way to set it', async ({ context, extensionId }) => {
  const page = await openWelcome(context, extensionId, {
    commands: [{ name: 'copy-page', shortcut: '' }, { name: 'copy-part', shortcut: 'Alt+Shift+X' }],
  });
  const notice = page.locator('.notices .n-notice-warn');
  await expect(notice).toHaveCount(1);
  await expect(notice).toContainText('The shortcut for Copy page is not set. Choose a key in Chrome’s shortcut settings.');
  await expect(notice).not.toContainText('taken');
  await expect(page.getByRole('button', { name: 'Set shortcuts' })).toHaveCount(1);
  await notice.getByRole('button', { name: 'Set shortcuts' }).click();
  expect(await page.evaluate(() => /** @type {any} */ (window).__created[0].url)).toBe('chrome://extensions/shortcuts');
  // The step that named the missing key no longer names one
  await expect(page.locator('.step-desc').nth(1)).toHaveText('Click the Thimble button. The text is on your clipboard.', { useInnerText: true });
});

test('T-12 with no key at all there is one notice and one Set shortcuts button', async ({ context, extensionId }) => {
  const page = await openWelcome(context, extensionId, {
    commands: [{ name: 'copy-page', shortcut: '' }, { name: 'copy-part', shortcut: '' }],
  });
  await expect(page.locator('.notices .n-notice')).toHaveCount(1);
  await expect(page.locator('.notices .n-notice')).toContainText(
    'The shortcuts for Copy page and Copy this part are not set. Choose keys in Chrome’s shortcut settings.',
  );
  await expect(page.getByRole('button', { name: 'Set shortcuts' })).toHaveCount(1);
});

test('T-12.4 Got it closes the tab; Open settings opens the options page', async ({ context, extensionId }) => {
  const page = await context.newPage();
  await page.goto(pageUrl(extensionId, 'welcome/welcome.html'));
  // The fresh profile also opens its own welcome tab on install, at a time the test does not
  // control. So "the next new page" can be that tab, not the options page: look for the options
  // page by its address instead.
  /** @returns {boolean} */
  const optionsOpen = () => context.pages().some((p) => p.url().includes('/src/options/options.html'));
  expect(optionsOpen()).toBe(false);
  await page.getByRole('button', { name: 'Open settings' }).click();
  await expect.poll(optionsOpen).toBe(true);
  const closed = page.waitForEvent('close');
  await page.getByRole('button', { name: 'Got it' }).click();
  await closed;
});

test('S7 focus is not moved on load, and the heading comes first in reading order', async ({ context, extensionId }) => {
  const page = await openWelcome(context, extensionId);
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
  expect(await page.evaluate(() => document.querySelector('main')?.firstElementChild?.querySelector('h1') !== null)).toBe(true);
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Got it' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Open settings' })).toBeFocused();
});
