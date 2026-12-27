import { FrameworkError } from "@expressots/core-v5/diagnostics";
import type { CorsOptions } from "./interfaces/cors.interface.js";

/** Origins no allow list names: a pattern that matches one matches any. */
const UNLISTED_ORIGINS = [
  "https://unlisted-origin.invalid",
  "http://unlisted-origin.invalid",
];

/** Whether the `cors` package would accept every origin for this value. */
function allowsAnyOrigin(origin: unknown): boolean {
  if (typeof origin === "string") return false;
  if (Array.isArray(origin)) return origin.some(allowsAnyOrigin);
  if (origin instanceof RegExp) {
    // A copy: test() on a global pattern moves its lastIndex.
    const pattern = new RegExp(origin.source, origin.flags.replace("g", ""));
    return UNLISTED_ORIGINS.some((unlisted) => pattern.test(unlisted));
  }
  return Boolean(origin);
}

/**
 * Whether CORS options say which origins are allowed, be it every one or none.
 * Without an `origin` of its own, the `cors` package would take an object for
 * every origin. A function gives the options per request, so it says it too.
 */
function namesOrigins(options: unknown): boolean {
  if (typeof options === "function") return true;
  return (
    typeof options === "object" &&
    options !== null &&
    Object.prototype.hasOwnProperty.call(options, "origin")
  );
}

/** Why CORS options name no origin. */
export type UnnamedOrigin =
  "left out" | "undefined" | "null" | "an empty string";

/**
 * Why no other origin is allowed, where the application may not know it: the
 * `origin` is left out, or has no value, as from an environment variable that
 * is not set. `false` and an empty list are written on purpose.
 *
 * @returns Nothing when the options say which origins are allowed.
 * @internal
 */
export function unnamedOrigin(options: unknown): UnnamedOrigin | undefined {
  if (!namesOrigins(options)) return "left out";
  if (typeof options === "function") return undefined;
  const { origin } = options as { origin?: unknown };
  if (origin === undefined) return "undefined";
  if (origin === null) return "null";
  return origin === "" ? "an empty string" : undefined;
}

/**
 * CORS options under which other origins are only allowed when the
 * application named them, and credentials only together with those.
 *
 * With no origin named, none is allowed: an empty list, and not `false`, for
 * which the `cors` package would no longer answer `OPTIONS`. With a falsy
 * origin, credentials are dropped. A function as origin decides for itself,
 * per request.
 *
 * @param options - What the application or a preset asked for.
 * @returns The options to give to the `cors` package.
 * @throws FrameworkError EXP4005 when credentials are asked for together
 *   with an origin setting that accepts every origin.
 * @internal
 */
export function safeCorsOptions<T>(options: T): T {
  if (!namesOrigins(options)) {
    return { ...options, origin: [], credentials: false };
  }
  if (typeof options === "function") return options;

  const { origin, credentials } = options as CorsOptions;
  if (!credentials || typeof origin === "function") return options;
  if (!origin) return { ...options, credentials: false };

  if (origin === "*" || allowsAnyOrigin(origin)) {
    throw new FrameworkError(
      "CORS is configured to allow credentials for any origin.",
      "EXP4005",
      {
        why: "the origin setting accepts every origin, and credentials: true may only be used with origins you trust.",
        fix: 'list the allowed origins: cors: { origin: ["https://app.example.com"], credentials: true }. If the API needs no cookies from other sites, remove credentials: true instead.',
      },
    );
  }
  return options;
}
