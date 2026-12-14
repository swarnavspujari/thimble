// @ts-check
// Popup: three actions and the status of the last copy (docs/product/screens.md S1).
// The popup sends messages to the service worker and shows what comes back. It never reads
// the page itself.

import { ERR, ERROR_TEXT, WARN } from '../shared/errors.js';
import { LIMITS, PATHS } from '../shared/constants.js';
import { MSG } from '../shared/protocol.js';
import { classifyUrl } from '../shared/urls.js';
import {
  el,
  icon,
  keycaps,
  loadShortcuts,
  openBeside,
  readLast,
  readSettings,
  send,
  shortcutDescription,
} from './ui.js';
import {
  copiedHeadline,
  popupWarnings,
  recentLine,
  tokensLabel,
  warningText,
} from './view.js';

/** @typedef {import('../shared/types.js').CopySummary} CopySummary */

/**
 * @typedef {{ kind: 'idle' }
 *   | { kind: 'copying', long: boolean }
 *   | { kind: 'copied', summary: CopySummary }
 *   | { kind: 'recent', summary: CopySummary }
 *   | { kind: 'blocked', summary: CopySummary, again: boolean }
 *   | { kind: 'error', code: string }
 *   | { kind: 'cant-read', code: string }} State
 */

/** Codes that mean "Thimble cannot read this tab at all": the three actions are dimmed. */
/** @type {Set<string>} */
const CANT_READ = new Set([ERR.NO_PAGE, ERR.RESTRICTED_PAGE, ERR.WEB_STORE]);
/** Codes the "Try again" button offers a second go for. */
/** @type {Set<string>} */
const RETRY = new Set([ERR.EMPTY, ERR.PAGE_TIMEOUT, ERR.PAGE_CHANGED, ERR.INJECT_FAILED]);

const statusEl = /** @type {HTMLElement} */ (document.getElementById('status'));
const rows = {
  page: /** @type {HTMLButtonElement} */ (document.getElementById('row-page')),
  part: /** @type {HTMLButtonElement} */ (document.getElementById('row-part')),
  agent: /** @type {HTMLButtonElement} */ (document.getElementById('row-agent')),
};

/** @type {chrome.tabs.Tab | undefined} */
let tab;
/** The text of the last copy, kept ready so the Copy button can write inside its click. */
let blockedText = '';
/** @type {State} */
let state = { kind: 'idle' };
/** @type {ReturnType<typeof setTimeout> | undefined} */
let longTimer;

/** @returns {Promise<void>} */
async function init() {
  const [tabs, fileAccess, shortcuts, settings, last] = await Promise.all([
    chrome.tabs.query({ active: true, currentWindow: true }).catch(() => []),
    chrome.extension.isAllowedFileSchemeAccess().catch(() => false),
    loadShortcuts(),
    readSettings(),
    readLast(),
  ]);
  tab = tabs[0];

  setKeys('page', shortcuts.page);
  setKeys('part', shortcuts.part);

  rows.page.addEventListener('click', onCopyPage);
  rows.part.addEventListener('click', onCopyPart);
  rows.agent.addEventListener('click', onCopyForAgent);
  document.getElementById('settings')?.addEventListener('click', () => {
    void chrome.runtime.openOptionsPage().then(() => window.close());
  });

  const code = classifyUrl(tab?.url, fileAccess);
  if (code !== null) {
    show(CANT_READ.has(code) ? { kind: 'cant-read', code } : { kind: 'error', code });
    return;
  }

  // Recent-copy rule (contracts 2.1): show the copy, send nothing.
  if (
    last &&
    tab &&
    last.tabId === tab.id &&
    last.url === tab.url &&
    Date.now() - Date.parse(last.summary.at) < LIMITS.recentCopyMs
  ) {
    show({ kind: 'recent', summary: last.summary });
    return;
  }
  // Nothing to show yet: the first row is the way in. (A card that has something to say takes
  // the focus itself, so no row keeps a ring that reads as "click this next".)
  rows.page.focus();
  if (settings.copyOnOpen) void runCopy();
}

/**
 * @param {'page' | 'part'} name
 * @param {string[]} keys
 */
function setKeys(name, keys) {
  const slot = /** @type {HTMLElement} */ (document.getElementById(`keys-${name}`));
  slot.replaceChildren(...(keys.length > 0 ? [keycaps(keys)] : []));
  const description = document.getElementById(`row-${name}-desc`);
  if (description) description.textContent = shortcutDescription(keys);
}

/** @returns {boolean} */
function rowsDisabled() {
  return state.kind === 'cant-read';
}

/**
 * Rows stay focusable when dimmed: aria-disabled, and the card's message as their description.
 * @param {boolean} disabled
 */
function setRowsDisabled(disabled) {
  for (const [name, row] of Object.entries(rows)) {
    if (disabled) row.setAttribute('aria-disabled', 'true');
    else row.removeAttribute('aria-disabled');
    const own = name === 'agent' ? 'row-agent-meta' : `row-${name}-desc`;
    row.setAttribute('aria-describedby', disabled ? `${own} status` : own);
  }
}

/** @param {State} next */
function show(next) {
  state = next;
  clearTimeout(longTimer);
  setRowsDisabled(rowsDisabled());
  const card = renderCard(next);
  statusEl.replaceChildren(...(card ? [card] : []));
  if (next.kind !== 'idle' && next.kind !== 'copying') {
    // The result line takes the focus (no ring: it is not a control), so a screen reader reads it
    // and Tab goes on to the card's own controls.
    /** @type {HTMLElement | null | undefined} */ (card?.querySelector('.status-title'))?.focus({
      preventScroll: true,
    });
  }
}

/**
 * @param {string} tone
 * @param {string} name icon file name
 * @returns {HTMLElement}
 */
function statusIcon(tone, name) {
  return el('span', { class: 'status-icon', attrs: { 'data-tone': tone } }, icon(name));
}

/**
 * @param {string} label
 * @param {() => void} onClick
 * @returns {HTMLButtonElement}
 */
function seeLink(label, onClick) {
  const button = el(
    'button',
    { class: 'n-btn n-btn-link', attrs: { type: 'button' } },
    label,
    icon('chevron-right', 16),
  );
  button.addEventListener('click', onClick);
  return button;
}

/**
 * @param {string[]} codes
 * @param {CopySummary} summary
 * @returns {HTMLElement | null} at most two warning lines (W_TRUNCATED is always one of them)
 */
function warningLines(codes, summary) {
  const shown = popupWarnings(codes);
  if (shown.length === 0) return null;
  return el(
    'div',
    { class: 'status-warns' },
    ...shown.map((code) =>
      el(
        'p',
        { class: 'status-warn', attrs: { 'data-tone': code === WARN.SECRETS_HIDDEN ? 'info' : 'warn' } },
        icon(code === WARN.SECRETS_HIDDEN ? 'shield' : 'warning', 16),
        el('span', {
          text: warningText(code, {
            secretsHidden: summary.secretsHidden,
            framesUnreadable: summary.framesUnreadable,
          }),
        }),
      ),
    ),
  );
}

/**
 * @param {State} s
 * @returns {HTMLElement | null}
 */
function renderCard(s) {
  /** @param {string} name @param {...(Node | string | null)} body */
  const card = (name, ...body) =>
    el('div', { class: 'n-card n-card-pad status-card', attrs: { 'data-state': name } }, ...body);

  switch (s.kind) {
    case 'idle':
      return null;

    case 'copying':
      return card(
        'copying',
        el('div', { class: 'n-progress n-progress-indeterminate', attrs: { 'aria-hidden': 'true' } }),
        el(
          'div',
          { class: 'status-body' },
          el('p', {
            class: 'status-title', attrs: { tabindex: '-1' },
            text: s.long ? 'Still copying. This page is long.' : 'Copying this page…',
          }),
        ),
      );

    case 'copied': {
      const sum = s.summary;
      const lines = warningLines(sum.warnings, sum);
      return card(
        'copied',
        statusIcon('success', 'check'),
        el(
          'div',
          { class: 'status-body' },
          el('p', { class: 'status-title', attrs: { tabindex: '-1' }, text: copiedHeadline(sum) }),
          el('p', { class: 'status-line n-caption n-muted', text: tokensLabel(sum.tokens) }),
          el('div', { class: 'status-actions' }, seeLink('See what was copied', () => void openPreview(sum.id))),
          lines,
          sum.warnings.includes(WARN.ROWS_OFFSCREEN) ? gatherButton() : null,
        ),
      );
    }

    case 'recent': {
      const sum = s.summary;
      return card(
        'recent',
        statusIcon('success', 'check'),
        el(
          'div',
          { class: 'status-body' },
          el('p', { class: 'status-title', attrs: { tabindex: '-1' }, text: recentLine(sum, Date.now() - Date.parse(sum.at)) }),
          el('p', { class: 'status-line n-caption n-muted', text: tokensLabel(sum.tokens) }),
          el('div', { class: 'status-actions' }, seeLink('See what was copied', () => void openPreview(sum.id))),
          warningLines(sum.warnings, sum),
          sum.warnings.includes(WARN.ROWS_OFFSCREEN) ? gatherButton() : null,
        ),
      );
    }

    case 'blocked': {
      const sum = s.summary;
      const body = s.again
        ? [
            el('p', {
              class: 'status-title', attrs: { tabindex: '-1' },
              text: 'Your browser still blocked copying. Open the preview to copy it.',
            }),
            el('div', { class: 'status-actions' }, seeLink('See what was copied', () => void openPreview(sum.id))),
          ]
        : [
            el('p', { class: 'status-title', attrs: { tabindex: '-1' }, text: 'Your browser blocked copying.' }),
            el('div', { class: 'status-actions' }, copyButton(sum)),
          ];
      return card('blocked', statusIcon('warn', 'warning'), el('div', { class: 'status-body' }, ...body));
    }

    case 'error': {
      /** @type {HTMLElement[]} */
      const actions = [];
      if (s.code === ERR.FILE_ACCESS) {
        const open = el(
          'button',
          { class: 'n-btn n-btn-sm', attrs: { type: 'button' } },
          'Open Thimble’s details in Chrome',
        );
        open.addEventListener('click', () => {
          void chrome.tabs.create({ url: `chrome://extensions/?id=${chrome.runtime.id}` });
        });
        actions.push(open);
      } else if (RETRY.has(s.code)) {
        const again = el('button', { class: 'n-btn n-btn-sm', attrs: { type: 'button' } }, 'Try again');
        again.addEventListener('click', () => void runCopy());
        actions.push(again);
      }
      return card(
        'error',
        statusIcon('danger', 'error'),
        el(
          'div',
          { class: 'status-body' },
          el('p', { class: 'status-title', attrs: { tabindex: '-1' }, text: ERROR_TEXT[/** @type {keyof typeof ERROR_TEXT} */ (s.code)] ?? ERROR_TEXT.E_INTERNAL }),
          actions.length > 0 ? el('div', { class: 'status-actions' }, ...actions) : null,
        ),
      );
    }

    case 'cant-read':
      return card(
        'cant-read',
        statusIcon('muted', 'info'),
        el(
          'div',
          { class: 'status-body' },
          el('p', { class: 'status-title', attrs: { tabindex: '-1' }, text: ERROR_TEXT[/** @type {keyof typeof ERROR_TEXT} */ (s.code)] ?? ERROR_TEXT.E_INTERNAL }),
        ),
      );
  }
  return null;
}

/** @returns {HTMLElement} */
function gatherButton() {
  const button = el('button', { class: 'n-btn n-btn-sm', attrs: { type: 'button' } }, 'Gather all rows');
  button.addEventListener('click', async () => {
    if (!tab || typeof tab.id !== 'number') return;
    const reply = await send(MSG.UI_GATHER, { tabId: tab.id });
    if (reply.ok) window.close();
    else show({ kind: 'error', code: reply.error.code });
  });
  return el('div', { class: 'status-actions' }, button);
}

/**
 * The Copy button of the Blocked state. The clipboard write starts inside the click, with no
 * await before it, so the browser accepts it.
 * @param {CopySummary} summary
 * @returns {HTMLButtonElement}
 */
function copyButton(summary) {
  const button = el('button', { class: 'n-btn n-btn-primary n-btn-sm', attrs: { type: 'button' } }, 'Copy');
  button.addEventListener('click', () => {
    /** @type {Promise<void>} */
    let written;
    try {
      written = blockedText ? navigator.clipboard.writeText(blockedText) : Promise.reject(new Error());
    } catch {
      written = Promise.reject(new Error());
    }
    written.then(
      () => show({ kind: 'copied', summary: { ...summary, copied: true } }),
      () => show({ kind: 'blocked', summary, again: true }),
    );
  });
  return button;
}

/** Copies the page (Copy page, Try again, and the copy on open). */
async function runCopy() {
  if (!tab || typeof tab.id !== 'number') return;
  show({ kind: 'copying', long: false });
  longTimer = setTimeout(() => {
    if (state.kind === 'copying') show({ kind: 'copying', long: true });
  }, 1500);
  const reply = await send(MSG.UI_COPY_PAGE, { tabId: tab.id });
  clearTimeout(longTimer);
  if (!reply.ok) {
    show({ kind: 'error', code: reply.error.code });
    return;
  }
  /** @type {CopySummary} */
  const summary = reply.summary;
  if (summary.copied) {
    show({ kind: 'copied', summary });
    return;
  }
  blockedText = (await readLast())?.text ?? '';
  show({ kind: 'blocked', summary, again: false });
}

function onCopyPage() {
  if (rowsDisabled()) return;
  void runCopy();
}

async function onCopyPart() {
  if (rowsDisabled() || !tab || typeof tab.id !== 'number') return;
  const reply = await send(MSG.UI_COPY_PART, { tabId: tab.id });
  if (reply.ok) window.close();
  else show({ kind: 'error', code: reply.error.code });
}

async function onCopyForAgent() {
  if (rowsDisabled() || !tab || typeof tab.id !== 'number') return;
  const reply = await send(MSG.UI_OPEN_KIT, { tabId: tab.id });
  if (reply.ok) window.close();
  else show({ kind: 'error', code: reply.error.code });
}

/**
 * Opens the result page beside the current tab and closes the popup.
 * @param {string} id the copy id
 */
async function openPreview(id) {
  await openBeside(`${PATHS.result}?id=${encodeURIComponent(id)}`, tab);
  window.close();
}

void init();
