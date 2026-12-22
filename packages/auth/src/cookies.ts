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
 */
export const cookieName = (purpose: Purpose): string => `__Host-expressots-${purpose}`;

/** Browsers drop a cookie whose name and value pass 4096 bytes, silently. */
const MAX_COOKIE = 4096;

/** The seconds since the epoch, as JWTs and these cookies count time. */
export const now = (): number => Math.floor(Date.now() / 1000);

/** A cookie's raw value in a request, or `undefined`. */
export function readCookie(request: Request, purpose: Purpose): string | undefined {
  const header = request.headers.get("cookie");
  if (!header) return undefined;
  const start = `${cookieName(purpose)}=`;
  for (const pair of header.split(";")) {
    const cookie = pair.trimStart();
    if (cookie.startsWith(start)) return cookie.slice(start.length).trimEnd();
  }
  return undefined;
}

/** A `Set-Cookie` value. With no value, it deletes the cookie. */
export function setCookie(purpose: Purpose, value = "", maxAge = 0): string {
  return `${cookieName(purpose)}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;
}

/** Signs values with HMAC-SHA-256, and reads back only what it signed. */
export class CookieSigner {
  private key: CryptoKey | undefined;

  /** Takes the secret, once, at start. */
  async load(secret: string): Promise<void> {
    this.key = await crypto.subtle.importKey(
      "raw",
      utf8(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign", "verify"],
    );
  }

  /** The value, signed, for `maxAge` seconds; `undefined` when a browser would drop it. */
  async sign(purpose: Purpose, value: object, maxAge: number): Promise<string | undefined> {
    const payload = toBase64Url(JSON.stringify({ ...value, exp: now() + maxAge }));
    const signature = await crypto.subtle.sign(
      "HMAC",
      this.key as CryptoKey,
      utf8(`${purpose}.${payload}`),
    );
    const signed = `${payload}.${toBase64Url(new Uint8Array(signature))}`;
    return cookieName(purpose).length + signed.length > MAX_COOKIE ? undefined : signed;
  }

  /** What {@link sign} was given, or `undefined` when it is altered, expired or for another purpose. */
  async read(purpose: Purpose, signed: string): Promise<Record<string, unknown> | undefined> {
    const dot = signed.indexOf(".");
    if (dot < 0 || signed.length > MAX_COOKIE) return undefined;
    const payload = signed.slice(0, dot);
    const signature = fromBase64Url(signed.slice(dot + 1));
    if (!signature) return undefined;
    const valid = await crypto.subtle.verify(
      "HMAC",
      this.key as CryptoKey,
      signature,
      utf8(`${purpose}.${payload}`),
    );
    if (!valid) return undefined;
    const value = objectOf(payload);
    return value && (value.exp as number) > now() ? value : undefined;
  }
}
