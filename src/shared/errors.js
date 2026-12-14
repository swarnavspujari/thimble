// @ts-check
// Error codes, their user-facing text, warning codes and the ThimbleError class.

export const ERR = Object.freeze({
  NO_PAGE: 'E_NO_PAGE',
  RESTRICTED_PAGE: 'E_RESTRICTED_PAGE',
  WEB_STORE: 'E_WEB_STORE',
  FILE_ACCESS: 'E_FILE_ACCESS',
  PDF: 'E_PDF',
  INJECT_FAILED: 'E_INJECT_FAILED',
  PAGE_TIMEOUT: 'E_PAGE_TIMEOUT',
  PAGE_CHANGED: 'E_PAGE_CHANGED',
  EMPTY: 'E_EMPTY',
  CANVAS_ONLY: 'E_CANVAS_ONLY',
  BUSY: 'E_BUSY',
  CLIPBOARD: 'E_CLIPBOARD',
  NOTHING_COPIED: 'E_NOTHING_COPIED',
  ACCESS_DECLINED: 'E_ACCESS_DECLINED',
  BAR_CLOSED: 'E_BAR_CLOSED',
  DEBUGGER_BUSY: 'E_DEBUGGER_BUSY',
  TAB_CLOSED: 'E_TAB_CLOSED',
  PAGE_LEFT: 'E_PAGE_LEFT',
  KIT_LINK_OLD: 'E_KIT_LINK_OLD',
  DOWNLOAD_FAILED: 'E_DOWNLOAD_FAILED',
  STORAGE: 'E_STORAGE',
  BAD_MESSAGE: 'E_BAD_MESSAGE',
  FORBIDDEN_SENDER: 'E_FORBIDDEN_SENDER',
  INTERNAL: 'E_INTERNAL',
});

/** User-facing text for each code. Plain words, no page data. */
export const ERROR_TEXT = Object.freeze({
  E_NO_PAGE: 'Open a web page, then click Thimble.',
  E_RESTRICTED_PAGE: 'Chrome does not let extensions read this page.',
  E_WEB_STORE: 'Chrome does not let extensions read the Chrome Web Store.',
  E_FILE_ACCESS: 'To copy files on your computer, turn on “Allow access to file URLs” for Thimble.',
  E_PDF: 'This is a PDF file. Thimble copies web pages, not PDF files.',
  E_INJECT_FAILED: 'Thimble could not read this page. Reload the page and try again.',
  E_PAGE_TIMEOUT: 'The page took too long to answer. Try again when it has finished loading.',
  E_PAGE_CHANGED: 'The page changed while Thimble was reading it. Try again.',
  E_EMPTY: 'Thimble found no text on this page. If it is still loading, wait and try again.',
  E_CANVAS_ONLY: 'This page draws its text as a picture, so there is no text to copy. Copy for agent saves a screenshot instead.',
  E_BUSY: 'Thimble is already working on this page.',
  E_CLIPBOARD: 'Your browser blocked copying. Press Copy to try again.',
  E_NOTHING_COPIED: 'Nothing copied yet. Copy a page first.',
  E_ACCESS_DECLINED: 'Thimble did not get access, so it can’t make the full kit.',
  E_BAR_CLOSED: 'You closed Chrome’s bar, so Thimble stopped. Nothing was saved.',
  E_DEBUGGER_BUSY: 'Another tool is already connected to this tab. Close DevTools for this tab, then try again.',
  E_TAB_CLOSED: 'The page was closed, so Thimble stopped.',
  E_PAGE_LEFT: 'The page went to another site while Thimble was recording, so Thimble stopped. Nothing was saved.',
  E_KIT_LINK_OLD: 'This window is out of date. Click the Thimble button and choose Copy for agent again.',
  E_DOWNLOAD_FAILED: 'Chrome could not save the kit. Check that Chrome can save to your Downloads folder.',
  E_STORAGE: 'The text is on your clipboard, but Thimble could not keep it for the preview.',
  E_BAD_MESSAGE: 'Something went wrong inside Thimble. Try again.',
  E_FORBIDDEN_SENDER: 'Something went wrong inside Thimble. Try again.',
  E_INTERNAL: 'Something went wrong inside Thimble. Try again.',
});

/** Warnings (not errors): codes in CopySummary.warnings. */
export const WARN = Object.freeze({
  TRUNCATED: 'W_TRUNCATED',           // output cut at LIMITS.maxOutputChars or snapshot caps hit
  LONG: 'W_LONG',                     // tokens > LIMITS.longTokens
  FRAMES_UNREADABLE: 'W_FRAMES_UNREADABLE',
  CANVAS: 'W_CANVAS',                 // a canvas covers > 50 % of the viewport and has no text
  ROWS_OFFSCREEN: 'W_ROWS_OFFSCREEN', // a gather hint exists
  AI_INSTRUCTIONS: 'W_AI_INSTRUCTIONS',
  SECRETS_HIDDEN: 'W_SECRETS_HIDDEN',
  NOT_STORED: 'W_NOT_STORED',         // last.doc is null (too large for the preview toggles)
});

/** @type {Readonly<Record<string, string>>} */
const TEXT_BY_CODE = ERROR_TEXT;
/** @type {readonly string[]} */
const CODES = Object.values(ERR);

export class ThimbleError extends Error {
  /** @param {string} code One of ERR. @param {string} [message] Defaults to ERROR_TEXT[code]. */
  constructor(code, message) {
    super(message ?? TEXT_BY_CODE[code] ?? ERROR_TEXT.E_INTERNAL);
    this.name = 'ThimbleError';
    /** @type {string} */
    this.code = CODES.includes(code) ? code : ERR.INTERNAL;
  }
}

/** @param {unknown} e @returns {{ code: string, message: string }} Never leaks a raw message. */
export function toErrorInfo(e) {
  if (e instanceof ThimbleError) return { code: e.code, message: e.message };
  return { code: ERR.INTERNAL, message: ERROR_TEXT.E_INTERNAL };
}
