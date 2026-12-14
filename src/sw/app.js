// @ts-check
// Wires the pieces together. The only place that knows about every module of the worker.

import { convertPage } from '../lib/convert.js';
import { writeText } from './clipboard.js';
import { createOnCommand } from './commands.js';
import { createCopy } from './copy.js';
import { detachLeftovers, onKitConnect } from './kit-guard.js';
import { onInstalled, openKit, openResult } from './pages.js';
import { createHandlers, createRouter } from './router.js';

/** @returns {{ onMessage: ReturnType<typeof createRouter>, onCommand: ReturnType<typeof createOnCommand>, onConnect: typeof onKitConnect, onInstalled: typeof onInstalled, onStart: typeof detachLeftovers }} */
export function createApp() {
  const copy = createCopy({ convertPage });
  const handlers = createHandlers({
    copyPage: copy.copyPage,
    startPicker: copy.startPicker,
    startGather: copy.startGather,
    onPicked: copy.onPicked,
    onGatherStart: copy.onGatherStart,
    onGathered: copy.onGathered,
    getLastText: copy.getLastText,
    openKit: (tabId) => openKit(tabId),
    openResult,
    writeText: (text) => writeText(text),
  });
  const env = {
    extensionId: chrome.runtime.id,
    extensionOrigin: chrome.runtime.getURL('').replace(/\/$/, ''),
  };
  return {
    onMessage: createRouter(handlers, env),
    onCommand: createOnCommand({
      copyPage: copy.copyPage,
      startPicker: copy.startPicker,
      reportError: copy.reportCommandError,
    }),
    onConnect: onKitConnect,
    onInstalled,
    onStart: detachLeftovers,
  };
}
