// @ts-check
/**
 * Service worker entry. Chrome stops it at any time, so it holds no state in memory: anything
 * that must survive goes through chrome.storage. Every listener is registered here, at the top
 * level, in the first turn of the script, so Chrome can wake the worker for its event.
 */

import { createApp } from './app.js';

const app = createApp();

chrome.runtime.onMessage.addListener(app.onMessage);
chrome.runtime.onConnect.addListener(app.onConnect);
// The listener returns the promise so that a test can wait for the command to finish; Chrome ignores it.
chrome.commands.onCommand.addListener((command, tab) => app.onCommand(command, tab));
// The welcome page opens on install only, never on an update.
chrome.runtime.onInstalled.addListener((details) => {
  void app.onInstalled(details);
});
// A debugger a closed kit window left attached is detached when the worker starts.
void app.onStart();
