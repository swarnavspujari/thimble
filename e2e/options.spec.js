// @ts-check
/** Options page (docs/product/screens.md S6; story T-13). */

import { DEFAULT_COMMANDS, pageUrl, seedStorage, stubChrome } from './b4-helpers.js';
import { expect, test } from './fixtures.js';

/**
 * @param {import('@playwright/test').BrowserContext} context
 * @param {string} extensionId
 * @param {import('./b4-helpers.js').StubConfig} [stub]
 */
async function openOptions(context, extensionId, stub = {}) {
  const page = await context.newPage();
  await stubChrome(page, { commands: DEFAULT_COMMANDS, debuggerAllowed: false, ...stub });
  await page.goto(pageUrl(extensionId, 'options/options.html'));
  await expect(page.locator('#version')).not.toBeEmpty(); // the last thing the page shows
  return page;
}

const settingsOf = (/** @type {import('@playwright/test').Worker} */ sw) =>
  sw.evaluate(async () => (await chrome.storage.local.get('settings')).settings);

test.beforeEach(async ({ serviceWorker }) => {
  await seedStorage(serviceWorker, {});
});

test('S6 sections, rows and hints are the words of the screens file', async ({ context, extensionId }) => {
  const page = await openOptions(context, extensionId);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Settings');
  await expect(page.getByRole('heading', { level: 2 })).toHaveText([
    'When you click the Thimble button',
    'What the copy includes',
    'After a copy',
    'Shortcuts',
    'Copy for agent',
    'Privacy',
  ]);
  const rows = [
    ['Copy the page right away', 'Your text is on the clipboard with one click. Turn this off to choose first.'],
    ['Links', 'Keep link addresses'],
    ['Images', 'Keep image addresses and descriptions'],
    ['Page facts at the top', 'Title, address, date and product facts'],
    ['Hide secrets', 'Keys and passwords show as [hidden]'],
    ['Show a message on the page', 'Shows how much was copied, with a link to the preview'],
    ['Keep the message until I close it', 'Otherwise it goes after 8 seconds'],
  ];
  for (const [name, hint] of rows) {
    const toggle = page.getByRole('switch', { name, exact: true });
    await expect(toggle).toHaveAccessibleDescription(hint);
    await expect(toggle).toBeChecked({ checked: name !== 'Keep the message until I close it' });
  }
  await expect(page.getByText('Chrome keeps shortcuts in its own settings.')).toBeVisible();
  await expect(page.getByText('Nothing leaves your browser. Thimble never connects to the internet, has no tracking, and keeps your last copy only until you close Chrome.')).toBeVisible();
  await expect(page.locator('#version')).toHaveText(/^Thimble \d+\.\d+\.\d+/);
});

test('T-13.1 each switch saves at once and announces Saved.', async ({ context, extensionId, serviceWorker }) => {
  const page = await openOptions(context, extensionId);
  await page.getByRole('switch', { name: 'Images', exact: true }).uncheck();
  await expect(page.getByRole('status')).toHaveText('Saved.');
  await expect.poll(() => settingsOf(serviceWorker)).toMatchObject({ images: false, links: true, v: 1 });
  await page.getByRole('switch', { name: 'Images', exact: true }).check();
  await expect(page.getByRole('status')).toHaveText('Saved.');
  await expect.poll(() => settingsOf(serviceWorker)).toMatchObject({ images: true });
});

test('S6 the message that stays is off while the message itself is off', async ({ context, extensionId, serviceWorker }) => {
  const page = await openOptions(context, extensionId);
  const stays = page.getByRole('switch', { name: 'Keep the message until I close it' });
  await expect(stays).toBeEnabled();
  await page.getByRole('switch', { name: 'Show a message on the page' }).uncheck();
  await expect(stays).toBeDisabled();
  await page.getByRole('switch', { name: 'Show a message on the page' }).check();
  await expect(stays).toBeEnabled();
  await stays.check();
  await expect.poll(() => settingsOf(serviceWorker)).toMatchObject({ showToast: true, toastStays: true });
});

test('T-13 settings stored by a broken version are normalized on read', async ({ context, extensionId, serviceWorker }) => {
  await seedStorage(serviceWorker, { local: { settings: { links: 'yes', images: false, extra: 1 } } });
  const page = await openOptions(context, extensionId);
  await expect(page.getByRole('switch', { name: 'Links', exact: true })).toBeChecked();
  await expect(page.getByRole('switch', { name: 'Images', exact: true })).not.toBeChecked();
});

test('S6 shortcuts show the real keys, or Not set', async ({ context, extensionId }) => {
  const page = await openOptions(context, extensionId);
  await expect(page.locator('#keys-page .n-kbd')).toHaveText(['Alt', 'Shift', 'C']);
  await expect(page.locator('#keys-part .n-kbd')).toHaveText(['Alt', 'Shift', 'X']);
  await expect(page.locator('#keys-open')).toHaveText('Not set');
  await page.getByRole('button', { name: 'Change shortcuts' }).click();
  expect(await page.evaluate(() => /** @type {any} */ (window).__created[0].url)).toBe('chrome://extensions/shortcuts');
});

test('T-13.3 page access: Allowed, Remove access, then Not allowed', async ({ context, extensionId }) => {
  const page = await openOptions(context, extensionId, { debuggerAllowed: true });
  await expect(page.locator('#access-pill')).toHaveText('Allowed');
  await expect(page.getByText('Thimble asks again the next time you use Copy for agent.')).toBeVisible();
  await page.getByRole('button', { name: 'Remove access' }).click();
  await expect(page.locator('#access-pill')).toHaveText('Not allowed');
  await expect(page.getByRole('button', { name: 'Remove access' })).toBeHidden();
  await expect(page.getByText('Thimble asks for it the first time you use Copy for agent.')).toBeVisible();
  expect(await page.evaluate(() => /** @type {any} */ (window).__removed)).toEqual([{ permissions: ['debugger'] }]);
});

test('T-13.5 Reset settings restores the defaults for the settings and the kit choices', async ({ context, extensionId, serviceWorker }) => {
  await seedStorage(serviceWorker, {
    local: { settings: { links: false, copyOnOpen: false }, kitChoices: { reload: true, text: false } },
  });
  const page = await openOptions(context, extensionId);
  await expect(page.getByRole('switch', { name: 'Links', exact: true })).not.toBeChecked();
  await page.getByRole('button', { name: 'Reset settings' }).click();
  await expect(page.getByRole('status')).toHaveText('Settings are back to the start.');
  await expect(page.getByRole('switch', { name: 'Links', exact: true })).toBeChecked();
  /** @type {any} */
  const stored = await serviceWorker.evaluate(() => chrome.storage.local.get(['settings', 'kitChoices']));
  expect(stored.settings).toEqual({ v: 1, copyOnOpen: true, links: true, images: true, frontMatter: true, hideSecrets: true, showToast: true, toastStays: false });
  expect(stored.kitChoices.reload).toBe(false);
  expect(stored.kitChoices.text).toBe(true);
});

test('S6 a change made on the result page shows here too', async ({ context, extensionId, serviceWorker }) => {
  const page = await openOptions(context, extensionId);
  await expect(page.locator('#keys-page .n-kbd')).toHaveCount(3);
  await serviceWorker.evaluate(async () => chrome.storage.local.set({ settings: { links: false } }));
  await expect(page.getByRole('switch', { name: 'Links', exact: true })).not.toBeChecked();
});

test('S6 Tab goes through the page in document order', async ({ context, extensionId }) => {
  const page = await openOptions(context, extensionId);
  /** @type {string[]} */
  const order = [];
  for (let i = 0; i < 9; i += 1) {
    await page.keyboard.press('Tab');
    order.push(await page.evaluate(() => /** @type {HTMLElement} */ (document.activeElement).id));
  }
  expect(order).toEqual([
    'set-copyOnOpen', 'set-links', 'set-images', 'set-frontMatter', 'set-hideSecrets',
    'set-showToast', 'set-toastStays', 'change-shortcuts', 'reset',
  ]);
});
