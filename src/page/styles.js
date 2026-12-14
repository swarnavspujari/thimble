// @ts-check
// CSS and icons for the in-page UI (picker, toast), embedded because page scripts cannot load
// extension files. Copied from src/ui/tokens.css, src/ui/base.css, src/ui/thimble.css and icons/;
// test/unit/page-styles.test.js fails when a copy differs from its source.
(() => {
  const T = /** @type {any} */ (globalThis).__thimble ??= {};
  if (T.styles) return;

  /** Verbatim copy of src/ui/tokens.css. */
  const TOKENS = `/* Notions: the shared design tokens of Thimble and Shuttle (siblings of Spool).
 * Everything above the "Product accent" block is identical in both repos. Link this file
 * before base.css. Tokens sit on :root and :host so in-page UI inside a shadow root gets them
 * too. Light and dark follow the system. No web fonts, no remote assets. */

:root,
:host {
  color-scheme: light dark;

  /* Neutrals: linen and graphite ----------------------------------------------------------- */
  --bg: #f6f5f2; /* page */
  --surface: #ffffff; /* cards, inputs, popup body */
  --raised: #ffffff; /* the selected segment, menus */
  --sunken: #eeede8; /* tracks, wells */
  --text: #1a1b1e;
  --muted: #5c5f66; /* secondary text, still 5.9:1 on --bg */
  --line: #e3e2dd; /* dividers; decorative only */
  --outline: #85878e; /* control borders: 3:1 or more on --bg and --surface */
  --hover: #efeee9;
  --press: #e6e5df;
  --skeleton: #ebeae5;
  --ink: #1c1d20; /* the logo tile and the tooltip, in both modes */
  --on-ink: #f3f3f1;
  --scrim: rgba(17, 18, 20, 0.45);

  /* Status ------------------------------------------------------------------------------------ */
  --success: #1d7a3e;
  --success-bg: #e5f4ea;
  --warn: #8f5500;
  --warn-bg: #fdf1dc;
  --danger: #c0262d;
  --danger-bg: #fdeceb;
  --danger-hover: #a51f26;
  --on-danger: #ffffff;

  /* Elevation: a hairline plus a soft shadow ---------------------------------------------------- */
  --shadow-1: 0 0 0 1px rgba(26, 27, 30, 0.08), 0 1px 2px rgba(26, 27, 30, 0.08);
  --shadow-2: 0 0 0 1px rgba(26, 27, 30, 0.08), 0 4px 12px rgba(26, 27, 30, 0.1);
  --shadow-3: 0 0 0 1px rgba(26, 27, 30, 0.08), 0 16px 40px rgba(26, 27, 30, 0.18);

  /* Type: system fonts only. Display face from 20 px up. ------------------------------------ */
  --font-text: system-ui, -apple-system, 'Segoe UI Variable Text', 'Segoe UI Variable', 'Segoe UI',
    Roboto, Cantarell, sans-serif;
  --font-display: system-ui, -apple-system, 'Segoe UI Variable Display', 'Segoe UI Variable',
    'Segoe UI', Roboto, Cantarell, sans-serif;
  --font-mono: ui-monospace, 'Cascadia Mono', 'SF Mono', Menlo, Consolas, monospace;
  --fs-caption: 12px;
  --lh-caption: 16px;
  --fs-body: 14px;
  --lh-body: 20px;
  --fs-body-lg: 16px;
  --lh-body-lg: 24px;
  --fs-subtitle: 20px;
  --lh-subtitle: 28px;
  --fs-title: 28px;
  --lh-title: 36px;
  --fs-display: 40px;
  --lh-display: 48px;
  --fw-regular: 400;
  --fw-strong: 600;

  /* Space: a 4 px grid -------------------------------------------------------------------------- */
  --space-0: 2px;
  --space-1: 4px;
  --space-2: 8px;
  --space-3: 12px;
  --space-4: 16px;
  --space-5: 20px;
  --space-6: 24px;
  --space-8: 32px;
  --space-10: 40px;
  --space-12: 48px;
  --space-16: 64px;

  /* Shape: 4 keycaps, 6 chips, 8 controls, 12 cards, 16 sheets. The logo tile is 22% of its side. */
  --radius-xs: 4px;
  --radius-sm: 6px;
  --radius: 8px;
  --radius-lg: 12px;
  --radius-xl: 16px;
  --radius-pill: 999px;

  /* Controls: every target is 24 px or more */
  --control-sm: 28px;
  --control: 32px;
  --control-lg: 40px;

  /* Layout */
  --page-max: 1232px;
  --gutter: 24px;
  --bar-height: 56px;
  --popup-width: 360px;

  /* Motion: "the pull of a thread". Fast out, soft landing, nothing over 240 ms. ----------- */
  --dur-instant: 80ms;
  --dur-fast: 120ms;
  --dur-base: 180ms;
  --dur-slow: 240ms;
  --ease-out: cubic-bezier(0.2, 0.8, 0.2, 1); /* things arriving */
  --ease-in: cubic-bezier(0.4, 0, 1, 1); /* things leaving */
  --ease-move: cubic-bezier(0.4, 0, 0.2, 1); /* things moving on screen */

  /* Layers. The in-page layers sit above almost any page. */
  --z-raised: 10;
  --z-sticky: 100;
  --z-popover: 1000;
  --z-toast: 1100;
  --z-dialog: 1200;
  --z-tooltip: 1300;
  --z-page-overlay: 2147483600;
  --z-page-controls: 2147483640;

  /* Focus ring: 2 px in the accent's text color, 2 px away from the control */
  --focus-width: 2px;
  --focus-offset: 2px;
}

@media (prefers-color-scheme: dark) {
  :root,
  :host {
    --bg: #111214;
    --surface: #1a1b1e;
    --raised: #26282c;
    --sunken: #0c0d0e;
    --text: #ecedef;
    --muted: #a3a6ad;
    --line: #2b2d31;
    --outline: #75787f;
    --hover: #24262a;
    --press: #2e3034;
    --skeleton: #24262a;
    --ink: #2a2c30;
    --on-ink: #f3f3f1;
    --scrim: rgba(0, 0, 0, 0.6);

    --success: #5fd38a;
    --success-bg: #15291d;
    --warn: #ffc046;
    --warn-bg: #33280f;
    --danger: #ff8a84;
    --danger-bg: #3a1c1c;
    --danger-hover: #ffaaa5;
    --on-danger: #111214;

    --shadow-1: 0 0 0 1px rgba(255, 255, 255, 0.07), 0 1px 2px rgba(0, 0, 0, 0.4);
    --shadow-2: 0 0 0 1px rgba(255, 255, 255, 0.08), 0 6px 16px rgba(0, 0, 0, 0.45);
    --shadow-3: 0 0 0 1px rgba(255, 255, 255, 0.08), 0 20px 48px rgba(0, 0, 0, 0.6);
  }
}

/* Reduced motion: no movement and no fades. State changes are instant. */
@media (prefers-reduced-motion: reduce) {
  :root,
  :host {
    --dur-instant: 0.01ms;
    --dur-fast: 0.01ms;
    --dur-base: 0.01ms;
    --dur-slow: 0.01ms;
  }
}

/* Product accent: Thimble, verdigris thread ------------------------------------------------
 * The only block that differs from Shuttle's tokens.css. Fills are bright with dark ink on
 * them (as in Spool); --accent-text is the accent tuned for text on --bg and --surface. */

:root,
:host {
  --accent: #34d1a5;
  --accent-hover: #52dbb4;
  --accent-press: #22bf93;
  --on-accent: #121315;
  --accent-text: #0a6f56;
  --accent-text-hover: #075a46;
  --accent-edge: #0a6f56;
  --accent-tint: #e3f6ef;
  --accent-tint-soft: #f0faf6;
  --accent-shade: #0f8a68; /* dimples on the mark, graphic only */
  --focus: #0a6f56;
}

@media (prefers-color-scheme: dark) {
  :root,
  :host {
    --accent-text: #4fe0b6;
    --accent-text-hover: #86ecce;
    --accent-edge: #4fe0b6;
    --accent-tint: #15302a;
    --accent-tint-soft: #142420;
    --focus: #4fe0b6;
  }
}
`;

  /** Rules copied verbatim from src/ui/base.css (rules with url() are left out). */
  const BASE = [
    `*,
*::before,
*::after {
  box-sizing: border-box;
}`,
    `[hidden] {
  display: none !important;
}`,
    `button,
input,
select,
textarea {
  font: inherit;
  color: inherit;
}`,
    `button {
  cursor: pointer;
}`,
    `.n-caption {
  font-size: var(--fs-caption);
  line-height: var(--lh-caption);
}`,
    `.n-strong {
  font-weight: var(--fw-strong);
}`,
    `.n-muted {
  color: var(--muted);
}`,
    `.n-vh {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
  border: 0;
}`,
    `:focus-visible,
.is-focus {
  outline: var(--focus-width) solid var(--focus);
  outline-offset: var(--focus-offset);
}`,
    `.n-icon {
  display: inline-block;
  flex: none;
  width: 20px;
  height: 20px;
  background-color: currentColor;
  forced-color-adjust: none;
  -webkit-mask: none center / contain no-repeat;
  mask: none center / contain no-repeat;
}`,
    `.n-icon-16 {
  width: 16px;
  height: 16px;
}`,
    `.n-icon-24 {
  width: 24px;
  height: 24px;
}`,
    `.n-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--space-2);
  height: var(--control);
  min-width: var(--control);
  padding: 0 var(--space-3);
  border: 1px solid var(--outline);
  border-radius: var(--radius);
  background: var(--surface);
  color: var(--text);
  font-weight: var(--fw-strong);
  line-height: var(--lh-body);
  text-decoration: none;
  white-space: nowrap;
  cursor: pointer;
  user-select: none;
  transition:
    background-color var(--dur-fast) var(--ease-out),
    border-color var(--dur-fast) var(--ease-out),
    color var(--dur-fast) var(--ease-out),
    transform var(--dur-instant) var(--ease-out);
}`,
    `.n-btn .n-icon {
  width: 16px;
  height: 16px;
  margin-left: -2px;
}`,
    `.n-btn:hover:not(:disabled),
.n-btn.is-hover {
  background: var(--hover);
}`,
    `.n-btn:active:not(:disabled),
.n-btn.is-active {
  background: var(--press);
  transform: translateY(0.5px);
}`,
    `.n-btn:disabled,
.n-btn[aria-disabled='true'] {
  opacity: 0.45;
  cursor: not-allowed;
}`,
    `.n-btn-sm {
  height: var(--control-sm);
  min-width: var(--control-sm);
  padding: 0 var(--space-2);
  gap: 6px;
  font-size: var(--fs-caption);
}`,
    `.n-btn-lg {
  height: var(--control-lg);
  min-width: var(--control-lg);
  padding: 0 var(--space-4);
  border-radius: 10px;
  font-size: var(--fs-body);
}`,
    `.n-btn-lg .n-icon {
  width: 20px;
  height: 20px;
}`,
    `.n-btn-block {
  display: flex;
  width: 100%;
}`,
    `.n-btn-primary {
  border-color: transparent;
  background: var(--accent);
  color: var(--on-accent);
}`,
    `.n-btn-primary:hover:not(:disabled),
.n-btn-primary.is-hover {
  background: var(--accent-hover);
}`,
    `.n-btn-primary:active:not(:disabled),
.n-btn-primary.is-active {
  background: var(--accent-press);
}`,
    `.n-btn-quiet {
  border-color: transparent;
  background: transparent;
  color: var(--muted);
}`,
    `.n-btn-quiet:hover:not(:disabled),
.n-btn-quiet.is-hover {
  background: var(--hover);
  color: var(--text);
}`,
    `.n-btn-quiet:active:not(:disabled),
.n-btn-quiet.is-active {
  background: var(--press);
  color: var(--text);
}`,
    `.n-btn-danger {
  border-color: transparent;
  background: var(--danger);
  color: var(--on-danger);
}`,
    `.n-btn-danger:hover:not(:disabled),
.n-btn-danger.is-hover {
  background: var(--danger-hover);
}`,
    `.n-btn-danger:active:not(:disabled),
.n-btn-danger.is-active {
  background: var(--danger-hover);
}`,
    `.n-btn-link {
  height: auto;
  min-height: 24px;
  min-width: 0;
  padding: 0 var(--space-1);
  border-color: transparent;
  background: transparent;
  color: var(--accent-text);
}`,
    `.n-btn-link:hover:not(:disabled),
.n-btn-link.is-hover {
  background: transparent;
  color: var(--accent-text-hover);
  text-decoration: underline;
}`,
    `.n-btn[data-done],
.n-btn[data-done]:hover:not(:disabled) {
  border-color: var(--accent-edge);
  background: var(--accent-tint);
  color: var(--accent-text);
}`,
    `.n-btn[aria-busy='true'] {
  cursor: progress;
}`,
    `.n-btn[aria-busy='true'] .n-icon {
  -webkit-mask: none;
  mask: none;
  background: transparent;
  border: 2px solid currentColor;
  border-right-color: transparent;
  border-radius: 50%;
  animation: n-spin 720ms linear infinite;
}`,
    `@keyframes n-spin {
  to {
    transform: rotate(1turn);
  }
}`,
    `.n-iconbtn {
  display: inline-grid;
  place-items: center;
  flex: none;
  width: var(--control);
  height: var(--control);
  padding: 0;
  border: 1px solid transparent;
  border-radius: var(--radius);
  background: transparent;
  color: var(--muted);
  cursor: pointer;
  transition:
    background-color var(--dur-fast) var(--ease-out),
    color var(--dur-fast) var(--ease-out);
}`,
    `.n-iconbtn:hover:not(:disabled),
.n-iconbtn.is-hover {
  background: var(--hover);
  color: var(--text);
}`,
    `.n-iconbtn:active:not(:disabled),
.n-iconbtn.is-active {
  background: var(--press);
  color: var(--text);
}`,
    `.n-iconbtn[aria-pressed='true'] {
  background: var(--accent-tint);
  border-color: var(--accent-edge);
  color: var(--accent-text);
}`,
    `.n-iconbtn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}`,
    `.n-iconbtn-sm {
  width: var(--control-sm);
  height: var(--control-sm);
}`,
    `.n-iconbtn-sm .n-icon {
  width: 16px;
  height: 16px;
}`,
    `.n-iconbtn-lg {
  width: var(--control-lg);
  height: var(--control-lg);
  border-radius: 10px;
}`,
    `.n-iconbtn-lg .n-icon {
  width: 24px;
  height: 24px;
}`,
    `.n-kbd {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 24px;
  height: 24px;
  padding: 0 6px;
  border: 1px solid var(--outline);
  border-bottom-width: 2px;
  border-radius: var(--radius-xs);
  background: var(--surface);
  color: var(--text);
  font-family: var(--font-text);
  font-size: var(--fs-caption);
  font-weight: var(--fw-strong);
  line-height: 1;
}`,
    `.n-keys {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  color: var(--muted);
  font-size: var(--fs-caption);
  line-height: var(--lh-caption);
}`,
    `:is(.n-btn-primary, .n-btn-danger) .n-keys {
  color: inherit;
}`,
    `:is(.n-btn-primary, .n-btn-danger) .n-kbd {
  border-color: currentColor;
  background: transparent;
  color: inherit;
}`,
    `.n-notice {
  display: flex;
  align-items: flex-start;
  gap: var(--space-3);
  padding: var(--space-3) var(--space-4);
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--surface);
}`,
    `.n-notice > .n-icon {
  margin-top: 0;
}`,
    `.n-notice-info {
  border-color: var(--accent-edge);
  background: var(--accent-tint);
}`,
    `.n-notice-info > .n-icon {
  color: var(--accent-text);
}`,
    `.n-notice-warn {
  border-color: var(--warn);
  background: var(--warn-bg);
}`,
    `.n-notice-warn > .n-icon {
  color: var(--warn);
}`,
    `.n-notice-danger {
  border-color: var(--danger);
  background: var(--danger-bg);
}`,
    `.n-notice-danger > .n-icon {
  color: var(--danger);
}`,
    `.n-toast-region {
  position: fixed;
  right: 0;
  bottom: var(--space-6);
  left: 0;
  z-index: var(--z-toast);
  display: grid;
  justify-items: center;
  pointer-events: none;
}`,
    `.n-toast {
  display: inline-flex;
  align-items: center;
  gap: var(--space-3);
  min-height: 44px;
  max-width: min(480px, calc(100vw - 32px));
  padding: var(--space-2) var(--space-2) var(--space-2) var(--space-4);
  border-radius: var(--radius-lg);
  background: var(--ink);
  box-shadow: var(--shadow-3);
  color: var(--on-ink);
  pointer-events: auto;
  animation: n-rise var(--dur-slow) var(--ease-out);
}`,
    `.n-toast > .n-icon {
  color: var(--accent);
}`,
    `.n-toast-danger > .n-icon {
  color: #ff8a84;
}`,
    `.n-toast .n-btn-link {
  color: var(--accent);
}`,
    `.n-toast .n-iconbtn {
  color: var(--on-ink);
}`,
    `.n-toast .n-iconbtn:hover {
  background: rgba(255, 255, 255, 0.12);
  color: var(--on-ink);
}`,
    `@keyframes n-rise {
  from {
    opacity: 0;
    transform: translateY(8px);
  }
}`,
    `.n-progress {
  display: block;
  width: 100%;
  height: 6px;
  border: 0;
  border-radius: var(--radius-pill);
  background: var(--sunken);
  overflow: hidden;
  appearance: none;
  -webkit-appearance: none;
}`,
    `.n-progress::-webkit-progress-bar {
  background: var(--sunken);
  border-radius: var(--radius-pill);
}`,
    `.n-progress::-webkit-progress-value {
  background: var(--accent);
  border-radius: var(--radius-pill);
  transition: width var(--dur-slow) var(--ease-move);
}`,
    `.n-progress::-moz-progress-bar {
  background: var(--accent);
  border-radius: var(--radius-pill);
}`,
    `.n-progress-indeterminate {
  position: relative;
}`,
    `.n-progress-indeterminate::before {
  content: '';
  position: absolute;
  inset: 0 auto 0 0;
  width: 35%;
  border-radius: inherit;
  background: var(--accent);
  animation: n-slide 1.4s var(--ease-move) infinite;
}`,
    `@keyframes n-slide {
  from {
    transform: translateX(-100%);
  }
  to {
    transform: translateX(290%);
  }
}`,
    `.n-progress-label {
  display: flex;
  justify-content: space-between;
  margin-bottom: 6px;
  font-size: var(--fs-caption);
  line-height: var(--lh-caption);
}`,
    `@media (prefers-reduced-motion: reduce) {
  *,
  *::before,
  *::after {
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
  }

  .n-progress-indeterminate::before {
    width: 100%;
    opacity: 0.5;
  }
}`,
    `@media (forced-colors: active) {
  :focus-visible,
  .is-focus {
    outline-color: Highlight;
  }

  .n-btn,
  .n-iconbtn,
  .n-seg > button,
  .n-tabs > [role='tab'] {
    border: 1px solid ButtonText;
  }

  .n-btn-primary,
  .n-btn-danger {
    border-color: ButtonText;
  }

  .n-iconbtn[aria-pressed='true'],
  .n-seg > button[aria-pressed='true'],
  .n-seg > button[aria-checked='true'],
  .n-seg > button[aria-selected='true'],
  .n-tabs > [role='tab'][aria-selected='true'] {
    outline: 2px solid Highlight;
    outline-offset: -2px;
  }

  .n-switch,
  .n-check {
    forced-color-adjust: none;
    border-color: ButtonText;
    background: Canvas;
  }

  .n-switch::before {
    background: ButtonText;
    box-shadow: none;
  }

  .n-switch:checked,
  .n-check:checked,
  .n-check:indeterminate {
    background: Highlight;
    border-color: Highlight;
  }

  .n-switch:checked::before,
  .n-check::before {
    background: HighlightText;
  }

  .n-switch:checked::before {
    box-shadow: none;
  }

  .n-switch:disabled {
    border-color: GrayText;
    background: Canvas;
  }

  .n-switch:disabled::before {
    background: GrayText;
  }

  .n-progress::-webkit-progress-value,
  .n-progress-indeterminate::before {
    background: Highlight;
  }

  .n-toast,
  .n-tooltip,
  .n-dialog,
  .n-sheet,
  .n-card {
    border: 1px solid CanvasText;
  }

  .n-row[aria-current='true'],
  .n-row[aria-selected='true'] {
    outline: 2px solid Highlight;
    outline-offset: -2px;
  }
}`,
  ];

  /** Rules copied verbatim from src/ui/thimble.css (the picker). */
  const PICK = [
    `.n-pick-outline {
  position: fixed;
  z-index: var(--z-page-overlay);
  border-radius: var(--radius-xs);
  background: rgba(52, 209, 165, 0.1);
  box-shadow:
    0 0 0 2px var(--accent),
    0 0 0 3px rgba(18, 19, 21, 0.7);
  pointer-events: none;
  transition:
    top var(--dur-fast) var(--ease-move),
    left var(--dur-fast) var(--ease-move),
    width var(--dur-fast) var(--ease-move),
    height var(--dur-fast) var(--ease-move);
}`,
    `.n-pick-outline[data-state='chosen'] {
  background: rgba(52, 209, 165, 0.18);
  box-shadow:
    0 0 0 3px var(--accent),
    0 0 0 4px rgba(18, 19, 21, 0.7);
}`,
    `.n-pick-chip {
  position: absolute;
  bottom: calc(100% + 6px);
  left: -2px;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 320px;
  height: 24px;
  padding: 0 var(--space-2);
  border-radius: var(--radius-sm);
  background: var(--accent);
  box-shadow: 0 0 0 1px rgba(18, 19, 21, 0.7);
  color: var(--on-accent);
  font: var(--fw-strong) var(--fs-caption) / var(--lh-caption) var(--font-text);
  white-space: nowrap;
}`,
    `.n-pick-chip .n-icon {
  width: 14px;
  height: 14px;
}`,
    `.n-pick-chip-meta {
  overflow: hidden;
  font-weight: var(--fw-regular);
  text-overflow: ellipsis;
}`,
    `.n-pick-chip[data-side='below'] {
  top: calc(100% + 6px);
  bottom: auto;
}`,
    `.n-pick-hint {
  position: fixed;
  top: var(--space-4);
  left: 50%;
  z-index: var(--z-page-controls);
  display: inline-flex;
  align-items: center;
  gap: var(--space-3);
  height: 44px;
  padding: 0 var(--space-2) 0 var(--space-4);
  border-radius: var(--radius-pill);
  background: var(--ink);
  box-shadow: var(--shadow-3);
  color: var(--on-ink);
  font: var(--fs-body) / var(--lh-body) var(--font-text);
  transform: translateX(-50%);
  animation: n-rise var(--dur-slow) var(--ease-out);
}`,
    `.n-pick-hint > .n-icon {
  color: var(--accent);
}`,
    `.n-pick-hint .n-kbd {
  border-color: rgba(255, 255, 255, 0.35);
  background: transparent;
  color: var(--on-ink);
}`,
    `.n-pick-hint .n-btn {
  height: var(--control-sm);
  border-color: transparent;
  border-radius: var(--radius-pill);
  background: rgba(255, 255, 255, 0.1);
  color: var(--on-ink);
}`,
    `.n-pick-hint .n-btn:hover,
.n-pick-hint .n-btn.is-hover {
  background: rgba(255, 255, 255, 0.18);
}`,
    `@media (forced-colors: active) {
  .n-pick-outline,
  .n-pick-outline[data-state='chosen'] {
    forced-color-adjust: none;
    background: transparent;
    box-shadow: none;
    outline: 3px solid Highlight;
  }

  .n-pick-chip {
    forced-color-adjust: none;
    background: Highlight;
    color: HighlightText;
  }

  .n-pick-hint,
  .n-preview,
  .n-kit {
    border: 1px solid CanvasText;
  }
}`,
  ];

  /** Page-only layout: inline SVG icons, the toast in the corner, the picker's focus target. */
  const LOCAL = `
svg.n-icon {
  background: none;
  -webkit-mask: none;
  mask: none;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.75;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.n-toast.n-toast-page {
  position: fixed;
  right: var(--space-6);
  bottom: var(--space-6);
  z-index: var(--z-page-controls);
  display: grid;
  grid-template-columns: 20px minmax(0, 1fr) auto;
  align-items: start;
  gap: var(--space-3);
  width: 360px;
  max-width: calc(100vw - 48px);
  padding: var(--space-3) var(--space-2) var(--space-3) var(--space-4);
  font: var(--fs-body) / var(--lh-body) var(--font-text);
  text-align: left;
  transition:
    opacity var(--dur-fast) var(--ease-in),
    transform var(--dur-fast) var(--ease-in);
}
.n-toast-page[data-leaving] {
  opacity: 0;
  transform: translateY(8px);
}
.n-toast-lines {
  display: grid;
  justify-items: start;
  gap: var(--space-1);
  min-width: 0;
  overflow-wrap: anywhere;
}
.n-toast-page .n-btn-link {
  padding: 0;
}
.n-toast-page .n-progress-indeterminate {
  width: 100%;
  height: 4px;
  margin-top: 8px;
  border-radius: var(--radius-pill);
  background: rgba(255, 255, 255, 0.2);
  overflow: hidden;
}
.n-toast-page :focus-visible,
.n-pick-hint :focus-visible {
  outline-color: var(--accent);
}
.n-pick-hint {
  max-width: calc(100vw - 16px);
  white-space: nowrap;
}
.n-pick-hint-text {
  white-space: nowrap;
}
.n-pick-hint .n-keys {
  /* --muted is tuned for --bg; on --ink it needs a lighter grey (about 9:1 light, 8:1 dark). */
  color: color-mix(in srgb, var(--on-ink) 78%, var(--ink));
  white-space: nowrap;
}
.n-pick-hint .n-btn-primary {
  background: var(--accent);
  color: var(--on-accent);
}
.n-pick-hint .n-btn-primary:hover {
  background: var(--accent-hover);
}
@media (max-width: 760px) {
  .n-pick-hint .n-keys {
    display: none;
  }
}
@media (forced-colors: active) {
  .n-pick-hint .n-keys {
    color: CanvasText;
  }
}
.n-pick-app {
  position: fixed;
  top: 0;
  left: 0;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  outline: none;
}
@media (forced-colors: active) {
  svg.n-icon {
    stroke: CanvasText;
  }
}
`;

  /**
   * Icon shapes: [tag, attributes] per child of each icons/<name>.svg (24 x 24 grid).
   * @type {Record<string, [string, Record<string, string>][]>}
   */
  const ICONS = {
    check: [
      [
        'path',
        {
          d: 'M5 12.5l4.5 4.5L19 7.5'
        }
      ]
    ],
    close: [
      [
        'path',
        {
          d: 'M6.5 6.5l11 11M17.5 6.5l-11 11'
        }
      ]
    ],
    error: [
      [
        'circle',
        {
          cx: '12',
          cy: '12',
          r: '8.75'
        }
      ],
      [
        'path',
        {
          d: 'M12 7.5v5.25'
        }
      ],
      [
        'circle',
        {
          cx: '12',
          cy: '16.1',
          r: '1.1',
          fill: 'currentColor',
          stroke: 'none'
        }
      ]
    ],
    warning: [
      [
        'path',
        {
          d: 'M10.3 4.6a2 2 0 0 1 3.4 0l7.05 12.4a2 2 0 0 1-1.7 3H4.95a2 2 0 0 1-1.7-3Z'
        }
      ],
      [
        'path',
        {
          d: 'M12 9.5v4'
        }
      ],
      [
        'circle',
        {
          cx: '12',
          cy: '16.6',
          r: '1.1',
          fill: 'currentColor',
          stroke: 'none'
        }
      ]
    ],
    table: [
      [
        'rect',
        {
          x: '3.5',
          y: '4.5',
          width: '17',
          height: '15',
          rx: '2.5'
        }
      ],
      [
        'path',
        {
          d: 'M3.5 9.5h17M3.5 14.5h17M9.5 9.5v10'
        }
      ]
    ],
    list: [
      [
        'path',
        {
          d: 'M9.5 6.5H20M9.5 12H20M9.5 17.5H20'
        }
      ],
      [
        'circle',
        {
          cx: '5',
          cy: '6.5',
          r: '1.1',
          fill: 'currentColor',
          stroke: 'none'
        }
      ],
      [
        'circle',
        {
          cx: '5',
          cy: '12',
          r: '1.1',
          fill: 'currentColor',
          stroke: 'none'
        }
      ],
      [
        'circle',
        {
          cx: '5',
          cy: '17.5',
          r: '1.1',
          fill: 'currentColor',
          stroke: 'none'
        }
      ]
    ],
    page: [
      [
        'path',
        {
          d: 'M13.5 3.5H7A2.5 2.5 0 0 0 4.5 6v12A2.5 2.5 0 0 0 7 20.5h10a2.5 2.5 0 0 0 2.5-2.5V9.5Z'
        }
      ],
      [
        'path',
        {
          d: 'M13.5 3.5V7A2.5 2.5 0 0 0 16 9.5h3.5M8.5 13h7M8.5 16.5H13'
        }
      ]
    ],
    code: [
      [
        'path',
        {
          d: 'M8 7.5L3.5 12 8 16.5M16 7.5l4.5 4.5-4.5 4.5M13.5 5l-3 14'
        }
      ]
    ],
    image: [
      [
        'rect',
        {
          x: '3.5',
          y: '4.5',
          width: '17',
          height: '15',
          rx: '2.5'
        }
      ],
      [
        'circle',
        {
          cx: '9',
          cy: '9.5',
          r: '1.75'
        }
      ],
      [
        'path',
        {
          d: 'M4 17.5l4.5-4.5 3.5 3.5 3-3 5 5'
        }
      ]
    ],
    external: [
      [
        'path',
        {
          d: 'M10.5 4.5H7A2.5 2.5 0 0 0 4.5 7v10A2.5 2.5 0 0 0 7 19.5h10a2.5 2.5 0 0 0 2.5-2.5v-3.5M14 4.5h5.5V10M19.5 4.5l-8 8'
        }
      ]
    ],
    'pointer-pick': [
      [
        'path',
        {
          d: 'M4 8.5V6a2 2 0 0 1 2-2h2.5M15.5 4H18a2 2 0 0 1 2 2v2.5M4 15.5V18a2 2 0 0 0 2 2h2.5'
        }
      ],
      [
        'path',
        {
          d: 'M11.5 11.5L14.77 20 16.26 16.26 20 14.77Z'
        }
      ]
    ]
  };

  /** The host element takes nothing from the page's styles (custom properties excepted). */
  const HOST_RESET = ':host { all: initial; }';

  const CSS_TEXT = [HOST_RESET, TOKENS, ...BASE, ...PICK, LOCAL].join('\n');

  /** @type {CSSStyleSheet | null} */
  let sheet = null;

  T.styles = Object.freeze({
    CSS_TEXT,
    TOKENS,
    BASE,
    PICK,
    ICONS,
    /** @returns {CSSStyleSheet} One sheet per page, shared by every Thimble shadow root. */
    sheet() {
      if (!sheet) {
        sheet = new CSSStyleSheet();
        sheet.replaceSync(CSS_TEXT);
      }
      return sheet;
    },
  });
})();
