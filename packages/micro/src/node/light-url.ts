/**
 * A request's URL without the `URL` parser, for the targets and hosts the
 * parser would give back as they are. Everything else is parsed, so what it
 * normalizes or refuses is decided by the parser alone.
 */

import type { IncomingMessage } from "node:http";
import { forward } from "./forward.js";
import { headerOf } from "./raw-headers.js";

const REAL = Symbol("real");
const HREF = Symbol("href");
const TARGET = Symbol("target");

/**
 * What an origin-form target is left to the parser for: a character it
 * encodes or rewrites, in the path or in the query, a segment that starts
 * with a dot, encoded or not, as a dot segment does, and a `?` with nothing
 * after it, whose `search` is "". `%` stays as it is, malformed or not.
 */
const FOR_PARSER = /[^\w!$%&()*+,./:;=?@~-]|\/(?:\.|%2e)|\?$/i;

/** The parser is as fast for a longer target. */
const LONGEST = 256;

/** Hosts kept as known, per scheme. All are forgotten when there are more. */
const MOST_HOSTS = 100;

/**
 * Passes for a `URL`, and holds a string. The real one is made the first time
 * code reads more than the address, path or query, or changes anything, and
 * every property is its from then on.
 */
class LightUrl {
  declare [HREF]: string;
  declare [TARGET]: string;
  declare [REAL]: URL | undefined;

  constructor(href: string, target: string) {
    this[HREF] = href;
    this[TARGET] = target;
    this[REAL] = undefined;
  }

  get href(): string {
    return this[REAL] ? this[REAL].href : this[HREF];
  }

  get pathname(): string {
    if (this[REAL]) return this[REAL].pathname;
    const query = this[TARGET].indexOf("?");
    return query < 0 ? this[TARGET] : this[TARGET].slice(0, query);
  }

  get search(): string {
    if (this[REAL]) return this[REAL].search;
    const query = this[TARGET].indexOf("?");
    return query < 0 ? "" : this[TARGET].slice(query);
  }
}

const toReal = (self: object): URL =>
  ((self as LightUrl)[REAL] ??= new URL((self as LightUrl)[HREF]));

Object.setPrototypeOf(LightUrl.prototype, URL.prototype);
// Those of the class can be set and listed too, as the real one's.
for (const name of ["href", "pathname", "search"] as const) {
  const { get } = Object.getOwnPropertyDescriptor(LightUrl.prototype, name) as PropertyDescriptor;
  Object.defineProperty(LightUrl.prototype, name, {
    configurable: true,
    enumerable: true,
    get,
    set(this: LightUrl, value: string) {
      toReal(this)[name] = value;
    },
  });
}
forward(LightUrl.prototype, URL.prototype, toReal, true);

/**
 * The function that gives each request's URL, for one handler.
 *
 * A host is known once the parser has read it back unchanged, so none is
 * judged here: `host` then holds nothing that ends or moves it, and the "/"
 * of the target ends it as it did then.
 *
 * @throws TypeError from the `URL` parser, for a target or host it refuses.
 */
export function urlReader(): (req: IncomingMessage) => URL {
  // Apart, as a port that is the default of one scheme is dropped in it alone.
  const known = { http: new Set<string>(), https: new Set<string>() };
  return (req) => {
    const target = req.url ?? "/";
    // An origin-form target ("/path") is appended rather than resolved, so
    // "//x" stays a path instead of becoming the host "x".
    if (target.charCodeAt(0) !== 47) return new URL(target);
    const scheme = (req.socket as { encrypted?: boolean }).encrypted === true ? "https" : "http";
    const host = (headerOf(req, "host") as string | undefined) ?? "localhost";
    const href = `${scheme}://${host}${target}`;
    const hosts = known[scheme];
    if (target.length <= LONGEST && hosts.has(host) && !FOR_PARSER.test(target)) {
      return new LightUrl(href, target) as unknown as URL;
    }
    const url = new URL(href);
    if (url.host === host) {
      if (hosts.size >= MOST_HOSTS) hosts.clear();
      hosts.add(host);
    }
    return url;
  };
}
