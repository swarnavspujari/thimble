// @ts-check
// Welcome page, opened once after install (docs/product/screens.md S7). The key names in the
// steps are the real ones from Chrome, because another extension can take a key.

import { el, icon, keycaps, closeThisTab, loadShortcuts } from '../popup/ui.js';

/** @param {string} name "page" or "part" @param {string[]} keys */
function fillKeys(name, keys) {
  const slot = document.querySelector(`[data-keys="${name}"]`);
  const set = /** @type {HTMLElement | null} */ (document.querySelector(`[data-set="${name}"]`));
  const unset = /** @type {HTMLElement | null} */ (document.querySelector(`[data-unset="${name}"]`));
  const has = keys.length > 0;
  if (slot && has) slot.replaceChildren(keycaps(keys));
  if (set) set.hidden = !has;
  if (unset) unset.hidden = has;
}

async function init() {
  document.getElementById('got-it')?.addEventListener('click', () => void closeThisTab());
  document.getElementById('open-settings')?.addEventListener('click', () => {
    void chrome.runtime.openOptionsPage();
  });

  const keys = await loadShortcuts();
  fillKeys('page', keys.page);
  fillKeys('part', keys.part);

  // A command with no key: Chrome did not assign the suggested one (it may be in use, or Chrome
  // may not have set it). Say it is not set, and offer one way to set it.
  const notices = /** @type {HTMLElement} */ (document.getElementById('notices'));
  /** @type {string[]} */
  const missing = [];
  if (keys.page.length === 0) missing.push('Copy page');
  if (keys.part.length === 0) missing.push('Copy this part');
  if (missing.length === 0) return;

  const set = el('button', { class: 'n-btn n-btn-sm', attrs: { type: 'button' }, text: 'Set shortcuts' });
  set.addEventListener('click', () => {
    void chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });
  });
  const text =
    missing.length === 2
      ? 'The shortcuts for Copy page and Copy this part are not set. Choose keys in Chrome’s shortcut settings.'
      : `The shortcut for ${missing[0]} is not set. Choose a key in Chrome’s shortcut settings.`;
  notices.append(el('div', { class: 'n-notice n-notice-warn' }, icon('warning'), el('span', { text }), set));
}

void init();
