/**
 * Signed cookies: the only state this package keeps, so nothing grows in
 * the process and any instance can answer any request.
 */

import { fromBase64Url, objectOf, toBase64Url, utf8 } from "./encoding.js";

/** What a cookie is for. It is signed with the value, so one never passes for another. */
export type Purpose = "signin" | "session";

/**
 * `__Host-`: the browser takes the cookie only when it is `Secure`, for the
 * whole host and set by this host, so a sibling subdomain cannot plant one.
 * A sign-in's cookie is named by its state too, so two tabs can each have one.
 */
export const cookieName = (purpose: Purpose, state = ""): string =>
  `__Host-expressots-${purpose}${state && `-${state.slice(0, 12)}`}`;

/** Browsers drop a cookie whose name and value pass 4096 bytes, silently. */
const MAX_COOKIE = 4096;

/** The seconds since the epoch, as JWTs and these cookies count time. */
export const now = (): number => Math.floor(Date.now() / 1000);

/**
 * A request's cookies whose names start with `start`, as [name, raw value],
 * oldest first. Split as v5's `cookies` is: RFC 6265 puts "; " between two,
 * and any other space is part of the name.
 */
export function cookiesOf(request: Request, start: string): Array<[string, string]> {
  const found: Array<[string, string]> = [];
  for (const cookie of (request.headers.get("cookie") ?? "").split(/; */)) {
    const equals = cookie.indexOf("=");
    if (equals > 0 && cookie.startsWith(start))
      found.push([cookie.slice(0, equals), cookie.slice(equals + 1).trimEnd()]);
  }
  return found;
}

/** A cookie's raw value in a request, or `undefined`. */
export const readCookie = (request: Request, name: string): string | undefined =>
  cookiesOf(request, `${name}=`)[0]?.[1];

/** A `Set-Cookie` value. With no value, it deletes the cookie. */
export function setCookie(name: string, value = "", maxAge = 0): string {
  return `${name}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;
}

/** Signs values with HMAC-SHA-256, and reads back only what it signed. */
export class CookieSigner {
  private keys: ReadonlyArray<CryptoKey> = [];
  private origin = "";

  /**
   * Takes the secrets, once, at start. The first signs; any of them verifies,
   * so an old one can stay for a while. The origin is signed too: a cookie of
   * one deployment is nothing to another that shares the secret.
   */
  async load(secrets: ReadonlyArray<string>, origin: string): Promise<void> {
    this.origin = origin;
    this.keys = await Promise.all(
      secrets.map((secret) =>
        crypto.subtle.importKey("raw", utf8(secret), { name: "HMAC", hash: "SHA-256" }, false, [
          "sign",
          "verify",
        ]),
      ),
    );
  }

  /** What is signed. Neither an origin nor a purpose holds a space, so no two inputs read alike. */
  private input(purpose: Purpose, payload: string): Uint8Array {
    return utf8(`${this.origin} ${purpose} ${payload}`);
  }

  /** The value, signed, for `maxAge` seconds; `undefined` when a browser would drop it. */
  async sign(purpose: Purpose, value: object, maxAge: number): Promise<string | undefined> {
    const payload = toBase64Url(JSON.stringify({ ...value, exp: now() + maxAge }));
    const signature = await crypto.subtle.sign("HMAC", this.keys[0], this.input(purpose, payload));
    const signed = `${payload}.${toBase64Url(new Uint8Array(signature))}`;
    // 13 for the state in a sign-in cookie's name.
    return cookieName(purpose).length + 13 + signed.length > MAX_COOKIE ? undefined : signed;
  }

  /** What {@link sign} was given, or `undefined` when it is altered, expired or for another purpose. */
  async read(purpose: Purpose, signed: string): Promise<Record<string, unknown> | undefined> {
    const dot = signed.indexOf(".");
    // Longer than any browser keeps: refused before it is hashed.
    if (dot < 0 || signed.length > MAX_COOKIE) return undefined;
    const payload = signed.slice(0, dot);
    const signature = fromBase64Url(signed.slice(dot + 1));
    if (!signature) return undefined;
    const input = this.input(purpose, payload);
    let valid = false;
    for (const key of this.keys)
      if ((valid = await crypto.subtle.verify("HMAC", key, signature, input))) break;
    if (!valid) return undefined;
    const value = objectOf(payload);
    return value && (value.exp as number) > now() ? value : undefined;
  }
}
