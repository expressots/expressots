/**
 * Credential redaction for recorded HTTP exchanges.
 *
 * Recorded exchanges are written to `.studio/studio.db` and sent to every
 * connected Studio client. Credentials have no place in either, so the
 * values of credential-bearing headers, query parameters and body fields
 * and of all cookies are replaced before an exchange is stored.
 */

import { mediaTypeOf } from "../recording/resend.js";

/** Placeholder stored in place of a credential. */
export const REDACTED = "[REDACTED]";

/** Headers whose whole value is an address; the others may contain one. */
const ADDRESS_HEADERS: ReadonlySet<string> = new Set([
  "referer",
  "location",
  "content-location",
]);

/** Whether a stored value is the redaction placeholder. */
export function isRedacted(value: unknown): boolean {
  return value === REDACTED;
}

/**
 * Copy of `headers` with credential values replaced, also those in the
 * query of an address (`Referer`, `Location`, `Link`). Header names are
 * kept, so it stays visible that the request was authenticated.
 */
export function redactHeaders<T>(
  headers: Record<string, T>,
): Record<string, T | string> {
  const out: Record<string, T | string> = {};
  for (const [name, value] of Object.entries(headers)) {
    out[name] = value === "" ? value : redactHeader(name, value);
  }
  return out;
}

function redactHeader<T>(name: string, value: T): T | string {
  const kind = nameKind(name);
  if (kind === "secret") return REDACTED;
  const inText = ADDRESS_HEADERS.has(name.toLowerCase())
    ? redactUrl
    : redactText;
  return redactFields(value, inText, kind) as T | string;
}

/** Copy of a parsed cookie map with every value replaced, of any name. */
export function redactCookies(
  cookies: Record<string, string> | undefined,
): Record<string, string> | undefined {
  if (!cookies) return cookies;
  const out = Object.create(null) as Record<string, string>;
  for (const name of Object.keys(cookies)) {
    out[name] = REDACTED;
  }
  return out;
}

/*
 * Which names carry a credential: one rule for headers, bodies, queries and
 * forms. Names are compared after lower-casing and dropping separators, so
 * `access_token`, `accessToken` and `Access-Token` are one name.
 */

const CREDENTIAL_NAMES: ReadonlySet<string> = new Set([
  "authorization",
  "proxyauthorization",
  "cookie",
  "setcookie",
  "jwt",
  "passwd",
  "pwd",
  "otp",
  "sig",
]);

/**
 * Endings that mark a credential whatever precedes them, also when a form
 * asks for it twice (`password2`, `password_confirmation`), or a number or
 * the digest's name says how it was made (`X-Hub-Signature-256`,
 * `X-Shopify-Hmac-Sha256`). A digest alone (`contentSha256`) is none.
 */
const CREDENTIAL_ENDING =
  /(?:(?:password|passphrase|passcode|secret|signature|hmac)(?:confirm(?:ation)?|\d+)?|(?:signature|hmac)sha(?:1|256|512)|(?:api|private|secret|secretaccess)key)$/;

/**
 * A name that ends in `token` is a credential too, unless this word stands
 * right before it: the place in a list (`nextPageToken`, `sync_token`), or
 * an amount (`costPerToken`).
 */
const PLAIN_BEFORE_TOKEN: ReadonlySet<string> = new Set([
  "page",
  "next",
  "nextpage",
  "prev",
  "previous",
  "cursor",
  "pagination",
  "continuation",
  "sync",
  "skip",
  "delta",
  "per",
  "max",
  "total",
]);

/**
 * Ordinary words that also name a credential: the `code` and `state` of a
 * sign-in, an API `key`, a sign-in `ticket`. Only a value that looks
 * generated is replaced, so `?code=DE`, `?state=open` and `?key=name` stay
 * readable.
 */
const AMBIGUOUS_NAMES: ReadonlySet<string> = new Set([
  "code",
  "state",
  "key",
  "ticket",
]);

function bareKey(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function isCredential(name: string): boolean {
  const key = bareKey(name);
  return (
    CREDENTIAL_NAMES.has(key) ||
    CREDENTIAL_ENDING.test(key) ||
    (key.endsWith("token") && !PLAIN_BEFORE_TOKEN.has(wordBeforeToken(name)))
  );
}

/** `page` for `nextPageToken` and `next_page_token`, `nextpage` for `nextpagetoken`. */
function wordBeforeToken(name: string): string {
  const words = name
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]/)
    .filter(Boolean);
  const last = words.pop() ?? "";
  return last === "token"
    ? (words.pop() ?? "")
    : last.slice(0, -"token".length);
}

/** Shortest value of an ambiguous name taken for a generated one. */
const GENERATED_LENGTH = 16;

/** Whether a value holds a long run with a digit and no space; a sentence does not. */
function looksGenerated(value: string): boolean {
  return value
    .split(/\s/)
    .some((run) => run.length >= GENERATED_LENGTH && /\d/.test(run));
}

/** The place of an item in a list: `code[]`, `code[0]`. */
const LIST_INDEX = /^\d*$/;

type NameKind = "secret" | "ambiguous" | "tokens" | "plain";

/** Decisions already made: an application's names repeat with every request. */
const known = new Map<string, NameKind>();
const MAX_KNOWN = 1000;
const MAX_KNOWN_LENGTH = 64;

/**
 * How a name is judged. Every part of a nested one counts as a credential:
 * `user[password]`, `token[]`, `auth.token`, and `amp;token`, what
 * `&amp;token` in HTML gives. An ambiguous word has to be the last part:
 * `ticket[title]` is a title.
 */
export function nameKind(name: string): NameKind {
  let kind = known.get(name);
  if (kind === undefined) {
    kind = judgeName(name);
    if (known.size >= MAX_KNOWN) known.clear();
    if (name.length <= MAX_KNOWN_LENGTH) known.set(name, kind);
  }
  return kind;
}

function judgeName(name: string): NameKind {
  if (isCredential(name)) return "secret";
  let last = name;
  if (/[[\].;]/.test(name)) {
    const parts = name
      .split(/[[\].;]/)
      .filter((part) => !LIST_INDEX.test(part));
    if (parts.some(isCredential)) return "secret";
    last = parts.pop() ?? "";
    // `tokens[access]`: a field of the object that is blanked as a whole.
    if (parts.some((part) => bareKey(part) === "tokens")) return "secret";
  }
  const key = bareKey(last);
  if (key === "tokens") return "tokens";
  return AMBIGUOUS_NAMES.has(key) ? "ambiguous" : "plain";
}

/** Whether the value decides, and it is a credential: `tokens=512` is a count. */
function isSecretText(kind: NameKind, value: string): boolean {
  return (
    (kind === "ambiguous" && looksGenerated(value)) ||
    (kind === "tokens" && !/^\d+$/.test(value))
  );
}

/** Percent-decode the way a server does; a broken encoding never throws. */
function decodeQuery(text: string): string {
  return /[%+]/.test(text)
    ? (new URLSearchParams(`v=${text}`).get("v") ?? text)
    : text;
}

/** How many addresses inside each other are looked into: `?next=/a?token=…`. */
const MAX_NESTED_URLS = 3;

/*
 * `name=value` after `?`, `&` or `#`. No part can match the character that
 * starts the next one, so both run in linear time. In text an address also
 * ends at white space, a quote, `<`, `>` or a backslash.
 */
const PAIR_IN_URL = /([?&#])([^?&#=]*)=([^&#]*)/g;
const PAIR_IN_TEXT = /([?&#])([^?&#=\s"'`<>\\]*)=([^&#\s"'`<>\\]*)/g;

/** In a form only `&` separates: `?` and `#` belong to the value. */
const PAIR_IN_FORM = /(^|&)([^&=]*)=([^&]*)/g;

function redactPairs(text: string, pair: RegExp, nested: number): string {
  // Most strings hold no `=`, and looking for one costs next to nothing.
  if (!text.includes("=")) return text;
  const start = pair === PAIR_IN_FORM ? 0 : text.search(/[?#]/);
  if (start === -1) return text;
  return (
    text.slice(0, start) +
    text
      .slice(start)
      .replace(pair, (match, before: string, name: string, value: string) => {
        const kept = redactRawValue(name, value, nested);
        return kept === value ? match : `${before}${name}=${kept}`;
      })
  );
}

/** The value of one parameter as it stands in the address, still encoded. */
function redactRawValue(name: string, value: string, nested: number): string {
  if (value === "") return value;
  const kind = nameKind(decodeQuery(name));
  if (kind === "secret") return REDACTED;
  if (isSecretText(kind, decodeQuery(value))) return REDACTED;
  if (nested >= MAX_NESTED_URLS || !/=|%3d/i.test(value)) return value;
  const asIs = redactPairs(value, PAIR_IN_URL, nested + 1);
  if (asIs !== value || !value.includes("%")) return asIs;
  const decoded = decodeQuery(value);
  const inner = redactPairs(decoded, PAIR_IN_URL, nested + 1);
  return inner === decoded ? value : encodeURIComponent(inner);
}

/**
 * An address, whole or from its path on, with the values of credential
 * parameters replaced in its query and its fragment, and in an address that
 * a parameter holds. Names, order, encoding and empty values stay.
 */
export function redactUrl(url: string): string {
  return redactPairs(url, PAIR_IN_URL, 0);
}

/** Text with the addresses in it treated like {@link redactUrl} does. */
export function redactText(text: string): string {
  return redactPairs(text, PAIR_IN_TEXT, 0);
}

/** The text of an `application/x-www-form-urlencoded` body, treated alike. */
function redactForm(text: string): string {
  return redactPairs(text, PAIR_IN_FORM, 0);
}

/**
 * Copy of a parsed query with the same values replaced as in the address.
 * A parser may give strings, arrays and nested objects.
 */
export function redactQuery<T>(query: Record<string, T>): Record<string, T> {
  return redactFields(query, redactUrl) as Record<string, T>;
}

/**
 * The address without the parameters whose value was replaced, to send it
 * again: the placeholder would only be refused as a wrong credential.
 */
export function withoutRedactedParams(url: string): string {
  const start = url.indexOf("?");
  if (start === -1 || !url.includes(REDACTED, start)) return url;
  const [query, ...fragment] = url.slice(start + 1).split("#");
  const kept = query
    .split("&")
    .filter((pair) => !isRedacted(pair.slice(pair.indexOf("=") + 1)));
  return (
    url.slice(0, start) +
    (kept.length > 0 ? `?${kept.join("&")}` : "") +
    fragment.map((part) => `#${part}`).join("")
  );
}

/** Nesting depth past which a value is recorded as it is. */
const MAX_DEPTH = 32;

/**
 * Copy of a parsed JSON body with credential values replaced, at any
 * depth. An address in any string, such as the `instance` of an error, is
 * treated like {@link redactText} does. The text of a form needs its
 * content type, see {@link redactTypedBody}.
 */
export function redactBody(body: unknown): unknown {
  return redactFields(body, redactText);
}

/**
 * Copy of a value with the credentials among its fields replaced. An empty
 * one stays, so it is visible that nothing was sent.
 *
 * @param inText - What to do with a string that is not a credential.
 * @param kind - How the value's own name is judged.
 */
function redactFields(
  value: unknown,
  inText: (text: string) => string,
  kind: NameKind = "plain",
  depth: number = 0,
): unknown {
  if (typeof value === "string") {
    return isSecretText(kind, value) ? REDACTED : inText(value);
  }
  if (depth > MAX_DEPTH || value === null || typeof value !== "object") {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactFields(item, inText, kind, depth + 1));
  }
  if (kind === "tokens") return REDACTED;
  const prototype = Object.getPrototypeOf(value) as unknown;
  if (prototype !== Object.prototype && prototype !== null) {
    // An instance, such as a validated DTO: judged as it will be stored.
    if (ArrayBuffer.isView(value)) return value;
    const json = JSON.stringify(value) as string | undefined;
    return json === undefined
      ? undefined
      : redactFields(JSON.parse(json), inText, kind, depth);
  }
  return Object.fromEntries(
    Object.entries(value).map(([name, item]: [string, unknown]) => {
      if (item === "" || item === null || item === undefined) {
        return [name, item];
      }
      // A parser may give a list as an object: `{ "0": … }`.
      const own =
        kind !== "plain" && LIST_INDEX.test(name) ? kind : nameKind(name);
      if (own === "secret") return [name, REDACTED];
      return [name, redactFields(item, inText, own, depth + 1)];
    }),
  );
}

/**
 * {@link redactBody} for a body whose headers are known. A form recorded as
 * text is told by its content type: the values of its fields are replaced
 * like those of a query. The text of a `multipart/form-data` body, which
 * may hold files, is replaced as a whole; one that a parser has read is an
 * object, and treated as such.
 */
export function redactTypedBody(
  body: unknown,
  headers: Record<string, unknown> | undefined,
): unknown {
  if (typeof body !== "string") return redactBody(body);
  const type = mediaTypeOf(headers ?? {});
  if (type === "multipart/form-data") return REDACTED;
  const json = redactJsonText(body);
  if (json !== undefined) return json;
  return type === "application/x-www-form-urlencoded"
    ? redactForm(body)
    : redactBody(body);
}

/**
 * The text of a JSON object or list, whatever its content type says, with
 * its fields treated like those of a parsed one. It stays as it was written
 * when there is nothing to replace. `undefined` for any other text.
 */
function redactJsonText(text: string): string | undefined {
  if (!/^\s*[[{]/.test(text)) return undefined;
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return undefined;
  }
  const redacted = JSON.stringify(redactBody(value));
  return redacted === JSON.stringify(value) ? text : redacted;
}
