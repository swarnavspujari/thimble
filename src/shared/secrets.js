// @ts-check
// Secret detection shared by the text engine (hideSecrets) and the kit (redact).

/**
 * Names (headers, query parameters, cookies, storage keys, JSON keys, form fields, attributes)
 * whose values are always hidden. It runs on a NORMALIZED name (see normalizeName): lower case,
 * camelCase split, separators turned into single spaces. So `accessToken`, `X-CSRFToken`,
 * `client_secret`, `PHPSESSID` and `api-key` all match. Copied into src/page/core.js and
 * src/page/kit-probe.js (test/unit/page-constants.test.js keeps the copies equal).
 * Not hidden on purpose: `author…` (but `authority` and `authorization` are), `tokens` and
 * `token count/limit/usage/type` (model token counts), `tokenize`, `assessment`, `possession`.
 */
export const SENSITIVE_NAME =
  /token(?!s\b|i[sz]e| (?:count|limit|usage|type)s?\b)|secret|passw|passcode|passphrase|pwd|csrf|xsrf|api ?key|private ?key|credential|signature|bearer|cookie|jwt|verifier|(?<!pos|ob)sess(?:ion|id)|\bsess\b|auth(?!or(?!i))|\b(?:sid|sig|key|t?otp|pin|mfa)\b/;

/** Extra names hidden in addresses and form bodies only (OAuth codes, SSO tickets). Normalized. */
export const SENSITIVE_PARAM = /^(?:code|auth code|ticket|assertion|client assertion|saml (?:response|request)|state token)$/;

/**
 * Lower case, camelCase split into words, every run of other characters one space.
 * Copied into src/page/core.js and src/page/kit-probe.js.
 * @param {string} name
 * @returns {string}
 */
export function normalizeName(name) {
  return String(name ?? '')
    .slice(0, 200)
    .replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .toLowerCase()
    .replace(/[^a-z\d]+/g, ' ')
    .trim();
}

/** Zero-width characters a page can put inside a token to dodge the patterns. */
const ZW = '[\\u200B-\\u200D\\u2060\\uFEFF]*';

/** Text patterns hidden anywhere (clean text, bodies, console text, HTML attributes). Each has the g flag. */
export const SECRET_PATTERNS = Object.freeze([
  // No left boundary: a JWT inside "id_token%3DeyJ…" still starts at eyJ.
  { kind: 'jwt', re: new RegExp(`eyJ[A-Za-z0-9_-]{8,}${ZW}\\.${ZW}[A-Za-z0-9_-]{8,}${ZW}\\.${ZW}[A-Za-z0-9_-]{8,}`, 'g') },
  { kind: 'bearer', re: /\bbearer\s+[A-Za-z0-9._~+/-]{16,}=*/gi },
  { kind: 'basic-auth', re: /\b(?:proxy-)?authorization\s*[:=]\s*["']?\s*basic\s+[A-Za-z0-9+/]{6,}={0,2}/gi },
  { kind: 'basic-auth', re: /\bBasic\s+(?=[A-Za-z0-9+/]{0,200}[0-9+/=])[A-Za-z0-9+/]{12,}={0,2}(?![A-Za-z0-9+/=])/g },
  { kind: 'private-key', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g },
  { kind: 'aws-key', re: /\b(AKIA|ASIA)[0-9A-Z]{16}\b/g },
  { kind: 'aws-key', re: /\baws_secret_access_key\s*["']?\s*[=:]\s*["']?[A-Za-z0-9/+=]{30,}/gi },
  { kind: 'github-token', re: /\bgh[pousr]_[A-Za-z0-9]{36,}\b/g },
  { kind: 'github-pat', re: /\bgithub_pat_[A-Za-z0-9_]{60,}\b/g },
  { kind: 'gitlab-token', re: /\bglpat-[A-Za-z0-9_-]{20,}/g },
  { kind: 'npm-token', re: /\bnpm_[A-Za-z0-9]{36,}\b/g },
  { kind: 'slack-token', re: /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/g },
  { kind: 'slack-webhook', re: /hooks\.slack\.com\/services\/[A-Za-z0-9_/-]{20,}/g },
  { kind: 'stripe-key', re: /\b(sk|rk)_(live|test)_[A-Za-z0-9]{16,}\b/g },
  { kind: 'stripe-key', re: /\bwhsec_[A-Za-z0-9]{24,}\b/g },
  { kind: 'twilio-key', re: /\bSK[0-9a-f]{32}\b/g },
  { kind: 'sendgrid-key', re: /\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}/g },
  { kind: 'google-key', re: /\bAIza[0-9A-Za-z_-]{35}\b/g },
  { kind: 'ai-key', re: /\bsk-(ant-|proj-)?[A-Za-z0-9_-]{20,}\b/g },
  { kind: 'ai-key', re: /\bhf_[A-Za-z0-9]{30,}\b/g },
  { kind: 'url-credentials', re: /(?<=[a-z][a-z0-9+.-]*:\/\/)[^\s/:@]+:[^\s/@]+(?=@)/gi },
]);

/** Cheap test before running every pattern: each SECRET_PATTERNS match and each address needs one of these. */
export const SECRET_HINT = /eyJ|bearer|basic|PRIVATE KEY|AKIA|ASIA|aws_secret|SK[0-9a-f]{32}|gh[pousr]_|github_pat_|glpat-|npm_|xox[abprs]-|hooks\.slack|_live_|_test_|whsec_|SG\.|AIza|sk-|hf_|:\/\//i;

export const HIDDEN = '[hidden]';

/** @param {string} value @returns {boolean} already hidden by an earlier pass */
const alreadyHidden = (value) => /^(?:\[hidden[^\]]*\]|%5Bhidden(?:%20|\+)?[^%]*%5D)$/i.test(value);

/**
 * "a=1&b=2" pairs: hides the values of sensitive names. A value that is itself an encoded address
 * ("next=%2Fcb%3Fid_token%3D…") is checked the same way, one level down.
 * @param {string} query without the leading "?"
 * @param {number} [depth]
 * @returns {{ text: string, count: number }}
 */
export function hideQueryPairs(query, depth = 0) {
  let count = 0;
  const text = String(query ?? '')
    .split('&')
    .map((pair) => {
      const eq = pair.indexOf('=');
      if (eq <= 0) return pair;
      let name = pair.slice(0, eq);
      const value = pair.slice(eq + 1);
      try {
        name = decodeURIComponent(name.replace(/\+/g, ' '));
      } catch {
        // keep the raw name
      }
      if (value === '' || alreadyHidden(value)) return pair;
      if (isSensitiveParam(name)) {
        count++;
        return `${pair.slice(0, eq)}=${HIDDEN}`;
      }
      if (depth < 2 && /%3D|=/i.test(value)) {
        let decoded = value;
        try {
          decoded = decodeURIComponent(value.replace(/\+/g, ' '));
        } catch {
          return pair;
        }
        const inner = hideUrlKeys(decoded, depth + 1);
        if (inner.count > 0) {
          count += inner.count;
          return `${pair.slice(0, eq)}=${encodeURIComponent(inner.url).replace(/%5Bhidden%5D/gi, HIDDEN)}`;
        }
      }
      return pair;
    })
    .join('&');
  return { text, count };
}

/**
 * Hides the values of sensitive query and fragment parameters of one address
 * ("?token=…", "#access_token=…", "#/route?code=…"). user:pass@ is left to the patterns.
 * @param {string} url
 * @param {number} [depth]
 * @returns {{ url: string, count: number }}
 */
export function hideUrlKeys(url, depth = 0) {
  const s = typeof url === 'string' ? url : '';
  if (!s.includes('=')) return { url: s, count: 0 };
  const hash = s.indexOf('#');
  let main = hash === -1 ? s : s.slice(0, hash);
  let frag = hash === -1 ? '' : s.slice(hash + 1);
  let count = 0;
  const q = main.indexOf('?');
  if (q !== -1) {
    const r = hideQueryPairs(main.slice(q + 1), depth);
    main = `${main.slice(0, q + 1)}${r.text}`;
    count += r.count;
  } else if (depth > 0 && main.includes('=')) {
    // A decoded parameter value with no "?": "a=1&token=2".
    const r = hideQueryPairs(main, depth);
    main = r.text;
    count += r.count;
  }
  if (frag.includes('=')) {
    const fq = frag.indexOf('?');
    const r = hideQueryPairs(fq === -1 ? frag : frag.slice(fq + 1), depth);
    frag = fq === -1 ? r.text : `${frag.slice(0, fq + 1)}${r.text}`;
    count += r.count;
  }
  return { url: hash === -1 ? main : `${main}#${frag}`, count };
}

/** Absolute addresses in free text. */
const URL_IN_TEXT = /\b[a-z][a-z0-9+.-]{1,20}:\/\/[^\s"'<>`\\]+/gi;
/** Trailing parts that are not the address: ":12:5)" of a stack frame, closing punctuation. */
const URL_TAIL = /(?:(?::\d+){1,2})?[).,;!?\]]*$/;

/**
 * Hides sensitive query and fragment parameters of every address in the text (kind `url-key`),
 * then replaces every SECRET_PATTERNS match with `[hidden <kind>]`.
 * @param {string} text
 * @returns {{ text: string, count: number, kinds: Record<string, number> }}
 */
export function hideSecretsInText(text) {
  let out = typeof text === 'string' ? text : '';
  let count = 0;
  /** @type {Record<string, number>} */
  const kinds = {};
  if (out === '' || !SECRET_HINT.test(out)) return { text: out, count, kinds };
  // Addresses first: "?api_key=AKIA…" becomes "?api_key=[hidden]", not "[hidden aws-key]", whose
  // space would end the address for the address pass and leave a broken link.
  if (out.includes('://') && out.includes('=')) {
    out = out.replace(URL_IN_TEXT, (whole) => {
      const tail = URL_TAIL.exec(whole)?.[0] ?? '';
      const core = tail ? whole.slice(0, whole.length - tail.length) : whole;
      const r = hideUrlKeys(core);
      if (r.count === 0) return whole;
      count += r.count;
      kinds['url-key'] = (kinds['url-key'] ?? 0) + r.count;
      return `${r.url}${tail}`;
    });
  }
  for (const { kind, re } of SECRET_PATTERNS) {
    re.lastIndex = 0;
    out = out.replace(re, () => {
      count++;
      kinds[kind] = (kinds[kind] ?? 0) + 1;
      return `[hidden ${kind}]`;
    });
    re.lastIndex = 0;
  }
  return { text: out, count, kinds };
}

/** @param {string} name @returns {boolean} the value of a field or key with this name is a secret */
export function isSensitiveName(name) {
  if (typeof name !== 'string' || name === '') return false;
  return SENSITIVE_NAME.test(normalizeName(name));
}

/** @param {string} name @returns {boolean} like isSensitiveName, plus OAuth codes and SSO tickets */
export function isSensitiveParam(name) {
  if (typeof name !== 'string' || name === '') return false;
  const n = normalizeName(name);
  return SENSITIVE_NAME.test(n) || SENSITIVE_PARAM.test(n);
}
