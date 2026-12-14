// @ts-check
// Clipboard write from the service worker (contracts section 2.8). Write only: Thimble never reads.

/**
 * Writes text with the worker's navigator.clipboard (an extension service worker with
 * clipboardWrite needs no focus and no gesture). Feature-detected; never throws.
 * @param {string} text
 * @param {{ navigator?: { clipboard?: { writeText?: (text: string) => Promise<void> } } }} [env]
 *   Default: the worker global scope.
 * @returns {Promise<boolean>} true when written
 */
export async function writeText(text, env = /** @type {any} */ (globalThis)) {
  const clipboard = env.navigator?.clipboard;
  if (typeof clipboard?.writeText !== 'function') return false;
  try {
    await clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
