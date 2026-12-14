// @ts-check
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { PATHS } from '../../src/shared/constants.js';

const ROOT = resolve(import.meta.dirname, '..', '..');

test('every path in PATHS exists', () => {
  for (const path of Object.values(PATHS).flat()) {
    assert.ok(existsSync(join(ROOT, path)), `${path} is missing`);
  }
});

test('the manifest and package.json have the same version', async () => {
  const { default: manifest } = await import('../../manifest.json', { with: { type: 'json' } });
  const { default: pkg } = await import('../../package.json', { with: { type: 'json' } });
  assert.equal(manifest.version, pkg.version);
});
