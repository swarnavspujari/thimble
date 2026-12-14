// @ts-check
// Page access for the kit page: asking for it, and moving the kit page from its small window into
// a normal tab when the browser cannot show the question there (contracts 7.1, screens.md S5 B2).
// No DOM here, so the routing can be unit tested.

/** Longest browser message kept for the small caption. */
const MESSAGE_MAX = 200;

/** @param {unknown} e @returns {string} */
function messageOf(e) {
  const text = (e instanceof Error ? e.message : String(e ?? '')).replace(/\s+/g, ' ').trim();
  return text.length > MESSAGE_MAX ? `${text.slice(0, MESSAGE_MAX - 1)}…` : text;
}

/**
 * Asks for page access. Call it straight from the click handler (policy rule 5, T-08.2).
 * `false` means the person said no. A rejection means the browser could not ask at all (Brave does
 * this from a small window): that goes to `onUnavailable` with the browser's own message.
 * @param {{ onGranted: () => void, onDeclined: () => void, onUnavailable: (message: string) => void }} handlers
 * @returns {Promise<void>}
 */
export function askForAccess(handlers) {
  /** @type {Promise<boolean>} */
  let pending;
  try {
    pending = chrome.permissions.request({ permissions: ['debugger'] });
  } catch (e) {
    pending = Promise.reject(e);
  }
  return pending.then(
    (granted) => (granted ? handlers.onGranted() : handlers.onDeclined()),
    (e) => handlers.onUnavailable(messageOf(e)),
  );
}

/**
 * True when this page sits in a small popup window, where Brave cannot anchor the permission
 * prompt. Unknown counts as "not a popup", so the button that would open a tab never loops.
 * @returns {Promise<boolean>}
 */
export async function hostedInPopup() {
  try {
    return (await chrome.windows.getCurrent()).type === 'popup';
  } catch {
    return false;
  }
}

/**
 * Opens this same kit page (same address, same `#nonce`) as a normal tab next to the tab being
 * copied, makes it active, then closes the popup window it came from. The kit session is keyed by
 * the nonce only, so nothing else moves. The target tab stays `session.tabId`: the new tab is never
 * the capture target. Rejects when the tab could not be created (the popup is then left open).
 * @param {string} kitUrl  location.href of the kit page
 * @param {number} targetTabId  the tab the kit is for
 * @returns {Promise<void>}
 */
export async function openKitInTab(kitUrl, targetTabId) {
  /** @type {chrome.tabs.CreateProperties} */
  const props = { url: kitUrl, active: true };
  /** @type {number|undefined} */
  let targetWindowId;
  try {
    const target = await chrome.tabs.get(targetTabId);
    targetWindowId = target.windowId;
    props.windowId = target.windowId;
    props.index = target.index + 1;
    props.openerTabId = target.id;
  } catch {
    // The tab is gone: the new kit tab shows that itself.
  }
  const popup = await hostedInPopup() ? await chrome.windows.getCurrent().catch(() => undefined) : undefined;
  await chrome.tabs.create(props);
  if (targetWindowId !== undefined) {
    await chrome.windows.update(targetWindowId, { focused: true }).catch(() => undefined);
  }
  if (typeof popup?.id === 'number') await chrome.windows.remove(popup.id).catch(() => undefined);
}

/**
 * Closes the kit page: its window when it is the small popup, its tab otherwise.
 * @returns {Promise<void>}
 */
export async function closeKitPage() {
  if (!(await hostedInPopup())) {
    try {
      const tab = await chrome.tabs.getCurrent();
      if (typeof tab?.id === 'number') {
        await chrome.tabs.remove(tab.id);
        return;
      }
    } catch {
      // fall through
    }
  }
  window.close();
}
