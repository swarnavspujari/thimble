// @ts-check
// Kit page ("Copy for agent", screens.md S5): access request, checklist, the capture, the zip,
// the download and the index on the clipboard (contracts 7).

import { assembleKit } from '../lib/kit/assemble.js';
import { formatBytes, formatCount, plural } from '../lib/kit/format.js';
import { buildClipIndex } from '../lib/kit/index-md.js';
import { LIMITS } from '../shared/constants.js';
import { ERR, ERROR_TEXT, ThimbleError, toErrorInfo } from '../shared/errors.js';
import { MSG, makeMessage } from '../shared/protocol.js';
import { normalizeKitChoices } from '../shared/settings.js';
import { classifyUrl } from '../shared/urls.js';
import { askForAccess, closeKitPage, hostedInPopup, openKitInTab } from './access.js';
import { packZip } from './build.js';
import { probeCounts, runCapture } from './capture.js';
import { saveZip, showInFolder } from './download.js';

/**
 * @typedef {import('../shared/settings.js').KitChoices} KitChoices
 * @typedef {import('./capture.js').KitCounts} KitCounts
 * @typedef {import('./capture.js').StepId} StepId
 * @typedef {import('../lib/kit/assemble.js').KitSummary} KitSummary
 * @typedef {{ nonce: string, tabId: number, windowId: number, url: string, title: string, at: number, attached: boolean }} KitSession
 */

const app = /** @type {HTMLElement} */ (document.getElementById('app'));
const status = /** @type {HTMLElement} */ (document.getElementById('status'));

const state = {
  /** @type {KitSession|null} */ session: null,
  url: '',
  title: '',
  full: false,
  /** @type {KitChoices} */ choices: normalizeKitChoices(undefined),
  hideSecrets: true,
  /** @type {KitCounts|null} */ counts: null,
  countsFailed: false,
  /** @type {AbortController|null} */ abort: null,
  /** @type {{ blob: Blob, summary: KitSummary } | null} */ built: null,
  /** @type {(() => void) | null} */ onEscape: null,
};

// ---------------------------------------------------------------------------- DOM helpers

/**
 * @param {string} tag
 * @param {Record<string, string|boolean|number|undefined>} [attrs]  class, text, and attributes
 * @param {(Node|string|null|undefined|false)[]} [kids]
 * @returns {HTMLElement}
 */
function h(tag, attrs = {}, kids = []) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    if (k === 'class') el.className = String(v);
    else if (k === 'text') el.textContent = String(v);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const kid of kids) {
    if (kid === null || kid === undefined || kid === false) continue;
    el.append(typeof kid === 'string' ? document.createTextNode(kid) : kid);
  }
  return el;
}

/** @param {string} name icon file name without .svg @param {string} [extra] */
const icon = (name, extra = '') => h('span', { class: `n-icon n-i-${name}${extra ? ` ${extra}` : ''}`, 'aria-hidden': 'true' });

/**
 * @param {string} label
 * @param {{ kind?: 'primary'|'quiet'|'link', lg?: boolean, block?: boolean, sm?: boolean, icon?: string }} opts
 * @param {(ev: MouseEvent) => void} onClick
 */
function button(label, opts, onClick) {
  const cls = ['n-btn'];
  if (opts.kind === 'primary') cls.push('n-btn-primary');
  if (opts.kind === 'quiet') cls.push('n-btn-quiet');
  if (opts.kind === 'link') cls.splice(0, 1, 'n-btn-link');
  if (opts.lg) cls.push('n-btn-lg');
  if (opts.sm) cls.push('n-btn-sm');
  if (opts.block) cls.push('n-btn-block');
  const b = /** @type {HTMLButtonElement} */ (h('button', { class: cls.join(' '), type: 'button' }, [opts.icon ? icon(opts.icon) : null, h('span', { text: label })]));
  b.addEventListener('click', (ev) => {
    if (ev.isTrusted) onClick(ev);
  });
  return b;
}

/**
 * @param {'info'|'warn'|'danger'} tone
 * @param {string} iconName
 * @param {(Node|string)[]} content
 * @param {string} [role]
 */
function notice(tone, iconName, content, role) {
  return h('div', { class: `n-notice n-notice-${tone}`, role }, [icon(iconName), h('div', { class: 'k-notice-text' }, content.map((c) => (typeof c === 'string' ? h('p', { text: c }) : c)))]);
}

/** @param {string} text */
function announce(text) {
  status.textContent = '';
  // A new text node each time so the same message is announced again.
  setTimeout(() => {
    status.textContent = text;
  }, 30);
}

/** @param {string} url @returns {string} */
function hostOf(url) {
  try {
    return new URL(url).host;
  } catch {
    return '';
  }
}

/**
 * Header of every state: heading, then the page title and host.
 * @param {string} heading
 * @param {{ icon?: string, tone?: string }} [opts]
 */
function header(heading, opts = {}) {
  const hEl = h('h1', { class: 'n-subtitle k-heading', tabindex: '-1', id: 'k-heading' }, [
    opts.icon ? icon(opts.icon, opts.tone ?? '') : null,
    h('span', { text: heading }),
  ]);
  return h('header', { class: 'k-head' }, [
    hEl,
    state.title ? h('p', { class: 'n-strong k-page-title', text: state.title, title: state.title }) : null,
    state.url ? h('p', { class: 'n-caption n-muted', text: hostOf(state.url) }) : null,
  ]);
}

/**
 * Replaces the page with a new state and moves focus.
 * @param {HTMLElement[]} parts
 * @param {HTMLElement|null} focus  null: the heading
 */
function show(parts, focus) {
  app.replaceChildren(...parts);
  state.onEscape = null;
  const target = focus ?? /** @type {HTMLElement|null} */ (document.getElementById('k-heading'));
  target?.focus();
}

document.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape' && ev.isTrusted && state.onEscape) {
    ev.preventDefault();
    state.onEscape();
  }
});

// ---------------------------------------------------------------------------- start

async function start() {
  const nonce = location.hash.slice(1);
  /** @type {KitSession|null} */
  let session = null;
  try {
    const got = await chrome.storage.session.get('kitSession');
    session = /** @type {KitSession|null} */ (got['kitSession'] ?? null);
  } catch {
    session = null;
  }
  if (!session || typeof session !== 'object' || !nonce || session.nonce !== nonce
    || typeof session.at !== 'number' || Date.now() - session.at > LIMITS.kitSessionTtlMs
    || !Number.isInteger(session.tabId)) {
    showError(ERR.KIT_LINK_OLD);
    return;
  }
  state.session = session;
  state.url = String(session.url ?? '');
  state.title = String(session.title ?? '');
  await readTabAndContinue();
}

/** Checks the tab, then shows Access or the checklist (contracts 7.1). */
async function readTabAndContinue() {
  const session = /** @type {KitSession} */ (state.session);
  /** @type {chrome.tabs.Tab} */
  let tab;
  try {
    tab = await chrome.tabs.get(session.tabId);
  } catch {
    showError(ERR.TAB_CLOSED);
    return;
  }
  if (tab.url !== state.url) {
    showError(ERR.PAGE_CHANGED);
    return;
  }
  let fileAccess = false;
  try {
    fileAccess = await chrome.extension.isAllowedFileSchemeAccess();
  } catch {
    fileAccess = false;
  }
  const code = classifyUrl(tab.url, fileAccess);
  if (code) {
    showError(code);
    return;
  }
  const hasAccess = await chrome.permissions.contains({ permissions: ['debugger'] }).catch(() => false);
  if (hasAccess) showChecklist(true);
  else showAccess();
}

/** In the click handler only (policy rule 5, T-08.2). */
function requestAccess() {
  void askForAccess({
    onGranted: () => void showChecklist(true),
    onDeclined: showDeclined,
    onUnavailable: (message) => void showUnavailable(message),
  });
}

// ---------------------------------------------------------------------------- A, B: access

const NO_PROMPT_TEXT = 'Your browser could not show its access question in this small window.';


function showAccess() {
  const allow = button('Allow access', { kind: 'primary', lg: true, block: true }, () => {
    requestAccess();
  });
  show([
    header('Copy for agent'),
    h('p', { class: 'k-promise', text: 'Thimble packs this page into one zip file an AI agent can work from, and puts a short index on your clipboard. Nothing leaves your browser.' }),
    h('div', { class: 'k-stack' }, [
      allow,
      button('Make a basic kit', { block: true }, () => showChecklist(false)),
      h('p', { class: 'n-caption n-muted', text: 'A basic kit skips the page’s errors and the details of what it loaded.' }),
    ]),
    h('section', { class: 'k-chrome', 'aria-labelledby': 'k-chrome-title' }, [
      h('h2', { class: 'n-strong k-chrome-title', id: 'k-chrome-title', text: 'What Chrome will show you' }),
      notice('info', 'shield', ['Chrome will ask you to allow Thimble to “Read and change all your data on all websites”. That is Chrome’s name for page access. Thimble uses it only when you press Make kit, only on the tab you chose, and nothing leaves your browser.']),
      notice('info', 'info', ['While the kit is made, Chrome shows a bar that says Thimble “started debugging this browser”. That is how Chrome tells you. Press Cancel on that bar at any time to stop.']),
    ]),
  ], allow);
  announce('Copy for agent.');
}

function showDeclined() {
  const basic = button('Make a basic kit', { kind: 'primary', block: true }, () => showChecklist(false));
  show([
    header('Copy for agent'),
    notice('warn', 'warning', [ERROR_TEXT.E_ACCESS_DECLINED]),
    h('p', { text: 'You can make a basic kit now. To allow access later, press Copy for agent again.' }),
    h('div', { class: 'k-stack' }, [
      basic,
      button('Try again', { block: true }, requestAccess),
    ]),
  ], basic);
  announce(ERROR_TEXT.E_ACCESS_DECLINED);
}

/**
 * The browser could not show the access question at all (it rejected the request). In the small
 * window this offers the same page in a normal tab; in a tab it offers a basic kit and a retry.
 * @param {string} message  the browser's own words, shown as a small caption
 * @param {string} [note]  a line about what just went wrong here
 */
async function showUnavailable(message, note) {
  const inPopup = await hostedInPopup();
  const basic = (/** @type {boolean} */ primary) => button('Make a basic kit', { kind: primary ? 'primary' : undefined, block: true }, () => showChecklist(false));
  const caption = message ? h('p', { class: 'n-caption n-muted', text: `Your browser said: ${message}` }) : null;
  const problem = note ? h('p', { class: 'n-caption', role: 'alert', text: note }) : null;
  /** @type {HTMLElement} */
  let first;
  /** @type {HTMLElement[]} */
  let parts;
  if (inPopup) {
    first = button('Open in a tab', { kind: 'primary', block: true }, () => {
      const session = /** @type {KitSession} */ (state.session);
      openKitInTab(location.href, session.tabId).catch(() => void showUnavailable(message, 'Thimble could not open a tab. Try again, or make a basic kit.'));
    });
    parts = [
      notice('warn', 'warning', [NO_PROMPT_TEXT]),
      h('p', { text: 'Open this page in a tab and Thimble will ask again. Or make a basic kit now.' }),
      h('div', { class: 'k-stack' }, [first, basic(false)]),
    ];
  } else {
    first = basic(true);
    parts = [
      notice('warn', 'warning', ['Your browser could not show its access question.']),
      h('p', { text: 'You can make a basic kit now. To allow access later, press Copy for agent again.' }),
      h('div', { class: 'k-stack' }, [first, button('Try again', { block: true }, requestAccess)]),
    ];
  }
  show([header('Copy for agent'), ...parts, problem, caption].filter((x) => x !== null), first);
  announce(inPopup ? NO_PROMPT_TEXT : 'Your browser could not show its access question.');
}

// ---------------------------------------------------------------------------- C: checklist

/**
 * @typedef {Object} RowDef
 * @property {keyof KitChoices} key
 * @property {string} icon
 * @property {string} name
 * @property {(full: boolean) => string} desc
 * @property {(c: KitCounts) => string} size
 * @property {(c: KitCounts, full: boolean) => string|null} [empty]  description when empty
 */

/** @type {RowDef[]} */
const ROWS = [
  { key: 'text', icon: 'page', name: 'The clean text', desc: () => 'Headings, lists and tables, ready to read', size: (c) => (typeof c.words === 'number' ? plural(c.words, 'word') : '') },
  { key: 'outline', icon: 'list', name: 'How the page is built', desc: () => 'Every part, with a name an agent can find', size: (c) => plural(c.parts, 'part') },
  { key: 'html', icon: 'code', name: 'The page as it looks now', desc: () => 'The full page, hidden parts opened up', size: (c) => formatBytes(c.htmlBytes) },
  { key: 'requests', icon: 'network', name: 'What the page loaded', desc: (full) => (full ? 'Requests and what came back' : 'Addresses and sizes only'), size: (c) => `about ${plural(c.requests, 'request')}` },
  { key: 'errors', icon: 'bug', name: 'Errors on the page', desc: () => 'Errors and warnings the page logged', size: () => '', empty: (_c, full) => (full ? null : 'Needs page access') },
  {
    key: 'media', icon: 'folder', name: 'Images, videos and files', desc: () => 'Every address, with size and place',
    size: (c) => `about ${c.images > 0 ? plural(c.images, 'image') : plural(c.videos + c.audio + c.fonts + c.downloads, 'file')}`,
    empty: (c) => (c.images + c.videos + c.audio + c.fonts + c.downloads === 0 ? 'None on this page' : null),
  },
  {
    key: 'storageKeys', icon: 'lock', name: 'Cookie and storage names', desc: () => 'Names only. Values are never included.',
    size: (c) => `about ${plural(c.storageNames, 'name')}`,
    empty: (c, full) => (!full && c.storageNames === 0 ? 'None on this page' : null),
  },
  { key: 'styles', icon: 'eye', name: 'Fonts and colours', desc: () => 'Fonts, colours and style settings', size: () => '' },
  { key: 'screenshot', icon: 'image', name: 'Screenshot', desc: (full) => `${full ? 'The whole page' : 'The part on screen'}, showing what is on screen. Password fields are covered when secrets are hidden.`, size: () => '' },
];

/** @param {boolean} full @param {string} [statusNote] */
async function showChecklist(full, statusNote) {
  state.full = full;
  state.hideSecrets = true;
  try {
    const got = await chrome.storage.local.get('kitChoices');
    state.choices = normalizeKitChoices(got['kitChoices']);
  } catch {
    state.choices = normalizeKitChoices(undefined);
  }
  if (!full) state.choices = { ...state.choices, reload: false };
  /** @type {Map<keyof KitChoices, { row: HTMLElement, input: HTMLInputElement, desc: HTMLElement, size: HTMLElement }>} */
  const rows = new Map();
  /** @type {Set<keyof KitChoices>} */
  const emptyKeys = new Set();

  const make = /** @type {HTMLButtonElement} */ (button('Make kit', { kind: 'primary', lg: true, block: true }, () => {
    /** @type {Record<string, boolean>} */
    const picked = { v: true };
    for (const def of ROWS) picked[def.key] = Boolean(rows.get(def.key)?.input.checked) && !emptyKeys.has(def.key);
    picked['reload'] = full && reloadInput.checked;
    const choices = normalizeKitChoices({ ...picked });
    // Remember the checklist, not the empty rows (they come back when the page has them).
    const remembered = { ...choices };
    for (const key of emptyKeys) /** @type {Record<string, unknown>} */ (remembered)[key] = state.choices[key];
    void chrome.storage.local.set({ kitChoices: remembered }).catch(() => undefined);
    state.choices = choices;
    state.hideSecrets = hideInput.checked;
    void makeKit();
  }));
  const updateMake = () => {
    make.disabled = ![...rows.entries()].some(([key, r]) => r.input.checked && !emptyKeys.has(key));
  };

  const list = h('div', { class: 'n-kit' });
  for (const def of ROWS) {
    const id = `k-row-${def.key}`;
    const input = /** @type {HTMLInputElement} */ (h('input', {
      class: 'n-check', type: 'checkbox', id,
      'aria-labelledby': `${id}-name`, 'aria-describedby': `${id}-desc ${id}-size`,
    }));
    input.checked = Boolean(state.choices[def.key]);
    input.addEventListener('change', updateMake);
    const desc = h('span', { class: 'n-kit-desc', id: `${id}-desc`, text: def.desc(full) });
    const size = h('span', { class: 'n-kit-size', id: `${id}-size` }, [h('span', { class: 'n-skeleton n-skeleton-line', 'aria-hidden': 'true' })]);
    const row = h('label', { class: 'n-kit-row', for: id }, [
      input, icon(def.icon),
      h('span', { class: 'n-kit-text' }, [h('span', { class: 'n-kit-name', id: `${id}-name`, text: def.name }), desc]),
      size,
    ]);
    rows.set(def.key, { row, input, desc, size });
    // Rows that are empty without counts (the errors row of a basic kit).
    const known = def.empty?.({ parts: 0, htmlBytes: 0, requests: 0, images: 1, videos: 0, audio: 0, fonts: 0, downloads: 0, storageNames: 1 }, full);
    if (known && def.key === 'errors') markEmpty(def.key, known);
    list.append(row);
  }

  /** @param {keyof KitChoices} key @param {string} text */
  function markEmpty(key, text) {
    const r = rows.get(key);
    if (!r) return;
    emptyKeys.add(key);
    r.row.setAttribute('data-empty', '');
    r.input.checked = false;
    r.input.disabled = true;
    r.desc.textContent = text;
    r.size.replaceChildren();
  }

  const reloadInput = /** @type {HTMLInputElement} */ (h('input', { class: 'n-switch', type: 'checkbox', role: 'switch', id: 'k-reload', 'aria-describedby': 'k-reload-hint' }));
  reloadInput.checked = Boolean(state.choices.reload);
  const hideInput = /** @type {HTMLInputElement} */ (h('input', { class: 'n-switch', type: 'checkbox', role: 'switch', id: 'k-hide', 'aria-describedby': 'k-hide-hint' }));
  hideInput.checked = true;
  const hideWarn = notice('warn', 'warning', ['The kit will contain your login details. Do not share it.']);
  hideWarn.hidden = true;
  hideInput.addEventListener('change', () => {
    hideWarn.hidden = hideInput.checked;
  });

  const reload = full ? h('label', { class: 'n-choice', for: 'k-reload' }, [
    reloadInput,
    h('span', { class: 'n-choice-text' }, [
      h('span', { class: 'n-choice-label', text: 'Reload the page and record from the start' }),
      h('span', { class: 'n-choice-hint', id: 'k-reload-hint', text: 'Also records what the page loaded before you opened this. The page reloads, so anything you typed on it is lost.' }),
    ]),
  ]) : null;
  const hide = h('label', { class: 'n-choice', for: 'k-hide' }, [
    hideInput,
    h('span', { class: 'n-choice-text' }, [
      h('span', { class: 'n-choice-label', text: 'Hide passwords, keys and cookies' }),
      h('span', { class: 'n-choice-hint', id: 'k-hide-hint', text: 'Recommended. Values show as [hidden].' }),
    ]),
  ]);

  const basicNotice = full ? null : notice('info', 'info', [
    h('p', { text: 'Basic kit: Thimble does not have page access.' }),
    button('Allow access', { kind: 'link' }, requestAccess),
  ]);
  const stoppedNotice = statusNote ? notice('info', 'info', [statusNote]) : null;

  updateMake();
  const first = /** @type {HTMLInputElement|undefined} */ ([...rows.values()].find((r) => !r.input.disabled)?.input);
  show([
    header('Copy for agent'),
    ...(stoppedNotice ? [stoppedNotice] : []),
    ...(basicNotice ? [basicNotice] : []),
    list,
    h('div', { class: 'k-footer' }, [
      ...(reload ? [reload] : []),
      hide,
      hideWarn,
      make,
      h('p', { class: 'n-caption n-muted k-footer-note', text: 'Saved to Downloads/thimble. Nothing leaves your browser.' }),
    ]),
  ], first ?? null);
  announce(statusNote ?? 'Copy for agent. Choose what goes into the kit.');

  // Counts (contracts 7.1 step 4): skeletons until they arrive; a failure leaves the column empty.
  const session = /** @type {KitSession} */ (state.session);
  try {
    const counts = state.counts ?? await probeCounts(session.tabId, state.url);
    state.counts = counts;
    if (!app.contains(list)) return;
    for (const def of ROWS) {
      const r = rows.get(def.key);
      if (!r || emptyKeys.has(def.key)) continue;
      const empty = def.empty?.(counts, full);
      if (empty) {
        markEmpty(def.key, empty);
        continue;
      }
      r.size.textContent = def.size(counts);
    }
    updateMake();
  } catch {
    for (const def of ROWS) rows.get(def.key)?.size.replaceChildren();
  }
}

// ---------------------------------------------------------------------------- D: working

/** @type {Record<StepId, string>} */
const STEP_TEXT = {
  connect: 'Connecting to the page',
  read: 'Reading the page',
  screenshot: 'Taking a screenshot',
  record: 'Recording what the page loads',
  collect: 'Collecting what the page loaded',
  hide: 'Hiding secrets',
  pack: 'Packing the zip file',
  save: 'Saving to your Downloads folder',
};

/** @returns {StepId[]} the steps that apply, in order */
function stepsFor() {
  /** @type {StepId[]} */
  const steps = [];
  if (state.full) steps.push('connect');
  steps.push('read');
  if (state.choices.screenshot) steps.push('screenshot');
  if (state.full) steps.push('record', 'collect');
  if (state.hideSecrets) steps.push('hide');
  steps.push('pack', 'save');
  return steps;
}

/** @param {StepId[]} steps @param {() => void} onCancel */
function showWorking(steps, onCancel) {
  const progress = /** @type {HTMLProgressElement} */ (h('progress', { class: 'n-progress', max: String(steps.length), value: '0', 'aria-labelledby': 'k-progress-label' }));
  const label = h('span', { class: 'n-num n-muted', id: 'k-progress-label', text: `Step 1 of ${steps.length}` });
  /** @type {Map<StepId, { li: HTMLElement, mark: HTMLElement, meta: HTMLElement }>} */
  const items = new Map();
  const list = h('ol', { class: 'k-steps' });
  for (const id of steps) {
    const mark = h('span', { class: 'k-step-mark' }, [h('span', { class: 'n-dot', 'aria-hidden': 'true' })]);
    const name = id === 'record' && state.choices.reload ? 'Reloading and recording' : STEP_TEXT[id];
    const meta = h('span', { class: 'k-step-meta' });
    const li = h('li', { class: 'k-step', 'data-state': 'pending' }, [mark, h('span', { class: 'k-step-name', text: name }), meta]);
    items.set(id, { li, mark, meta });
    list.append(li);
  }
  const cancel = button('Cancel', {}, onCancel);
  show([
    header('Making your kit'),
    h('div', {}, [h('div', { class: 'n-progress-label' }, [h('span', { text: 'Progress' }), label]), progress]),
    list,
    state.full ? notice('info', 'info', ['Chrome shows a bar at the top of the window while this runs. That is expected.']) : h('span', { hidden: true }),
    h('div', { class: 'k-actions k-actions-end' }, [cancel]),
  ], cancel);
  state.onEscape = onCancel;

  let currentIndex = -1;
  /** @param {StepId} id @param {{ done: number, total: number }} [meta] */
  return (id, meta) => {
    const index = steps.indexOf(id);
    if (index === -1) return;
    if (index !== currentIndex) {
      for (const [i, step] of steps.entries()) {
        const it = /** @type {{ li: HTMLElement, mark: HTMLElement, meta: HTMLElement }} */ (items.get(step));
        const s = i < index ? 'done' : i === index ? 'current' : 'pending';
        if (it.li.getAttribute('data-state') === s) continue;
        it.li.setAttribute('data-state', s);
        if (s === 'current') it.li.setAttribute('aria-current', 'step');
        else it.li.removeAttribute('aria-current');
        it.mark.replaceChildren(s === 'done' ? icon('check', 'n-icon-16') : s === 'current' ? h('span', { class: 'k-spin', 'aria-hidden': 'true' }) : h('span', { class: 'n-dot', 'aria-hidden': 'true' }));
      }
      currentIndex = index;
      progress.value = index;
      label.textContent = `Step ${index + 1} of ${steps.length}`;
      announce(`Making your kit. Step ${index + 1} of ${steps.length}: ${STEP_TEXT[id]}.`);
    }
    if (meta) items.get(id)?.meta.replaceChildren(document.createTextNode(`${formatCount(meta.done)} of ${formatCount(meta.total)}`));
  };
}

// ---------------------------------------------------------------------------- the run

async function makeKit() {
  const session = /** @type {KitSession} */ (state.session);
  const abort = new AbortController();
  state.abort = abort;
  state.built = null;
  const steps = stepsFor();
  const onStep = showWorking(steps, () => abort.abort());
  try {
    const capture = await runCapture({
      tabId: session.tabId,
      windowId: session.windowId,
      url: state.url,
      title: state.title,
      full: state.full,
      choices: state.choices,
      hideSecrets: state.hideSecrets,
      version: chrome.runtime.getManifest().version,
      onStep,
      signal: abort.signal,
    });
    if (abort.signal.aborted) throw new DOMException('Cancelled', 'AbortError');
    if (state.hideSecrets) onStep('hide');
    const { files, summary } = assembleKit(capture);
    onStep('pack');
    const blob = await packZip(files, capture.at);
    if (abort.signal.aborted) throw new DOMException('Cancelled', 'AbortError');
    state.built = { blob, summary };
    await saveAndFinish(onStep);
  } catch (e) {
    state.abort = null;
    if (e instanceof DOMException && e.name === 'AbortError') {
      state.counts = null;
      void showChecklist(state.full, 'Stopped. Nothing was saved.');
      return;
    }
    const info = toErrorInfo(e);
    if (info.code === ERR.BAR_CLOSED) showStopped();
    else showError(info.code);
  }
}

/** @param {(id: StepId) => void} [onStep] */
async function saveAndFinish(onStep) {
  const built = /** @type {{ blob: Blob, summary: KitSummary }} */ (state.built);
  onStep?.('save');
  const saved = await saveZip(built.blob, built.summary.zipName);
  state.abort = null;
  const clip = buildClipIndex({
    title: built.summary.title,
    url: built.summary.url,
    path: saved.path,
    files: built.summary.files,
    requests: built.summary.requests,
    media: built.summary.media,
    errors: built.summary.errors,
    full: built.summary.full,
    hideSecrets: built.summary.hideSecrets,
    hidden: built.summary.hidden,
  });
  const copied = await writeClipboard(clip);
  showDone(built.summary, saved, clip, copied);
}

/** @param {string} text @returns {Promise<boolean>} */
async function writeClipboard(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // the window lost focus during a long capture: ask the worker
  }
  try {
    const reply = await chrome.runtime.sendMessage(makeMessage(MSG.UI_WRITE_CLIPBOARD, { text }));
    return Boolean(reply && reply.ok && reply.copied);
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------- E: done

/**
 * @param {string} name
 * @returns {string} ellipsis in the middle
 */
function middleEllipsis(name) {
  return name.length <= 30 ? name : `${name.slice(0, 16)}…${name.slice(-13)}`;
}

/**
 * @param {KitSummary} summary
 * @param {{ id: number, path: string, bytes: number }} saved
 * @param {string} clip
 * @param {boolean} copied
 */
function showDone(summary, saved, clip, copied) {
  const fileName = saved.path ? saved.path.split(/[\\/]/).pop() ?? summary.zipName : summary.zipName;
  /** @type {[string, string][]} */
  const rows = [];
  if (summary.requests) {
    rows.push(['What the page loaded', summary.full
      ? `${plural(summary.requests.total, 'request')}, ${formatBytes(summary.requests.bytes) || '0 B'}`
      : `${plural(summary.requests.total, 'request')}, addresses only`]);
  }
  if (summary.media) {
    const m = summary.media;
    const parts = [plural(m.image + m.background + m.icon + m.poster, 'image'), plural(m.video, 'video'), plural(m.audio, 'audio file'), plural(m.font, 'font'), plural(m.download, 'download link')]
      .filter((p) => !p.startsWith('0 '));
    rows.push(['Images, videos and files', parts.length > 0 ? parts.join(', ') : 'None']);
  }
  if (state.choices.errors || !summary.full) {
    rows.push(['Errors on the page', summary.errors
      ? `${plural(summary.errors.errors, 'error')}, ${plural(summary.errors.warnings, 'warning')}`
      : 'Not included in a basic kit']);
  }
  rows.push(['Hidden for safety', summary.hideSecrets ? plural(summary.hidden, 'value') : 'Nothing was hidden']);

  const again = /** @type {HTMLButtonElement} */ (button(copied ? 'Copy the index again' : 'Copy the index', { kind: copied ? undefined : 'primary', icon: 'copy' }, () => {
    // No await before the call: the click's user activation is still valid.
    navigator.clipboard.writeText(clip).then(() => {
      blocked.hidden = true;
      again.setAttribute('data-done', '');
      const label = again.querySelector('span:not(.n-icon)');
      const before = label?.textContent ?? '';
      if (label) label.textContent = 'Copied';
      announce('Copied.');
      setTimeout(() => {
        again.removeAttribute('data-done');
        if (label) label.textContent = before;
      }, 2000);
    }, () => {
      blocked.hidden = false;
    });
  }));
  const blocked = notice('warn', 'warning', ['Your browser blocked copying.']);
  blocked.hidden = copied;

  show([
    header('Your kit is ready.', { icon: 'check', tone: 'k-ok' }),
    h('p', { text: 'The index is on your clipboard. Paste it into your AI agent.' }),
    h('div', { class: 'n-card k-file' }, [
      icon('folder'),
      h('div', { class: 'k-file-text' }, [
        h('span', { class: 'n-mono k-file-name', text: middleEllipsis(fileName), title: fileName }),
        h('span', { class: 'n-caption n-muted', text: formatBytes(saved.bytes) }),
      ]),
      button('Show in folder', { sm: true }, () => showInFolder(saved.id)),
    ]),
    h('ul', { class: 'n-list k-summary' }, rows.map(([label, value]) => h('li', {}, [
      h('div', { class: 'n-row' }, [h('span', { class: 'n-row-text' }, [h('span', { class: 'n-row-title', text: label })]), h('span', { class: 'n-row-trail', text: value })]),
    ]))),
    ...(summary.hideSecrets ? [] : [notice('warn', 'warning', ['This kit contains your login details. Do not share it.'])]),
    blocked,
    h('div', { class: 'k-actions' }, [again, button('Close', { kind: 'quiet' }, () => void closeKitPage())]),
  ], again);
  announce(copied ? 'Your kit is ready. The index is on your clipboard.' : 'Your kit is ready. Your browser blocked copying.');
}

// ---------------------------------------------------------------------------- F, G

function showStopped() {
  const retry = button('Try again', { kind: 'primary', block: true }, () => {
    void makeKit();
  });
  show([
    header('Thimble stopped', { icon: 'warning', tone: 'k-warn' }),
    h('p', { text: ERROR_TEXT.E_BAR_CLOSED }),
    h('div', { class: 'k-stack' }, [retry, button('Make a basic kit', { block: true }, () => showChecklist(false))]),
  ], retry);
  announce('Thimble stopped. You closed Chrome’s bar.');
}

/** @param {string} code */
function showError(code) {
  const text = /** @type {Record<string, string>} */ (ERROR_TEXT)[code] ?? ERROR_TEXT.E_INTERNAL;
  const close = () => button('Close', { block: true }, () => void closeKitPage());
  /** @type {HTMLElement[]} */
  let buttons;
  switch (code) {
    case ERR.DEBUGGER_BUSY:
      buttons = [button('Try again', { kind: 'primary', block: true }, () => void makeKit()), button('Make a basic kit', { block: true }, () => showChecklist(false))];
      break;
    case ERR.PAGE_CHANGED:
      buttons = [button('Start again', { kind: 'primary', block: true }, () => void startAgain())];
      break;
    case ERR.DOWNLOAD_FAILED:
      buttons = [button('Try again', { kind: 'primary', block: true }, () => {
        if (state.built) {
          saveAndFinish().catch((e) => showError(toErrorInfo(e).code));
        } else void makeKit();
      })];
      break;
    case ERR.INJECT_FAILED:
    case ERR.PAGE_TIMEOUT:
    case ERR.INTERNAL:
      buttons = [button('Try again', { kind: 'primary', block: true }, () => (state.session ? void makeKit() : void closeKitPage())), close()];
      break;
    default:
      buttons = [close()];
  }
  const first = /** @type {HTMLElement} */ (buttons[0]);
  show([
    header('Copy for agent'),
    notice('danger', 'error', [text], 'alert'),
    h('div', { class: 'k-stack' }, buttons),
  ], first);
}

/** Re-reads the tab after it moved to another page, then returns to the checklist. */
async function startAgain() {
  const session = /** @type {KitSession} */ (state.session);
  try {
    const tab = await chrome.tabs.get(session.tabId);
    state.url = tab.url ?? '';
    state.title = tab.title ?? '';
    state.counts = null;
  } catch {
    showError(ERR.TAB_CLOSED);
    return;
  }
  await readTabAndContinue();
}

start().catch((e) => showError(e instanceof ThimbleError ? e.code : ERR.INTERNAL));
