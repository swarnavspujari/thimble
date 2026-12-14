// @ts-check
// Settings page (docs/product/screens.md S6). Every change is saved at once; the status region
// says "Saved." and nothing else moves.

import { DEFAULT_KIT_CHOICES, DEFAULT_SETTINGS, normalizeSettings } from '../shared/settings.js';
import { el, keycaps, loadShortcuts, patchSettings, readSettings } from '../popup/ui.js';

/** @typedef {import('../shared/settings.js').Settings} Settings */

/** @type {chrome.permissions.Permissions} */
const DEBUGGER = { permissions: ['debugger'] };

const statusEl = /** @type {HTMLElement} */ (document.getElementById('status'));
/** @type {HTMLInputElement[]} */
const switches = Array.from(document.querySelectorAll('input[data-setting]'));
/** @type {ReturnType<typeof setTimeout> | undefined} */
let announceTimer;

/**
 * Re-announces even when the text is the same as last time.
 * @param {string} text
 */
function announce(text) {
  statusEl.textContent = '';
  clearTimeout(announceTimer);
  announceTimer = setTimeout(() => {
    statusEl.textContent = text;
  }, 30);
}

/** @param {Settings} settings */
function showSettings(settings) {
  for (const input of switches) {
    const key = /** @type {keyof Settings} */ (input.dataset['setting']);
    input.checked = settings[key] === true;
  }
  const stays = /** @type {HTMLInputElement} */ (document.getElementById('set-toastStays'));
  stays.disabled = !settings.showToast;
}

async function showShortcuts() {
  const keys = await loadShortcuts();
  for (const name of /** @type {const} */ (['page', 'part', 'open'])) {
    const slot = /** @type {HTMLElement} */ (document.getElementById(`keys-${name}`));
    const list = keys[name];
    slot.replaceChildren(
      list.length > 0 ? keycaps(list) : el('span', { class: 'n-muted', text: 'Not set' }),
    );
  }
}

async function showAccess() {
  let allowed = false;
  try {
    allowed = await chrome.permissions.contains(DEBUGGER);
  } catch {
    allowed = false;
  }
  const pill = /** @type {HTMLElement} */ (document.getElementById('access-pill'));
  pill.textContent = allowed ? 'Allowed' : 'Not allowed';
  pill.dataset['tone'] = allowed ? 'success' : 'muted';
  /** @type {HTMLElement} */ (document.getElementById('remove-access')).hidden = !allowed;
  /** @type {HTMLElement} */ (document.getElementById('access-note')).textContent = allowed
    ? 'Thimble asks again the next time you use Copy for agent.'
    : 'Thimble asks for it the first time you use Copy for agent.';
}

async function init() {
  // Another page (the preview) can change a switch; Chrome's shortcut page can change keys.
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes['settings']) showSettings(normalizeSettings(changes['settings'].newValue));
  });
  chrome.permissions.onAdded.addListener(() => void showAccess());
  chrome.permissions.onRemoved.addListener(() => void showAccess());
  window.addEventListener('focus', () => void showShortcuts());

  for (const input of switches) {
    input.addEventListener('change', async () => {
      const key = /** @type {keyof Settings} */ (input.dataset['setting']);
      const next = await patchSettings({ [key]: input.checked });
      showSettings(next);
      announce('Saved.');
    });
  }

  document.getElementById('change-shortcuts')?.addEventListener('click', () => {
    void chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });
  });

  document.getElementById('remove-access')?.addEventListener('click', async () => {
    try {
      await chrome.permissions.remove(DEBUGGER);
    } catch {
      // Nothing to remove; the pill below shows the truth.
    }
    await showAccess();
    announce('Saved.');
  });

  document.getElementById('reset')?.addEventListener('click', async () => {
    await chrome.storage.local.set({
      settings: { ...DEFAULT_SETTINGS },
      kitChoices: { ...DEFAULT_KIT_CHOICES },
    });
    showSettings(normalizeSettings(undefined));
    announce('Settings are back to the start.');
  });

  showSettings(await readSettings());
  await Promise.all([showShortcuts(), showAccess()]);
  // The version is the last thing shown: the page is ready.
  /** @type {HTMLElement} */ (document.getElementById('version')).textContent =
    `Thimble ${chrome.runtime.getManifest().version}`;
}

void init();
