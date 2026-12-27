import { NextFunction, Request, Response } from "express";
import { Logger } from "../provider/logger/logger.provider.js";
import { AppError } from "./app-error.js";
import { isProductionEnvironment } from "./environment.js";
import { logRefusedRequest } from "./log-refused.js";
import {
  ensureJsonType,
  isRefusedRequest,
  isWithheld,
  problemInstance,
  problemFromError,
  sendProblem,
  setRefusalHeaders,
  unreadableRequest,
} from "./problem.js";
import { StatusCode } from "./status-code.js";
import { beautifyStackTrace } from "./utils.js";

/** A response written by hand for a unit test may have no request. */
function logUnhandled(error: unknown, req: Request | undefined): void {
  const path = problemInstance(req?.originalUrl || req?.url);
  new Logger().error(
    ["Unhandled error in", req?.method, path].filter(Boolean).join(" "),
    "error-handler",
    error,
  );
}

/**
 * errorHandler is a custom Express error-handling middleware function.
 * It sets the status code, and sends a JSON response containing the status code and error message.
 * A request that middleware refused, as the body parser does with a broken or a too large body, is answered with its 4xx status.
 * Any other error that is no `AppError` is answered with a 500 without its message, whatever status it carries.
 * What is answered with a 5xx is logged, and so is what the body parser refused, whose answer has a fixed text.
 * @param error - An instance of IAppError containing error details.
 * @param res - The Express response object.
 * @param next - The Express next function for passing control to the next middleware function.
 * @param showStackTrace - A boolean value indicating whether to show the stack trace in the response.
 */
function defaultErrorHandler(
  error: Error,
  res: Response,
  next: NextFunction,
  showStackTrace: boolean = false,
): void {
  try {
    const refused = !(error instanceof AppError) && isRefusedRequest(error);
    ensureJsonType(res, "application/json");
    if (error instanceof AppError) {
      setRefusalHeaders(res, error.statusCode);
      res.status(error.statusCode).json({
        code: error.statusCode,
        error: error.message,
      });
    } else if (refused) {
      // The text of a problem document: a fixed one for what the parser refused.
      const { status, detail } = problemFromError(error);
      setRefusalHeaders(res, status);
      res.status(status).json({ code: status, error: detail });
    } else {
      res.status(StatusCode.InternalServerError).json({
        code: StatusCode.InternalServerError,
        error: "An unexpected error occurred.",
      });
    }

    if (error instanceof AppError ? error.statusCode >= 500 : !refused) {
      logUnhandled(error, res.req);
    } else if (refused) {
      logRefusedRequest(error, res.req);
    }

    if (
      showStackTrace &&
      error.stack &&
      unreadableRequest(error) === undefined
    ) {
      beautifyStackTrace(error.stack);
    }
  } catch (error) {
    next(error);
  }
}

/**
 * What a problem-document error handler is told about the error it
 * answered, so the caller can log it.
 */
export type ProblemReporter = (
  error: unknown,
  status: number,
  req: Request,
) => void;

/**
 * Answer an error with an RFC 9457 problem document.
 *
 * The built-in handler's counterpart for
 * `setErrorHandler({ problemJson: true })`. The document carries `code`
 * and `error` as well, the two members of {@link defaultErrorHandler}'s
 * response, so a client written against that response keeps working.
 *
 * Outside production the `detail` of an unexpected error is its message.
 * In production it is a fixed sentence: the message of an error nobody
 * planned for can name a table, a file or a secret. An error with a 4xx
 * status is unexpected too, unless it is an `AppError` or has
 * `expose: true`. Its status is kept, and what is withheld is logged.
 *
 * @param error - The value that was thrown.
 * @param req - The Express request object.
 * @param res - The Express response object.
 * @param next - The Express next function.
 * @param showStackTrace - Whether the stack trace goes into the response.
 * @param report - Called with the error once it has been answered.
 */
export function problemErrorHandler(
  error: unknown,
  req: Request,
  res: Response,
  next: NextFunction,
  showStackTrace: boolean = false,
  report?: ProblemReporter,
): void {
  if (res.headersSent) {
    // The response has started: only Express can end the connection.
    next(error);
    return;
  }
  try {
    const problem = problemFromError(error, {
      instance: problemInstance(req.originalUrl || req.url),
      exposeUnexpected: !isProductionEnvironment(),
      includeStack: showStackTrace,
      legacyMembers: true,
    });
    sendProblem(res, problem);
    // The reporter logs a 5xx. A 4xx sent without its text would leave no
    // trace of what it was.
    if (problem.status < 500 && isWithheld(error)) {
      logUnhandled(error, req);
    } else {
      logRefusedRequest(error, req);
    }
    report?.(error, problem.status, req);
  } catch (failure) {
    next(failure);
  }
}

export default defaultErrorHandler;
