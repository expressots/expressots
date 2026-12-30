/**
 * A request's headers, read from what Node parsed. A native `Headers` costs
 * more than the rest of a guarded request, and most requests ask for one name.
 */

import type { IncomingMessage } from "node:http";
import { forward } from "./forward.js";
import { headerOf, unbuiltHeaders } from "./raw-headers.js";

const REQ = Symbol("req");
const RECORD = Symbol("record");
const REAL = Symbol("real");

/** A header name: an HTTP token. */
export const NAME = /^[\w!#$%&'*+.^`|~-]+$/;

/**
 * Names that pass {@link NAME} and are in lower case, known without a look:
 * the ones nearly every `authenticate` asks for. A fixed list, so that no name
 * a request brought is kept.
 */
const KNOWN = new Set(["authorization", "cookie", "x-api-key"]);

/** A method called with whatever arguments came, wrong ones too, so the errors are its own. */
export type Method = (...args: Iterable<unknown> & Array<unknown>) => never;

/** What `Headers` refuses in a value, unless it trims it from an end. */
const REFUSED = /[\0\r\n\u0100-\uffff]/;

/** The rest of what `Headers` trims, once {@link REFUSED} finds nothing. */
const isSpace = (code: number): boolean => code === 32 || code === 9;

/** Copy Node's parsed headers: a repeated header Node joins stays joined. */
function copy(record: IncomingMessage["headers"]): Headers {
  const headers = new Headers();
  for (const [name, value] of Object.entries(record)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) for (const item of value) headers.append(name, item);
    else headers.append(name, value);
  }
  return headers;
}

/**
 * Passes for the `Headers` {@link copy} makes, and makes it for all but
 * reading a plain value by name: from then on everything is the copy's.
 */
class LightRequestHeaders {
  declare readonly [REQ]: IncomingMessage;
  /** Node's object, or `undefined` when it was not there yet. */
  declare [RECORD]: IncomingMessage["headers"] | undefined;
  declare [REAL]: Headers | undefined;

  constructor(req: IncomingMessage, record: IncomingMessage["headers"] | undefined) {
    this[REQ] = req;
    this[RECORD] = record;
    this[REAL] = undefined;
  }

  /* eslint-disable prefer-rest-params -- no array per call, and the real method sees how many there were */
  get(name: string): string | null {
    const known = KNOWN.has(name);
    if (!this[REAL] && (known || (typeof name === "string" && NAME.test(name)))) {
      const record = this[RECORD];
      const lower = known ? name : name.toLowerCase();
      const value = record ? record[lower] : headerOf(this[REQ], lower);
      if (value === undefined) return null;
      // Not a string: several cookies, or "constructor", which every object has.
      if (
        typeof value === "string" &&
        !isSpace(value.charCodeAt(0)) &&
        !isSpace(value.charCodeAt(value.length - 1))
      ) {
        return value;
      }
    }
    return (realHeaders(this).get as Method)(...arguments);
  }
  /* eslint-enable prefer-rest-params */
}

/** The native `Headers` behind a light one, or the one given. */
export function realHeaders(headers: object): Headers {
  const light = headers as LightRequestHeaders;
  if (!light[REQ]) return headers as Headers;
  return (light[REAL] ??= copy((light[RECORD] ??= light[REQ].headers)));
}

Object.setPrototypeOf(LightRequestHeaders.prototype, Headers.prototype);
forward(LightRequestHeaders.prototype, Headers.prototype, realHeaders);

/**
 * A request's headers. Every one is looked at, whichever is asked for: a
 * request with one that `Headers` refuses is refused here, as it always was.
 *
 * @throws TypeError from `Headers`, for a name or value it refuses.
 */
export function headersOf(req: IncomingMessage): Headers {
  const raw = unbuiltHeaders(req);
  if (raw) {
    let i = 1;
    while (i < raw.length && !REFUSED.test(raw[i])) i += 2;
    if (i > raw.length) return new LightRequestHeaders(req, undefined) as unknown as Headers;
  }
  const record = req.headers;
  for (const name in record) {
    const value = record[name];
    // ":method" and the like, of HTTP/2, are no names.
    if ((typeof value === "string" && REFUSED.test(value)) || name.charCodeAt(0) === 58) {
      return copy(record);
    }
  }
  return new LightRequestHeaders(req, record) as unknown as Headers;
}
