// @ts-check
// Result page: "What was copied" (docs/product/screens.md S4).
// Shows the exact text that was copied, four switches that re-render and copy again, and Save as
// file. Everything that comes from the page (title, address, text) is set with textContent only.

import { renderMarkdown } from '../lib/convert.js';
import { ERROR_TEXT, WARN } from '../shared/errors.js';
import { MSG } from '../shared/protocol.js';
import {
  el,
  icon,
  keycaps,
  loadShortcuts,
  patchSettings,
  readLast,
  send,
} from '../popup/ui.js';
import {
  describeUrl,
  kindLabel,
  orderWarnings,
  safeLinkUrl,
  tokensLabel,
  warningText,
  wordsLabel,
} from '../popup/view.js';
import { countDoc, countLabels, downloadName, frontMatterOf, markRanges } from './helpers.js';

/** @typedef {import('../shared/types.js').LastCopy} LastCopy */
/** @typedef {import('../shared/types.js').Doc} Doc */
/** @typedef {import('../shared/types.js').RenderOptions} RenderOptions */

/**
 * @typedef {Object} Notice
 * @property {'info' | 'warn' | 'danger'} tone
 * @property {string} icon
 * @property {string} text
 * @property {{ label: string, onClick: () => void }} [action]
 * @property {HTMLElement} [control]  a button that already exists (kept, so focus stays on it)
 */

/** The four switches, in reading order (row by row). */
const CHOICES = /** @type {const} */ ([
  { key: 'links', label: 'Links', hint: 'Keep link addresses' },
  { key: 'images', label: 'Images', hint: 'Keep image addresses and descriptions' },
  { key: 'frontMatter', label: 'Page facts at the top', hint: 'Title, address, date and product facts' },
  { key: 'hideSecrets', label: 'Hide secrets', hint: 'Keys and passwords show as [hidden]' },
]);

/** Warnings that a re-render decides again; the others stay as the copy reported them. */
/** @type {Set<string>} */
const RENDER_WARNINGS = new Set([WARN.SECRETS_HIDDEN, WARN.LONG]);
/** Warnings shown in the warn style. */
/** @type {Set<string>} */
const WARN_TONE = new Set([WARN.AI_INSTRUCTIONS, WARN.TRUNCATED]);

const app = /** @type {HTMLElement} */ (document.getElementById('app'));
const statusEl = /** @type {HTMLElement} */ (document.getElementById('status'));

/**
 * @typedef {Object} View
 * @property {LastCopy} last
 * @property {Doc | null} doc
 * @property {RenderOptions} options
 * @property {string} text
 * @property {number} words
 * @property {number} tokens
 * @property {number} secrets
 * @property {string[]} warnings
 * @property {boolean} blocked        the last automatic copy was refused
 * @property {LastCopy | null} newer  a newer copy from another tab
 * @property {string} actionError     error text of Copy for agent or Gather all rows
 * @property {boolean} saveFailed
 */

/** @type {View | null} */
let view = null;
/** @type {Record<string, any>} */
let ui = {};
/** @type {ReturnType<typeof setTimeout> | undefined} */
let copyTimer;
/** @type {ReturnType<typeof setTimeout> | undefined} */
let saveTimer;
let saving = false;
/** @type {{ id: number } | null} */
let saved = null;

/**
 * @param {LastCopy} last
 * @returns {View}
 */
function viewFrom(last) {
  return {
    last,
    doc: last.doc ?? null,
    options: { ...last.options },
    text: last.text,
    words: last.summary.words,
    tokens: last.summary.tokens,
    secrets: last.summary.secretsHidden,
    warnings: [...last.summary.warnings],
    blocked: false,
    newer: null,
    actionError: '',
    saveFailed: false,
  };
}

/**
 * Tells screen readers (the region is always there), and shows the same line where it helps.
 * @param {string} text
 * @param {boolean} [visible]
 */
function announce(text, visible = true) {
  statusEl.textContent = '';
  const fill = () => {
    statusEl.textContent = text;
  };
  setTimeout(fill, 30);
  if (ui.flash) ui.flash.textContent = visible ? text : '';
}

/** Starts the page: finds the copy this page is about. */
async function init() {
  document.getElementById('settings')?.addEventListener('click', () => {
    void chrome.runtime.openOptionsPage();
  });
  chrome.storage.onChanged.addListener(onStorageChanged);

  const last = await readLast();
  if (!last) {
    await renderNothing();
    return;
  }
  const wanted = new URLSearchParams(location.search).get('id');
  if (wanted !== null && wanted !== last.id) {
    // Only the newest copy is kept; the address now names it.
    history.replaceState(null, '', `?id=${encodeURIComponent(last.id)}`);
  }
  load(last);
}

/** @param {LastCopy} last */
function load(last) {
  view = viewFrom(last);
  saved = null;
  saving = false;
  document.title = `Thimble: ${last.title || describeUrl(last.url).host || 'page'}`;
  build();
  refresh();
}

/** @returns {Promise<void>} */
async function renderNothing() {
  document.title = 'Thimble';
  const keys = (await loadShortcuts()).page;
  const body = el('p', { class: 'n-empty-body' }, 'Copy a page with the Thimble button');
  if (keys.length > 0) {
    body.append(' ', el('span', { class: 'nowrap' }, 'or ', keycaps(keys), ','));
    body.append(' and it shows up here.');
  } else {
    body.append(', and it shows up here.');
  }
  app.replaceChildren(
    el(
      'div',
      { class: 'n-empty nothing' },
      el('div', { class: 'n-empty-art' }, icon('page', 24)),
      el('h1', { class: 'n-subtitle', text: 'Nothing copied yet.' }),
      body,
    ),
  );
  view = null;
}

/** Builds the page for the current view. */
function build() {
  if (!view) return;
  const { last } = view;
  const source = safeLinkUrl(last.url);
  const where = describeUrl(last.url);
  const title = last.title || where.host || where.label;

  ui = {};
  ui.notices = el('div', { class: 'notices' });
  ui.metaKind = el('span');

  const sourceNode = source
    ? el(
        'a',
        { class: 'source-link', attrs: { href: source, target: '_blank', rel: 'noopener noreferrer' } },
        el('span', { text: where.label }),
        icon('external', 16),
      )
    : el('span', { text: where.label });

  const at = new Date(last.summary.at);
  const time = Number.isNaN(at.getTime())
    ? ''
    : at.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

  const head = el(
    'header',
    { class: 'head' },
    el('h1', { class: 'n-title', text: 'What was copied' }),
    el('p', { class: 'page-title n-body-lg n-strong', text: title }),
    el(
      'p',
      { class: 'head-meta n-caption n-muted' },
      sourceNode,
      time ? el('span', { attrs: { 'aria-hidden': 'true' }, text: '·' }) : null,
      time ? el('span', { text: `Copied at ${time}` }) : null,
      el('span', { attrs: { 'aria-hidden': 'true' }, text: '·' }),
      ui.metaKind,
    ),
  );

  // Switches
  ui.switches = {};
  const grid = el('div', { class: 'choices' });
  for (const choice of CHOICES) {
    const input = el('input', {
      class: 'n-switch',
      attrs: {
        type: 'checkbox',
        role: 'switch',
        id: `choice-${choice.key}`,
        'aria-labelledby': `choice-${choice.key}-label`,
        'aria-describedby': `choice-${choice.key}-hint`,
      },
    });
    input.checked = view.options[choice.key];
    input.addEventListener('change', () => onChoice(choice.key, input));
    ui.switches[choice.key] = input;
    grid.append(
      el(
        'label',
        { class: 'n-choice' },
        input,
        el(
          'span',
          { class: 'n-choice-text' },
          el('span', { class: 'n-choice-label', text: choice.label, attrs: { id: `choice-${choice.key}-label` } }),
          el('span', { class: 'n-choice-hint', text: choice.hint, attrs: { id: `choice-${choice.key}-hint` } }),
        ),
      ),
    );
  }
  ui.choiceNote = el('p', { class: 'choice-note n-caption n-muted' });

  // Preview
  ui.previewSub = el('span', { class: 'preview-sub n-caption n-muted', text: where.label });
  ui.copyLabel = el('span', { text: 'Copy' });
  ui.copyButton = el(
    'button',
    { class: 'n-btn n-btn-primary n-btn-sm', attrs: { type: 'button' } },
    icon('copy', 16),
    ui.copyLabel,
  );
  ui.copyButton.addEventListener('click', onCopy);

  ui.pre = el('pre', {
    class: 'n-preview-body',
    attrs: { tabindex: '0', role: 'region', 'aria-label': 'Copied text' },
  });
  // The page facts at the top stay in the text; the view folds them into one line.
  ui.foldOpen = false;
  ui.foldKeys = el('span', { class: 'fold-keys n-muted' });
  ui.foldAction = el('span', { class: 'fold-action', text: 'Show' });
  ui.foldChevron = icon('chevron-right', 16);
  ui.foldToggle = el(
    'button',
    { class: 'fold-toggle', attrs: { type: 'button', 'aria-expanded': 'false', 'aria-controls': 'preview-facts' } },
    ui.foldChevron,
    el('span', { class: 'fold-label n-strong', text: 'Page facts at the top' }),
    ui.foldKeys,
    ui.foldAction,
  );
  ui.foldToggle.addEventListener('click', () => {
    ui.foldOpen = !ui.foldOpen;
    applyFold();
  });
  ui.fold = el('div', { class: 'fold', attrs: { hidden: true } }, ui.foldToggle);

  ui.stats = el('div', { class: 'n-preview-stats' });
  ui.saveLabel = el('span', { text: 'Save as file' });
  ui.saveButton = el(
    'button',
    { class: 'n-btn', attrs: { type: 'button' } },
    icon('download', 16),
    ui.saveLabel,
  );
  ui.saveButton.addEventListener('click', () => void onSave());
  ui.folderButton = el(
    'button',
    { class: 'n-btn n-btn-link', attrs: { type: 'button', hidden: true } },
    icon('folder', 16),
    'Show in folder',
  );
  ui.folderButton.addEventListener('click', () => {
    if (saved) chrome.downloads.show(saved.id);
  });

  ui.preview = el(
    'section',
    { class: 'n-preview', attrs: { 'aria-label': 'Preview' } },
    el(
      'header',
      { class: 'n-preview-head' },
      el(
        'div',
        { class: 'n-preview-title' },
        el('strong', { text: title }),
        ui.previewSub,
      ),
      ui.copyButton,
    ),
    el('div', { class: 'preview-main' }, ui.fold, ui.pre),
    el('footer', { class: 'n-preview-foot' }, ui.stats, ui.saveButton, ui.folderButton),
  );

  // More
  ui.agentButton = el(
    'button',
    { class: 'n-btn n-btn-quiet', attrs: { type: 'button' } },
    icon('agent', 16),
    'Copy for agent',
  );
  ui.agentButton.addEventListener('click', () => void onAction(MSG.UI_OPEN_KIT));
  ui.gatherButton = el('button', { class: 'n-btn n-btn-sm', attrs: { type: 'button' } }, 'Gather all rows');
  ui.gatherButton.addEventListener('click', () => void onAction(MSG.UI_GATHER));
  ui.flash = el('p', { class: 'flash n-caption n-muted', attrs: { 'aria-hidden': 'true' } });

  app.replaceChildren(
    head,
    ui.notices,
    el('section', { class: 'n-card', attrs: { 'aria-label': 'What the copy includes' } }, grid),
    ui.choiceNote,
    ui.preview,
    el('div', { class: 'more' }, ui.agentButton, ui.flash),
  );
}

/** Brings every part of the page up to date with `view`. */
function refresh() {
  if (!view) return;
  const v = view;

  ui.metaKind.textContent = kindLabel(v.last.summary);

  // Switches: off while the document is too large to render again
  const canChange = v.doc !== null;
  for (const choice of CHOICES) {
    ui.switches[choice.key].checked = v.options[choice.key];
    ui.switches[choice.key].disabled = !canChange;
  }
  ui.choiceNote.textContent = canChange
    ? 'Each change copies again. Your choice is kept for next time.'
    : 'This copy is too large to change here. Change these in Settings for the next copy.';

  // Preview text
  const hasText = v.text !== '';
  ui.preview.hidden = !hasText;
  if (ui.pre.textContent !== v.text || ui.pre.childNodes.length === 0) {
    paintPreview(v.text);
  }

  // Stats
  const counts = countDoc(v.doc, v.options);
  ui.stats.replaceChildren(
    ...[wordsLabel(v.words), tokensLabel(v.tokens), ...countLabels(counts)].map((text) =>
      el('span', { text }),
    ),
  );

  renderNotices();
}

/**
 * Puts the text in the preview. The text stays whole: the page facts at the top go in their own
 * span (so the view can fold them) and `textContent` is still exactly the copied text.
 * @param {string} text
 */
function paintPreview(text) {
  const facts = frontMatterOf(text);
  /** @type {Array<{ node: Node, from: number }>} */
  const parts = [];
  ui.pre.replaceChildren();
  if (facts) {
    const span = el('span', { class: 'preview-facts', attrs: { id: 'preview-facts' }, text: text.slice(0, facts.end) });
    ui.pre.append(span);
    parts.push({ node: /** @type {Node} */ (span.firstChild), from: 0 });
    const rest = document.createTextNode(text.slice(facts.end));
    ui.pre.append(rest);
    parts.push({ node: rest, from: facts.end });
    ui.foldKeys.textContent = facts.keys.join(', ');
  } else {
    const whole = document.createTextNode(text);
    ui.pre.append(whole);
    parts.push({ node: whole, from: 0 });
  }
  ui.fold.hidden = !facts;
  applyFold();
  paintMarks(text, parts);
}

/** Folds or opens the page facts at the top of the preview. */
function applyFold() {
  const facts = /** @type {HTMLElement | null} */ (ui.pre.querySelector('.preview-facts'));
  const open = ui.foldOpen;
  if (facts) facts.hidden = !open;
  ui.fold.toggleAttribute('data-open', open);
  ui.foldToggle.setAttribute('aria-expanded', String(open));
  ui.foldAction.textContent = open ? 'Hide' : 'Show';
}

/**
 * @param {string} text
 * @param {Array<{ node: Node, from: number }>} parts the text nodes and where each one starts
 */
function paintMarks(text, parts) {
  const registry = /** @type {any} */ (CSS).highlights;
  const HighlightClass = /** @type {any} */ (globalThis).Highlight;
  if (!registry || !HighlightClass) return;
  registry.delete('n-mark');
  /** @type {Range[]} */
  const ranges = [];
  for (const [start, end] of markRanges(text)) {
    // A mark sits inside one line, and the parts split at a line break
    let part = parts[0];
    for (const candidate of parts) if (candidate.from <= start) part = candidate;
    if (!part) continue;
    const range = new Range();
    range.setStart(part.node, start - part.from);
    range.setEnd(part.node, end - part.from);
    ranges.push(range);
  }
  if (ranges.length > 0) registry.set('n-mark', new HighlightClass(...ranges));
}

/** @returns {Notice[]} */
function collectNotices() {
  if (!view) return [];
  const v = view;
  /** @type {Notice[]} */
  const list = [];

  if (v.newer) {
    const newer = v.newer;
    list.push({
      tone: 'info',
      icon: 'info',
      text: 'You copied something newer.',
      action: { label: 'Show it', onClick: () => load(newer) },
    });
  }
  if (v.blocked) {
    list.push({
      tone: 'warn',
      icon: 'warning',
      text: 'Your browser blocked copying. Press Copy to try again.',
    });
  }
  if (v.saveFailed) {
    list.push({
      tone: 'danger',
      icon: 'error',
      text: 'Chrome could not save the file. Check that Chrome can save to your Downloads folder.',
    });
  }
  if (v.actionError) list.push({ tone: 'danger', icon: 'error', text: v.actionError });

  // With the text kept, the caption under the switches already says it is too large to change
  const codes = orderWarnings(
    v.warnings.filter((code) => !(code === WARN.NOT_STORED && v.text !== '')),
  );
  for (const code of codes) {
    list.push({
      // The off-screen notice carries its own button, right next to it
      control: code === WARN.ROWS_OFFSCREEN ? ui.gatherButton : undefined,
      tone: WARN_TONE.has(code) ? 'warn' : 'info',
      icon: code === WARN.SECRETS_HIDDEN ? 'shield' : WARN_TONE.has(code) ? 'warning' : 'info',
      text: warningText(code, {
        secretsHidden: v.secrets,
        framesUnreadable: v.last.summary.framesUnreadable,
      }),
    });
  }
  if (!v.options.hideSecrets) {
    list.push({
      tone: 'warn',
      icon: 'warning',
      text: 'Secrets are shown. Be careful where you paste this.',
    });
  }
  return list;
}

function renderNotices() {
  const nodes = collectNotices().map((notice) => {
    const node = el(
      'div',
      { class: `n-notice n-notice-${notice.tone}` },
      icon(notice.icon),
      el('span', { text: notice.text }),
    );
    if (notice.control) node.append(notice.control);
    if (notice.action) {
      const button = el('button', { class: 'n-btn n-btn-sm', attrs: { type: 'button' }, text: notice.action.label });
      button.addEventListener('click', notice.action.onClick);
      node.append(button);
    }
    return node;
  });
  ui.notices.replaceChildren(...nodes);
}

/**
 * A switch changed: render again, copy again (the click is still fresh), keep the choice.
 * @param {'links' | 'images' | 'frontMatter' | 'hideSecrets'} key
 * @param {HTMLInputElement} input
 */
function onChoice(key, input) {
  if (!view || !view.doc) return;
  const v = view;
  const options = { ...v.options, [key]: input.checked };
  const rendered = renderMarkdown(v.doc ?? { meta: {}, blocks: [], notes: [] }, options);

  // The clipboard write starts here, inside the event, with nothing awaited before it.
  /** @type {Promise<void>} */
  let written;
  try {
    written = navigator.clipboard.writeText(rendered.text);
  } catch {
    written = Promise.reject(new Error());
  }

  v.options = options;
  v.text = rendered.text;
  v.words = rendered.words;
  v.tokens = rendered.tokens;
  v.secrets = rendered.secretsHidden;
  v.warnings = [
    ...v.last.summary.warnings.filter((code) => !RENDER_WARNINGS.has(code)),
    ...rendered.warnings,
  ];
  v.saveFailed = false;
  refresh();
  void patchSettings({ [key]: input.checked });

  written.then(
    () => {
      v.blocked = false;
      refresh();
      announce(`Copied again with your changes. ${wordsLabel(rendered.words)}.`);
    },
    () => {
      v.blocked = true;
      refresh();
      announce('Your browser blocked copying. Press Copy to try again.', false);
    },
  );
}

/** The Copy button: the write starts inside the click. */
function onCopy() {
  if (!view) return;
  const v = view;
  /** @type {Promise<void>} */
  let written;
  try {
    written = navigator.clipboard.writeText(v.text);
  } catch {
    written = Promise.reject(new Error());
  }
  written.then(
    () => {
      v.blocked = false;
      refresh();
      ui.copyButton.setAttribute('data-done', '');
      ui.copyLabel.textContent = 'Copied';
      clearTimeout(copyTimer);
      copyTimer = setTimeout(() => {
        ui.copyButton.removeAttribute('data-done');
        ui.copyLabel.textContent = 'Copy';
      }, 2000);
      announce(`Copied. ${wordsLabel(v.words)}.`, false);
    },
    () => {
      v.blocked = true;
      refresh();
      announce('Your browser blocked copying. Press Copy to try again.', false);
    },
  );
}

/**
 * Waits for a download to end.
 * @param {number} id
 * @returns {Promise<string | null>} the file name Chrome used, or null when it failed
 */
function downloadResult(id) {
  return new Promise((resolve) => {
    /** @type {(delta: chrome.downloads.DownloadDelta) => void} */
    const listener = (delta) => {
      if (delta.id !== id || !delta.state) return;
      if (delta.state.current === 'complete' || delta.state.current === 'interrupted') {
        chrome.downloads.onChanged.removeListener(listener);
        void finish();
      }
    };
    const finish = async () => {
      const [item] = await chrome.downloads.search({ id });
      resolve(item && item.state === 'complete' ? item.filename.split(/[\\/]/).pop() || '' : null);
    };
    chrome.downloads.onChanged.addListener(listener);
    void chrome.downloads.search({ id }).then(([item]) => {
      if (item && (item.state === 'complete' || item.state === 'interrupted')) {
        chrome.downloads.onChanged.removeListener(listener);
        void finish();
      }
    });
  });
}

/** Save as file: the current preview text, in Downloads/thimble. */
async function onSave() {
  if (!view || saving) return;
  const v = view;
  saving = true;
  v.saveFailed = false;
  clearTimeout(saveTimer);
  ui.saveButton.removeAttribute('data-done');
  ui.saveButton.setAttribute('aria-busy', 'true');
  ui.saveLabel.textContent = 'Saving…';
  ui.folderButton.hidden = true;
  announce('Saving…', false);
  refresh();

  const { filename } = downloadName(v.last.title, describeUrl(v.last.url).host, new Date());
  const blobUrl = URL.createObjectURL(new Blob([v.text], { type: 'text/markdown;charset=utf-8' }));
  /** @type {string | null} */
  let name = null;
  /** @type {number | null} */
  let id = null;
  try {
    id = await chrome.downloads.download({ url: blobUrl, filename, conflictAction: 'uniquify', saveAs: false });
    name = await downloadResult(id);
  } catch {
    name = null;
  }
  URL.revokeObjectURL(blobUrl);
  saving = false;
  ui.saveButton.removeAttribute('aria-busy');

  if (name === null || id === null) {
    v.saveFailed = true;
    ui.saveLabel.textContent = 'Save as file';
    refresh();
    announce('Chrome could not save the file. Check that Chrome can save to your Downloads folder.', false);
    return;
  }
  saved = { id };
  ui.saveButton.setAttribute('data-done', '');
  ui.saveLabel.textContent = 'Saved';
  ui.folderButton.hidden = false;
  announce(`Saved to Downloads/thimble/${name}`);
  saveTimer = setTimeout(() => {
    ui.saveButton.removeAttribute('data-done');
    ui.saveLabel.textContent = 'Save as file';
  }, 2000);
}

/**
 * Copy for agent and Gather all rows act on the tab the copy came from.
 * @param {string} type MSG.UI_OPEN_KIT or MSG.UI_GATHER
 */
async function onAction(type) {
  if (!view) return;
  view.actionError = '';
  const reply = await send(type, { tabId: view.last.tabId });
  if (!reply.ok) {
    view.actionError = ERROR_TEXT[/** @type {keyof typeof ERROR_TEXT} */ (reply.error.code)] ?? ERROR_TEXT.E_INTERNAL;
    refresh();
  } else {
    refresh();
  }
}

/**
 * A newer copy from another tab: tell, never swap under the reader's hands.
 * @param {Record<string, chrome.storage.StorageChange>} changes
 * @param {string} area
 */
function onStorageChanged(changes, area) {
  if (area !== 'session' || !changes['last']) return;
  /** @type {any} */
  const next = changes['last'].newValue;
  if (!next || typeof next !== 'object' || typeof next.id !== 'string') return;
  if (!view) {
    load(next);
    return;
  }
  if (next.id !== view.last.id) {
    view.newer = next;
    refresh();
    announce('You copied something newer.', false);
  }
}

void init();
