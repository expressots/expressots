import { problemInstance } from "../error/problem.js";
import { Logger } from "../provider/logger/logger.provider.js";
import { GuardResult, type GuardContext } from "./guard.interface.js";

/**
 * Refuse a request with the default 403, "Access denied", and log why. The
 * client is not told which role or permission it lacks; the developer finds
 * it in the log.
 *
 * @param context - The guard's context.
 * @param guard - Name of the guard, for the log line.
 * @param reason - What the guard asked for.
 * @param level - `error` when the check itself failed.
 * @internal
 */
export function refuse(
  context: GuardContext,
  guard: string,
  reason: string,
  level: "warn" | "error" = "warn",
): GuardResult {
  const { request, container } = context;
  const path = problemInstance(request?.originalUrl || request?.url) ?? "";
  // A context written by hand for a unit test may have no container.
  const logger = container?.isBound?.(Logger)
    ? container.get(Logger)
    : new Logger();
  logger[level](
    `${guard} refused ${request?.method} ${path}: ${reason}`,
    "authorization",
  );
  return GuardResult.deny();
}
