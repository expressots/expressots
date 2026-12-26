import { FrameworkError } from "../diagnostics/framework-error.js";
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
 * CORS options under which credentials are only ever allowed together with
 * origins the application chose.
 *
 * With no origin set, credentials are dropped. A function as origin decides
 * for itself, per request.
 *
 * @param options - What the application or a preset asked for.
 * @returns The options to give to the `cors` package.
 * @throws FrameworkError EXP4005 when credentials are asked for together
 *   with an origin setting that accepts every origin.
 * @internal
 */
export function safeCorsOptions<T>(options: T): T {
  if (typeof options !== "object" || options === null) return options;

  const { origin, credentials } = options as CorsOptions;
  if (!credentials || typeof origin === "function") return options;
  if (!origin) return { ...options, credentials: false };

  if (origin === "*" || allowsAnyOrigin(origin)) {
    throw new FrameworkError(
      "CORS is configured to allow credentials for any origin.",
      "EXP4005",
      {
        why: "the origin setting accepts every origin, and credentials: true may only be used with origins you trust.",
        fix: 'list the allowed origins: cors: { origin: ["https://app.example.com"], credentials: true }. If the API needs no cookies from other sites, remove credentials: true instead. In the overrides of a preset, security replaces the preset\'s: add rateLimit: { windowMs: 60_000, max: 100 } to keep a rate limit.',
      },
    );
  }
  return options;
}
