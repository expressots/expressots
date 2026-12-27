// The answer to an error when the application registered no error
// handler.
//
// Express then answers with an HTML page. That is the least useful thing to
// hand an API client or an agent, and it is what a new application would get
// when it never calls `setErrorHandler()`.

import type { ErrorRequestHandler, NextFunction, Request, Response } from "express";
import {
  devWarning,
  isProductionEnvironment,
  logRefusedRequest,
  problemFromError,
  problemInstance,
  sendProblem,
  setRefusalHeaders,
  isWithheld,
  statusOfError,
  type Logger,
} from "@expressots/core";
import { SERVERLESS_HOST_SETTING } from "../micro-api/serverless/serverless-app.js";

/**
 * Whether the request is served in production. The application's own
 * setting and the environment are both asked: either one saying production
 * is enough to keep what an unexpected error says out of the answer. A Cloudflare Worker with no
 * `NODE_ENV` is production (see `isProductionEnvironment`).
 */
function inProduction(req: Request): boolean {
  return req.app?.get?.("env") === "production" || isProductionEnvironment();
}

/**
 * Whether somebody after this handler answers the error in production: a
 * serverless adapter, or an application this one is mounted in.
 */
function isAnsweredNext(app: Request["app"] | undefined): boolean {
  return (
    !app?.get ||
    Boolean(app.get(SERVERLESS_HOST_SETTING)) ||
    Boolean((app as { parent?: unknown }).parent)
  );
}

/**
 * Create the error handler used when the application registered none.
 *
 * It answers with a problem document (`application/problem+json`), the one of
 * `setErrorHandler({ problemJson: true })`: an unexpected error has a fixed
 * `detail` in production. Outside production the answer says what failed and
 * where: the error's message as `detail` and its stack trace as `stack`. An
 * error with a 5xx status, or whose text is kept out of the answer, is logged
 * through the framework's logger, so it reaches the log in the log's own format.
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
    const production = inProduction(req);
    if (res.headersSent || (production && isAnsweredNext(req.app))) {
      setRefusalHeaders(res, statusOfError(error));
      next(error);
      return;
    }

    const path = problemInstance(req.originalUrl || req.url);
    try {
      const problem = problemFromError(error, {
        instance: path,
        exposeUnexpected: !production,
        includeStack: !production,
      });
      sendProblem(res, problem);

      if (problem.status >= 500 || isWithheld(error, production)) {
        logger.error(`Unhandled error in ${req.method} ${path ?? ""}`, context, error);
      } else {
        logRefusedRequest(error, req, context);
      }
    } catch (failure) {
      next(failure);
      return;
    }

    if (production) return;
    devWarning("EXP2002", () => ({
      summary: "No error handler is registered, so the framework answered an error itself.",
      details: {
        why: "the answer is a problem document (application/problem+json). In production it leaves out the stack, and what an unexpected error says.",
        fix: `handle the error in the route, or call ${register}, which gives refused requests (validation, guards) this format too.`,
      },
    }));
  };
}

/**
 * Create the handler for an error of a request that is answered already: a
 * guard that refuses, or a handler that fails, after an interceptor gave up
 * waiting and answered 408. Express would close the connection, which is there
 * to end an answer that broke off. This one is complete, and the client may
 * have sent its next request on the same connection.
 *
 * It comes after the application's own error handler.
 */
export function createLateErrorHandler(logger: Logger): ErrorRequestHandler {
  return (error: unknown, req: Request, res: Response, next: NextFunction): void => {
    if (!res.writableEnded) return next(error);
    if (statusOfError(error) < 500) return;
    const path = problemInstance(req.originalUrl || req.url) ?? "";
    logger.error(`Error in ${req.method} ${path}, already answered`, "adapter-express", error);
  };
}
