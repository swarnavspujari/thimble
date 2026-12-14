// @ts-check
// Page chrome removal for Copy page (output-format.md §5.1). Part copies skip this module.

import {
  attr, classTokens, find, headingLevel, isBlockBox, isBox, isButton, isField, isText, kidsOf, roleOf, tagOf, walk,
} from './tree.js';
import { isPrice } from './classify.js';
import { squash } from './text.js';

/** @typedef {import('../shared/types.js').PageNode} PageNode */
/** @typedef {import('./tree.js').TreeIndex} TreeIndex */

const LANDMARKS = new Set(['banner', 'navigation', 'contentinfo', 'search', 'complementary']);

/** Class or id words of page chrome (§5.1 rule 2). A token part must start with one of these. */
const CHROME_WORDS = [
  'cookie', 'consent', 'gdpr', 'newsletter', 'subscribe', 'share', 'social', 'related', 'recommend',
  'upsell', 'promo', 'advert', 'sponsor', 'outbrain', 'taboola', 'breadcrumb',
];
/** Words that must match a whole part ("shareholder" is not chrome). */
const WHOLE = new Set(['share', 'social', 'promo']);

const CONSENT_WORDS = /\b(cookies?|consent|gdpr|privacy|accept all|we use|newsletter|sign up|subscribe|unsubscribe at any time)\b/i;
const SHARE_TEXT = /^(share|share this|share on \w+|print|print this|back to top|to top|top ↑|tweet|pin it|copy link|email this|save for later)$/i;
const SOCIAL_COUNT = /^\d[\d.,]*\s?[kKmM]?\s(shares?|likes?|comments?|followers?|retweets?|reactions?)$/i;
/** A count with one word ("102.5k stars", "646 watching"): a fact in a sidebar about the subject. */
const COUNT_STAT = /^\d[\d.,]*\s?[kKmM]?\s\p{L}+$/u;
/** The label an ad slot carries ("Ad", "Sponsored"). */
const AD_LABEL = /^(ad|ads|advert|advertisement|sponsored|sponsored content|promoted|paid content|paid partnership)$/i;
/** An edit or anchor affordance next to a heading: "[edit]", "¶", "#", "Permalink". */
const AFFORDANCE = /^\[?\s*(edit|edit source|edit section|¶|§|#|permalink|link to this (section|heading)|\^|↑|jump up|jump up to:?)\s*\]?$/i;
/** Headings of a sidebar that describes the page's subject. */
const ABOUT_HEADING = /^(about|about this \w+|details|product details|information|specifications?|key facts|facts|at a glance|overview)$/i;
/** Class words of those affordances and of category footers (MediaWiki, Sphinx, docs sites). */
const AFFORDANCE_CLASS = /(edit-?section|header-?link|anchor-?link|heading-?anchor|back-?link|back-?ref|cite-backlink|perma-?link)/i;
/** Account links of the page chrome. */
const ACCOUNT_LINK = /^(log ?in|sign ?in|login|sign ?up|register|log ?out|sign ?out|my account|create account)$/i;
/** A greeting with the reader's name ("Hello, Alex", "Hi, sign in", "Welcome back, Sam"). */
const GREETING = /^((hello|hi|hey),\s*\S|welcome back\b)/i;
/** The subtotal line and the cart action of a mini cart. */
const SUBTOTAL = /\bsub-?total\b/i;
const CART_ACTION = /^(go to|view|see|edit|open|review) (your |my )?(cart|bag|basket|trolley)$|^(check ?out|proceed to checkout)$/i;
/** A feedback widget's question. */
const FEEDBACK = /\b(was this (page|article|answer|information|doc(ument)?|content) (helpful|useful)|did (this|you find this) (page|article) help|is this page (useful|helpful)|rate this (page|article)|how helpful was)\b/i;
/** Hosts of social networks and feeds: a block that only links to them is a social row. */
const SOCIAL_HOSTS = /(^|\.)(github\.com|x\.com|twitter\.com|facebook\.com|instagram\.com|linkedin\.com|youtube\.com|tiktok\.com|bsky\.app|mastodon\.social|threads\.net|reddit\.com|discord\.(gg|com)|t\.me|pinterest\.com)$/i;
/** A quick test before looking for an ad label inside a block. */
const AD_WORD = /ad|sponsor|promot|paid/i;
const SKIP_LINK = /^(skip|jump) to\b[\w ]{1,30}$/i;
/** A mouse hint of an image viewer ("Click to see full view", "Roll over image to zoom in"). */
const VIEWER_HINT = /^(click|tap|touch|hover|roll ?over|mouse ?over|double[- ]?(click|tap)|pinch)\b.{0,40}\b(zoom( in| out)?|view|enlarge|expand(ed)?|full[- ]?(screen|size)|larger|bigger)\W*$/i;
/** Roles of controls whose words are not content. */
const CONTROL_ROLES = new Set(['tab', 'menuitem', 'menuitemradio', 'menuitemcheckbox', 'option', 'switch', 'radio', 'checkbox', 'slider', 'spinbutton', 'searchbox', 'textbox', 'combobox']);

/**
 * Splits a class token into lowercase parts: "relatedProducts" → related, products.
 * @param {string} token
 * @returns {string[]}
 */
export function tokenParts(token) {
  return token
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/**
 * @param {PageNode} n
 * @returns {boolean} a class or id names page chrome (§5.1 rule 2)
 */
export function hasChromeClass(n) {
  const key = (attr(n, 'class') ?? '') + '#' + (attr(n, 'id') ?? '');
  if (key === '#') return false;
  const hit = chromeMemo.get(key);
  if (hit !== undefined) return hit;
  const v = chromeClass(n);
  if (chromeMemo.size > 5000) chromeMemo.clear();
  chromeMemo.set(key, v);
  return v;
}

/** @type {Map<string, boolean>} */
const chromeMemo = new Map();

/** @param {PageNode} n @returns {boolean} */
function chromeClass(n) {
  for (const token of classTokens(n)) {
    const lower = token.toLowerCase();
    if (/^skip[-_]?(to[-_]?)?(main[-_]?)?(content[-_]?)?link/.test(lower) || /also[-_]?like/.test(lower)) return true;
    // MediaWiki's banner slot (fundraising and other site-wide notices above the article).
    if (/(^|[-_])(site|central)[-_]?notice($|[-_])/.test(lower)) return true;
    for (const part of tokenParts(token)) {
      for (const w of CHROME_WORDS) {
        if (WHOLE.has(w) ? part === w || part === w + 's' : part.startsWith(w)) return true;
      }
    }
  }
  return false;
}

/**
 * The landmark role of a node, using the tag when the page tree has no role.
 * @param {PageNode} n
 * @param {TreeIndex} idx
 * @returns {string}
 */
export function landmarkOf(n, idx) {
  const role = roleOf(n);
  if (role) return LANDMARKS.has(role) ? role : '';
  const tag = tagOf(n);
  if (tag === 'nav') return 'navigation';
  if (tag === 'aside') return 'complementary';
  if (tag === 'search') return 'search';
  if (tag === 'header' || tag === 'footer') {
    for (let p = idx.parentOf(n); p; p = idx.parentOf(p)) {
      const t = tagOf(p);
      if (t === 'article' || t === 'section' || t === 'main' || t === 'aside' || t === 'nav') return '';
    }
    return tag === 'header' ? 'banner' : 'contentinfo';
  }
  return '';
}

/**
 * @param {PageNode} n
 * @returns {boolean} a field with a value the user set or the page shows
 */
export function fieldHasValue(n) {
  const f = n.form;
  if (f && typeof f === 'object') {
    if (f.kind === 'checkbox' || f.kind === 'radio') return f.checked === true;
    if (f.kind === 'select') return false;
    if (f.kind === 'secret') return false;
    return typeof f.value === 'string' && f.value.trim() !== '';
  }
  return attr(n, 'aria-checked') === 'true' || attr(n, 'aria-pressed') === 'true';
}

/**
 * Facts about a subtree used by the exceptions of §5.1 rules 1 and 2.
 * @param {PageNode} n
 * @param {TreeIndex} idx
 * @param {Set<PageNode>} protect
 * @returns {{ h1: boolean, table: boolean, price: boolean, kv: boolean, values: boolean, protected: boolean }}
 */
function holds(n, idx, protect) {
  const r = { h1: false, table: false, price: false, kv: false, values: false, protected: false };
  walk(n, (c) => {
    if (isText(c)) return false;
    if (protect.has(c)) r.protected = true;
    const tag = tagOf(c);
    const role = roleOf(c);
    if (tag === 'h1') r.h1 = true;
    if (tag === 'table' || role === 'grid' || role === 'table' || role === 'treegrid') {
      if (role !== 'presentation' && role !== 'none') r.table = true;
    }
    if (tag === 'dl') r.kv = true;
    if (isField(c) && fieldHasValue(c)) r.values = true;
    if (!r.price && idx.isInlineContent(c) && isPrice(idx.text(c))) r.price = true;
    return true;
  });
  return r;
}

/**
 * Roughly: ≥ 3 children of one tag, each with ≥ 2 separate text pieces. Such lists are records
 * (results, products), never menus, so link density does not remove them.
 * @param {PageNode} n
 * @param {TreeIndex} idx
 * @returns {boolean}
 */
export function looksLikeRecords(n, idx) {
  const kids = kidsOf(n).filter((k) => !isText(k) && idx.text(k));
  if (kids.length < 3) return false;
  /** @type {Map<string, PageNode[]>} */
  const byTag = new Map();
  for (const k of kids) {
    const key = tagOf(k) + '|' + roleOf(k);
    const list = byTag.get(key) ?? [];
    list.push(k);
    byTag.set(key, list);
  }
  const group = [...byTag.values()].sort((a, b) => b.length - a.length)[0];
  if (group.length < 3 || group.length / kids.length < 0.7) return false;
  const rich = group.filter((k) => textPieces(k, idx) >= 2).length;
  return rich / group.length >= 0.7;
}

/**
 * @param {PageNode} n
 * @param {TreeIndex} idx
 * @returns {number} separate text pieces (inline-content elements with text), capped at 3
 */
function textPieces(n, idx) {
  let count = 0;
  walk(n, (c) => {
    if (count >= 3) return false;
    if (isText(c)) return false;
    if (c !== n && idx.isInlineContent(c) && idx.text(c)) { count++; return false; }
    return true;
  });
  return count;
}

/**
 * @typedef {Object} PruneOptions
 * @property {{ width: number, height: number }} viewport
 * @property {Set<PageNode>} protect   nodes kept whole (product form, price block)
 * @property {boolean} [chromeOnly]     only rules 1–3 (used when nothing else is left)
 * @property {string} [pageUrl]         links to the page's own site are never social links
 */

/**
 * Returns the set of removed subtree roots.
 * @param {PageNode} root
 * @param {TreeIndex} idx
 * @param {PruneOptions} opts
 * @returns {Set<PageNode>}
 */
export function pruneTree(root, idx, opts) {
  /** @type {Set<PageNode>} */
  const removed = new Set();
  const vw = Number(opts.viewport?.width) || 1280;
  const vh = Number(opts.viewport?.height) || 800;
  const viewportArea = vw * vh;
  /** @type {Map<PageNode, boolean>} */
  const recordLists = new Map();
  let ownHost = '';
  try { ownHost = new URL(String(opts.pageUrl)).host; } catch { ownHost = ''; }
  /** Sidebars kept because they describe the page's subject (rule 1, "About"). @type {Set<PageNode>} */
  const aboutRegions = aboutSections(root, idx);
  /** @param {PageNode} n @returns {boolean} */
  const inAbout = (n) => {
    if (!aboutRegions.size) return false;
    for (let p = idx.parentOf(n); p; p = idx.parentOf(p)) if (aboutRegions.has(p)) return true;
    return false;
  };

  // Rule 8 only looks at elements that hold a heading (1) or a button (2).
  /** @type {Map<PageNode, number>} */
  const widgetHolders = new Map();
  walk(root, (c) => {
    if (isText(c)) return false;
    const bit = headingLevel(c) ? 1 : isButton(c) ? 2 : 0;
    if (bit) {
      for (let a = idx.parentOf(c); a; a = idx.parentOf(a)) {
        const had = widgetHolders.get(a) ?? 0;
        if (had & bit) break;
        widgetHolders.set(a, had | bit);
      }
    }
    return true;
  });
  /**
   * The subtree holds the page's title: an h1, and no h1 outside it. A mini cart's "Subtotal"
   * heading in the site header is an h1 too, but the product's own h1 sits in the main content.
   * @param {PageNode} n
   */
  const ownsTitle = (n) => idx.h1s.some((x) => idx.isInside(x, n)) && idx.h1s.every((x) => idx.isInside(x, n));

  walk(root, (n) => {
    if (n === root) return true;
    if (isText(n)) return false;
    if (opts.protect.has(n)) return false;
    if (n === idx.main) return true;
    const text = idx.text(n);
    if (!text && !hasMedia(n)) return true;

    // Rule 1: landmarks.
    const lm = landmarkOf(n, idx);
    if (lm) {
      const h = holds(n, idx, opts.protect);
      // A sidebar that describes the page's subject ("About": description, topics, stars) is content.
      const about = lm === 'complementary' && find(n, (c) => !isText(c) && /^h[1-6]$/.test(tagOf(c)) && ABOUT_HEADING.test(idx.text(c).trim())) !== null;
      // A price in the site header or a menu is a mini cart or a promotion, not the page's data.
      const siteChrome = lm === 'banner' || lm === 'navigation';
      const keep = ownsTitle(n) || h.table || (h.price && !siteChrome) || h.kv || h.protected || about || h.values;
      if (!keep) { removed.add(n); return false; }
      if (about) aboutRegions.add(n);
    }
    // In that sidebar, its topics (a cloud of short links) and its counts ("102.5k stars") are
    // facts about the subject, not page chrome.
    const aboutFacts = inAbout(n);
    // Rule 2: chrome class names, skip links.
    if ((hasChromeClass(n) && !(aboutFacts && COUNT_STAT.test(text))) || (tagOf(n) === 'a' && SKIP_LINK.test(text))) {
      const h = holds(n, idx, opts.protect);
      if (!h.h1 && !h.protected) { removed.add(n); return false; }
    }
    // Rule 2 (ad slots without a telling class): a small block that carries an ad label.
    if (isBlockBox(n) && text.length <= 300 && AD_WORD.test(text) && hasAdLabel(n, idx)) {
      const h = holds(n, idx, opts.protect);
      if (!h.h1 && !h.table && !h.protected) { removed.add(n); return false; }
    }
    // Affordances and chrome links: "[edit]" next to a heading, "^ Jump up to:" back-links, "Log in",
    // and the account greeting ("Hello, Alex"), which carries the reader's name.
    if ((tagOf(n) === 'a' && text.length <= 24 && (AFFORDANCE.test(text) || ACCOUNT_LINK.test(text)))
      || ((tagOf(n) === 'a' || isButton(n)) && text.length <= 40 && GREETING.test(text))
      || (text.length <= 40 && AFFORDANCE_CLASS.test(attr(n, 'class') ?? ''))
      || /\bcatlinks\b/i.test(attr(n, 'class') ?? '') || attr(n, 'id') === 'catlinks') {
      removed.add(n);
      return false;
    }
    // A mouse hint of an image viewer ("Click to see full view"): nothing to click in a copy.
    if (text.length <= 60 && VIEWER_HINT.test(text) && !hasMedia(n)) {
      removed.add(n);
      return false;
    }
    // An interactive code playground or editor: its text is an editable sample, run by buttons.
    if (isPlayground(n)) {
      removed.add(n);
      return false;
    }
    // A mini cart (a side sheet or flyout with the cart's subtotal) outside the page's main content.
    if (text.length <= 1500 && SUBTOTAL.test(text) && (n.fixed === true || (idx.main !== null && !idx.isInside(n, idx.main)))
      && find(n, (c) => !isText(c) && (tagOf(c) === 'a' || isButton(c)) && CART_ACTION.test(idx.text(c))) !== null) {
      const h = holds(n, idx, opts.protect);
      if (!ownsTitle(n) && !h.protected) { removed.add(n); return false; }
    }
    // A feedback widget ("Was this page helpful? Yes No").
    if (isBlockBox(n) && text.length <= 250 && FEEDBACK.test(text)) {
      const h = holds(n, idx, opts.protect);
      if (!h.h1 && !h.protected) { removed.add(n); return false; }
    }
    // A row or list that only links to social networks.
    if (isBlockBox(n) && text.length <= 400 && idx.linkDensity(n) > 0.6 && socialOnly(n, ownHost)) {
      const h = holds(n, idx, opts.protect);
      if (!h.h1 && !h.protected) { removed.add(n); return false; }
    }
    // An empty form (a search box nobody filled in).
    if ((tagOf(n) === 'form' || roleOf(n) === 'search') && emptyForm(n, idx)) {
      removed.add(n);
      return false;
    }
    // Controls that are not content: a link without an address inside a form ("More payment
    // options" opens a sheet), and an option group that holds only its own legend (a size picker
    // with every size gone).
    if (tagOf(n) === 'a' && attr(n, 'href') === undefined && text.length <= 40 && insideForm(n, idx)) {
      removed.add(n);
      return false;
    }
    if ((tagOf(n) === 'fieldset' || roleOf(n) === 'group' || roleOf(n) === 'radiogroup') && onlyLegend(n, idx)) {
      removed.add(n);
      return false;
    }
    // Rule 3: fixed overlays with consent or sign-up words.
    if (n.fixed === true && CONSENT_WORDS.test(text)) {
      const box = n.box;
      const area = Array.isArray(box) ? Math.max(0, box[2]) * Math.max(0, box[3]) : 0;
      if (area >= 0.3 * viewportArea || text.length <= 600) {
        const h = holds(n, idx, opts.protect);
        if (!h.h1 && !h.protected) { removed.add(n); return false; }
      }
    }
    if (opts.chromeOnly) return true;

    // Rule 8: a widget section (a heading over buttons, a search box or an empty slot the page
    // fills later, with at most a short caption) and a line that a button finishes ("Would you
    // like to [tell us about a lower price?]"): the controls do nothing in a copy.
    const holder = widgetHolders.get(n) ?? 0;
    if (((holder & 1) && text.length <= 400 && widgetSection(n, idx)) || ((holder & 2) && controlSentence(n, idx))) {
      const h = holds(n, idx, opts.protect);
      if (!h.h1 && !h.table && !h.price && !h.kv && !h.values && !h.protected) { removed.add(n); return false; }
    }
    // Rule 6: share, print, back to top, social counters.
    // A count in a row of a table or a list of records ("212 comments" under a story) is data.
    if (text.length <= 30 && (SHARE_TEXT.test(text) || (SOCIAL_COUNT.test(text) && !inTableOrRecords(n, idx, recordLists)))) {
      removed.add(n);
      return false;
    }
    // §3.3: menus are lists of short link items (any length).
    const tag = tagOf(n);
    const role = roleOf(n);
    if ((tag === 'ul' || tag === 'ol' || role === 'list' || role === 'menu' || role === 'menubar')
      && !aboutFacts && idx.linkDensity(n) > 0.8) {
      const items = kidsOf(n).filter((k) => !isText(k) && idx.text(k));
      if (items.length >= 2 && items.every((k) => idx.text(k).split(/\s+/).length <= 4)) {
        const h = holds(n, idx, opts.protect);
        if (!h.h1 && !h.price && !h.values && !h.protected) { removed.add(n); return false; }
      }
    }
    // Rule 4: link-dense blocks (tag clouds, pagers), never record lists.
    if (!aboutFacts && isBlockBox(n) && text.length <= 400 && idx.linkDensity(n) > 0.5 && linkCount(n) >= 2
      && !(idx.isInlineContent(n) && /\p{L}{2,}/u.test(nonLinkText(n)))) {
      const inRecords = isInRecords(n, idx, recordLists);
      if (!inRecords && !isRecords(n, idx, recordLists)) {
        const h = holds(n, idx, opts.protect);
        if (!h.price && !h.table && !h.kv && !h.h1 && !h.values && !h.protected) {
          if (!isMenuOk(n, idx)) { removed.add(n); return false; }
        }
      }
    }
    return true;
  });
  return removed;
}

/** Longest text of a block that is still one "About" section, not the page around it. */
const ABOUT_MAX_CHARS = 1500;

/**
 * Blocks that start with an "About" heading (GitHub's repository sidebar has no landmark role):
 * for each such heading, the largest block around it that is short and has it as its first
 * heading.
 * @param {PageNode} root
 * @param {TreeIndex} idx
 * @returns {Set<PageNode>}
 */
function aboutSections(root, idx) {
  /** @type {Set<PageNode>} */
  const out = new Set();
  /** @param {PageNode} c */
  const isHeading = (c) => !isText(c) && /^h[1-6]$/.test(tagOf(c));
  walk(root, (h) => {
    if (isText(h)) return false;
    if (!isHeading(h)) return true;
    if (!ABOUT_HEADING.test(idx.text(h).trim())) return false;
    let best = null;
    for (let p = idx.parentOf(h); p && p !== root && p !== idx.main; p = idx.parentOf(p)) {
      if (idx.text(p).length > ABOUT_MAX_CHARS || find(p, isHeading) !== h) break;
      best = p;
    }
    if (best) out.add(best);
    return false;
  });
  return out;
}

/**
 * A list of links where items are long (> 4 words) and the list is inside main content reads as
 * a list of references, not a menu; it is kept (§3.3: menus are lists of short link items).
 * @param {PageNode} n
 * @param {TreeIndex} idx
 * @returns {boolean}
 */
function isMenuOk(n, idx) {
  const tag = tagOf(n);
  if (tag !== 'ul' && tag !== 'ol' && roleOf(n) !== 'list') return false;
  const items = kidsOf(n).filter((k) => !isText(k));
  if (!items.length) return false;
  const short = items.every((k) => idx.text(k).split(/\s+/).length <= 4);
  const dense = idx.linkDensity(n) > 0.8;
  if (short && dense) return false;
  return idx.main !== null && idx.isInside(n, idx.main);
}

/**
 * @param {PageNode} n
 * @param {TreeIndex} idx
 * @param {Map<PageNode, boolean>} lists
 * @returns {boolean}
 */
function isInRecords(n, idx, lists) {
  let p = idx.parentOf(n);
  for (let i = 0; p && i < 5; i++, p = idx.parentOf(p)) if (isRecords(p, idx, lists)) return true;
  return false;
}

/**
 * @param {PageNode} n
 * @param {TreeIndex} idx
 * @param {Map<PageNode, boolean>} lists
 * @returns {boolean} n sits in a table cell or in one record of a list of records
 */
function inTableOrRecords(n, idx, lists) {
  for (let p = idx.parentOf(n), i = 0; p && i < 12; p = idx.parentOf(p), i++) {
    const t = tagOf(p);
    if (t === 'td' || t === 'th' || roleOf(p) === 'cell' || roleOf(p) === 'gridcell') return true;
  }
  return isInRecords(n, idx, lists);
}

/**
 * @param {PageNode} n
 * @param {TreeIndex} idx
 * @returns {boolean} an element inside n whose whole text is an ad label
 */
function hasAdLabel(n, idx) {
  return find(n, (c) => c !== n && !isText(c) && kidsOf(c).length > 0 && kidsOf(c).every(isText) && AD_LABEL.test(idx.text(c))) !== null;
}

/** Custom elements and editor libraries of code playgrounds. */
const PLAYGROUND_TAG = /(^|-)(play|playground|sandbox|repl|editor|interactive-example)(-|$)/;
const EDITOR_CLASS = /^(cm-editor|CodeMirror|monaco-editor|ace_editor)$/;

/** @param {PageNode} n @returns {boolean} */
function isPlayground(n) {
  const tag = tagOf(n);
  if (tag.includes('-') && PLAYGROUND_TAG.test(tag)) return true;
  return classTokens(n).some((t) => EDITOR_CLASS.test(t));
}

/** @param {PageNode} n @param {string} ownHost @returns {boolean} two or more links, all to social networks or feeds (not to the page's own site) */
function socialOnly(n, ownHost) {
  /** @type {string[]} */
  const hosts = [];
  walk(n, (c) => {
    if (tagOf(c) === 'a') {
      const href = attr(c, 'href') ?? '';
      let host = '';
      try { host = new URL(href).host; } catch { host = ''; }
      hosts.push(/\/(rss|feed|atom)(\.xml)?\b/i.test(href) ? 'feed' : host);
      return false;
    }
    return true;
  });
  return hosts.length >= 2 && hosts.every((h) => h === 'feed' || (h !== ownHost && SOCIAL_HOSTS.test(h)));
}

/** @param {PageNode} n @param {TreeIndex} idx @returns {boolean} fields all empty, nothing else to read */
function emptyForm(n, idx) {
  /** @type {PageNode[]} */
  const fields = [];
  walk(n, (c) => { if (c !== n && !isText(c) && (isField(c) || c.form !== undefined)) { fields.push(c); return false; } return true; });
  if (!fields.length || fields.length > 3) return false;
  if (fields.some((f) => fieldHasValue(f))) return false;
  return idx.text(n).length <= 40;
}

/** @param {PageNode} n @param {TreeIndex} idx @returns {boolean} */
function insideForm(n, idx) {
  for (let p = idx.parentOf(n), i = 0; p && i < 30; p = idx.parentOf(p), i++) {
    if (tagOf(p) === 'form' || roleOf(p) === 'form') return true;
  }
  return false;
}

/**
 * @param {PageNode} n a fieldset or group
 * @param {TreeIndex} idx
 * @returns {boolean} its only text is its legend or label, and it holds no field
 */
function onlyLegend(n, idx) {
  if (find(n, (c) => c !== n && !isText(c) && (isField(c) || c.form !== undefined)) !== null) return false;
  const legend = find(n, (c) => c !== n && (tagOf(c) === 'legend' || tagOf(c) === 'label' || /legend|label/i.test(attr(c, 'class') ?? '')));
  const all = idx.text(n).trim();
  return all !== '' && legend !== null && idx.text(legend).trim() === all;
}

/**
 * Memoized looksLikeRecords.
 * @param {PageNode} n
 * @param {TreeIndex} idx
 * @param {Map<PageNode, boolean>} memo
 * @returns {boolean}
 */
function isRecords(n, idx, memo) {
  let v = memo.get(n);
  if (v === undefined) {
    v = kidsOf(n).length >= 3 && looksLikeRecords(n, idx);
    memo.set(n, v);
  }
  return v;
}

/**
 * Text outside links: a sentence with links ("By Ann and Bo") keeps words here; a tag cloud or a
 * menu row does not.
 * @param {PageNode} n
 * @returns {string}
 */
function nonLinkText(n) {
  let out = '';
  walk(n, (c) => {
    if (isText(c)) { out += String(c.text ?? ''); return false; }
    return !(tagOf(c) === 'a' && attr(c, 'href') !== undefined);
  });
  return out;
}

/** @param {PageNode} n @returns {number} links with an address */
function linkCount(n) {
  let c = 0;
  walk(n, (x) => {
    if (isText(x)) return false;
    if (tagOf(x) === 'a' && attr(x, 'href') !== undefined) { c++; return false; }
    return true;
  });
  return c;
}

/**
 * A section that is only an interactive widget (§5.1 rule 8): one heading, controls with words
 * (buttons, tabs, fields) or an empty slot under a caption that the page fills later, and outside
 * them at most a short caption that is not a sentence and holds no number ("Summarized from
 * product information"). A real short section (an FAQ answer, a one-line spec) has no controls,
 * or its line ends like a sentence or is a value; a picker with a chosen option is kept.
 * @param {PageNode} n
 * @param {TreeIndex} idx
 * @returns {boolean}
 */
function widgetSection(n, idx) {
  if (!isBlockBox(n) || headingLevel(n)) return false;
  /** @type {PageNode|null} */
  let heading = null;
  let headings = 0;
  let controls = 0;
  let slot = false;
  let content = false;
  let rest = '';
  walk(n, (c) => {
    if (content) return false;
    if (isText(c)) { rest += ' ' + String(c.text ?? ''); return false; }
    if (c === n) return true;
    const tag = tagOf(c);
    const role = roleOf(c);
    if (headingLevel(c)) {
      headings++;
      heading = c;
      if (idx.text(c).length > 80) content = true;
      return false;
    }
    if (tag === 'table' || tag === 'dl' || tag === 'pre' || role === 'grid' || role === 'table') {
      if (idx.text(c)) content = true;
      return false;
    }
    if (tag === 'img' || tag === 'video' || tag === 'audio' || tag === 'canvas' || tag === 'iframe') {
      // A logo or an icon next to the heading is part of the widget; a picture is content.
      const b = c.box;
      if (!isBox(b) || b[2] > 64 || b[3] > 64) content = true;
      return false;
    }
    if (isButton(c) || isField(c) || CONTROL_ROLES.has(role)) {
      const chosen = ['aria-pressed', 'aria-checked', 'aria-selected'].some((a) => attr(c, a) === 'true');
      if (chosen || (isField(c) && fieldHasValue(c))) content = true;
      // Arrows of a carousel (no words) say nothing about the section; its items may sit next to it.
      if (isField(c) || idx.visibleText(c)) controls++;
      return false;
    }
    // An empty slot under the heading that the page fills later (highlights not loaded yet).
    const b = c.box;
    const hb = /** @type {PageNode|null} */ (heading)?.box;
    if (isBox(b) && isBox(hb) && b[1] >= hb[1] + hb[3] && b[2] >= 100 && b[3] >= 20 && !idx.text(c) && !hasMedia(c)) slot = true;
    return true;
  });
  if (content || headings !== 1) return false;
  const line = squash(rest);
  if (!controls && !(slot && line)) return false;
  // A number is a value ("4.7" under "Customer reviews"), a full stop ends a sentence (an answer).
  return line.length <= 60 && !/\d/.test(line) && !/[.!]$/.test(line);
}

/**
 * A line that a button finishes: "Would you like to [tell us about a lower price?]". The words
 * before the button lead into it (no sentence end) and the button's words carry on in lower case.
 * @param {PageNode} n
 * @param {TreeIndex} idx
 * @returns {boolean}
 */
function controlSentence(n, idx) {
  if (isText(n) || isButton(n) || !idx.isInlineContent(n)) return false;
  const text = idx.text(n);
  if (text.length > 120) return false;
  /** @type {PageNode[]} */
  const buttons = [];
  walk(n, (c) => {
    if (isText(c)) return false;
    if (c !== n && isButton(c)) { buttons.push(c); return false; }
    return true;
  });
  const b = buttons[0];
  if (buttons.length !== 1 || tagOf(b) === 'button' || tagOf(b) === 'input') return false;
  const words = idx.text(b);
  if (!/^\p{Ll}/u.test(words) || !text.endsWith(words)) return false;
  const lead = text.slice(0, text.length - words.length).trim();
  return /\p{L}/u.test(lead) && lead.length <= 60 && !/[.!?:;,]$/.test(lead);
}

/** @param {PageNode} n @returns {boolean} */
function hasMedia(n) {
  let found = false;
  walk(n, (c) => {
    if (found || isText(c)) return false;
    const t = tagOf(c);
    if (t === 'img' || t === 'video' || t === 'audio' || t === 'canvas' || t === 'iframe' || isField(c)) found = true;
    return !found;
  });
  return found;
}
