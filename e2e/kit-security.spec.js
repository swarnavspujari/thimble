// @ts-check
/**
 * The security review's PoCs (design/sec in the review worktree) as permanent end-to-end tests:
 * a page plants secrets in unusual places, a full kit is made, and the unzipped kit (every file,
 * plus the clipboard index) must hold none of them. Also: a page that steers the tab to another
 * site mid-kit, a page-chosen frame address for cookie names, an oversized POST body, and two
 * kit windows where the first is closed mid-capture.
 */

import { test as base, expect } from '@playwright/test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { buildExtension } from './build-extension.mjs';
import { findServiceWorker, launchExtensionContext } from './fixtures.js';
import { delay, pollUntil } from './util.js';

/** @typedef {import('@playwright/test').BrowserContext} BrowserContext */
/** @typedef {import('@playwright/test').Page} Page */
/** @typedef {import('@playwright/test').Worker} Worker */

const JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJwb2MtdXNlciJ9.cG9jLXNpZ25hdHVyZS12YWx1ZQ';
/** Planted values of kit-leak.poc.mjs (default mode). */
const M = {
  camelJson: 'CAMELJSON1111abcd', xssi: 'XSSITOKEN2222abcd', multipart: 'MULTIPARTPW3333', fragment: 'FRAGTOKEN4444abcd',
  inlineScript: 'INLINESTATE5555', dataAttr: 'DATAATTR6666abcd', camelInput: 'CAMELINPUT7777', textarea: 'TEXTAREAKEY8888',
  consoleUrl: 'CONSOLEURL9999', stackUrl: 'STACKTOKEN1010', urlEncJwt: 'cG9jLXNpZ25hdHVyZS12YWx1ZQ',
  lowerBearer: 'LOWERBEARERabcdefghijklmnop', hdrCsrf: 'HDRCSRF1212', plainPw: 'PLAINPW1313', nested: 'NESTEDJSON1414',
  dataSrc: 'DATASRC1616', graphqlCamel: 'GQLCAMEL1717', hiddenInput: 'HIDDENINPUT1818',
};

function leakPage() {
  return `<!doctype html><html><head><meta charset="utf-8"><title>Sec PoC</title></head><body>
<h1>Dashboard</h1>
<p>Welcome back.</p>
<div id="w" data-api-token="${M.dataAttr}">widget</div>
<img data-src="/img/a.png?token=${M.dataSrc}" alt="lazy">
<form><input type="hidden" name="state" value="${M.hiddenInput}"></form>
<label>Token <input type="text" readonly name="apiToken" value="${M.camelInput}"></label>
<label>Key <textarea name="private_key">${M.textarea}</textarea></label>
<p><label>Password <input id="pw" type="password" value="secret-pw" style="width:200px;height:40px;background:#fff;border:0"></label></p>
<script>window.__STATE__ = {"user":{"sessionToken":"${M.inlineScript}"}};</script>
<script src="/boom.js?token=${M.stackUrl}"></script>
<script>
  fetch('/api/me').then(r => r.text()).then(() => fetch('/api/xssi')).then(r => r.text())
  .then(() => { const f = new FormData(); f.append('user','bob'); f.append('password','${M.multipart}'); return fetch('/api/login', { method: 'POST', body: f }); })
  .then(() => fetch('/api/plain')).then(() => fetch('/api/nested'))
  .then(() => fetch('/api/next?next=%2Fcb%3Fid_token%3D${JWT}'))
  .then(() => fetch('/api/gql', { method: 'POST', headers: {'content-type':'application/json'}, body: JSON.stringify({ query: 'mutation{x}', variables: { refreshToken: '${M.graphqlCamel}' } }) }))
  .then(() => { navigator.sendBeacon('/api/beacon', 'user=bob&password=${M.plainPw}'); console.error('request failed https://api.example.test/v1?token=${M.consoleUrl}'); window.__done = true; });
</script>
</body></html>`;
}

/**
 * @param {'leak'|'nav'|'post'|'cook'|'slow'} mode
 * @returns {Promise<{ server: http.Server, port: number }>}
 */
async function startServer(mode) {
  let port = 0;
  const server = http.createServer((req, res) => {
    const u = new URL(req.url ?? '/', 'http://127.0.0.1');
    /** @param {unknown} o @param {Record<string, string>} [extra] */
    const json = (o, extra = {}) => {
      res.writeHead(200, { 'content-type': 'application/json', ...extra });
      res.end(typeof o === 'string' ? o : JSON.stringify(o));
    };
    /** @param {string} s */
    const html = (s) => {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(s);
    };
    switch (u.pathname) {
      case '/app':
        if (mode === 'leak') return html(leakPage());
        if (mode === 'nav') {
          return html(`<!doctype html><title>Nav PoC</title><h1>Hello</h1><script>window.__done=true; if (performance.getEntriesByType('navigation')[0].type === 'reload') setTimeout(() => { location.href = 'http://localhost:${port}/victim'; }, 300);</script>`);
        }
        if (mode === 'post') {
          return html(`<!doctype html><title>Post</title><h1>x</h1><script>fetch('/api/up',{method:'POST',headers:{'content-type':'text/plain'},body:'A'.repeat(3000000)+'BIG'+'POSTEND'}).then(()=>{window.__done=true})</script>`);
        }
        if (mode === 'cook') {
          return html(`<!doctype html><title>Cookie</title><h1>x</h1><iframe src="http://localhost:${port}/nothing" width="20" height="20" title="t"></iframe><script>window.__done=true</script>`);
        }
        return html(`<!doctype html><title>P ${u.search}</title><h1>hi</h1><script>window.__done=true; setInterval(()=>fetch('/ping?'+Math.random()),50)</script>`);
      case '/setc':
        res.writeHead(200, { 'content-type': 'text/html', 'set-cookie': 'VICTIMSESSIONNAME=v; Path=/; HttpOnly' });
        res.end('ok');
        return;
      case '/victim': return html('<!doctype html><title>Bank</title><p>Balance: VICTIMDATA4242</p><script>fetch("/api/statements")</script>');
      case '/api/statements': return json({ account: 'VICTIMACCT4343', balance: 1 });
      case '/boom.js':
        res.writeHead(200, { 'content-type': 'text/javascript' });
        res.end('function f(){ throw new Error("boom"); } f();');
        return;
      case '/api/me': return json({ user: 'bob', accessToken: M.camelJson, refreshToken: M.camelJson, clientSecret: M.camelJson }, { 'X-CSRFToken': M.hdrCsrf });
      case '/api/xssi': return json(`)]}'\n{"access_token":"${M.xssi}"}`);
      case '/api/plain':
        res.writeHead(200, { 'content-type': 'text/plain' });
        res.end(`debug dump\nauthorization: bearer ${M.lowerBearer}\n`);
        return;
      case '/api/nested': return json({ payload: JSON.stringify({ access_token: M.nested }) });
      default:
        req.resume();
        return json({ ok: true });
    }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', () => r(undefined)));
  const address = server.address();
  port = typeof address === 'object' && address ? address.port : 0;
  return { server, port };
}

/** @param {Buffer} buf @returns {{ name: string, data: Buffer }[]} */
function unzip(buf) {
  const end = buf.length - 22;
  const count = buf.readUInt16LE(end + 10);
  let p = buf.readUInt32LE(end + 16);
  const out = [];
  for (let i = 0; i < count; i++) {
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const nlen = buf.readUInt16LE(p + 28);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nlen).toString('utf8');
    const at = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(at, at + csize);
    out.push({ name, data: method === 8 ? zlib.inflateRawSync(raw) : Buffer.from(raw) });
    p += 46 + nlen + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
  }
  return out;
}

/**
 * @typedef {{ context: BrowserContext, sw: Worker }} Env
 * @param {(env: Env) => Promise<void>} body
 */
async function withExtension(body) {
  const outDir = await mkdtemp(path.join(os.tmpdir(), 'thimble-e2e-sec-'));
  await rm(outDir, { recursive: true, force: true });
  const dir = await buildExtension({ outDir, debugger: true, kitHook: true });
  const { context, profileDir } = await launchExtensionContext({ extensionDir: dir });
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  try {
    const sw = await findServiceWorker(context);
    await pollUntil(() => sw.evaluate(async () => (await chrome.tabs.query({})).some((t) => (t.url ?? '').includes('/src/welcome/welcome.html'))), { message: 'the welcome tab did not open' });
    await body({ context, sw });
  } finally {
    await context.close();
    await rm(profileDir, { recursive: true, force: true }).catch(() => undefined);
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}

/**
 * Opens the kit window for the tab showing `url`, the way the worker does.
 * @param {Env} env
 * @param {string} url
 * @returns {Promise<{ kit: Page, tabId: number }>}
 */
async function openKitFor({ context, sw }, url) {
  const pagePromise = context.waitForEvent('page', { predicate: (p) => p.url().includes('/src/kit/kit.html') });
  const tabId = await sw.evaluate(async (pageUrl) => {
    const tab = (await chrome.tabs.query({})).find((t) => t.url === pageUrl);
    if (!tab || tab.id === undefined) throw new Error('tab not found');
    const nonce = crypto.randomUUID();
    await chrome.storage.session.set({ kitSession: { nonce, tabId: tab.id, windowId: tab.windowId, url: pageUrl, title: tab.title ?? '', at: Date.now(), attached: false } });
    await chrome.storage.local.set({ kitChoices: { v: 1, reload: true } });
    await chrome.windows.create({ url: `${chrome.runtime.getURL('src/kit/kit.html')}#${nonce}`, type: 'popup', width: 440, height: 680, focused: true });
    return tab.id;
  }, url);
  const kit = await pagePromise;
  await kit.waitForLoadState('domcontentloaded');
  await expect(kit.locator('.n-kit-size .n-skeleton-line')).toHaveCount(0, { timeout: 20_000 });
  return { kit, tabId };
}

/**
 * Makes the kit and returns every file of the zip plus the clipboard index.
 * @param {Env} env
 * @param {Page} kit
 * @returns {Promise<{ name: string, data: Buffer }[]>}
 */
async function makeKit({ sw }, kit) {
  await kit.getByRole('button', { name: 'Make kit' }).click();
  await expect(kit.getByRole('heading', { name: 'Your kit is ready.' })).toBeVisible({ timeout: 60_000 });
  const item = await pollUntil(async () => {
    const list = await sw.evaluate(() => chrome.downloads.search({}));
    return list[0]?.state === 'complete' ? list[0] : null;
  }, { timeoutMs: 20_000, message: 'the kit was not saved' });
  const files = unzip(await readFile(item.filename));
  files.push({ name: '(clipboard index)', data: Buffer.from(await kit.evaluate(() => navigator.clipboard.readText())) });
  return files;
}

/**
 * @param {{ name: string, data: Buffer }[]} files
 * @param {string[]} markers
 * @returns {string[]} "marker in file" for each one found
 */
function leaks(files, markers) {
  const out = [];
  for (const f of files) {
    if (f.name === 'screenshot.png') continue;
    const t = f.data.toString('utf8');
    for (const m of markers) if (t.includes(m)) out.push(`${m} in ${f.name}`);
  }
  return out;
}

const test = base;

test.describe('kit security (security review PoCs)', () => {
  test('security review HIGH: secrets planted in bodies, markup, scripts, errors and the address never reach the kit', async () => {
    test.setTimeout(120_000);
    const s = await startServer('leak');
    try {
      await withExtension(async (env) => {
        const app = await env.context.newPage();
        const url = `http://127.0.0.1:${s.port}/app#access_token=${M.fragment}`;
        await app.goto(url);
        await app.waitForFunction(() => /** @type {any} */ (window).__done === true);
        await app.bringToFront();
        const box = await app.evaluate(() => {
          const r = /** @type {Element} */ (document.getElementById('pw')).getBoundingClientRect();
          return { x: r.x + scrollX + r.width / 2, y: r.y + scrollY + r.height / 2, docWidth: document.documentElement.scrollWidth };
        });
        const { kit } = await openKitFor(env, url);
        const files = await makeKit(env, kit);
        expect(leaks(files, Object.values(M))).toEqual([]);
        // Every file the PoC looked at is there.
        expect(files.map((f) => f.name)).toEqual(expect.arrayContaining(['INDEX.md', 'page.html', 'loaded.har.json', 'page-errors.jsonl', 'page-outline.yaml', 'screenshot.png']));
        // INDEX.md says what the screenshot is.
        const index = files.find((f) => f.name === 'INDEX.md')?.data.toString('utf8') ?? '';
        expect(index).toContain('password and key fields are blacked out');
        // The password field is black in the screenshot (security review INFO c).
        const png = files.find((f) => f.name === 'screenshot.png')?.data;
        expect(png).toBeTruthy();
        const pixel = await kit.evaluate(async ({ b64, at }) => {
          const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
          const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
          const scale = bmp.width / at.docWidth;
          const c = new OffscreenCanvas(bmp.width, bmp.height);
          const ctx = /** @type {OffscreenCanvasRenderingContext2D} */ (c.getContext('2d'));
          ctx.drawImage(bmp, 0, 0);
          return [...ctx.getImageData(Math.round(at.x * scale), Math.round(at.y * scale), 1, 1).data];
        }, { b64: /** @type {Buffer} */ (png).toString('base64'), at: box });
        expect(pixel.slice(0, 3)).toEqual([0, 0, 0]);
      });
    } finally {
      s.server.close();
    }
  });

  test('security review HIGH: a secret-named textarea and hidden inputs are never written, even with hiding off', async () => {
    test.setTimeout(120_000);
    const s = await startServer('leak');
    try {
      await withExtension(async (env) => {
        const app = await env.context.newPage();
        const url = `http://127.0.0.1:${s.port}/app`;
        await app.goto(url);
        await app.waitForFunction(() => /** @type {any} */ (window).__done === true);
        await app.bringToFront();
        const { kit } = await openKitFor(env, url);
        await kit.getByRole('switch', { name: 'Hide passwords, keys and cookies' }).click();
        await expect(kit.getByRole('switch', { name: 'Hide passwords, keys and cookies' })).not.toBeChecked();
        const files = await makeKit(env, kit);
        const own = files.filter((f) => ['page.html', 'page-outline.yaml', 'INDEX.md', '(clipboard index)'].includes(f.name));
        expect(leaks(own, [M.textarea, M.camelInput, M.hiddenInput])).toEqual([]);
        // Hiding is really off: the camelCase JSON value is in the HAR.
        expect(leaks(files, [M.camelJson]).length).toBeGreaterThan(0);
      });
    } finally {
      s.server.close();
    }
  });

  test('security review MEDIUM: a page that leaves for another site mid-kit stops it, and nothing is saved', async () => {
    test.setTimeout(120_000);
    const s = await startServer('nav');
    try {
      await withExtension(async (env) => {
        const app = await env.context.newPage();
        const url = `http://127.0.0.1:${s.port}/app`;
        await app.goto(url);
        await app.waitForFunction(() => /** @type {any} */ (window).__done === true);
        await app.bringToFront();
        const { kit } = await openKitFor(env, url);
        await kit.getByRole('button', { name: 'Make kit' }).click();
        await expect(kit.getByText('The page went to another site while Thimble was recording, so Thimble stopped. Nothing was saved.')).toBeVisible({ timeout: 60_000 });
        await delay(500);
        expect(await env.sw.evaluate(() => chrome.downloads.search({}))).toEqual([]);
      });
    } finally {
      s.server.close();
    }
  });

  test('security review LOW 1: cookie names come from the top page only, not from a frame the page chose', async () => {
    test.setTimeout(120_000);
    const s = await startServer('cook');
    try {
      await withExtension(async (env) => {
        const app = await env.context.newPage();
        await app.goto(`http://localhost:${s.port}/setc`);
        const url = `http://127.0.0.1:${s.port}/app`;
        await app.goto(url);
        await app.waitForFunction(() => /** @type {any} */ (window).__done === true);
        await app.bringToFront();
        const { kit } = await openKitFor(env, url);
        const files = await makeKit(env, kit);
        expect(leaks(files, ['VICTIMSESSIONNAME'])).toEqual([]);
      });
    } finally {
      s.server.close();
    }
  });

  test('security review LOW 3: a request body over the limit is left out of the HAR', async () => {
    test.setTimeout(120_000);
    const s = await startServer('post');
    try {
      await withExtension(async (env) => {
        const app = await env.context.newPage();
        const url = `http://127.0.0.1:${s.port}/app`;
        await app.goto(url);
        await app.waitForFunction(() => /** @type {any} */ (window).__done === true);
        await app.bringToFront();
        const { kit } = await openKitFor(env, url);
        const files = await makeKit(env, kit);
        const har = JSON.parse(files.find((f) => f.name === 'loaded.har.json')?.data.toString('utf8') ?? '{}');
        const posts = har.log.entries.filter((/** @type {any} */ e) => e.request.method === 'POST');
        expect(posts.length).toBeGreaterThan(0);
        for (const e of posts) expect(e.request.postData).toBeUndefined();
        expect(files.find((f) => f.name === 'loaded.har.json')?.data.toString('utf8')).not.toContain('BIGPOSTEND');
      });
    } finally {
      s.server.close();
    }
  });

  test('security review LOW 2: closing the first kit window detaches its tab after a second kit window opened', async () => {
    test.setTimeout(120_000);
    const s = await startServer('slow');
    try {
      await withExtension(async (env) => {
        const a = await env.context.newPage();
        await a.goto(`http://127.0.0.1:${s.port}/app?a`);
        const b = await env.context.newPage();
        await b.goto(`http://127.0.0.1:${s.port}/app?b`);
        await a.bringToFront();
        const first = await openKitFor(env, `http://127.0.0.1:${s.port}/app?a`);
        await first.kit.getByRole('button', { name: 'Make kit' }).click();
        await expect(first.kit.getByRole('heading', { name: 'Making your kit' })).toBeVisible();
        await pollUntil(() => env.sw.evaluate(async () => /** @type {unknown[]} */ ((await chrome.storage.session.get('kitAttached'))['kitAttached'] ?? []).length > 0), { timeoutMs: 20_000, message: 'kit 1 did not attach' });
        await b.bringToFront();
        const second = await openKitFor(env, `http://127.0.0.1:${s.port}/app?b`);
        await first.kit.close();
        const detached = await pollUntil(async () => {
          const r = await second.kit.evaluate((id) => chrome.debugger.sendCommand({ tabId: id }, 'Page.getFrameTree')
            .then(() => false, (e) => /not attached/i.test(String(e?.message ?? e))), first.tabId);
          return r || null;
        }, { timeoutMs: 10_000, message: 'the first tab stayed attached' });
        expect(detached).toBe(true);
      });
    } finally {
      s.server.close();
    }
  });
});
