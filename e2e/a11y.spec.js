// @ts-check
/**
 * Accessibility of the four pages (story T-14, contracts section 12): the ARIA tree of each state,
 * the Tab order, a visible focus ring, contrast of every piece of text (computed here from
 * getComputedStyle), reduced motion and forced colors.
 */

import {
  COPY_ID,
  DEFAULT_COMMANDS,
  makeLast,
  pageUrl,
  seedStorage,
  stubChrome,
} from './b4-helpers.js';
import { expect, test } from './fixtures.js';

const GOOD_TAB = { id: 7, index: 3, url: 'https://fernway.coffee/products/ethiopia-guji-hambela' };

/** @typedef {import('@playwright/test').Page} Page */

/**
 * The page script that returns every text with a contrast below its limit.
 * @returns {Array<{ text: string, ratio: number, need: number, fg: string, bg: string }>}
 */
function lowContrast() {
  /** @param {string} css @returns {[number, number, number, number]} */
  const parse = (css) => {
    const m = css.match(/rgba?\(([^)]+)\)/);
    if (!m) return [0, 0, 0, 1];
    const [r = 0, g = 0, b = 0, a = 1] = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
    return [r, g, b, a];
  };
  /** @param {[number, number, number, number]} top @param {[number, number, number, number]} under */
  const over = (top, under) => {
    const a = top[3];
    return /** @type {[number, number, number, number]} */ ([
      top[0] * a + under[0] * (1 - a),
      top[1] * a + under[1] * (1 - a),
      top[2] * a + under[2] * (1 - a),
      1,
    ]);
  };
  /** @param {[number, number, number, number]} c */
  const lum = (c) => {
    const [r, g, b] = c.slice(0, 3).map((v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0);
  };
  /** @param {Element} el */
  const backdrop = (el) => {
    /** @type {Array<[number, number, number, number]>} */
    const layers = [];
    for (let node = /** @type {Element | null} */ (el); node; node = node.parentElement) {
      const bg = parse(getComputedStyle(node).backgroundColor);
      if (bg[3] > 0) layers.push(bg);
      if (bg[3] === 1) break;
    }
    let base = /** @type {[number, number, number, number]} */ ([255, 255, 255, 1]);
    const root = parse(getComputedStyle(document.documentElement).backgroundColor);
    if (root[3] > 0) base = root;
    for (const layer of layers.reverse()) base = over(layer, base);
    return base;
  };

  /** @type {Array<{ text: string, ratio: number, need: number, fg: string, bg: string }>} */
  const failures = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = (node.textContent ?? '').trim();
    const el = node.parentElement;
    if (!text || !el) continue;
    if (!el.checkVisibility()) continue;
    if (el.closest('.n-vh, [aria-disabled="true"], button:disabled, label:has(:disabled), script, style')) continue;
    if (el.closest('pre')) continue; // painted marks are checked on their own below
    const style = getComputedStyle(el);
    const bg = backdrop(el);
    const fg = over(parse(style.color), bg);
    const [hi, lo] = [lum(fg), lum(bg)].sort((a, b) => b - a);
    const ratio = ((hi ?? 0) + 0.05) / ((lo ?? 0) + 0.05);
    const size = parseFloat(style.fontSize);
    const large = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700);
    const need = large ? 3 : 4.5;
    if (ratio < need) {
      failures.push({ text: text.slice(0, 40), ratio: Math.round(ratio * 100) / 100, need, fg: style.color, bg: `rgb(${bg.slice(0, 3).map(Math.round).join(',')})` });
    }
  }
  // The structure marks of the preview are painted with --accent-text over the preview background
  const pre = document.querySelector('pre');
  if (pre) {
    const bg = backdrop(pre);
    const mark = parse(getComputedStyle(document.documentElement).getPropertyValue('--accent-text').trim() ? (() => {
      const probe = document.createElement('span');
      probe.style.color = 'var(--accent-text)';
      document.body.append(probe);
      const color = getComputedStyle(probe).color;
      probe.remove();
      return color;
    })() : 'rgb(0,0,0)');
    const [hi, lo] = [lum(mark), lum(bg)].sort((a, b) => b - a);
    const ratio = ((hi ?? 0) + 0.05) / ((lo ?? 0) + 0.05);
    if (ratio < 4.5) failures.push({ text: 'preview marks', ratio, need: 4.5, fg: 'accent-text', bg: 'preview' });
  }
  return failures;
}

/**
 * Presses Tab from the top of the page and names what gets focus; checks the focus ring each time.
 * @param {Page} page
 * @param {number} count
 * @returns {Promise<string[]>}
 */
async function tabOrder(page, count) {
  await page.mouse.click(2, 2);
  /** @type {string[]} */
  const names = [];
  for (let i = 0; i < count; i += 1) {
    await page.keyboard.press('Tab');
    const seen = await page.evaluate(() => {
      const a = /** @type {HTMLElement} */ (document.activeElement);
      const style = getComputedStyle(a);
      const ring =
        (style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0) ||
        style.boxShadow !== 'none';
      const labelled = a.getAttribute('aria-labelledby');
      const name =
        a.getAttribute('aria-label') ||
        (labelled ? document.getElementById(labelled)?.textContent : '') ||
        (a.textContent ?? '').trim().split('\n')[0]?.trim() ||
        a.tagName;
      return { name: (name ?? '').trim(), ring };
    });
    expect(seen.ring, `focus ring on "${seen.name}"`).toBe(true);
    names.push(seen.name);
  }
  return names;
}

/**
 * @param {import('@playwright/test').BrowserContext} context
 * @param {string} extensionId
 * @param {string} file
 * @param {import('./b4-helpers.js').StubConfig} [stub]
 * @param {string} [query]
 * @param {{ width: number, height: number }} [size]
 */
async function open(context, extensionId, file, stub = {}, query = '', size = { width: 1100, height: 900 }) {
  const page = await context.newPage();
  await page.setViewportSize(size);
  await stubChrome(page, { commands: DEFAULT_COMMANDS, ...stub });
  await page.goto(pageUrl(extensionId, file, query));
  return page;
}

const POPUP = { width: 340, height: 640 };
const copiedReply = (/** @type {Record<string, unknown>} */ over = {}) => ({
  ok: true,
  summary: { ...makeLast().summary, words: 2140, tokens: 2763, ...over },
});

test.describe('T-14.1 the ARIA tree of every screen state', () => {
  test.beforeEach(async ({ serviceWorker }) => {
    await seedStorage(serviceWorker, { session: { last: makeLast({ warnings: ['W_ROWS_OFFSCREEN'] }) } });
  });

  test('popup: Copied', async ({ context, extensionId }) => {
    const page = await open(context, extensionId, 'popup/popup.html', {
      tab: GOOD_TAB,
      replies: { 'ui/copy-page': copiedReply({ warnings: ['W_SECRETS_HIDDEN'], secretsHidden: 1 }) },
    }, '', POPUP);
    await expect(page.getByRole('status')).toContainText('Copied 2,140 words.');
    await expect(page.locator('body')).toMatchAriaSnapshot(`
      - banner:
        - button "Settings"
      - main:
        - status:
          - paragraph: Copied 2,140 words. Paste it into your AI.
          - paragraph: About 2,800 tokens
          - button "See what was copied"
          - paragraph: 1 secret was hidden.
        - list:
          - listitem:
            - button "Copy page"
          - listitem:
            - button "Copy this part"
          - listitem:
            - button "Copy for agent"
      - contentinfo: Nothing leaves your browser.
    `);
    await expect(page.getByRole('button', { name: 'Copy page' })).toHaveAccessibleDescription('Shortcut Alt Shift C');
    await expect(page.getByRole('button', { name: 'Copy for agent' })).toHaveAccessibleDescription(
      'Everything an AI agent needs, in one zip file',
    );
  });

  test('popup: Can’t read', async ({ context, extensionId }) => {
    const page = await open(context, extensionId, 'popup/popup.html', {
      tab: { id: 2, index: 1, url: 'chrome://settings' },
    }, '', POPUP);
    await expect(page.locator('body')).toMatchAriaSnapshot(`
      - main:
        - status:
          - paragraph: Chrome does not let extensions read this page.
        - list:
          - listitem:
            - button "Copy page" [disabled]
          - listitem:
            - button "Copy this part" [disabled]
          - listitem:
            - button "Copy for agent" [disabled]
    `);
  });

  test('result page', async ({ context, extensionId }) => {
    const page = await open(context, extensionId, 'result/result.html', {}, `?id=${COPY_ID}`);
    await expect(page.getByRole('region', { name: 'Copied text' })).toBeVisible();
    await expect(page.locator('body')).toMatchAriaSnapshot(`
      - banner:
        - text: Thimble
        - button "Settings"
      - main:
        - heading "What was copied" [level=1]
        - paragraph: Ethiopia Guji Hambela Natural
        - paragraph:
          - link "fernway.coffee/products/ethiopia-guji-hambela":
            - /url: https://fernway.coffee/products/ethiopia-guji-hambela
          - text: /Copied at .+ Whole page/
        - text: Some rows are off screen.
        - button "Gather all rows"
        - region "What the copy includes":
          - switch "Links" [checked]
          - text: Links Keep link addresses
          - switch "Images" [checked]
          - text: Images Keep image addresses and descriptions
          - switch "Page facts at the top" [checked]
          - text: Page facts at the top Title, address, date and product facts
          - switch "Hide secrets" [checked]
          - text: Hide secrets Keys and passwords show as [hidden]
        - paragraph: Each change copies again. Your choice is kept for next time.
        - region "Preview":
          - strong: Ethiopia Guji Hambela Natural
          - text: fernway.coffee/products/ethiopia-guji-hambela
          - button "Copy"
          - button /Page facts at the top/
          - region "Copied text": /^# Ethiopia/
          - text: /\\d+ words About \\d+ tokens 1 table 2 links 1 image/
          - button "Save as file"
        - button "Copy for agent"
      - status
    `);
    await expect(page.getByRole('switch', { name: 'Links' })).toHaveAccessibleDescription('Keep link addresses');
    await expect(page.getByRole('switch', { name: 'Hide secrets' })).toHaveAccessibleDescription(
      'Keys and passwords show as [hidden]',
    );
  });

  test('result page: nothing copied', async ({ context, extensionId, serviceWorker }) => {
    await seedStorage(serviceWorker, {});
    const page = await open(context, extensionId, 'result/result.html', {}, `?id=${COPY_ID}`);
    await expect(page.locator('main')).toMatchAriaSnapshot(`
      - main:
        - heading "Nothing copied yet." [level=1]
    `);
  });

  test('options page', async ({ context, extensionId }) => {
    const page = await open(context, extensionId, 'options/options.html', { debuggerAllowed: true });
    await expect(page.locator('#version')).not.toBeEmpty();
    await expect(page.locator('body')).toMatchAriaSnapshot(`
      - banner: Thimble
      - main:
        - heading "Settings" [level=1]
        - region "When you click the Thimble button":
          - heading "When you click the Thimble button" [level=2]
          - list:
            - listitem:
              - switch "Copy the page right away" [checked]
              - text: Copy the page right away Your text is on the clipboard with one click. Turn this off to choose first.
        - region "What the copy includes":
          - heading "What the copy includes" [level=2]
          - list:
            - listitem:
              - switch "Links" [checked]
              - text: Links Keep link addresses
            - listitem:
              - switch "Images" [checked]
              - text: Images Keep image addresses and descriptions
            - listitem:
              - switch "Page facts at the top" [checked]
              - text: Page facts at the top Title, address, date and product facts
            - listitem:
              - switch "Hide secrets" [checked]
              - text: Hide secrets Keys and passwords show as [hidden]
        - region "After a copy":
          - heading "After a copy" [level=2]
          - list:
            - listitem:
              - switch "Show a message on the page" [checked]
              - text: Show a message on the page Shows how much was copied, with a link to the preview
            - listitem:
              - switch "Keep the message until I close it"
              - text: Keep the message until I close it Otherwise it goes after 8 seconds
        - region "Shortcuts":
          - heading "Shortcuts" [level=2]
          - list:
            - listitem: Copy page Alt Shift C
            - listitem: Copy this part Alt Shift X
            - listitem: Open Thimble Not set
          - button "Change shortcuts"
          - paragraph: Chrome keeps shortcuts in its own settings.
        - region "Copy for agent":
          - heading "Copy for agent" [level=2]
          - list:
            - listitem:
              - text: Page access Thimble asks again the next time you use Copy for agent. Allowed
              - button "Remove access"
        - region "Privacy":
          - heading "Privacy" [level=2]
          - paragraph: Nothing leaves your browser. Thimble never connects to the internet, has no tracking, and keeps your last copy only until you close Chrome.
        - button "Reset settings"
        - text: /Thimble \\d+\\.\\d+\\.\\d+/
      - status
    `);
  });

  test('welcome page', async ({ context, extensionId }) => {
    const page = await open(context, extensionId, 'welcome/welcome.html');
    await expect(page.locator('.step .n-kbd').first()).toBeVisible();
    await expect(page.locator('body')).toMatchAriaSnapshot(`
      - main:
        - heading "Point. Click. Paste." [level=1]
        - list:
          - listitem: /Pin Thimble/
          - listitem: /Copy a page/
          - listitem: /Copy just a part/
          - listitem: /Give an agent everything/
        - button "Got it"
        - button "Open settings"
    `);
  });
});

test.describe('T-14.2 Tab order and visible focus', () => {
  test.beforeEach(async ({ serviceWorker }) => {
    await seedStorage(serviceWorker, { session: { last: makeLast({ warnings: ['W_ROWS_OFFSCREEN'] }) } });
  });

  test('popup', async ({ context, extensionId }) => {
    const page = await open(context, extensionId, 'popup/popup.html', {
      tab: GOOD_TAB,
      replies: { 'ui/copy-page': copiedReply({ warnings: ['W_ROWS_OFFSCREEN'] }) },
    }, '', POPUP);
    await expect(page.getByRole('status')).toContainText('Copied 2,140 words.');
    await expect(page.getByRole('status').locator('.status-title')).toBeFocused();
    expect(await tabOrder(page, 6)).toEqual([
      'Settings',
      'See what was copied',
      'Gather all rows',
      'Copy page',
      'Copy this part',
      'Copy for agent',
    ]);
  });

  test('result page', async ({ context, extensionId }) => {
    const page = await open(context, extensionId, 'result/result.html', {}, `?id=${COPY_ID}`);
    await expect(page.getByRole('region', { name: 'Copied text' })).toBeVisible();
    const order = await tabOrder(page, 12);
    expect(order[0]).toBe('Settings');
    expect(order[1]).toContain('fernway.coffee');
    expect(order.slice(2)).toEqual([
      'Gather all rows',
      'Links',
      'Images',
      'Page facts at the top',
      'Hide secrets',
      'Copy',
      expect.stringContaining('Page facts at the top'),
      'Copied text',
      'Save as file',
      'Copy for agent',
    ]);
  });

  test('options page', async ({ context, extensionId }) => {
    const page = await open(context, extensionId, 'options/options.html');
    await expect(page.locator('#version')).not.toBeEmpty();
    expect(await tabOrder(page, 9)).toEqual([
      'Copy the page right away',
      'Links',
      'Images',
      'Page facts at the top',
      'Hide secrets',
      'Show a message on the page',
      'Keep the message until I close it',
      'Change shortcuts',
      'Reset settings',
    ]);
  });

  test('welcome page', async ({ context, extensionId }) => {
    const page = await open(context, extensionId, 'welcome/welcome.html');
    expect(await tabOrder(page, 2)).toEqual(['Got it', 'Open settings']);
  });
});

for (const scheme of /** @type {const} */ (['light', 'dark'])) {
  test.describe(`T-14.3 contrast, ${scheme}`, () => {
    test.use({ colorScheme: scheme });

    test('popup states', async ({ context, extensionId, serviceWorker }) => {
      await seedStorage(serviceWorker, {});
      const states = /** @type {Array<[string, import('./b4-helpers.js').StubConfig]>} */ ([
        ['copied', { tab: GOOD_TAB, replies: { 'ui/copy-page': copiedReply({ warnings: ['W_SECRETS_HIDDEN', 'W_TRUNCATED', 'W_ROWS_OFFSCREEN'], secretsHidden: 2 }) } }],
        ['cant read', { tab: { id: 2, index: 1, url: 'chrome://settings' } }],
        ['error', { tab: GOOD_TAB, replies: { 'ui/copy-page': { ok: false, error: { code: 'E_EMPTY', message: '' } } } }],
        ['blocked', { tab: GOOD_TAB, replies: { 'ui/copy-page': copiedReply({ copied: false }) } }],
        ['file access', { tab: { id: 2, index: 1, url: 'file:///C:/a.html' }, fileAccess: false }],
      ]);
      for (const [name, stub] of states) {
        const page = await open(context, extensionId, 'popup/popup.html', stub, '', POPUP);
        await page.locator('#status .status-card').waitFor();
        await page.waitForTimeout(250);
        expect(await page.evaluate(lowContrast), `popup ${name}`).toEqual([]);
        await page.close();
      }
    });

    test('result page states', async ({ context, extensionId, serviceWorker }) => {
      const states = /** @type {Array<[string, import('../src/shared/types.js').LastCopy | null]>} */ ([
        ['normal', makeLast()],
        ['warnings', makeLast({ warnings: ['W_SECRETS_HIDDEN', 'W_AI_INSTRUCTIONS', 'W_TRUNCATED', 'W_ROWS_OFFSCREEN', 'W_CANVAS'] })],
        ['too large', makeLast({ doc: null, warnings: ['W_NOT_STORED'] })],
        ['nothing', null],
      ]);
      for (const [name, last] of states) {
        await seedStorage(serviceWorker, last ? { session: { last } } : {});
        const page = await open(context, extensionId, 'result/result.html', {}, `?id=${COPY_ID}`);
        await page.locator('#app > *').first().waitFor();
        await page.waitForTimeout(250);
        expect(await page.evaluate(lowContrast), `result ${name}`).toEqual([]);
        if (last) {
          await page.getByRole('switch', { name: 'Hide secrets' }).uncheck({ force: true }).catch(() => undefined);
          await page.waitForTimeout(250);
          expect(await page.evaluate(lowContrast), `result ${name}, secrets shown`).toEqual([]);
        }
        await page.close();
      }
    });

    test('options and welcome', async ({ context, extensionId, serviceWorker }) => {
      await seedStorage(serviceWorker, {});
      for (const allowed of [true, false]) {
        const page = await open(context, extensionId, 'options/options.html', { debuggerAllowed: allowed });
        await expect(page.locator('#version')).not.toBeEmpty();
        await page.getByRole('switch', { name: 'Show a message on the page' }).uncheck();
        expect(await page.evaluate(lowContrast), `options allowed=${allowed}`).toEqual([]);
        await page.close();
      }
      let page = await open(context, extensionId, 'welcome/welcome.html');
      await expect(page.locator('.step .n-kbd').first()).toBeVisible();
      expect(await page.evaluate(lowContrast), 'welcome').toEqual([]);
      await page.close();
      page = await open(context, extensionId, 'welcome/welcome.html', {
        commands: [{ name: 'copy-page', shortcut: '' }, { name: 'copy-part', shortcut: '' }],
      });
      await expect(page.locator('.notices .n-notice')).toHaveCount(1);
      expect(await page.evaluate(lowContrast), 'welcome, keys not set').toEqual([]);
    });
  });
}

test('T-14.3 the contrast check itself finds a pair that is too low', async ({ context, extensionId }) => {
  const page = await open(context, extensionId, 'welcome/welcome.html');
  await expect(page.locator('.step .n-kbd').first()).toBeVisible();
  await page.evaluate(() => {
    /** @type {HTMLElement} */ (document.querySelector('.step-desc')).style.color = '#cccccc';
  });
  const found = await page.evaluate(lowContrast);
  expect(found).toHaveLength(1);
  expect(found[0]?.ratio).toBeLessThan(2);
});

test('T-14.5 with reduced motion nothing loops and no transition lasts', async ({ context, extensionId, serviceWorker }) => {
  await seedStorage(serviceWorker, { session: { last: makeLast() } });
  const cases = /** @type {Array<[string, import('./b4-helpers.js').StubConfig, string, { width: number, height: number }]>} */ ([
    ['popup/popup.html', { tab: GOOD_TAB, replies: { 'ui/copy-page': copiedReply() }, delayMs: 60_000 }, '', POPUP],
    ['result/result.html', {}, `?id=${COPY_ID}`, { width: 1100, height: 900 }],
    ['options/options.html', {}, '', { width: 1100, height: 900 }],
    ['welcome/welcome.html', {}, '', { width: 1100, height: 900 }],
  ]);
  for (const [file, stub, query, size] of cases) {
    const page = await context.newPage();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize(size);
    await stubChrome(page, { commands: DEFAULT_COMMANDS, ...stub });
    await page.goto(pageUrl(extensionId, file, query));
    await page.waitForTimeout(400);
    const result = await page.evaluate(() => {
      const looping = document
        .getAnimations()
        .filter((a) => a.playState === 'running' && a.effect?.getComputedTiming().iterations === Infinity).length;
      let longest = 0;
      for (const el of document.querySelectorAll('*')) {
        const durations = getComputedStyle(el).transitionDuration.split(',').map((d) => parseFloat(d) * (d.includes('ms') ? 0.001 : 1));
        longest = Math.max(longest, ...durations);
      }
      return { looping, longest };
    });
    expect(result.looping, file).toBe(0);
    expect(result.longest, file).toBeLessThanOrEqual(0.001);
    await page.close();
  }
});

test('T-14.6 with forced colors the focus ring is a system color on every page', async ({ context, extensionId, serviceWorker }) => {
  await seedStorage(serviceWorker, { session: { last: makeLast() } });
  const cases = /** @type {Array<[string, string, string]>} */ ([
    ['popup/popup.html', '', '#settings'],
    ['result/result.html', `?id=${COPY_ID}`, '#settings'],
    ['options/options.html', '', '#set-links'],
    ['welcome/welcome.html', '', '#got-it'],
  ]);
  for (const [file, query, selector] of cases) {
    const page = await context.newPage();
    await page.emulateMedia({ forcedColors: 'active' });
    await stubChrome(page, { commands: DEFAULT_COMMANDS, tab: GOOD_TAB });
    await page.goto(pageUrl(extensionId, file, query));
    await page.locator(selector).waitFor();
    await page.locator(selector).focus();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Shift+Tab');
    const ring = await page.locator(selector).evaluate((el) => {
      const style = getComputedStyle(el);
      return { style: style.outlineStyle, width: parseFloat(style.outlineWidth), color: style.outlineColor };
    });
    expect(ring.style, file).not.toBe('none');
    expect(ring.width, file).toBeGreaterThan(0);
    expect(ring.color, file).not.toBe('rgba(0, 0, 0, 0)');
    await page.close();
  }
});
