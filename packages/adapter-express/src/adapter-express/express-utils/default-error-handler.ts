// The answer to an error when the application registered no error
// handler.
//
// Express then answers with an HTML page, which outside production holds
// the stack trace as entity-encoded text. That is the least useful thing
// to hand an API client or an agent, and it is what a new application
// gets when it never calls `setErrorHandler()`.

import type { ErrorRequestHandler, NextFunction, Request, Response } from "express";
import {
  devWarning,
  isProductionEnvironment,
  problemFromError,
  problemInstance,
  sendProblem,
  setRefusalHeaders,
  statusOfError,
  type Logger,
} from "@expressots/core";

/**
 * Whether the request is served in production. The application's own
 * setting and the environment are both asked: either one saying production
 * is enough to leave the response as it was. A Cloudflare Worker with no
 * `NODE_ENV` is production (see `isProductionEnvironment`).
 */
function inProduction(req: Request): boolean {
  return req.app?.get?.("env") === "production" || isProductionEnvironment();
}

/**
 * Create the error handler used when the application registered none.
 *
 * Outside production it answers with a problem document
 * (`application/problem+json`) that says what failed and where: the
 * error's message as `detail` and its stack trace as `stack`, the same
 * information Express put on its HTML page. An error with a 5xx status is
 * logged through the framework's logger, so it reaches the log in the
 * log's own format.
 *
 * In production Express answers as before, with the headers of a refusal
 * added to a 401 and a 403. That default changes in 5.0.0.
 *
 * @param logger - Where an unexpected error is logged.
 * @param options - What differs between the two kinds of application:
 *   the call that registers a handler, and the name the log line carries.
 * @returns An Express error-handling middleware.
 */
export function createDefaultErrorHandler(
  logger: Logger,
  options: { register?: string; context?: string } = {},
): ErrorRequestHandler {
  const register =
    options.register ??
    "this.Middleware.setErrorHandler({ problemJson: true }) in configureServices()";
  const context = options.context ?? "adapter-express";

  return (error: unknown, req: Request, res: Response, next: NextFunction): void => {
    if (res.headersSent || inProduction(req)) {
      setRefusalHeaders(res, statusOfError(error));
      next(error);
      return;
    }

    const path = problemInstance(req.originalUrl || req.url);
    try {
      const problem = problemFromError(error, {
        instance: path,
        exposeUnexpected: true,
        includeStack: true,
      });
      sendProblem(res, problem);

      if (problem.status >= 500) {
        logger.error(`Unhandled error in ${req.method} ${path ?? ""}`, context, error);
      }
    } catch (failure) {
      next(failure);
      return;
    }

    devWarning("EXP2002", () => ({
      summary: "No error handler is registered, so the framework answered an error itself.",
      details: {
        why: "outside production it answers with a problem document (application/problem+json). In production it does not: the response there is still Express's HTML error page.",
        fix: `call ${register} to answer errors with a problem document in every environment.`,
      },
    }));
  };
}
