/**
 * Credential redaction for recorded HTTP exchanges.
 *
 * Recorded exchanges are written to `.studio/studio.db` and sent to every
 * connected Studio client. Credentials have no place in either, so the
 * values of credential-bearing headers, query parameters and body fields
 * and of all cookies are replaced before an exchange is stored.
 */

/** Placeholder stored in place of a credential. */
export const REDACTED = "[REDACTED]";

/** Header names whose values are credentials. Compared lower-cased. */
const SENSITIVE_HEADERS: ReadonlySet<string> = new Set([
  "authorization",
  "proxy-authorization",
  "cookie",
  "set-cookie",
  "x-api-key",
  "x-auth-token",
  "x-csrf-token",
  "x-xsrf-token",
]);

/** Headers whose whole value is an address; the others may contain one. */
const ADDRESS_HEADERS: ReadonlySet<string> = new Set([
  "referer",
  "location",
  "content-location",
]);

/** Whether a header name carries a credential. */
export function isSensitiveHeader(name: string): boolean {
  return SENSITIVE_HEADERS.has(name.toLowerCase());
}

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
    out[name] = isSensitiveHeader(name)
      ? REDACTED
      : (redactHeaderValue(name, value) as T);
  }
  return out;
}

function redactHeaderValue(name: string, value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => redactHeaderValue(name, item));
  }
  if (typeof value !== "string") return value;
  return ADDRESS_HEADERS.has(name.toLowerCase())
    ? redactUrl(value)
    : redactText(value);
}

/** Copy of a parsed cookie map with every value replaced. */
export function redactCookies(
  cookies: Record<string, string> | undefined,
): Record<string, string> | undefined {
  if (!cookies) return cookies;
  const out: Record<string, string> = {};
  for (const name of Object.keys(cookies)) {
    out[name] = REDACTED;
  }
  return out;
}

/**
 * Body property names whose values are credentials. Compared after
 * lower-casing and dropping separators, so `access_token`, `accessToken`
 * and `Access-Token` are one entry.
 */
const SENSITIVE_BODY_KEYS: ReadonlySet<string> = new Set([
  "authorization",
  "token",
  "accesstoken",
  "refreshtoken",
  "idtoken",
  "authtoken",
  "sessiontoken",
  "bearertoken",
  "resettoken",
  "csrftoken",
  "jwt",
  "apikey",
  "privatekey",
  "passwd",
  "pwd",
]);

/** Suffixes that mark a credential whatever precedes them. */
const SENSITIVE_BODY_SUFFIXES: ReadonlyArray<string> = ["password", "secret"];

function bareKey(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function isSensitiveBareKey(key: string): boolean {
  return (
    SENSITIVE_BODY_KEYS.has(key) ||
    SENSITIVE_BODY_SUFFIXES.some((suffix) => key.endsWith(suffix))
  );
}

/** Whether a JSON property name carries a credential. */
export function isSensitiveBodyKey(name: string): boolean {
  return isSensitiveBareKey(bareKey(name));
}

/**
 * What credentials are called in addresses besides the names above: the
 * signature of a signed link (`sig`, `X-Amz-Signature`) and the session
 * token beside it. Not applied to the fields of a body.
 */
const SENSITIVE_QUERY_SUFFIXES: ReadonlyArray<string> = [
  "signature",
  "securitytoken",
];

/**
 * Ordinary words that also name a credential: the `code` and `state` of a
 * sign-in, an API `key`. Only a value that looks generated is replaced, so
 * `?code=DE`, `?state=open` and `?key=name` stay readable.
 */
const AMBIGUOUS_QUERY_KEYS: ReadonlySet<string> = new Set([
  "code",
  "state",
  "key",
]);

/** Shortest value of an ambiguous name taken for a generated one. */
const GENERATED_LENGTH = 16;

function looksGenerated(value: string): boolean {
  return value.length >= GENERATED_LENGTH && /\d/.test(value);
}

/**
 * How a parameter's name is judged. Every part of a nested name counts:
 * `user[password]`, `token[]`, `auth.token`, and `amp;token`, what
 * `&amp;token` in HTML gives.
 */
function queryKeyKind(name: string): "secret" | "ambiguous" | "plain" {
  let ambiguous = false;
  for (const part of /[[\].;]/.test(name)
    ? [name, ...name.split(/[[\].;]/)]
    : [name]) {
    const key = bareKey(part);
    if (
      key === "sig" ||
      isSensitiveBareKey(key) ||
      SENSITIVE_QUERY_SUFFIXES.some((suffix) => key.endsWith(suffix))
    ) {
      return "secret";
    }
    if (AMBIGUOUS_QUERY_KEYS.has(key)) ambiguous = true;
  }
  return ambiguous ? "ambiguous" : "plain";
}

/** Percent-decode the way a server does; a broken encoding never throws. */
function decodeQuery(text: string): string {
  return text.includes("%")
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
  const kind = queryKeyKind(decodeQuery(name));
  if (kind === "secret") return REDACTED;
  if (kind === "ambiguous" && looksGenerated(decodeQuery(value))) {
    return REDACTED;
  }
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
  return redactParsed(query, false, 0) as Record<string, T>;
}

function redactParsed(
  value: unknown,
  ambiguous: boolean,
  depth: number,
): unknown {
  if (typeof value === "string") {
    return ambiguous && looksGenerated(value) ? REDACTED : redactUrl(value);
  }
  if (depth > MAX_BODY_DEPTH || value === null || typeof value !== "object") {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactParsed(item, ambiguous, depth + 1));
  }
  return Object.fromEntries(
    Object.entries(value).map(([name, item]: [string, unknown]) => {
      if (item === "" || item === null || item === undefined) {
        return [name, item];
      }
      const kind = queryKeyKind(name);
      return [
        name,
        kind === "secret"
          ? REDACTED
          : redactParsed(item, ambiguous || kind === "ambiguous", depth + 1),
      ];
    }),
  );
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

/** Nesting depth past which a body is recorded as it is. */
const MAX_BODY_DEPTH = 32;

/**
 * Copy of a parsed JSON body with credential values replaced, at any
 * depth. Only plain objects and arrays are walked. An address in any
 * string, such as the `instance` of an error, is treated like
 * {@link redactText} does. The text of a form needs its content type, see
 * {@link redactTypedBody}.
 */
export function redactBody(body: unknown, depth: number = 0): unknown {
  if (typeof body === "string") return redactText(body);
  if (depth > MAX_BODY_DEPTH || body === null || typeof body !== "object") {
    return body;
  }
  if (Array.isArray(body)) {
    return body.map((item) => redactBody(item, depth + 1));
  }
  const prototype = Object.getPrototypeOf(body) as unknown;
  if (prototype !== Object.prototype && prototype !== null) {
    return body;
  }
  const out: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(body)) {
    out[name] =
      isSensitiveBodyKey(name) && value !== null && value !== undefined
        ? REDACTED
        : redactBody(value, depth + 1);
  }
  return out;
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
  const type = mediaType(headers);
  if (type === "multipart/form-data") return REDACTED;
  return type === "application/x-www-form-urlencoded"
    ? redactForm(body)
    : redactBody(body);
}

function mediaType(headers: Record<string, unknown> = {}): string {
  for (const [name, value] of Object.entries(headers)) {
    if (name.toLowerCase() === "content-type") {
      return String(value).split(";", 1)[0].trim().toLowerCase();
    }
  }
  return "";
}
