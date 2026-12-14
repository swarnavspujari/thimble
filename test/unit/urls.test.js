// @ts-check
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { classifyUrl } from '../../src/shared/urls.js';

/**
 * @param {string | undefined} url
 * @param {string | null} expected
 * @param {boolean} [fileAccess]
 */
function check(url, expected, fileAccess = false) {
  assert.equal(classifyUrl(url, fileAccess), expected, `${url} (fileAccess ${fileAccess})`);
}

test('no url and the new tab pages are E_NO_PAGE', () => {
  check(undefined, 'E_NO_PAGE');
  check('', 'E_NO_PAGE');
  check('about:blank', 'E_NO_PAGE');
  check('chrome://newtab', 'E_NO_PAGE');
  check('chrome://newtab/', 'E_NO_PAGE');
  check('chrome-search://local-ntp/local-ntp.html', 'E_NO_PAGE');
  check('edge://newtab/', 'E_NO_PAGE');
});

test('browser-internal and special protocols are E_RESTRICTED_PAGE', () => {
  for (const url of [
    'chrome://settings',
    'chrome://extensions/',
    'chrome-extension://abcdefghijklmnopabcdefghijklmnop/src/popup/popup.html',
    'chrome-untrusted://terminal/',
    'devtools://devtools/bundled/inspector.html',
    'edge://settings',
    'brave://settings',
    'view-source:https://example.com/',
    'about:config',
    'data:text/html,hello',
    'javascript:void(0)',
    'blob:https://example.com/3f0c6d55-6b3b-4d10-9a2e-3b1f3a1e0c11',
    'filesystem:https://example.com/temporary/a.txt',
  ]) {
    check(url, 'E_RESTRICTED_PAGE');
    check(url, 'E_RESTRICTED_PAGE', true);
  }
});

test('the Chrome Web Store and the Edge add-ons site are E_WEB_STORE', () => {
  check('https://chromewebstore.google.com/', 'E_WEB_STORE');
  check('https://chromewebstore.google.com/detail/thimble/abc', 'E_WEB_STORE');
  check('https://chrome.google.com/webstore/detail/thimble/abc', 'E_WEB_STORE');
  check('https://microsoftedge.microsoft.com/addons/detail/x/y', 'E_WEB_STORE');
});

test('other paths on those hosts are ordinary pages', () => {
  check('https://chrome.google.com/', null);
  check('https://chrome.google.com/intl/en/chrome/', null);
  check('https://microsoftedge.microsoft.com/', null);
  check('https://microsoftedge.microsoft.com/help', null);
  check('https://notchromewebstore.google.com/', null);
});

test('file: needs access to files', () => {
  check('file:///C:/Users/a/page.html', 'E_FILE_ACCESS', false);
  check('file:///C:/Users/a/page.html', null, true);
});

test('http and https pages are readable', () => {
  check('https://example.com/', null);
  check('http://example.com/a?b=c#d', null);
  check('http://localhost:3000/', null);
});

test('any other protocol is E_RESTRICTED_PAGE, and so is an unparsable url', () => {
  check('ftp://example.com/file', 'E_RESTRICTED_PAGE');
  check('ws://example.com/', 'E_RESTRICTED_PAGE');
  check('mailto:a@b.test', 'E_RESTRICTED_PAGE');
  check('not a url', 'E_RESTRICTED_PAGE');
  check('://x', 'E_RESTRICTED_PAGE');
});

test('first match wins: the new tab rule comes before the protocol rule', () => {
  check('chrome://newtab', 'E_NO_PAGE');
  check('chrome://newtab-x', 'E_RESTRICTED_PAGE');
  check('about:blank#x', 'E_NO_PAGE');
  check('about:blank-not', 'E_RESTRICTED_PAGE');
});
