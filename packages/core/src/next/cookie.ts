/**
 * `cookie()`: the text of one `Set-Cookie` header, safe unless told
 * otherwise. Browsers drop a cookie that breaks their rules and say nothing,
 * so what they would drop is refused here. No error shows a value.
 */

import { FrameworkError } from "../diagnostics/framework-error.js";

/**
 * Options of {@link cookie}.
 * @public API
 */
export interface CookieOptions {
  /**
   * How long the browser keeps it, in **seconds** (Express counts
   * milliseconds). Left out, until the browser closes. `0` removes it.
   * Browsers keep none past 400 days.
   */
  maxAge?: number;
  /** The paths it is sent to. Defaults to `"/"`, all of them. */
  path?: string;
  /** Send it to this domain and its subdomains. Left out, to this host alone. */
  domain?: string;
  /** Hidden from the page's scripts. Defaults to `true`. */
  httpOnly?: boolean;
  /** Sent over HTTPS only. Defaults to `true`. */
  secure?: boolean;
  /**
   * Whether another site's requests carry it. `"lax"`, the default: only when
   * a link leads here. `"none"`: always, and needs `secure`.
   */
  sameSite?: "strict" | "lax" | "none";
  /** One jar for each site that embeds this one (CHIPS). Needs `secure`. */
  partitioned?: boolean;
}

/** A cookie's name: an HTTP token. */
const NAME = /^[\w!#$%&'*+.^`|~-]+$/;
/** Printable ASCII with no space and no `;`, from a slash on. */
const PATH = /^\/[!-:<-~]*$/;
const DOMAIN = /^\.?[\w-]+(\.[\w-]+)*$/;
const SAME_SITE = /^(strict|lax|none)$/;
/** Browsers drop a cookie whose name and value pass this many bytes. */
const MAX_SIZE = 4096;

/**
 * The text of one `Set-Cookie` header: `HttpOnly`, `Secure`, `SameSite=Lax`
 * and `Path=/` unless the options say otherwise. The value is
 * percent-encoded, and the handler's `cookies` gives it back as it was.
 *
 * It does not sign or encrypt: whoever has the cookie can read and change it.
 * For a session, use `@expressots/auth`, or send only a random id and keep the
 * rest on the server.
 *
 * @example
 * ```typescript
 * return Response.json(user, {
 *   headers: { "set-cookie": cookie("theme", "dark", { maxAge: 86400 }) },
 * });
 * // Two: headers: [["set-cookie", cookie("a", "1")], ["set-cookie", cookie("b", "2")]]
 * // Remove one: cookie("theme", "", { maxAge: 0 }), with the path and domain it was set with.
 * ```
 * @throws FrameworkError EXP4006 for what a browser would drop or misread.
 * @public API
 */
export function cookie(
  name: string,
  value: string,
  options: CookieOptions = {},
): string {
  const refuse = (what: string, fix: string): FrameworkError =>
    new FrameworkError(`cookie() cannot use ${what}.`, "EXP4006", {
      requestedBy: "cookie()",
      why: "browsers drop or misread it.",
      fix,
    });
  // Not shown: "session=<secret>" given as the name holds a value.
  if (typeof name !== "string" || !NAME.test(name))
    throw refuse(
      "its first argument as a name",
      "Use letters, digits, - and _ only. The value is the second argument.",
    );

  const { maxAge, path = "/", domain, sameSite = "lax", partitioned } = options;
  // Only a plain `false` turns these off, not a null or 0 that got here.
  const secure = options.secure !== false;
  const httpOnly = options.httpOnly !== false;

  let encoded: string | undefined;
  try {
    if (typeof value === "string") encoded = encodeURIComponent(value);
  } catch {
    // Half a surrogate pair. The error is left out, as every value is.
  }
  if (encoded === undefined)
    throw refuse(
      `the value given for ${name}`,
      "Give a string of whole characters: String(id), or JSON.stringify(data).",
    );
  if (name.length + encoded.length > MAX_SIZE)
    throw refuse(
      `the value given for ${name}: with the name it passes ${MAX_SIZE} bytes once encoded, and browsers drop it`,
      "Keep the data on the server and send its id.",
    );
  if (maxAge !== undefined && !(Number.isInteger(maxAge) && maxAge >= 0))
    throw refuse(
      `the maxAge given for ${name}`,
      "Give a whole number of seconds, such as 60 * 60 * 24; 0 removes the cookie.",
    );
  if (!PATH.test(path))
    throw refuse(
      `the path given for ${name}`,
      'Start it with "/", with no space, ";" or control character; percent-encode what is not ASCII.',
    );
  if (domain !== undefined && !DOMAIN.test(domain))
    throw refuse(
      `the domain given for ${name}`,
      'Give a host name alone, such as "example.com", or leave it out for this host.',
    );
  if (!SAME_SITE.test(sameSite))
    throw refuse(
      `the sameSite given for ${name}`,
      'Use "strict", "lax" or "none".',
    );

  // What browsers ask of these, prefixes in any case.
  const host = /^__host-/i.test(name);
  if (
    !secure &&
    (host || /^__secure-/i.test(name) || sameSite === "none" || partitioned)
  )
    throw refuse(
      `secure: false for ${name}`,
      'Leave secure out: names that start with __Host- or __Secure-, sameSite: "none" and partitioned need it.',
    );
  if (host && (path !== "/" || domain !== undefined))
    throw refuse(
      `a path or domain for ${name}`,
      "Leave both out, or drop the __Host- prefix, which keeps a cookie to one host and all its paths.",
    );

  return (
    `${name}=${encoded}; Path=${path}` +
    (domain === undefined ? "" : `; Domain=${domain}`) +
    (maxAge === undefined ? "" : `; Max-Age=${maxAge}`) +
    (httpOnly ? "; HttpOnly" : "") +
    (secure ? "; Secure" : "") +
    `; SameSite=${sameSite[0].toUpperCase()}${sameSite.slice(1)}` +
    (partitioned ? "; Partitioned" : "")
  );
}
