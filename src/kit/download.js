// @ts-check
// Saves the kit zip to Downloads/thimble through a blob URL and reports its absolute path
// (contracts 7.4, threat model TH13).

import { DOWNLOAD_FOLDER } from '../shared/constants.js';
import { ERR, ThimbleError } from '../shared/errors.js';

/**
 * Waits for one download to finish.
 * @param {number} id
 * @returns {Promise<void>} rejects with E_DOWNLOAD_FAILED when it is interrupted
 */
function whenComplete(id) {
  return new Promise((resolve, reject) => {
    /** @param {chrome.downloads.DownloadDelta} delta */
    const onChanged = (delta) => {
      if (delta.id !== id || !delta.state) return;
      if (delta.state.current === 'complete') finish(null);
      else if (delta.state.current === 'interrupted') finish(new ThimbleError(ERR.DOWNLOAD_FAILED));
    };
    /** @param {ThimbleError|null} err */
    const finish = (err) => {
      chrome.downloads.onChanged.removeListener(onChanged);
      if (err) reject(err);
      else resolve();
    };
    chrome.downloads.onChanged.addListener(onChanged);
    // It may already be done.
    chrome.downloads.search({ id }).then(([item]) => {
      if (item?.state === 'complete') finish(null);
      else if (item?.state === 'interrupted') finish(new ThimbleError(ERR.DOWNLOAD_FAILED));
    }, () => undefined);
  });
}

/**
 * @param {Blob} blob
 * @param {string} zipName  from kitZipName (no page data beyond the cleaned host)
 * @returns {Promise<{ id: number, path: string, bytes: number }>}
 */
export async function saveZip(blob, zipName) {
  const blobUrl = URL.createObjectURL(blob);
  if (!blobUrl.startsWith('blob:')) {
    URL.revokeObjectURL(blobUrl);
    throw new ThimbleError(ERR.INTERNAL);
  }
  try {
    const id = await chrome.downloads.download({
      url: blobUrl,
      filename: `${DOWNLOAD_FOLDER}/${zipName}`,
      saveAs: false,
      conflictAction: 'uniquify',
    });
    if (typeof id !== 'number') throw new ThimbleError(ERR.DOWNLOAD_FAILED);
    await whenComplete(id);
    const [item] = await chrome.downloads.search({ id });
    return { id, path: item?.filename ?? '', bytes: item?.fileSize ?? blob.size };
  } catch (e) {
    throw e instanceof ThimbleError ? e : new ThimbleError(ERR.DOWNLOAD_FAILED);
  } finally {
    URL.revokeObjectURL(blobUrl);
  }
}

/** @param {number} id Opens the folder with the file selected. */
export function showInFolder(id) {
  try {
    chrome.downloads.show(id);
  } catch {
    // the file was moved or removed
  }
}
