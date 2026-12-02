/**
 * Credential redaction for recorded HTTP exchanges.
 *
 * Recorded exchanges are written to `.studio/studio.db` and sent to every
 * connected Studio client. Credentials have no place in either, so the
 * values of credential-bearing headers and of all cookies are replaced
 * before an exchange is stored.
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

/** Whether a header name carries a credential. */
export function isSensitiveHeader(name: string): boolean {
  return SENSITIVE_HEADERS.has(name.toLowerCase());
}

/** Whether a stored value is the redaction placeholder. */
export function isRedacted(value: unknown): boolean {
  return value === REDACTED;
}

/**
 * Copy of `headers` with credential values replaced. Header names are
 * kept, so it stays visible that the request was authenticated.
 */
export function redactHeaders<T>(
  headers: Record<string, T>,
): Record<string, T | string> {
  const out: Record<string, T | string> = {};
  for (const [name, value] of Object.entries(headers)) {
    out[name] = isSensitiveHeader(name) ? REDACTED : value;
  }
  return out;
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

/** Whether a JSON property name carries a credential. */
export function isSensitiveBodyKey(name: string): boolean {
  const key = name.toLowerCase().replace(/[^a-z0-9]/g, "");
  return (
    SENSITIVE_BODY_KEYS.has(key) ||
    SENSITIVE_BODY_SUFFIXES.some((suffix) => key.endsWith(suffix))
  );
}

/** Nesting depth past which a body is recorded as it is. */
const MAX_BODY_DEPTH = 32;

/**
 * Copy of a parsed JSON body with credential values replaced, at any
 * depth. Only plain objects and arrays are walked; a string body (form
 * data, text) is returned untouched because its fields cannot be told
 * apart reliably.
 */
export function redactBody(body: unknown, depth: number = 0): unknown {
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
