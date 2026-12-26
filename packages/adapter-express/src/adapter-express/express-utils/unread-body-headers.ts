// The headers of helmet and cors on the answer to a body that cannot be read.
//
// A parser that comes before them passes its error past them, so the 400 for
// broken JSON had neither. Presets register the parsers first, and a rate
// limit or a middleware behind them may read `req.body`: the order stays.

import { headerPackageOf } from "@expressots/core";
import type { ErrorRequestHandler, RequestHandler } from "express";

/**
 * Whether Express's parsers (body-parser) gave this error. It has a 4xx status
 * and names its `type`; one of the decompression has zlib's `errno` instead.
 */
function isUnreadBody(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const { status, type, errno } = error as { status?: unknown; type?: unknown; errno?: unknown };
  return (
    typeof status === "number" &&
    status >= 400 &&
    status < 500 &&
    (typeof type === "string" || typeof errno === "number")
  );
}

/**
 * What to mount for a middleware. Before helmet and cors comes a handler for
 * errors, which only a request that failed ahead of them reaches: it sets
 * their headers and passes the error on. Any other middleware is alone.
 */
export function withUnreadBodyHeaders(
  handler: RequestHandler | ErrorRequestHandler,
): Array<RequestHandler | ErrorRequestHandler> {
  const madeBy = headerPackageOf(handler);
  if (!madeBy) return [handler];
  const setHeaders = handler as RequestHandler;

  const onError: ErrorRequestHandler = (error, req, res, next) => {
    // cors answers OPTIONS itself, with 204: the error stays the answer.
    if (
      !isUnreadBody(error) ||
      res.headersSent ||
      (madeBy === "cors" && req.method === "OPTIONS")
    ) {
      next(error);
      return;
    }
    try {
      // An error of their own does not replace the one to answer.
      setHeaders(req, res, () => next(error));
    } catch {
      next(error);
    }
  };
  return [onError, handler];
}
