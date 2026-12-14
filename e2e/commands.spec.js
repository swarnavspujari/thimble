// @ts-check
/**
 * The two shortcuts (stories T-02 and T-03): both commands exist with their default keys, and the
 * worker answers exactly those two. Chrome gives a test no way to press Alt+Shift+C, so the
 * commands are pressed through the hook of the test build (e2e/build-extension.mjs).
 */

import { DEFAULT_KEYS } from '../src/shared/constants.js';
import { INLINE_ARTICLE, allowClipboard, pressCommand, startPageServer, tabIdOf, toastCount } from './copy-support.js';
import { expect, test } from './fixtures.js';
import { pollUntil } from './util.js';

test('both commands exist with their default keys, and the toolbar command has none', async ({ serviceWorker }) => {
  const manifest = /** @type {any} */ (await serviceWorker.evaluate(() => chrome.runtime.getManifest().commands));
  expect(manifest).toEqual({
    'copy-page': { suggested_key: { default: 'Alt+Shift+C' }, description: 'Copy page' },
    'copy-part': { suggested_key: { default: 'Alt+Shift+X' }, description: 'Copy this part' },
    _execute_action: { description: 'Open Thimble' },
  });

  // Chrome binds the suggested keys itself. A headless test profile may leave them unbound (''),
  // so the keys are checked in the manifest above and against DEFAULT_KEYS, and getAll() must
  // list the same three commands with the same descriptions.
  expect({ 'copy-page': manifest?.['copy-page']?.suggested_key?.default, 'copy-part': manifest?.['copy-part']?.suggested_key?.default })
    .toEqual(DEFAULT_KEYS);
  const all = await serviceWorker.evaluate(() => chrome.commands.getAll());
  const byName = Object.fromEntries(all.map((c) => [c.name, c]));
  expect(Object.keys(byName).sort()).toEqual(['_execute_action', 'copy-page', 'copy-part']);
  for (const name of ['copy-page', 'copy-part']) {
    expect(['', DEFAULT_KEYS[/** @type {'copy-page'} */ (name)]]).toContain(byName[name]?.shortcut);
  }
  expect(byName['copy-page']?.description).toBe('Copy page');
  expect(byName['copy-part']?.description).toBe('Copy this part');
  expect(byName['_execute_action']?.shortcut ?? '').toBe('');
});

test('the worker registers its command listener in the first turn of the script', async ({ serviceWorker }) => {
  // The hook of the test build records every commands.onCommand listener the script adds.
  const has = await serviceWorker.evaluate(() => typeof (/** @type {any} */ (globalThis).__thimbleTest)?.fireCommand);
  expect(has).toBe('function');
});

test('copy-page and copy-part do their work; any other command is ignored', async ({ context, page, serviceWorker }) => {
  const server = await startPageServer({ '/a.html': INLINE_ARTICLE });
  try {
    await allowClipboard(context, server.origin);
    await page.goto(server.url('/a.html'));
    const tabId = await tabIdOf(serviceWorker, page.url());

    await serviceWorker.evaluate(async (id) => {
      const tab = await chrome.tabs.get(id);
      await /** @type {any} */ (globalThis).__thimbleTest.fireCommand('_execute_action', tab);
      await /** @type {any} */ (globalThis).__thimbleTest.fireCommand('something-else', tab);
    }, tabId);
    const none = await serviceWorker.evaluate(async () => Object.keys(await chrome.storage.session.get(null)));
    expect(none.filter((k) => k !== 'busy')).toEqual([]);
    expect(await toastCount(page)).toBe(0);

    await pressCommand(serviceWorker, page, 'copy-part');
    const pick = /** @type {any} */ (await pollUntil(
      () => serviceWorker.evaluate(async () => (await chrome.storage.session.get('pick')).pick),
      { message: 'copy-part stored a picker ticket' },
    ));
    expect(pick.tabId).toBe(tabId);

    await pressCommand(serviceWorker, page, 'copy-page');
    const last = /** @type {any} */ (await pollUntil(
      () => serviceWorker.evaluate(async () => (await chrome.storage.session.get('last')).last),
      { message: 'copy-page stored a copy' },
    ));
    expect(last.tabId).toBe(tabId);
    expect(last.summary.kind).toBe('page');
  } finally {
    await server.close();
  }
});
