import type { Request } from "express";
import { Logger } from "../provider/logger/logger.provider.js";
import {
  messageOf,
  problemInstance,
  statusOfError,
  unreadableRequest,
} from "./problem.js";

/**
 * Log a request that is answered with a fixed text, as a body that the parser
 * refuses is: the answer does not say what the error was. It is a warning, as
 * the application did not fail. Any other error is not logged here. The error's
 * other members stay out: the parser puts the whole body into one of them.
 *
 * @param error - The error that was answered.
 * @param req - The request. One written by hand for a unit test may be missing.
 * @param context - The name the log line carries.
 * @internal
 */
export function logRefusedRequest(
  error: unknown,
  req: Request | undefined,
  context: string = "error-handler",
): void {
  if (unreadableRequest(error) === undefined) return;
  const path = problemInstance(req?.originalUrl || req?.url);
  const { type, stack } = error as { type?: unknown; stack?: unknown };
  // A logger of its own: one that is kept groups warnings, without their data.
  new Logger().warn(
    ["Refused", req?.method, path, "with", statusOfError(error)]
      .filter(Boolean)
      .join(" "),
    context,
    { type, message: messageOf(error), stack },
  );
}
