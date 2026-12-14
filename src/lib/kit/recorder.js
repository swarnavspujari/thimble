// @ts-check
// Records the page-access events of a full kit (requests, responses, errors) as plain objects.
// Pure: the kit page feeds it (method, params) pairs from chrome.debugger.onEvent.

import { LIMITS } from '../../shared/constants.js';

/**
 * @typedef {{ name: string, value: string }} Header
 *
 * @typedef {Object} NetResponse
 * @property {number} status
 * @property {string} statusText
 * @property {Header[]} headers
 * @property {string} mimeType
 * @property {string} protocol
 * @property {Record<string, number>|null} timing   CDP ResourceTiming
 *
 * @typedef {Object} NetRequest
 * @property {string} id            CDP requestId (redirect hops get a suffix)
 * @property {string} url
 * @property {string} method
 * @property {Header[]} headers
 * @property {string|null} postData
 * @property {'included'|'too-large'|'cap'|'none'} [postDataState] 'too-large': Chrome or the budget left it out
 * @property {string} resourceType  CDP ResourceType: XHR, Fetch, Document, Script, Image ...
 * @property {string} frameId
 * @property {number} wallTime      ms since the epoch
 * @property {number} start         CDP monotonic seconds
 * @property {number|null} end
 * @property {NetResponse|null} response
 * @property {number|null} encodedBytes
 * @property {string|null} failed   loadingFailed errorText
 * @property {string} redirectURL
 * @property {boolean} finished
 * @property {{ text: string|null, state: 'included'|'binary'|'too-large'|'cap'|'unavailable'|'not-recorded' }|null} body
 *
 * @typedef {Object} ErrorRecord
 * @property {number} at          ms since the epoch
 * @property {'exception'|'console'|'log'|'network'} kind
 * @property {'error'|'warning'} level
 * @property {string} text
 * @property {string} url
 * @property {number|null} line
 * @property {number|null} column
 * @property {string} stack
 */

/** @param {unknown} v @returns {Record<string, any>} */
const obj = (v) => (v !== null && typeof v === 'object' ? /** @type {Record<string, any>} */ (v) : {});
/** @param {unknown} v @returns {string} */
const str = (v) => (typeof v === 'string' ? v : '');
/** @param {unknown} v @returns {number|null} */
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/**
 * CDP Headers object → list.
 * @param {unknown} raw
 * @returns {Header[]}
 */
export function headerList(raw) {
  const o = obj(raw);
  return Object.keys(o).map((name) => ({ name, value: String(o[name] ?? '') }));
}

/** @param {unknown} raw @returns {NetResponse} */
function toResponse(raw) {
  const r = obj(raw);
  const timing = r['timing'] !== null && typeof r['timing'] === 'object'
    ? /** @type {Record<string, number>} */ ({ ...obj(r['timing']) })
    : null;
  return {
    status: num(r['status']) ?? 0,
    statusText: str(r['statusText']),
    headers: headerList(r['headers']),
    mimeType: str(r['mimeType']),
    protocol: str(r['protocol']),
    timing,
  };
}

/**
 * Text of a console call from its RemoteObject arguments.
 * @param {unknown} args
 * @returns {string}
 */
function consoleText(args) {
  if (!Array.isArray(args)) return '';
  return args.map((a) => {
    const o = obj(a);
    if (o['type'] === 'string') return str(o['value']);
    if ('unserializableValue' in o) return str(o['unserializableValue']);
    if ('value' in o && (typeof o['value'] !== 'object' || o['value'] === null)) return String(o['value']);
    return str(o['description']) || str(o['type']);
  }).join(' ');
}

/** @param {unknown} trace @returns {string} */
function stackText(trace) {
  const frames = obj(trace)['callFrames'];
  if (!Array.isArray(frames)) return '';
  return frames.slice(0, 20).map((f) => {
    const o = obj(f);
    const fn = str(o['functionName']) || '(anonymous)';
    const line = (num(o['lineNumber']) ?? 0) + 1;
    const col = (num(o['columnNumber']) ?? 0) + 1;
    return `at ${fn} (${str(o['url'])}:${line}:${col})`;
  }).join('\n');
}

/** @param {string} url @returns {string} the origin, '' when there is none */
function originOf(url) {
  try {
    const o = new URL(url).origin;
    return o === 'null' ? '' : o;
  } catch {
    return '';
  }
}

/**
 * @param {string} [origin] origin of the page the kit is for: once the top document leaves it,
 *   nothing more is recorded and `leftOrigin` names where it went ('' records everything)
 */
export function createRecorder(origin = '') {
  let topFrameId = '';
  let leftOrigin = '';
  /** @type {Map<string, NetRequest>} live requests by CDP requestId */
  const live = new Map();
  /** @type {NetRequest[]} every request in the order it started (redirect hops included) */
  const requests = [];
  /** @type {ErrorRecord[]} */
  const errors = [];
  let loadFired = 0;
  let lastNetworkAt = 0;
  let hops = 0;

  /**
   * @param {string} method CDP event name
   * @param {unknown} rawParams
   * @param {number} [now] Date.now()
   */
  function onEvent(method, rawParams, now = Date.now()) {
    const p = obj(rawParams);
    switch (method) {
      case 'Page.frameNavigated': {
        const frame = obj(p['frame']);
        if (str(frame['parentId']) !== '') return;
        topFrameId = str(frame['id']) || topFrameId;
        const to = originOf(str(frame['url']));
        if (origin && to !== origin && !leftOrigin) leftOrigin = to || 'another page';
        return;
      }
      case 'Network.requestWillBeSent': {
        lastNetworkAt = now;
        if (leftOrigin) return;
        const id = str(p['requestId']);
        // A navigation of the top document to another origin: stop recording here.
        const isTopNavigation = str(p['type']) === 'Document' && topFrameId !== '' && str(p['frameId']) === topFrameId;
        if (origin && isTopNavigation) {
          const to = originOf(str(obj(p['request'])['url']));
          if (to !== origin) {
            leftOrigin = to || 'another page';
            return;
          }
        }
        const previous = live.get(id);
        if (previous && p['redirectResponse']) {
          previous.response = toResponse(p['redirectResponse']);
          previous.redirectURL = str(obj(p['request'])['url']);
          previous.end = num(p['timestamp']);
          previous.finished = true;
          previous.id = `${id}.r${++hops}`;
        }
        if (requests.length >= LIMITS.kitMaxEntries * 2) return;
        const request = obj(p['request']);
        const wall = num(p['wallTime']);
        /** @type {NetRequest} */
        const entry = {
          id,
          url: str(request['url']),
          method: str(request['method']) || 'GET',
          headers: headerList(request['headers']),
          postData: typeof request['postData'] === 'string' ? request['postData'] : null,
          postDataState: typeof request['postData'] === 'string' ? 'included' : request['hasPostData'] === true ? 'too-large' : 'none',
          resourceType: str(p['type']) || 'Other',
          frameId: str(p['frameId']),
          wallTime: wall === null ? now : Math.round(wall * 1000),
          start: num(p['timestamp']) ?? 0,
          end: null,
          response: null,
          encodedBytes: null,
          failed: null,
          redirectURL: '',
          finished: false,
          body: null,
        };
        live.set(id, entry);
        requests.push(entry);
        return;
      }
      case 'Network.responseReceived': {
        lastNetworkAt = now;
        if (leftOrigin) return;
        const entry = live.get(str(p['requestId']));
        if (!entry) return;
        entry.response = toResponse(p['response']);
        if (str(p['type'])) entry.resourceType = str(p['type']);
        return;
      }
      case 'Network.loadingFinished': {
        lastNetworkAt = now;
        const entry = live.get(str(p['requestId']));
        if (!entry) return;
        entry.end = num(p['timestamp']);
        entry.encodedBytes = num(p['encodedDataLength']);
        entry.finished = true;
        return;
      }
      case 'Network.loadingFailed': {
        lastNetworkAt = now;
        const entry = live.get(str(p['requestId']));
        if (!entry) return;
        entry.end = num(p['timestamp']);
        entry.failed = str(p['errorText']) || (p['canceled'] ? 'canceled' : 'failed');
        entry.finished = true;
        return;
      }
      case 'Runtime.exceptionThrown': {
        const d = obj(p['exceptionDetails']);
        const description = str(obj(d['exception'])['description']);
        const firstLine = description.split('\n')[0] ?? '';
        addError({
          at: num(p['timestamp']) ?? now,
          kind: 'exception',
          level: 'error',
          text: firstLine || str(d['text']),
          url: str(d['url']),
          line: num(d['lineNumber']) === null ? null : /** @type {number} */ (num(d['lineNumber'])) + 1,
          column: num(d['columnNumber']) === null ? null : /** @type {number} */ (num(d['columnNumber'])) + 1,
          stack: stackText(d['stackTrace']) || description.split('\n').slice(1).join('\n').trim(),
        });
        return;
      }
      case 'Runtime.consoleAPICalled': {
        const type = str(p['type']);
        if (type !== 'error' && type !== 'warning' && type !== 'assert') return;
        const frames = obj(p['stackTrace'])['callFrames'];
        const top = Array.isArray(frames) ? obj(frames[0]) : {};
        addError({
          at: num(p['timestamp']) ?? now,
          kind: 'console',
          level: type === 'warning' ? 'warning' : 'error',
          text: consoleText(p['args']) || (type === 'assert' ? 'Assertion failed' : ''),
          url: str(top['url']),
          line: num(top['lineNumber']) === null ? null : /** @type {number} */ (num(top['lineNumber'])) + 1,
          column: num(top['columnNumber']) === null ? null : /** @type {number} */ (num(top['columnNumber'])) + 1,
          stack: stackText(p['stackTrace']),
        });
        return;
      }
      case 'Log.entryAdded': {
        const e = obj(p['entry']);
        const level = str(e['level']);
        if (level !== 'error' && level !== 'warning') return;
        // Failed requests are reported from the network records instead.
        if (str(e['source']) === 'network') return;
        addError({
          at: num(e['timestamp']) ?? now,
          kind: 'log',
          level: level === 'warning' ? 'warning' : 'error',
          text: str(e['text']),
          url: str(e['url']),
          line: num(e['lineNumber']) === null ? null : /** @type {number} */ (num(e['lineNumber'])) + 1,
          column: null,
          stack: stackText(e['stackTrace']),
        });
        return;
      }
      case 'Page.loadEventFired':
        loadFired++;
        return;
      default:
    }
  }

  /** @param {ErrorRecord} record */
  function addError(record) {
    if (errors.length >= LIMITS.kitMaxErrors * 2) return;
    errors.push(record);
  }

  /** @returns {number} requests started and not finished */
  function inFlight() {
    let n = 0;
    for (const r of live.values()) if (!r.finished) n++;
    return n;
  }

  /** Forgets everything (Cancel and the bar's Cancel drop every captured item). */
  function clear() {
    live.clear();
    requests.length = 0;
    errors.length = 0;
  }

  return {
    onEvent,
    requests,
    errors,
    inFlight,
    clear,
    get loadFired() { return loadFired; },
    get lastNetworkAt() { return lastNetworkAt; },
    /** @param {string} id the top frame (Page.getFrameTree), so its navigations are recognized */
    setTopFrame(id) {
      if (typeof id === 'string' && id !== '') topFrameId = id;
    },
    /** Where the top document went when it left the page's origin; '' while it has not. */
    get leftOrigin() { return leftOrigin; },
  };
}

/** @typedef {ReturnType<typeof createRecorder>} Recorder */
