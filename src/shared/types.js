// @ts-check
// JSDoc typedefs shared by every module: page tree, snapshots, documents, summaries, toast model.

/** @typedef {[number, number, number, number]} Box  x, y, width, height; document coordinates; rounded */

/**
 * @typedef {'block'|'inline'|'inline-block'|'flex'|'grid'|'table'|'row'|'cell'|'list-item'|'contents'|'other'} Display
 */

/**
 * One node of the page tree. Text runs have tag '#text'. Every string is untrusted page data.
 * @typedef {Object} PageNode
 * @property {string} tag            lower-case tag name, or '#text'
 * @property {number} ref            index in snapshot order, unique within one FrameSnapshot
 * @property {string} [text]         '#text' only: text with whitespace collapsed (kept when pre)
 * @property {string} [role]         role attribute if set, else implicit ARIA role, else absent
 * @property {string} [name]         accessible name when it is not just the text content (aria-label,
 *                                   aria-labelledby, alt, title, <label>, <legend>, <caption>, <figcaption>)
 * @property {Record<string, string>} [attrs]  only ATTR_ALLOW keys; URLs resolved to absolute
 * @property {Display} [display]
 * @property {Box} [box]             absent for '#text'
 * @property {{ size: number, weight: number }} [font]  only where it differs from the parent
 * @property {boolean} [struck]      computed text-decoration has line-through, or s/del/strike
 * @property {boolean} [srOnly]      visually hidden but read by screen readers
 * @property {boolean} [pre]         whitespace preserved (pre, code inside pre, textarea)
 * @property {boolean} [fixed]       position fixed or sticky
 * @property {boolean} [shadow]      this element's children came from its shadow root
 * @property {string} [disclosure]  a disclosure panel (accordion, tab panel): its label, '' when the
 *                                  label is already page text (output-format.md §3.7)
 * @property {boolean} [collapsed]   a closed disclosure panel read in place (no boxes inside it)
 * @property {FormState} [form]
 * @property {string} [frame]        iframe/frame: FrameSnapshot.key that fills it, or '' when unreadable
 * @property {PageNode[]} [kids]
 */

/**
 * ATTR_ALLOW = href, src, alt, title, lang, dir, colspan, rowspan, scope, headers, datetime, type,
 * start, reversed, value (li/meter/progress only), min, max, download, itemprop, itemtype, itemscope,
 * content (meta only), class, id, data-testid, data-lang, data-language (code language), aria-level, aria-rowcount, aria-colcount,
 * aria-rowindex, aria-colindex, aria-setsize, aria-posinset, aria-sort, aria-selected, aria-checked,
 * aria-pressed, aria-current, aria-expanded, aria-disabled, disabled, width, height (img/video/canvas),
 * poster, srcset-best (the largest candidate of srcset/sizes, resolved), natural (img: "WxH").
 */

/**
 * @typedef {Object} FormState
 * @property {'text'|'number'|'date'|'checkbox'|'radio'|'select'|'textarea'|'range'|'file'|'color'|'secret'} kind
 * @property {string} [value]        never present when kind is 'secret'
 * @property {boolean} [checked]
 * @property {{ text: string, selected: boolean, disabled: boolean }[]} [options]  at most LIMITS.maxOptions
 * @property {string} [placeholder]
 * @property {boolean} [disabled]
 */

/**
 * @typedef {Object} PageMeta
 * @property {string} title
 * @property {string} url             location.href at snapshot time
 * @property {string} [canonical]
 * @property {string} [lang]
 * @property {Record<string, string>} meta   <meta name|property> → content (description, author,
 *                                           og:*, twitter:*, article:*, product:*), ≤ 200 entries
 * @property {unknown[]} jsonLd       JSON.parse of each application/ld+json script (failures skipped),
 *                                    total source ≤ LIMITS.maxJsonLdChars
 * @property {MicroItem[]} microdata  top-level itemscope items, ≤ 50, depth ≤ 4
 */

/** @typedef {{ type: string, props: Record<string, (string|MicroItem)[]> }} MicroItem */

/**
 * @typedef {Object} SnapshotStats
 * @property {number} nodes
 * @property {number} textChars
 * @property {number} hiddenSkipped   elements skipped as invisible
 * @property {number} shadowRoots
 * @property {number} framesUnreadable
 * @property {number} canvasArea      sum of visible canvas area without fallback text, CSS px²
 * @property {number} viewportArea
 * @property {boolean} pdf            the top document is Chrome's PDF viewer or holds a full-page PDF embed
 * @property {boolean} truncated      a LIMITS cap stopped the walk
 * @property {number} ms
 */

/**
 * @typedef {Object} GatherHint
 * @property {number} ref             PageNode.ref of the row container
 * @property {number} rows            rows present now
 * @property {number|null} expected   aria-rowcount / aria-setsize when given
 * @property {'aria-count'|'scroll-container'|'window'} reason
 */

/**
 * @typedef {Object} FrameSnapshot
 * @property {string} key             set by the SW: String(frameId); '0' is the top frame
 * @property {string} url
 * @property {boolean} top
 * @property {PageMeta} meta
 * @property {PageNode} root          the <body> (or the frameset), already pruned of invisible nodes
 * @property {SnapshotStats} stats
 * @property {GatherHint|null} gather
 * @property {{ width: number, height: number, scrollX: number, scrollY: number, dpr: number }} viewport
 */

/**
 * What the picker sends: the chosen parts (page order) of the top frame.
 * @typedef {Object} PartSnapshot
 * @property {PageMeta} meta
 * @property {PageNode[]} parts       subtrees, each rooted at the chosen element
 * @property {string[]} labels        the chip label of each part ("Table · 12 rows")
 * @property {SnapshotStats} stats
 * @property {FrameSnapshot['viewport']} viewport
 */

/**
 * @typedef {Object} SnapshotOptions
 * @property {'page'|'part'|'kit'} mode
 * @property {boolean} [boxes]        default true
 */

/** @typedef {{ links: boolean, images: boolean, frontMatter: boolean, hideSecrets: boolean }} RenderOptions */

/**
 * @typedef {Object} ConvertOptions
 * @property {'page'|'part'} mode     'part' skips chrome pruning (the user chose the part)
 * @property {string} clippedAt       ISO 8601 UTC
 * @property {RenderOptions} render
 * @property {string[]} [partLabels]
 */

/**
 * Format-independent document. Every string is plain text (no markup); render.js escapes.
 * @typedef {{ meta: FrontMatter, blocks: Block[], notes: string[] }} Doc
 * @typedef {Record<string, string | Record<string, string>>} FrontMatter   ordered as output-format.md §2
 * @typedef {{ t: 'text', s: string } | { t: 'link', s: string, href: string } | { t: 'img', alt: string, src: string }
 *   | { t: 'code', s: string } | { t: 'strong', s: string } | { t: 'em', s: string } | { t: 'br' }} Inline
 * @typedef {{ k: 'heading', level: number, inl: Inline[] }
 *   | { k: 'para', inl: Inline[] }
 *   | { k: 'list', ordered: boolean, start: number, reversed?: boolean, items: { task?: boolean, checked?: boolean, blocks: Block[] }[] }
 *   | { k: 'table', head: string[], rows: Inline[][][], caption?: string, note?: string }
 *   | { k: 'kv', title?: string, pairs: { key: string, value: Inline[] }[] }
 *   | { k: 'code', lang: string, text: string }
 *   | { k: 'quote', blocks: Block[] }
 *   | { k: 'image', alt: string, src: string, caption?: string, more?: string[] }
 *   | { k: 'media', kind: 'video'|'audio'|'embed', title: string, src: string }
 *   | { k: 'frame', src: string, title: string }
 *   | { k: 'canvas', width: number, height: number }
 *   | { k: 'form', title: string, fields: { label: string, value: string, kind: FormState['kind'], checked?: boolean }[] }
 *   | { k: 'rule' }
 *   | { k: 'warn', blocks: Block[] }
 *   | { k: 'part', label: string, index: number, blocks: Block[] }} Block
 */

/**
 * @typedef {Object} RenderResult
 * @property {string} text
 * @property {number} words           whitespace-separated words of the body (front matter excluded)
 * @property {number} tokens          estimateTokens(text)
 * @property {number} secretsHidden
 * @property {string[]} warnings      WARN codes that rendering adds (TRUNCATED, LONG, SECRETS_HIDDEN)
 */

/**
 * @typedef {Object} ConvertResult
 * @property {Doc} doc
 * @property {RenderResult} render
 * @property {string[]} warnings      all WARN codes, de-duplicated
 * @property {GatherHint|null} gather
 * @property {{ tables: number, rows: number, images: number, links: number, framesUnreadable: number }} counts
 */

/**
 * Sent to the popup and the toast, and kept in LastCopy.
 * @typedef {Object} CopySummary
 * @property {string} id              crypto.randomUUID()
 * @property {'page'|'part'|'gather'} kind
 * @property {number} parts           1 for page and gather
 * @property {number} words
 * @property {number} tokens
 * @property {number} rows            rows in the gathered list (gather only, else 0)
 * @property {number} secretsHidden
 * @property {number} framesUnreadable
 * @property {string[]} warnings
 * @property {boolean} copied         false: the clipboard write failed; show the Copy button
 * @property {boolean} gatherable
 * @property {string} title           page title (untrusted; render with textContent only)
 * @property {string} at              ISO time
 */

/**
 * storage.session 'last'.
 * @typedef {Object} LastCopy
 * @property {string} id
 * @property {number} tabId
 * @property {string} url
 * @property {string} title
 * @property {CopySummary} summary
 * @property {string} text            exactly what was written to the clipboard
 * @property {Doc|null} doc           null when JSON size of doc + text > LIMITS.maxStoredBytes
 * @property {RenderOptions} options  the options `text` was rendered with
 */

/** @typedef {import('./settings.js').Settings} Settings */
/** @typedef {import('./settings.js').KitChoices} KitChoices */

/**
 * In-page toast model (section 5.4).
 * @typedef {Object} ToastModel
 * @property {'copied'|'error'|'gathering'} state
 * @property {CopySummary} [summary]
 * @property {string} [errorCode]
 * @property {boolean} sticky         settings.toastStays
 * @property {{ page: string, part: string }} keys   current shortcut labels, '' when unset
 */

/** @typedef {{ pickId: string, keys: { page: string, part: string }, sticky: boolean, showToast: boolean }} PickerConfig */
/** @typedef {{ gatherId: string, sticky: boolean }} GatherConfig */

export {};
