/**
 * One shape for an error response: an RFC 9457 problem document.
 *
 * The framework answered a failed request in three shapes, depending on
 * who caught the error: Express's HTML page, `{ code, error }` from the
 * built-in handler, and a problem document for a few specific failures.
 * A client had to work out which one it was holding before it could read
 * it. Everything that answers for the framework builds its body here.
 */

import type { Application, Request, Response } from "express";
import { isProductionEnvironment } from "./environment.js";
import { AppError, type ProblemDetails } from "./app-error.js";
import {
  errorTypeUri,
  errorTypeUriForStatus,
} from "@expressots/core-v5/diagnostics";

/**
 * Media type of a problem document.
 * @public API
 */
export const PROBLEM_JSON = "application/problem+json";

/** What the response says about an error it must not describe. */
const UNEXPECTED_ERROR = "An unexpected error occurred.";

/** Lines of a stack trace kept in a problem document. */
const STACK_LINES = 20;

/** Reason phrases of the error statuses, for a problem's `title`. */
const statusTitles: Record<number, string> = {
  400: "Bad Request",
  401: "Unauthorized",
  402: "Payment Required",
  403: "Forbidden",
  404: "Not Found",
  405: "Method Not Allowed",
  406: "Not Acceptable",
  408: "Request Timeout",
  409: "Conflict",
  410: "Gone",
  411: "Length Required",
  412: "Precondition Failed",
  413: "Content Too Large",
  414: "URI Too Long",
  415: "Unsupported Media Type",
  416: "Range Not Satisfiable",
  417: "Expectation Failed",
  418: "I'm a Teapot",
  421: "Misdirected Request",
  422: "Unprocessable Content",
  423: "Locked",
  424: "Failed Dependency",
  425: "Too Early",
  426: "Upgrade Required",
  428: "Precondition Required",
  429: "Too Many Requests",
  431: "Request Header Fields Too Large",
  451: "Unavailable For Legal Reasons",
  500: "Internal Server Error",
  501: "Not Implemented",
  502: "Bad Gateway",
  503: "Service Unavailable",
  504: "Gateway Timeout",
  505: "HTTP Version Not Supported",
  507: "Insufficient Storage",
  508: "Loop Detected",
  511: "Network Authentication Required",
};

/**
 * The reason phrase of an error status, e.g. `"Not Found"`.
 *
 * @param status - HTTP status code.
 * @returns Its phrase, or a general one for a status that has none here.
 * @public API
 */
export function statusTitle(status: number): string {
  return (
    statusTitles[status] ?? (status >= 500 ? "Server Error" : "Client Error")
  );
}

/**
 * How a problem document is built from an error.
 * @public API
 */
export interface ProblemOptions {
  /**
   * Path of the request that failed. It becomes `instance`. Pass the
   * path alone: a query string can carry credentials.
   */
  instance?: string;
  /**
   * Say what an unexpected error was (its message) instead of a fixed
   * sentence. For development: the message of an error nobody planned
   * for can name a table, a file or a secret.
   */
  exposeUnexpected?: boolean;
  /**
   * Add the stack trace, as an array of lines. The calls only, when the
   * error's message is withheld.
   */
  includeStack?: boolean;
  /**
   * Add `code` and `error`, the two members of the response the built-in
   * handler sent before 4.4, so a client that reads them keeps working.
   */
  legacyMembers?: boolean;
}

interface ErrorLike {
  name?: unknown;
  type?: unknown;
  body?: unknown;
  errno?: unknown;
  message?: unknown;
  stack?: unknown;
  status?: unknown;
  statusCode?: unknown;
  expose?: unknown;
  code?: unknown;
  errorCode?: unknown;
  details?: unknown;
  validationErrors?: unknown;
}

function isErrorStatus(value: unknown): value is number {
  return (
    Number.isInteger(value) &&
    (value as number) >= 400 &&
    (value as number) <= 599
  );
}

/**
 * The HTTP status an error asks for: an `AppError`'s own, or the `status`
 * or `statusCode` an error from middleware carries (a body parser's 400
 * and 413, for example), and 500 for everything else.
 *
 * @param error - The value that was thrown.
 * @returns A status between 400 and 599.
 * @public API
 */
export function statusOfError(error: unknown): number {
  if (error instanceof AppError) {
    return isErrorStatus(error.statusCode) ? error.statusCode : 500;
  }
  const like = (error ?? {}) as ErrorLike;
  if (isErrorStatus(like.status)) return like.status;
  if (isErrorStatus(like.statusCode)) return like.statusCode;
  return 500;
}

/** An `AppError`, also one of a second copy of core, told by its name. */
function isAppError(error: unknown): error is AppError {
  if (error instanceof AppError) return true;
  let like = error as object | null | undefined;
  while (like && typeof like === "object") {
    if (like.constructor?.name === "AppError") return true;
    like = Object.getPrototypeOf(like);
  }
  return false;
}

/**
 * Whether the body parser passed the error on from the application's `verify`
 * or from the parsing. It marks each `expose: true`, whoever wrote the text,
 * and adds the body, as bytes or as text, and a `type` when there is none.
 */
function isThrownInParser(like: ErrorLike): boolean {
  return (
    like.expose === true &&
    like.type !== undefined &&
    (typeof like.body === "string" || ArrayBuffer.isView(like.body))
  );
}

/**
 * Whether the error was raised on purpose, with a message meant for the
 * client: it has an error status, and is an `AppError` or marked
 * `expose: true`, as `http-errors` and the body parser mark theirs. A class
 * that is only named `AppError` and has no status says nothing. A 4xx status
 * alone does not say so: the error of an HTTP client has the status another
 * server answered with, and a text about that server. It is the rule of
 * `@expressots/micro`. The body parser marks whatever is thrown in it, so
 * there only an `AppError` counts.
 * @internal
 */
export function isMeantForClient(error: unknown): boolean {
  const like = (error ?? {}) as ErrorLike;
  return (
    (isErrorStatus(like.status) || isErrorStatus(like.statusCode)) &&
    (isAppError(error) || (like.expose === true && !isThrownInParser(like)))
  );
}

/**
 * The message of whatever was thrown: an Error's, or the text itself of a
 * `throw "text"`. Empty for a value that says nothing.
 * @internal
 */
export function messageOf(error: unknown): string {
  const message = (error as ErrorLike | null)?.message;
  if (typeof message === "string") return message;
  return typeof error === "string" ? error : "";
}

/**
 * `String(value)`, for a thrown value that may refuse to become one.
 * @internal
 */
export function textOf(value: unknown): string {
  try {
    return String(value);
  } catch {
    return `a thrown ${typeof value}`;
  }
}

/** What the client is told when the application's check refused the body. */
const REFUSED_BODY =
  "The request body did not pass the application's check. If it is signed, send exactly the bytes that were signed, with their signature.";

/**
 * What the client is told when the body does not have its format.
 * @internal
 */
export const BROKEN_BODY =
  "The request body could not be parsed. Send a body that is valid for its Content-Type, such as a JSON object or array for application/json.";

/** What the client is told when the body does not have its compression. */
const BROKEN_COMPRESSION =
  "The request body could not be decompressed. Send a complete body that is compressed as its Content-Encoding says, or send it without compression.";

/**
 * What the client is told when the body parser refuses a body, by the `type`
 * of its error. The parser's own message can quote what was sent, or be the
 * one of an error thrown in the application's `verify`.
 */
const REFUSED_BY_PARSER = new Map<unknown, string>([
  ["entity.parse.failed", BROKEN_BODY],
  ["entity.verify.failed", REFUSED_BODY],
  [
    "entity.too.large",
    "The request body is too large. Send a smaller body, or split it over several requests.",
  ],
  [
    "parameters.too.many",
    "The request body has too many parameters. Send fewer of them, or split them over several requests.",
  ],
  [
    "querystring.parse.rangeError",
    "The parameters of the request body are nested too deeply. Send them with fewer levels, or send the body as JSON.",
  ],
  [
    "charset.unsupported",
    "The charset in the Content-Type is not supported. Send the body in UTF-8.",
  ],
  [
    "encoding.unsupported",
    "The Content-Encoding is not supported. Send the body without compression.",
  ],
  [
    "request.size.invalid",
    "The size of the request body is not the one in its Content-Length. Send the length of the body in bytes.",
  ],
  [
    "request.aborted",
    "The request ended before its body was complete. Send it again.",
  ],
]);

/** Codes of Node's errors for a body that is not gzip, deflate, br or zstd. */
const DECOMPRESSION_CODE = /^(Z_|ERR__ERROR_|ERR_BROTLI_|ZSTD_)/;

/**
 * What the client is told when the body parser refused the body, `undefined`
 * for any other error. That includes whatever `verify` throws, but an
 * `AppError`: a thrown text looks like an error made with `http-errors`.
 */
function refusedByParser(error: unknown): string | undefined {
  const like = (error ?? {}) as ErrorLike;
  const text = REFUSED_BY_PARSER.get(like.type);
  const ownType =
    text !== undefined && text !== BROKEN_BODY && text !== REFUSED_BODY;
  if (isThrownInParser(like) && !ownType) {
    return typeof like.body === "string" ? BROKEN_BODY : REFUSED_BODY;
  }
  if (text) return text;
  const isDecompression =
    like.expose === true &&
    typeof like.errno === "number" &&
    typeof like.code === "string" &&
    DECOMPRESSION_CODE.test(like.code);
  return isDecompression ? BROKEN_COMPRESSION : undefined;
}

/**
 * Whether this is the router's error for a path parameter that cannot be
 * decoded, as in `/users/%zz`. It carries a status, and no `expose`.
 * @internal
 */
export function isUndecodablePath(error: unknown): boolean {
  const like = (error ?? {}) as ErrorLike;
  return (
    like.name === "URIError" &&
    like.status === 400 &&
    messageOf(error).startsWith("Failed to decode param")
  );
}

/**
 * What the client is told about a request that could not be read: a fixed text
 * for each reason, and nothing else of the error, whose message can quote what
 * was sent. `undefined` for any other error. Who answers with it logs the error.
 * @internal
 */
export function unreadableRequest(error: unknown): string | undefined {
  if (isUndecodablePath(error)) {
    return "The path could not be decoded. Percent-encode its parameters as UTF-8, a % as %25.";
  }
  if (isAppError(error) || statusOfError(error) >= 500) return;
  return refusedByParser(error);
}

/**
 * Whether middleware refused the request with a message for the client, as
 * the body parser does with a body that is broken or too large: a 4xx error
 * marked `expose`, or a request that could not be read. The status alone is
 * not enough: the error of an HTTP client carries the one another server
 * answered with.
 * @internal
 */
export function isRefusedRequest(error: unknown): boolean {
  return (
    unreadableRequest(error) !== undefined ||
    ((error as ErrorLike | null | undefined)?.expose === true &&
      statusOfError(error) < 500)
  );
}

/**
 * Whether the client is not told an error's text, so that it has to be
 * logged: in production, unless the error is meant for the client.
 * @internal
 */
export function isWithheld(
  error: unknown,
  production: boolean = isProductionEnvironment(),
): boolean {
  return (
    production &&
    unreadableRequest(error) === undefined &&
    !isMeantForClient(error)
  );
}

/**
 * Build the problem document for an error.
 *
 * - `status` is the error's own (see {@link statusOfError}).
 * - `title` is the status's reason phrase, the same for every occurrence.
 * - `detail` is the error's message when it was meant for the client: an
 *   `AppError`, or an error with `expose: true`. For any other error, also
 *   one that carries a 4xx status, it is a fixed sentence, unless
 *   {@link ProblemOptions.exposeUnexpected} is set. A body or a path that
 *   could not be read has a fixed sentence too, and nothing else of the
 *   error: the parser's can quote what was sent, or be one of `verify`.
 * - `errorCode` is the error's own code when it has one, and `EXP2002`
 *   for an unexpected error.
 *
 * @example
 * ```typescript
 * problemFromError(new AppError("User 42 not found", 404), { instance: "/users/42" });
 * // {
 * //   type: "https://doc.expresso-ts.com/docs/errors/not-found",
 * //   title: "Not Found",
 * //   status: 404,
 * //   detail: "User 42 not found",
 * //   instance: "/users/42"
 * // }
 * ```
 *
 * @param error - The value that was thrown.
 * @param options - See {@link ProblemOptions}.
 * @returns The document, ready to be sent with {@link sendProblem}.
 * @public API
 */
export function problemFromError(
  error: unknown,
  options: ProblemOptions = {},
): ProblemDetails {
  const status = statusOfError(error);
  const unreadable = unreadableRequest(error);
  const meantForClient = unreadable !== undefined || isMeantForClient(error);
  const message = unreadable ?? messageOf(error);
  const appError = meantForClient && isAppError(error) ? error : undefined;
  const like = (error ?? {}) as ErrorLike;

  const problem: ProblemDetails = {
    type:
      appError?.type ??
      (meantForClient
        ? errorTypeUriForStatus(status)
        : errorTypeUri("internal-server-error")),
    title: statusTitle(status),
    status,
  };

  const detail =
    meantForClient || options.exposeUnexpected ? message : UNEXPECTED_ERROR;
  if (detail) problem.detail = detail;

  const instance = appError?.instance ?? options.instance;
  if (instance) problem.instance = instance;

  if (unreadable === undefined) {
    const ownCode =
      meantForClient && typeof like.errorCode === "string"
        ? like.errorCode
        : frameworkCodeOf(error);
    if (ownCode) {
      problem.errorCode = ownCode;
    } else if (!meantForClient) {
      problem.errorCode = "EXP2002";
    }
  }

  if (meantForClient && unreadable === undefined) {
    if (like.details && typeof like.details === "object") {
      problem.details = like.details;
    }
    if (Array.isArray(like.validationErrors)) {
      problem.validationErrors = like.validationErrors;
    }
  }

  if (options.includeStack && !unreadable) {
    const stack = (error as ErrorLike | null)?.stack;
    if (typeof stack === "string" && stack.length > 0) {
      const lines =
        meantForClient || options.exposeUnexpected
          ? stack.split("\n")
          : stackWithoutText(stack, message);
      problem.stack = lines.slice(0, STACK_LINES);
    }
  }

  if (options.legacyMembers) {
    problem.code = status;
    problem.error = meantForClient ? message : UNEXPECTED_ERROR;
  }

  return problem;
}

/** `    at handler (/app/src/users.controller.ts:12:9)` */
const STACK_FRAME = /^\s+at /;

/**
 * The lines of a stack trace for a response that withholds the error's text.
 * A stack begins with the message, in as many lines as it has, and a library
 * may append the text of a cause. Only the first run of calls is kept.
 *
 * @param stack - The error's `stack`.
 * @param message - The error's message, which can hold lines like a call's.
 * @internal
 */
export function stackWithoutText(
  stack: string,
  message: string,
): Array<string> {
  const start = message ? stack.indexOf(message) : -1;
  const lines = (start < 0 ? stack : stack.slice(start + message.length)).split(
    "\n",
  );
  const first = lines.findIndex((line) => STACK_FRAME.test(line));
  const calls = first < 0 ? [] : lines.slice(first);
  const end = calls.findIndex((line) => !STACK_FRAME.test(line));
  return [UNEXPECTED_ERROR, ...(end < 0 ? calls : calls.slice(0, end))];
}

/** The framework code an error carries (`EXP` and four digits), if any. */
function frameworkCodeOf(error: unknown): string | undefined {
  const code = (error as ErrorLike | null)?.code;
  return typeof code === "string" && /^EXP\d{4}$/.test(code) ? code : undefined;
}

/**
 * Set the headers a refusal carries: `Cache-Control: no-store` on a 401 and
 * a 403, so nothing keeps the answer for the next caller, and the scheme to
 * sign in with on a 401. A header that is already set stays.
 *
 * @param res - The response, before it is sent.
 * @param status - Its status. Any other than 401 and 403 changes nothing.
 * @internal
 */
export function setRefusalHeaders(res: Response, status: number): void {
  if (status !== 401 && status !== 403) return;
  // A response written by hand for a unit test may have no headers.
  if (res.headersSent || typeof res.setHeader !== "function") return;
  if (status === 401 && !res.getHeader("WWW-Authenticate")) {
    res.setHeader("WWW-Authenticate", "Bearer");
  }
  if (!res.getHeader("Cache-Control")) {
    res.setHeader("Cache-Control", "no-store");
  }
}

/** `application/json`, `application/problem+json`, with or without parameters. */
const JSON_TYPE = /^[^\s/;,]+\/(?:[^\s/;,]+\+)?json\s*(?:;|$)/i;

/**
 * Give a response that will carry JSON a JSON content type. One that is
 * already set stays when it is a JSON type. Any other, a list or an empty one
 * was set for another answer, and is replaced.
 *
 * Applications test exported middleware with a response written by hand, often
 * `{ status, json }` only. Such a response is left as it is.
 *
 * @param res - The response, before it is sent.
 * @param type - The type it gets when it has no JSON type.
 * @internal
 */
export function ensureJsonType(res: Response, type: string): void {
  if (res.headersSent) return;
  const current: unknown = res.get?.("Content-Type");
  if (typeof current === "string" && JSON_TYPE.test(current)) return;
  res.type?.(type);
}

/**
 * Send a problem document: its `status` as the response status, and
 * `application/problem+json` as the media type. A 401 and a 403 get the
 * headers of a refusal, unless the response has them.
 *
 * @param res - The response.
 * @param problem - The document.
 * @public API
 */
export function sendProblem(res: Response, problem: ProblemDetails): void {
  setRefusalHeaders(res, problem.status);
  res.status(problem.status).type(PROBLEM_JSON).json(problem);
}

/**
 * The path of a request without its query string, for a problem's
 * `instance`.
 *
 * @param url - `req.originalUrl` or `req.url`.
 * @returns The path, or `undefined` when there is no URL.
 * @public API
 */
export function problemInstance(url: string | undefined): string | undefined {
  if (!url) return undefined;
  const end = url.search(/[?#]/);
  return end === -1 ? url : url.slice(0, end);
}

/**
 * The Express setting that says whether an application answers errors with
 * problem documents. A decorator or a middleware made at import finds the
 * application that handles the request in `req.app`, and asks it.
 */
const PROBLEM_JSON_SETTING = "expressots:problem-json";

/**
 * Note on an application whether it asked for problem documents. A "no" is
 * noted too: a mounted application would otherwise have its parent's setting.
 *
 * @param app - The Express application.
 * @param enabled - Whether problem documents were asked for.
 * @internal
 */
export function setProblemJson(app: Application, enabled: boolean): void {
  app.set(PROBLEM_JSON_SETTING, enabled);
}

/**
 * Whether the application that handles the request asked for problem
 * documents with `setErrorHandler({ problemJson: true })`.
 *
 * @param req - The request.
 * @internal
 */
export function wantsProblemJson(req: Request): boolean {
  // A request written by hand for a unit test may have no application.
  return req.app?.get?.(PROBLEM_JSON_SETTING) === true;
}

/**
 * Answer a request the framework refuses with a problem document.
 *
 * @param req - The request. Its path becomes `instance`.
 * @param res - The response.
 * @param status - An error status.
 * @param detail - What the client is told.
 * @param members - Members to add, or to set instead of the status's own.
 * @internal
 */
export function sendRefusal(
  req: Request,
  res: Response,
  status: number,
  detail: string,
  members?: Partial<ProblemDetails>,
): void {
  const instance = problemInstance(req.originalUrl || req.url);
  const problem = problemFromError(new AppError(detail, status), { instance });
  sendProblem(res, { ...problem, ...members });
}
