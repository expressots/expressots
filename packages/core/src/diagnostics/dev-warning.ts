import * as diagnosticsChannel from "node:diagnostics_channel";
import { setDevWarning } from "../di/planning/undecorated_parameter.js";
import { setLateErrorLog } from "../di/utils/late_error.js";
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

  const text = remember(id, code, describe);
  new Logger().warn(text, "dev-warning");
  return true;
}

setDevWarning(devWarning);
setLateErrorLog((what, error) => new Logger().error(what, "container", error));

/**
 * Log, once, that the application runs without something its author asked
 * for, such as a protection whose package is not installed.
 *
 * Unlike {@link devWarning} it is logged in every environment, and
 * `EXPRESSOTS_DEV_WARNINGS=off` does not turn it off: it tells whoever runs
 * the application what is missing there, and the environment it matters in is
 * production. Its fix has to say how to end it, by a change or by a setting
 * that says it is meant.
 * `LOG_LEVEL` and the log format apply as they do to any line.
 *
 * It is logged once per process for its `code` and `key`: a test run too,
 * where every test file loads the framework again.
 *
 * @param code - Code from the catalogue.
 * @param describe - Builds the text of the warning.
 * @param key - Tells apart occurrences that each deserve their own warning.
 * @returns Whether the warning was logged.
 * @public API
 */
export function startupWarning(
  code: FrameworkErrorCode,
  describe: () => DevWarningText,
  key: string = "",
): boolean {
  const id = `${code}:${key}`;
  if (printed.has(id)) return false;

  const text = remember(id, code, describe);
  if (process.env.NODE_ENV === "test" && loggedByAnotherTestFile(id)) {
    return false;
  }
  new Logger().warn(text, "startup-warning");
  return true;
}

/** Keep a warning for the outcome of a check run, and return its text. */
function remember(
  id: string,
  code: FrameworkErrorCode,
  describe: () => DevWarningText,
): string {
  const { summary, details } = describe();
  printed.set(id, { code, summary, ...details });
  return formatFrameworkError(summary, code, details);
}

/**
 * Whether another copy of this module has logged the warning, and mark it as
 * logged. Jest loads modules, globals and `process` anew for every test file;
 * Node's named channels are what the files of one process share.
 */
function loggedByAnotherTestFile(id: string): boolean {
  const channel = channelOf(id);
  if (diagnosticsChannel.hasSubscribers(channel)) return true;
  diagnosticsChannel.subscribe(channel, mark);
  return false;
}

const channelOf = (id: string): string => `expressots:startup-warning:${id}`;

/** Subscribed only so that the channel says it was logged. */
const mark = (): void => {};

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
  for (const id of printed.keys()) {
    diagnosticsChannel.unsubscribe(channelOf(id), mark);
  }
  printed.clear();
}
