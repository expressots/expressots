/**
 * Handing a request no route matched to another Node request listener, so
 * an Express application (ExpressoTS v4) runs behind this one while its
 * routes move over. The listener gets Node's own request and response.
 */

import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { log, requestFields } from "../log.js";
import { adopt } from "../micro.js";
import { originForm } from "./light-url.js";

/**
 * A Node request listener, such as an Express application, that answers
 * what no route matches.
 * @public API
 */
export type Fallback = (req: IncomingMessage, res: ServerResponse) => void;

/**
 * Where a fallback carries what stops the application behind it, as the
 * listener of `AppExpress.getRequestListener()` does. A registered symbol,
 * not a plain `stop`: applications put a `stop()` of their own on an Express
 * application, often one that closes a server or ends the process. The
 * adapter names the same symbol, and neither package needs the other.
 */
const STOP = Symbol.for("expressots.micro.stop");

/** Stops a fallback, once; `false` when that failed. */
export type StopFallback = (signal?: NodeJS.Signals) => Promise<boolean>;

/**
 * Whether a fallback is a v4 application started by `getRequestListener()`,
 * which starts no Studio agent. Any other listener may have one of its own.
 */
export const isV4 = (fallback: Fallback): boolean => STOP in fallback;

/** What stops a fallback, when it carries that. */
export function stopperOf(
  fallback: Fallback | undefined,
  environment: string | undefined,
): StopFallback | undefined {
  const stop = (fallback as { [STOP]?: (signal?: NodeJS.Signals) => unknown } | undefined)?.[STOP];
  if (!stop) return undefined;
  const run = async (signal?: NodeJS.Signals): Promise<boolean> => {
    try {
      await stop(signal);
      return true;
    } catch (error) {
      log(environment, "error", "The fallback did not stop cleanly", { error });
      return false;
    }
  };
  let stopped: Promise<boolean> | undefined;
  return (signal) => (stopped ??= run(signal));
}

/**
 * A target Express reads as another path than the application does: one the
 * `URL` parser rewrites (a dot segment, encoded or not, a backslash, a
 * fragment), one with a space of any kind, which Express drops at its end, or
 * one that ends in two slashes, which Express ignores as it does one. `/users/..` is `/` here and `/users/:id` with the id `..` there,
 * so handing it over would reach the old copy of a route that has moved,
 * past the new one's guards.
 */
const READ_DIFFERENTLY = /^[^?#]*?(?:[\\#\s]|\/(?:\.|%2e){1,2}(?:[/?#\\]|$)|\/\/(?:\?|$))/i;

/**
 * Give a request to the fallback.
 *
 * @returns `undefined` when the request must not be handed over. Otherwise
 *   a promise that resolves once the fallback's response is over, to its
 *   status, and rejects when the fallback failed before it sent anything,
 *   so the error is answered as a handler's is.
 */
export function handOver(
  req: IncomingMessage,
  res: ServerResponse,
  fallback: Fallback,
  environment: string | undefined,
): Promise<number> | undefined {
  const sent = req.url ?? "/";
  const target = sent.charCodeAt(0) === 47 ? sent : originForm(sent);
  if (READ_DIFFERENTLY.test(target)) return undefined;
  // Node's older parser, which Express uses, ends some hosts earlier than `URL`.
  if (target !== sent) req.url = target;
  // Without the query, where tokens travel: the error's message is logged.
  const at = requestFields(req.method ?? "GET", target.split("?", 1)[0]);
  return new Promise((resolve, reject) => {
    // Set as soon as anything listens for the body, before a byte is read.
    if (req.readableFlowing !== null) {
      throw new Error(
        `Middleware read the body of ${at.method} ${at.path}, which no route matches, so the ` +
          "fallback cannot read it. Read the body in a handler or a route's own middleware instead.",
      );
    }
    const failed = (error: unknown): void => {
      if (res.headersSent) {
        log(environment, "error", "The fallback failed after it began to answer", { ...at, error });
        if (!res.writableEnded) res.destroy();
        return;
      }
      // What it had prepared, a cookie or a cache header, is not the error's.
      for (const name of res.getHeaderNames()) res.removeHeader(name);
      res.statusMessage = "";
      reject(error);
    };
    res.once("close", () => resolve(res.statusCode));
    try {
      // An async listener returns a promise, whatever its type says.
      const result: unknown = fallback(req, res);
      if (result) adopt(result).catch(failed);
    } catch (error) {
      failed(error);
    }
  });
}

/**
 * A request's body that touches the socket only when it is read, where
 * `Readable.toWeb()` starts at once and would leave the fallback less.
 */
export function lazyBody(req: IncomingMessage): ReadableStream<Uint8Array> {
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  const open = (): ReadableStreamDefaultReader<Uint8Array> =>
    (reader ??= (Readable.toWeb(req) as ReadableStream<Uint8Array>).getReader());
  return new ReadableStream<Uint8Array>(
    {
      async pull(controller): Promise<void> {
        const { done, value } = await open().read();
        if (done) controller.close();
        else controller.enqueue(value);
      },
      cancel: (reason) => open().cancel(reason),
    },
    { highWaterMark: 0 },
  );
}
