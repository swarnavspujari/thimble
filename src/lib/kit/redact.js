// @ts-check
// Kit redaction (output-format.md §7.9), built on src/shared/secrets.js. One redactor per kit; it
// counts what it hid for INDEX.md "Hidden for safety".

import {
  HIDDEN, hideQueryPairs, hideSecretsInText, hideUrlKeys, isSensitiveName, isSensitiveParam,
} from '../../shared/secrets.js';

/** Header names that are always hidden, besides SENSITIVE_NAME. */
const ALWAYS_HIDDEN_HEADERS = new Set(['authorization', 'proxy-authorization', 'cookie', 'set-cookie']);
/** Header values that are addresses: their query parameters are checked. */
const URL_HEADERS = new Set(['referer', 'location', 'content-location', 'origin']);
/** HTML attributes that hold one address (data-* attributes are checked when they look like one). */
const URL_ATTRS = new Set(['href', 'src', 'action', 'formaction', 'poster', 'data', 'cite', 'background', 'ping', 'xlink:href', 'manifest', 'longdesc', 'codebase', 'archive', 'usemap', 'icon', 'lowsrc', 'dynsrc', 'content']);
/** Attributes that are never secret values themselves, whatever they are called. */
const PLAIN_ATTRS = new Set(['name', 'id', 'class', 'type', 'for', 'role', 'autocomplete', 'placeholder', 'title', 'alt', 'lang', 'dir', 'style', 'rel', 'href', 'src']);
/** Mime types of request and response bodies kept as text. */
const TEXT_MIME = /^(text\/|application\/(?:[\w.+-]*\+)?(?:json|xml|javascript|ecmascript|x-www-form-urlencoded|graphql|x-ndjson)\b|multipart\/form-data|image\/svg\+xml)/i;
/** Anti-hijacking prefixes some servers put before JSON. */
const XSSI_PREFIX = /^\s*(?:\)\]\}'[^\n]*\n?|while\s*\(1\);|for\s*\(;;\);|&&&START&&&)/;
/** "a=1&b=2" (form fields as plain text). */
const PAIRS_BODY = /^[\w.\-[\]%]+=[^&\s]*(?:&[\w.\-[\]%]+=[^&\s]*)*$/;

/**
 * @typedef {Object} RedactCounts
 * @property {number} storage   cookie and storage values (never collected; counted per name)
 * @property {number} headers   request and response headers
 * @property {number} urls      keys in addresses (query parameters, fragments, user:pass@)
 * @property {number} responses tokens in bodies (JSON keys, form fields, secret patterns)
 * @property {number} forms     form fields in the page (hidden inputs, secret inputs, csrf meta)
 * @property {number} text      secret patterns in other text (page, errors, outline)
 */

/** @typedef {{ name: string, value: string }} Header */

/** @returns {RedactCounts} */
export function emptyCounts() {
  return { storage: 0, headers: 0, urls: 0, responses: 0, forms: 0, text: 0 };
}

/** @param {RedactCounts} c @returns {number} */
export function totalHidden(c) {
  return c.storage + c.headers + c.urls + c.responses + c.forms + c.text;
}

/** @param {string} v @returns {boolean} */
const isHiddenValue = (v) => v === '' || v.includes('[hidden');

/** "name": "value", name: 'value', name = `value` (JSON, scripts, attributes). */
const QUOTED_ASSIGN = /(?<![\w$])(["'`]?)([A-Za-z_$][\w$.-]{0,80})\1(\s*[:=]\s*)(["'`])((?:\\[\s\S]|(?!\4)[^\\\n]){1,4000})\4/g;
/** ('name', 'value'): FormData.append, headers.set, setRequestHeader. */
const QUOTED_ARGS = /(["'`])([A-Za-z_$][\w$. -]{0,80})\1(\s*,\s*)(["'`])((?:\\[\s\S]|(?!\4)[^\\\n]){1,4000})\4/g;
/** name=value without quotes (addresses, form bodies, logs). */
const BARE_PAIR = /(?<![\w$.%-])([A-Za-z_][\w.[\]-]{0,80})=(?![=>"'`])([^\s&#"'`<>;,)}\]]+)/g;
/** "Name: value" lines (headers in text bodies, config dumps). */
const HEADER_LINE = /^([ \t]*)([A-Za-z][\w-]{0,60})([ \t]*:[ \t]+)(\S[^\n]*)$/gm;

/**
 * Values of sensitive names written as text: assignments, call arguments, name=value pairs and
 * header lines. Used for every text of the kit besides the patterns.
 * @param {string} s
 * @returns {{ text: string, count: number }}
 */
export function hideKeyValues(s) {
  let count = 0;
  let out = s;
  if (!/[=:,]/.test(out)) return { text: out, count };
  out = out.replace(QUOTED_ASSIGN, (whole, q1, name, sep, q2, value) => {
    if (isHiddenValue(String(value)) || !isSensitiveName(String(name))) return whole;
    count++;
    return `${q1}${name}${q1}${sep}${q2}${HIDDEN}${q2}`;
  });
  out = out.replace(QUOTED_ARGS, (whole, q1, name, sep, q2, value) => {
    if (isHiddenValue(String(value)) || !isSensitiveName(String(name))) return whole;
    count++;
    return `${q1}${name}${q1}${sep}${q2}${HIDDEN}${q2}`;
  });
  out = out.replace(BARE_PAIR, (whole, name, value) => {
    if (isHiddenValue(String(value)) || !isSensitiveParam(String(name))) return whole;
    count++;
    return `${name}=${HIDDEN}`;
  });
  out = out.replace(HEADER_LINE, (whole, lead, name, sep, value) => {
    if (isHiddenValue(String(value)) || !isSensitiveName(String(name))) return whole;
    count++;
    return `${lead}${name}${sep}${HIDDEN}`;
  });
  return { text: out, count };
}

/**
 * @param {boolean} on "Hide passwords, keys and cookies"
 */
export function createRedactor(on) {
  const counts = emptyCounts();

  /**
   * Sensitive query and fragment parameters, and user:pass@, of one address.
   * @param {string} url
   * @returns {string}
   */
  function url(url) {
    if (!on || typeof url !== 'string' || url === '') return typeof url === 'string' ? url : '';
    let out = url;
    const userinfo = /^([a-z][a-z0-9+.-]*:\/\/)([^/?#@\s]*)@/i.exec(out);
    if (userinfo && userinfo[2] !== '' && userinfo[2] !== HIDDEN) {
      out = `${userinfo[1]}${HIDDEN}@${out.slice(userinfo[0].length)}`;
      counts.urls++;
    }
    const r = hideUrlKeys(out);
    counts.urls += r.count;
    return r.url;
  }

  /**
   * Secret patterns, addresses and name=value pairs in free text.
   * @param {string} s
   * @param {'text'|'responses'} [bucket]
   * @returns {string}
   */
  function text(s, bucket = 'text') {
    if (typeof s !== 'string') return '';
    if (!on || s === '') return s;
    const result = hideSecretsInText(s);
    const kv = hideKeyValues(result.text);
    counts[bucket] += result.count + kv.count;
    return kv.text;
  }

  /**
   * @param {Header[]} list
   * @returns {Header[]} a new list
   */
  function headers(list) {
    if (!Array.isArray(list)) return [];
    return list.map(({ name, value }) => {
      const lower = String(name).toLowerCase();
      const v = String(value ?? '');
      if (!on) return { name: String(name), value: v };
      if (ALWAYS_HIDDEN_HEADERS.has(lower) || isSensitiveName(lower)) {
        counts.headers++;
        return { name: String(name), value: HIDDEN };
      }
      const addressed = URL_HEADERS.has(lower) ? url(v) : v;
      return { name: String(name), value: text(addressed, 'responses') };
    });
  }

  /**
   * Hides the values of sensitive keys at any depth of a parsed JSON value, in place; strings
   * that hold JSON are parsed and checked too, other strings get the name=value rules (GraphQL
   * queries, form text). Iterative, so deep nesting cannot overflow the stack.
   * @param {unknown} root
   * @param {number} [depth] how many JSON-in-a-string levels deep this is
   * @returns {number} values hidden
   */
  function hideJsonKeys(root, depth = 0) {
    let count = 0;
    /** @type {unknown[]} */
    const stack = [root];
    while (stack.length > 0) {
      const value = stack.pop();
      if (value === null || typeof value !== 'object') continue;
      const holder = /** @type {Record<string, unknown>} */ (value);
      for (const key of Object.keys(holder)) {
        const item = holder[key];
        if (!Array.isArray(value) && isSensitiveName(key) && item !== null && item !== '' && item !== HIDDEN) {
          Object.defineProperty(holder, key, { value: HIDDEN, enumerable: true, writable: true, configurable: true });
          count++;
        } else if (typeof item === 'string') {
          const fixed = jsonString(item, depth);
          if (fixed.count > 0) {
            Object.defineProperty(holder, key, { value: fixed.text, enumerable: true, writable: true, configurable: true });
            count += fixed.count;
          }
        } else {
          stack.push(item);
        }
      }
    }
    return count;
  }

  /**
   * One string value inside JSON.
   * @param {string} s
   * @param {number} depth
   * @returns {{ text: string, count: number }}
   */
  function jsonString(s, depth) {
    const t = s.trimStart();
    if (depth < 3 && (t.startsWith('{') || t.startsWith('[')) && s.length < 5_000_000) {
      try {
        const inner = JSON.parse(s);
        const n = hideJsonKeys(inner, depth + 1);
        if (n > 0) return { text: JSON.stringify(inner), count: n };
        return { text: s, count: 0 };
      } catch {
        // not JSON: the rules below
      }
    }
    if (PAIRS_BODY.test(s)) {
      const r = hideQueryPairs(s);
      if (r.count > 0) return r;
    }
    return hideKeyValues(s);
  }

  /**
   * multipart/form-data: the value of a field with a sensitive name, and every file, is left out.
   * @param {string} body
   * @param {string} mime
   * @returns {string}
   */
  function multipart(body, mime) {
    const b = /boundary="?([^";]+)"?/i.exec(mime)?.[1] ?? /^--([^\r\n]+)/.exec(body)?.[1] ?? '';
    if (!b) return body;
    const sep = `--${b}`;
    return body.split(sep).map((part) => {
      const head = /^([\s\S]*?\r?\n\r?\n)([\s\S]*?)(\r?\n)?$/.exec(part);
      if (!head) return part;
      const headers = head[1] ?? '';
      const name = /\bname="([^"]*)"/i.exec(headers)?.[1] ?? '';
      const isFile = /\bfilename="/i.test(headers) || /content-type:\s*(?!text\/)/i.test(headers);
      const content = head[2] ?? '';
      if (content === '' || isHiddenValue(content)) return part;
      if (isFile) return `${headers}[file left out]${head[3] ?? ''}`;
      if (isSensitiveParam(name)) {
        counts.responses++;
        return `${headers}${HIDDEN}${head[3] ?? ''}`;
      }
      return part;
    }).join(sep);
  }

  /**
   * A request or response body: JSON keys (after an anti-hijacking prefix, and JSON inside
   * strings), form fields (url-encoded, multipart, plain text), then the text rules. A body that
   * is not text is left out.
   * @param {string} body
   * @param {string} mimeType
   * @returns {string}
   */
  function body(body, mimeType) {
    if (typeof body !== 'string') return '';
    if (!on || body === '') return body;
    const mime = String(mimeType ?? '').toLowerCase().trim();
    if (!TEXT_MIME.test(mime) && /[\x00-\x08\x0E-\x1A]/.test(body.slice(0, 4096))) return '[binary body left out]';
    let out = body;
    const prefix = XSSI_PREFIX.exec(body)?.[0] ?? '';
    const rest = body.slice(prefix.length);
    const trimmed = rest.trimStart();
    if (mime.includes('json') || trimmed.startsWith('{') || trimmed.startsWith('[')) {
      /** @type {unknown} */
      let parsed;
      let isJson = false;
      try {
        parsed = JSON.parse(rest);
        isJson = true;
      } catch {
        // not JSON after all: text rules only
      }
      const hidden = isJson ? hideJsonKeys(parsed) : 0;
      if (hidden > 0) {
        counts.responses += hidden;
        try {
          out = `${prefix}${JSON.stringify(parsed)}`;
        } catch {
          // Too deep to write back: keep nothing rather than the secret.
          return HIDDEN;
        }
      }
    } else if (mime.includes('multipart/form-data') || /^--[^\r\n]{6,}\r?\nContent-Disposition: form-data/i.test(body)) {
      out = multipart(body, String(mimeType ?? ''));
    } else if (mime.includes('x-www-form-urlencoded') || ((mime === '' || mime.startsWith('text/plain')) && PAIRS_BODY.test(body.trim()))) {
      const { text: pairs, count } = hideQueryPairs(body);
      counts.responses += count;
      out = pairs;
    } else if (mime.includes('html') || /^<(!doctype|html)/i.test(trimmed)) {
      out = htmlFields(body);
    }
    return text(out, 'responses');
  }

  /**
   * Page source as the server sent it: the values of hidden, password and secret-named inputs,
   * csrf/token meta tags and nonce attributes (the probe does the same for page.html).
   * @param {string} source
   * @returns {string}
   */
  function htmlFields(source) {
    return source.replace(/<(input|meta)\b([^>]*)>/gi, (tag, name, attrs) => {
      const a = String(attrs);
      /** @param {string} n */
      const attr = (n) => new RegExp(`\\s${n}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(a);
      /** @param {RegExpExecArray|null} m */
      const val = (m) => (m ? (m[2] ?? m[3] ?? m[4] ?? '') : '');
      let target = '';
      if (String(name).toLowerCase() === 'input') {
        const type = val(attr('type')).toLowerCase();
        const secret = type === 'hidden' || type === 'password' || isSensitiveName(val(attr('name')))
          || isSensitiveName(val(attr('id'))) || /cc-number|cc-csc|cc-exp|one-time-code|current-password|new-password/i.test(val(attr('autocomplete')));
        if (secret) target = 'value';
      } else if (/csrf|token/i.test(val(attr('name'))) || isSensitiveName(val(attr('name')))) {
        target = 'content';
      }
      return target ? replaceAttr(String(tag), target) : String(tag);
    }).replace(/<[a-zA-Z][^>]*\snonce\s*=[^>]*>/g, (tag) => replaceAttr(tag, 'nonce'))
      .replace(/(<textarea\b([^>]*)>)([\s\S]*?)(<\/textarea>)/gi, (whole, open, attrs, content, close) => {
        const a = String(attrs);
        const name = /\s(?:name|id)\s*=\s*["']?([^"'\s>]+)/gi;
        let secret = /autocomplete\s*=\s*["']?[^"'>]*(?:password|one-time-code)/i.test(a);
        for (const m of a.matchAll(name)) if (isSensitiveName(m[1] ?? '')) secret = true;
        if (!secret || String(content) === '' || isHiddenValue(String(content))) return whole;
        counts.forms++;
        return `${open}${HIDDEN}${close}`;
      });
  }

  /** @param {string} tag @param {string} attrName @returns {string} */
  function replaceAttr(tag, attrName) {
    return tag.replace(new RegExp(`(\\s${attrName}\\s*=\\s*)("[^"]*"|'[^']*'|[^\\s>]+)`, 'i'), (whole, pre, v) => {
      const inner = String(v).replace(/^["']|["']$/g, '');
      if (inner === HIDDEN || inner === '') return whole;
      counts.forms++;
      return `${pre}"${HIDDEN}"`;
    });
  }

  /** @param {string} value attribute value as written (entities kept) @returns {string} */
  function attrUrl(value) {
    const raw = value.replace(/&amp;/g, '&');
    const fixed = url(raw);
    return fixed === raw ? value : fixed.replace(/&/g, '&amp;');
  }

  /**
   * JSON inside <script type="application/json">, ld+json, importmap and __NEXT_DATA__ style
   * blocks: values of sensitive keys.
   * @param {string} html
   * @returns {string}
   */
  function scriptJson(html) {
    return html.replace(/(<script\b([^>]*)>)([\s\S]*?)(<\/script>)/gi, (whole, open, attrs, body, close) => {
      const a = String(attrs);
      if (!/type\s*=\s*["']?[^"'\s>]*json/i.test(a) && !/id\s*=\s*["']?__[A-Z_]+__/i.test(a)) return whole;
      try {
        const parsed = JSON.parse(String(body));
        const n = hideJsonKeys(parsed);
        if (n === 0) return whole;
        counts.forms += n;
        return `${open}${JSON.stringify(parsed).replace(/<\//g, '<\\/')}${close}`;
      } catch {
        return whole;
      }
    });
  }

  /**
   * page.html: addresses in URL attributes (and data-* attributes that hold one), values of
   * attributes with a sensitive name (data-api-token), JSON blocks in scripts, then the text
   * rules over everything (state objects and key/value pairs in inline scripts). The probe already
   * replaced hidden inputs, secret inputs, csrf meta and nonces (and counted them).
   * @param {string} html
   * @returns {string}
   */
  function html(html) {
    if (typeof html !== 'string') return '';
    if (!on) return html;
    const withAttrs = html.replace(
      /(\s)([a-zA-Z_:][-a-zA-Z0-9_:.]*)="([^"]*)"/g,
      (whole, space, name, value) => {
        const lower = String(name).toLowerCase();
        const v = String(value);
        if (!PLAIN_ATTRS.has(lower) && !URL_ATTRS.has(lower) && v !== '' && !isHiddenValue(v)
          && isSensitiveName(lower.replace(/^(data|aria)-/, ''))) {
          counts.forms++;
          return `${space}${name}="${HIDDEN}"`;
        }
        if (lower.endsWith('srcset')) {
          const fixed = v.split(',').map((part) => {
            const bits = part.trim().split(/\s+/);
            bits[0] = attrUrl(bits[0] ?? '');
            return bits.join(' ');
          }).join(', ');
          return `${space}${name}="${fixed}"`;
        }
        const looksLikeUrl = /^[^\s]*[?#][^\s]*=/.test(v);
        if (!URL_ATTRS.has(lower) && !(lower.startsWith('data-') && looksLikeUrl)) return whole;
        const fixed = attrUrl(v);
        return fixed === v ? whole : `${space}${name}="${fixed}"`;
      },
    );
    return text(scriptJson(htmlFields(withAttrs)));
  }

  /** @param {number} n values the page probe hid in form fields */
  function addForms(n) {
    if (on && Number.isFinite(n) && n > 0) counts.forms += n;
  }

  /** @param {number} n cookie and storage values that were never collected */
  function addStorage(n) {
    if (on && Number.isFinite(n) && n > 0) counts.storage += n;
  }

  return { on, counts, url, text, headers, body, html, addForms, addStorage };
}

/** @typedef {ReturnType<typeof createRedactor>} Redactor */
