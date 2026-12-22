import { ENVIRONMENT } from "../adapter-hooks.js";
import { environmentOf, log, requestFields } from "../log.js";
import type { Middleware } from "../micro.js";
import { checkOptions, optionError } from "./option-error.js";

/**
 * Options of {@link requestLog}.
 * @public API
 */
export interface RequestLogOptions {
  /**
   * `false` leaves the client's address out: it is personal data. Defaults
   * to `true`, which logs it where the runtime gives one.
   */
  clientAddress?: boolean;
}

/**
 * Log one line for each answered request: method, path, status, duration and
 * the client's address. JSON in production, short text elsewhere. The query
 * string, headers, cookies and bodies are never logged.
 *
 * Put it first: it logs what is answered after it in the list, 404s,
 * refusals and errors too, and nothing answered before it.
 *
 * @example
 * ```typescript
 * app.use(requestLog(), cors({ origin }));
 *
 * // v5
 * createApp([AppModule], { middleware: [requestLog(), cors({ origin })] });
 * ```
 * @throws FrameworkError EXP4006 when an option is not valid.
 * @public API
 */
export function requestLog(options: RequestLogOptions = {}): Middleware {
  checkOptions("requestLog", options, ["clientAddress"]);
  const { clientAddress = true } = options;
  if (typeof clientAddress !== "boolean") {
    throw optionError(
      "requestLog",
      "clientAddress",
      clientAddress,
      "Give false to leave the client's address out of the log, or true.",
    );
  }
  return function requestLog(request, ctx, next) {
    const started = performance.now();
    // Before the answer: a socket that has closed no longer has it.
    const address = clientAddress ? ctx.clientAddress : undefined;
    return next().then((response) => {
      const durationMs = Math.round((performance.now() - started) * 100) / 100;
      const { method, path } = requestFields(request.method, ctx.url.pathname);
      const statusCode = response.status;
      const message = `${method} ${path} ${statusCode}`;
      const environment = (ctx as { [ENVIRONMENT]?: string })[ENVIRONMENT];
      if (environmentOf(environment) === "production") {
        const fields = { method, path, statusCode, durationMs, clientAddress: address };
        log(environment, "info", message, fields);
      } else {
        console.info(`${message} ${durationMs} ms${address ? ` ${address}` : ""}`);
      }
      return response;
    });
  };
}
