// @ts-check
// YAML double-quoted scalars and the front matter block (output-format.md §2).

import { cutChars, stripInvisible } from './text.js';

/** Longest value in the front matter. */
export const YAML_MAX_CHARS = 300;

/**
 * A YAML double-quoted scalar that no page text can break out of: invisible characters removed,
 * line breaks, tabs and controls become one space, `\` and `"` escaped, ≤ 300 chars.
 * @param {unknown} s
 * @returns {string}
 */
export function yamlString(s) {
  let v = stripInvisible(String(s ?? ''));
  v = v.replace(/[\r\n\t\u2028\u2029\u0085]+/g, ' ').trim();
  v = cutChars(v, YAML_MAX_CHARS);
  v = v.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  return `"${v}"`;
}

/** Keys allowed in the front matter, in output order. Nothing else is ever written. */
const KEY = /^[a-z][a-z_]*$/;

/**
 * The front matter block, `---` lines included, ending with a line feed.
 * @param {import('../shared/types.js').FrontMatter} fm
 * @returns {string}
 */
export function frontMatterBlock(fm) {
  const lines = ['---'];
  for (const [key, value] of Object.entries(fm)) {
    if (!KEY.test(key)) continue;
    if (typeof value === 'string') {
      lines.push(`${key}: ${yamlString(value)}`);
    } else if (value && typeof value === 'object') {
      const entries = Object.entries(value).filter(([k, v]) => KEY.test(k) && typeof v === 'string');
      if (entries.length === 0) continue;
      lines.push(`${key}:`);
      for (const [k, v] of entries) lines.push(`  ${k}: ${yamlString(v)}`);
    }
  }
  lines.push('---');
  return lines.join('\n') + '\n';
}
