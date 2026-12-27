import { AppError } from "../error/app-error.js";
import { problemInstance } from "../error/problem.js";
import { Logger } from "../provider/logger/logger.provider.js";
import { GuardResult, type GuardContext } from "./guard.interface.js";

/**
 * Refuse a request and log why: with 401 when the caller is not authenticated,
 * and with the default 403, "Access denied", when it is. The client is not told
 * which role or permission it lacks; the developer finds it in the log.
 *
 * @param context - The guard's context.
 * @param guard - Name of the guard, for the log line.
 * @param reason - What the guard asked for.
 * @param level - `error` when the check itself failed.
 * @internal
 */
export async function refuse(
  context: GuardContext,
  guard: string,
  reason: string,
  level: "warn" | "error" = "warn",
): Promise<GuardResult> {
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
  return (await context.principal.isAuthenticated())
    ? GuardResult.deny()
    : GuardResult.deny(AppError.unauthorized("Authentication required"));
}
