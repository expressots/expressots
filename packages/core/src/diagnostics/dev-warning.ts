import { Logger } from "../provider/logger/logger.provider.js";
import type { FrameworkErrorCode } from "./error-codes.js";
import {
  formatFrameworkError,
  type FrameworkErrorDetails,
} from "./framework-error.js";

/**
 * The text of a development warning.
 * @public API
 */
export interface DevWarningText {
  /** First line: what was noticed. */
  summary: string;
  /** Why it happens and what to change. */
  details?: FrameworkErrorDetails;
}

/** A printed warning as data, in the form `expressots check --json` gives it. */
export type PrintedDevWarning = {
  code: FrameworkErrorCode;
  summary: string;
} & FrameworkErrorDetails;

/** Warnings already printed, by `code:key`. */
const printed = new Map<string, PrintedDevWarning>();

/**
 * Whether development warnings are printed.
 *
 * They are off in production (`NODE_ENV=production`) and when
 * `EXPRESSOTS_DEV_WARNINGS` is `off`, `false` or `0`.
 *
 * @public API
 */
export function devWarningsEnabled(): boolean {
  if (process.env.NODE_ENV === "production") return false;
  const setting = process.env.EXPRESSOTS_DEV_WARNINGS?.trim().toLowerCase();
  return setting !== "off" && setting !== "false" && setting !== "0";
}

/**
 * Print a development warning, once.
 *
 * A development warning reports a case where the framework accepts the
 * program and does less than the source says: the program runs, so there
 * is no error to raise, and the cause is somewhere other than where the
 * symptom shows. It carries a code from the catalogue and says what to
 * change, in the same layout as a framework error:
 *
 * ```text
 * @body() is undefined in UserController.create, but the request carried a body.
 *   Why: no body parser handled it.
 *   Fix: call this.Middleware.parse() in configureServices().
 *   Code: EXP2001
 * ```
 *
 * Each warning is printed once per process for its `code` and `key`, so a
 * check on the request path costs one set lookup after the first time.
 * The text is built only when it will be printed.
 *
 * @param code - Code from the catalogue.
 * @param describe - Builds the text of the warning.
 * @param key - Tells apart occurrences that each deserve their own
 *   warning, e.g. a handler's name. Leave out for once per process.
 * @returns Whether the warning was printed.
 * @public API
 */
export function devWarning(
  code: FrameworkErrorCode,
  describe: () => DevWarningText,
  key: string = "",
): boolean {
  const id = `${code}:${key}`;
  if (printed.has(id) || !devWarningsEnabled()) return false;

  const { summary, details } = describe();
  printed.set(id, { code, summary, ...details });
  new Logger().warn(
    formatFrameworkError(summary, code, details),
    "dev-warning",
  );
  return true;
}

/**
 * The warnings printed so far, for the outcome of a check run.
 * @internal
 */
export function printedDevWarnings(): Array<PrintedDevWarning> {
  return [...printed.values()];
}

/**
 * Forget which warnings were printed, so each can print again.
 * @internal For tests.
 */
export function resetDevWarnings(): void {
  printed.clear();
}
