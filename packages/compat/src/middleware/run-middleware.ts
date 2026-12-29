import type { NextFunction, Request, RequestHandler, Response } from "express";
import { isPromise } from "../di/utils/async.js";
import { textOf } from "../error/problem.js";

/**
 * What to give `next()` for a thrown value: the value, or an `Error` in place
 * of one that Express reads as "go on" (nothing, "route" and "router"), and of
 * one without the `toString()` that Express calls to log it.
 */
function thrownError(thrown: unknown): unknown {
  return thrown &&
    thrown !== "route" &&
    thrown !== "router" &&
    typeof (thrown as { toString?: unknown }).toString === "function"
    ? thrown
    : new Error(
        `${textOf(thrown)} was thrown. Throw an Error, such as new AppError(message, status).`,
      );
}

/**
 * Call a middleware, and give `next` what it throws or what its promise, of
 * any library, rejects with. Only for a wrapper that needs to see the error:
 * one that can return what the middleware returns leaves that to Express.
 * @internal
 */
export function runMiddleware(
  middleware: RequestHandler,
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  try {
    const result: unknown = middleware(req, res, next);
    if (isPromise(result)) {
      result.then(undefined, (error) => next(thrownError(error)));
    }
  } catch (error) {
    next(thrownError(error));
  }
}

/**
 * Run a middleware if the condition is met. The type of a condition asks for
 * a boolean; the promise of one written without types is waited for.
 * @internal
 */
export function runWhen(
  condition: (req: Request) => unknown,
  middleware: RequestHandler,
  req: Request,
  res: Response,
  next: NextFunction,
): unknown {
  const met = condition(req);
  if (isPromise(met)) {
    return Promise.resolve(met).then((value) =>
      value ? middleware(req, res, next) : next(),
    );
  }
  return met ? middleware(req, res, next) : next();
}
