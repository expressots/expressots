import { startupWarning } from "../diagnostics/dev-warning.js";
import { listNames } from "../utils/list-names.js";
import type { SecurityConfig } from "./middleware-config.js";
import type { UnnamedOrigin } from "./safe-cors-options.js";

/** What the application goes without when a package is not installed. */
const PROTECTIONS = {
  helmet: { setting: "headers", now: "responses have no security headers" },
  cors: { setting: "cors", now: "the CORS settings are not applied" },
  "express-rate-limit": {
    setting: "rateLimit",
    now: "requests are not limited",
  },
} as const;

/** A package `security()` takes a protection from. */
export type ProtectionPackage = keyof typeof PROTECTIONS;

/** Packages already named: each is named once per process. */
const named = new Set<ProtectionPackage>();

/** Whether `security()` takes a protection from this package. */
export function isProtectionPackage(name: string): name is ProtectionPackage {
  return name in PROTECTIONS;
}

/**
 * Warn, in every environment, that middleware the application asks for is
 * not applied because its package is not installed (EXP4011).
 *
 * @param packages - The packages that were not found.
 * @internal
 */
export function warnOfMissingPackages(
  packages: ReadonlyArray<ProtectionPackage>,
): void {
  const missing = packages.filter((name) => !named.has(name));
  if (missing.length === 0) return;
  for (const name of missing) named.add(name);

  startupWarning(
    "EXP4011",
    () => ({
      summary: `${listNames(missing)} ${missing.length === 1 ? "is" : "are"} not installed, so ${listNames(missing.map((name) => PROTECTIONS[name].now))}.`,
      details: {
        why: `this.Middleware.security(), or a preset, asks for ${missing.length === 1 ? "it" : "them"}, and looks from the folder the application was started in, ${process.cwd()}, and from its entry file.`,
        fix: `run npm install ${missing.join(" ")} in the application's folder, or write ${missing.map((name) => `${PROTECTIONS[name].setting}: false`).join(", ")} in security if this is meant.`,
      },
    }),
    missing.join(),
  );
}

/**
 * Forget which packages were named, so each can be named again.
 * @internal
 */
export function forgetMissingPackages(): void {
  named.clear();
}

/**
 * Warn, in every environment, that other websites are refused only because
 * the application named none (EXP4021).
 *
 * @param unnamed - Whether `origin` was left out, or the value it had.
 * @internal
 */
export function warnOfUnnamedOrigins(unnamed: UnnamedOrigin): void {
  const isLeftOut = unnamed === "left out";
  const given = isLeftOut
    ? "no cors.origin, and since 5.0 that allows no other origin"
    : `a cors.origin that is ${unnamed}, for example because an environment variable is ${unnamed === "an empty string" ? "empty" : "not set"}, and that allows no other origin`;

  startupWarning("EXP4021", () => ({
    summary:
      "Browsers refuse other websites the answers of this application: no CORS origin is named.",
    details: {
      why: `this.Middleware.security(), or a preset, was given ${given}. Pages of the application's own origin, and callers that are not browsers, are not affected.`,
      fix: `${isLeftOut ? "" : "give the variable its value, or "}name the websites, in the call that is there: this.Middleware.security({ cors: { origin: ["https://app.example.com"] } }), or for a preset this.Middleware.applyPreset("api", { security: { cors: { origin: ["https://app.example.com"] } } }). In place of security("api"), add rateLimit: true to keep its limit. If no other website calls the application, write cors: false there.`,
    },
  }));
}

/**
 * Warn, in every environment, that `csrf` does nothing (EXP4012).
 *
 * @param csrf - The option as it was given to `security()`.
 * @internal
 */
export function warnOfCsrfOption(csrf: SecurityConfig["csrf"]): void {
  if (!csrf || (typeof csrf === "object" && csrf.enabled === false)) return;

  startupWarning("EXP4012", () => ({
    summary:
      "The csrf option of security() does nothing: requests are not checked for CSRF.",
    details: {
      why: "ExpressoTS has no CSRF protection of its own, and nothing reads the option.",
      fix: "add a CSRF package with this.Middleware.add(), or set cookies with SameSite and check the Origin header of requests that change data. Then remove csrf.",
    },
  }));
}
