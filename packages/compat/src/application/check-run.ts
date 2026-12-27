/**
 * Check runs: starting an application to learn whether it would start.
 *
 * `expressots check` runs the application's entry point with
 * `EXPRESSOTS_CHECK=1`. The application then does what it does at startup
 * up to the point of listening: it builds the container, runs its
 * configuration and resolves every controller with its dependencies. Then
 * it reports and exits, without opening a port. A wiring mistake shows up
 * as the same error a real start would raise, with the same code.
 *
 * The outcome goes to the exit status (0 passed, 1 failed) and, when
 * `EXPRESSOTS_CHECK_RESULT` names a file, to that file as JSON, so a tool
 * does not have to pick it out of the application's log output.
 */
import * as fs from "node:fs";
import {
  printedDevWarnings,
  type PrintedDevWarning,
} from "../diagnostics/dev-warning.js";
import {
  FrameworkError,
  type FrameworkErrorDetails,
} from "@expressots/core-v5/diagnostics";
import { getRouteRegistry } from "../provider/logger/logger.suggestions.js";

/**
 * What stopped a check run.
 * @public API
 */
export interface CheckFailure {
  /** The error's class name, e.g. `FrameworkError`. */
  name: string;
  /** First line of the message. */
  summary: string;
  /** The whole message. */
  message: string;
  /** Framework code, when the error carries one. */
  code?: string;
  /** Where the failure was triggered, e.g. the class that asked. */
  requestedBy?: string;
  /** The path of dependencies that led there, outermost first. */
  dependencyChain?: Array<string>;
  /** Why it happens. */
  why?: string;
  /** What to change. */
  fix?: string;
}

/**
 * A route a check run registered.
 * @public API
 */
export interface CheckedRoute {
  /** In capitals. `ALL` answers every method. */
  method: string;
  /** With the global prefix and the version. */
  path: string;
  /** The controller, where one is known to declare the route. */
  controller?: string;
  /** Its method that answers. */
  handler?: string;
}

/**
 * The outcome of a check run.
 * @public API
 */
export interface CheckResult {
  /** Whether the application got as far as it would before listening. */
  ok: boolean;
  /** Controllers resolved. */
  controllers?: number;
  /** Routes registered. */
  routes?: number;
  /** Providers registered. */
  providers?: number;
  /** Time the run took, in milliseconds. */
  durationMs?: number;
  /**
   * The run's warnings that have a code: development warnings, and those
   * logged in every environment (EXP4011, EXP4012, EXP4014, EXP4017). They do not fail it.
   */
  warnings?: Array<PrintedDevWarning>;
  /** The routes registered, in that order, where `EXPRESSOTS_CHECK_ROUTES` is `1`. */
  served?: Array<CheckedRoute>;
  /** What stopped the run, when `ok` is false. */
  error?: CheckFailure;
}

/**
 * Whether this process was started to check the application, not to
 * serve: `EXPRESSOTS_CHECK` is `1` or `true`.
 *
 * @public API
 */
export function isCheckRun(): boolean {
  const value = process.env.EXPRESSOTS_CHECK?.trim().toLowerCase();
  return value === "1" || value === "true";
}

/**
 * Describe an error as a check failure, keeping the structured details
 * of a framework error.
 *
 * @param error - What was thrown.
 * @public API
 */
export function describeCheckFailure(error: unknown): CheckFailure {
  if (!(error instanceof Error)) {
    const text = String(error);
    return { name: "Error", summary: text.split("\n")[0], message: text };
  }
  const carried = error as Error & {
    code?: unknown;
    details?: FrameworkErrorDetails;
  };
  const details = carried.details ?? {};
  return {
    name: error.name,
    summary: error.message.split("\n")[0],
    message: error.message,
    ...(typeof carried.code === "string" && { code: carried.code }),
    ...(details.requestedBy && { requestedBy: details.requestedBy }),
    ...(details.dependencyChain?.length && {
      dependencyChain: [...details.dependencyChain],
    }),
    ...(details.why && { why: details.why }),
    ...(details.fix && { fix: details.fix }),
  };
}

/** Where the decorators of adapter-express keep the routes of a controller. */
export const CONTROLLER_KEY = "inversify-express-utils:controller";
const METHOD_KEY = "inversify-express-utils:controller-method";

interface RouteMetadata {
  path: string;
  version?: string | number;
}
type MethodMetadata = RouteMetadata & { method: string; key: string };

/**
 * The routes in the registry, each with the method that declares it. Two
 * that declare the same one are not told apart: the route has no handler then.
 */
function servedRoutes(): Array<CheckedRoute> {
  const joined = (...parts: Array<string | number | undefined>): string =>
    parts.join("/").split("/").filter(Boolean).join("/");
  const controllers = (Reflect.getMetadata(CONTROLLER_KEY, Reflect) ??
    []) as Array<RouteMetadata & { target: NewableFunction }>;
  const declared = controllers.flatMap(({ target, path, version }) => {
    const own = Reflect.getOwnMetadata(METHOD_KEY, target) ?? [];
    const inherited =
      Reflect.getMetadata(METHOD_KEY, Object.getPrototypeOf(target)) ?? [];
    return [...own, ...inherited].map((one: MethodMetadata) => ({
      method: one.method.toUpperCase(),
      path: joined(one.version || version, path, one.path),
      controller: target.name,
      handler: one.key,
    }));
  });
  return getRouteRegistry()
    .getAll()
    .map(({ method, path, fullPath = path }) => {
      const [first, ...others] = declared.filter(
        (one) => one.method === method && one.path === joined(path),
      );
      return {
        method,
        path: fullPath,
        ...(first &&
          others.length === 0 && {
            controller: first.controller,
            handler: first.handler,
          }),
      };
    });
}

let reported = false;

/**
 * Record the outcome of a check run in the file `EXPRESSOTS_CHECK_RESULT`
 * names. Does nothing when the variable is unset. The first outcome
 * recorded is the one kept: a failure is reported where it is caught, and
 * may be caught again further out. The development warnings printed until
 * then are added to it, and to a passing one the routes registered, when
 * `EXPRESSOTS_CHECK_ROUTES` is `1`.
 *
 * @param result - The outcome.
 * @public API
 */
export function reportCheckResult(result: CheckResult): void {
  if (reported) return;
  reported = true;

  const file = process.env.EXPRESSOTS_CHECK_RESULT;
  if (!file) return;
  const warnings = printedDevWarnings();
  try {
    const isAsked = process.env.EXPRESSOTS_CHECK_ROUTES === "1";
    fs.writeFileSync(
      file,
      JSON.stringify({
        ...result,
        ...(warnings.length > 0 && { warnings }),
        ...(result.ok && isAsked && { served: servedRoutes() }),
      }),
    );
  } catch {
    // Whoever asked for the file finds it missing and says so; the exit
    // status still carries the outcome.
  }
}

/**
 * Record a framework error that ended the process before `bootstrap()` could
 * report it: a decorator that stops the file it is in, as EXP4009 does.
 * Watching changes nothing about how the process ends.
 *
 * @internal
 */
export function reportEscapedError(error: unknown): void {
  if (error instanceof FrameworkError) {
    reportCheckResult({ ok: false, error: describeCheckFailure(error) });
  }
}

if (isCheckRun()) process.on("uncaughtExceptionMonitor", reportEscapedError);

/**
 * Forget that an outcome was recorded.
 * @internal For tests.
 */
export function resetCheckReport(): void {
  reported = false;
}
