// @ts-check
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { COMMANDS, DEFAULT_KEYS } from '../../../src/shared/constants.js';
import { createOnCommand } from '../../../src/sw/commands.js';

/** @param {{ failWith?: unknown }} [o] */
function setup(o = {}) {
  /** @type {any[]} */
  const calls = [];
  const on = createOnCommand({
    copyPage: async (id) => { calls.push(['copyPage', id]); if (o.failWith) throw o.failWith; },
    startPicker: async (id) => { calls.push(['startPicker', id]); if (o.failWith) throw o.failWith; },
    reportError: async (id, e) => { calls.push(['reportError', id, e]); },
  });
  return { on, calls };
}

test('copy-page runs copyPage for the tab of the command', async () => {
  const { on, calls } = setup();
  await on(COMMANDS.copyPage, /** @type {any} */ ({ id: 5 }));
  assert.deepEqual(calls, [['copyPage', 5]]);
});

test('copy-part starts the picker for the tab of the command', async () => {
  const { on, calls } = setup();
  await on(COMMANDS.copyPart, /** @type {any} */ ({ id: 6 }));
  assert.deepEqual(calls, [['startPicker', 6]]);
});

test('an error is reported for that tab, never thrown', async () => {
  const boom = new Error('x');
  const { on, calls } = setup({ failWith: boom });
  await on('copy-page', /** @type {any} */ ({ id: 5 }));
  assert.deepEqual(calls[1], ['reportError', 5, boom]);
});

test('other commands, and a command without a tab, do nothing', async () => {
  const { on, calls } = setup();
  await on('_execute_action', /** @type {any} */ ({ id: 5 }));
  await on('copy-page', undefined);
  await on('copy-page', /** @type {any} */ ({}));
  assert.deepEqual(calls, []);
});

test('the default keys are the ones of the contract', () => {
  assert.deepEqual({ ...DEFAULT_KEYS }, { 'copy-page': 'Alt+Shift+C', 'copy-part': 'Alt+Shift+X' });
});
