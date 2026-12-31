/**
 * Error responses: RFC 9457 problem documents.
 *
 * The same documents `@expressots/core` sends, with the same type URIs,
 * titles and `EXP` codes, built without Express so they work on every
 * runtime. Core cannot be imported here: it brings the dependency
 * injection stack and Node's modules with it. A test in compat
 * (`src/error/micro-problem.spec.ts`) compares the two.
 */

import { respond, type AdapterRequest } from "./adapter-hooks.js";

/** Media type of a problem document. */
export const PROBLEM_JSON = "application/problem+json";

/** Where the page for each problem type is published. */
export const ERROR_TYPE_BASE_URI = "https://doc.expresso-ts.com/docs/errors/";

/** The problem types this package names itself. The others are the title in lower case. */
const TYPED = [400, 401, 403, 404, 409, 415, 422, 500];

/** The titles from 400 on, then from 500 on, in order. One string is half the size of a table. */
const TITLES = [
  "Bad Request,Unauthorized,Payment Required,Forbidden,Not Found,Method Not Allowed,Not Acceptable,,Request Timeout,Conflict,Gone,Length Required,Precondition Failed,Content Too Large,URI Too Long,Unsupported Media Type,Range Not Satisfiable,Expectation Failed,I'm a Teapot,,,Misdirected Request,Unprocessable Content,Locked,Failed Dependency,Too Early,Upgrade Required,,Precondition Required,Too Many Requests,,Request Header Fields Too Large,,,,,,,,,,,,,,,,,,,,Unavailable For Legal Reasons",
  "Internal Server Error,Not Implemented,Bad Gateway,Service Unavailable,Gateway Timeout,HTTP Version Not Supported,,Insufficient Storage,Loop Detected,,,Network Authentication Required",
];

/**
 * An RFC 9457 problem document, as this package sends it.
 * @public API
 */
export interface ProblemDocument {
  type: string;
  title: string;
  status: number;
  detail?: string;
  instance?: string;
  /** The framework's code for the problem, `EXP` and four digits, or the error's own. */
  errorCode?: string;
  [member: string]: unknown;
}

/**
 * The URI of a problem type, e.g. `…/errors/not-found`.
 * @internal
 */
export function errorTypeUri(name: string): string {
  return `${ERROR_TYPE_BASE_URI}${name}`;
}

/** The reason phrase of an error status, e.g. `"Not Found"`. */
export function statusTitle(status: number): string {
  const server = status >= 500;
  return TITLES[+server].split(",")[status % 100] || (server ? "Server Error" : "Client Error");
}

/**
 * An error that is answered with its own status and message.
 *
 * @example
 * ```typescript
 * app.get("/users/:id", (request, ctx) => {
 *   const user = users.get(ctx.params.id);
 *   if (!user) throw new HttpError(404, `User ${ctx.params.id} not found`);
 *   return user;
 * });
 * ```
 * @public API
 */
export class HttpError extends Error {
  /** HTTP status of the response, from 400 to 599. */
  declare readonly status: number;
  /** A code for the problem, sent as `errorCode`. */
  declare readonly errorCode?: string;
  /** More about the problem, sent as `details`. */
  declare readonly details?: Record<string, unknown>;

  constructor(
    status: number,
    message: string,
    options: { errorCode?: string; details?: Record<string, unknown> } = {},
  ) {
    super(message);
    this.name = "HttpError";
    this.status = isErrorStatus(status) ? status : 500;
    this.errorCode = options.errorCode;
    this.details = options.details;
  }
}

interface ErrorLike {
  constructor?: { name?: unknown };
  name?: unknown;
  message?: unknown;
  status?: unknown;
  statusCode?: unknown;
  expose?: unknown;
  code?: unknown;
  errorCode?: unknown;
  type?: unknown;
  instance?: unknown;
  details?: unknown;
  validationErrors?: unknown;
}

function isErrorStatus(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) > 399 && (value as number) < 600;
}

/** What `problemFromError` is told, and what it tells back. */
export interface ProblemOptions {
  instance?: string;
  /** Send the message of an unexpected error too. */
  exposeUnexpected?: boolean;
  /** Set by `problemFromError`: the message was not meant for the client. Log the error. */
  unexpected?: boolean;
}

/**
 * Build the problem document for an error: its own status, the status's
 * title, the message when it was meant for the client, and `EXP2002` for an
 * error nobody planned for. A 4xx status alone does not make a message meant
 * for the client. `problemFromError` of `@expressots/compat` has the same
 * rules, except that outside production it also sends a thrown string.
 */
export function problemFromError(error: unknown, options: ProblemOptions = {}): ProblemDocument {
  const like = (error ?? {}) as ErrorLike;
  const asked = [like.status, like.statusCode].find(isErrorStatus);
  const status = asked ?? 500;
  // Core's `AppError`, or a class made from it, told by shape and name,
  // since importing core would bring its whole stack into a Worker.
  let appError = asked && like;
  while (appError && appError.constructor?.name !== "AppError")
    appError = Object.getPrototypeOf(appError);
  // A 4xx status alone does not say that a text is for the client: the error
  // of an HTTP client has the status another server answered, and a text
  // about that server. `expose` does, as `http-errors` sets it.
  const meantForClient = asked && (error instanceof HttpError || appError || like.expose === true);
  // Only an error's message is ever sent. A thrown value that is not an
  // error, such as a string, is not echoed back, even outside production.
  const message = typeof like.message === "string" ? like.message : "";
  const { code } = like;
  // What only an error that is meant for the client may add.
  const told: ErrorLike = meantForClient ? like : {};
  const title = statusTitle(status);
  const ownCode =
    typeof told.errorCode === "string"
      ? told.errorCode
      : typeof code === "string" && /^EXP\d{4}$/.test(code) && code;

  options.unexpected = !meantForClient;

  // The type is the status's own when it has one, and "about:blank" (RFC 9457,
  // section 4.2.1) when it does not.
  // A member that is undefined is not in the JSON.
  return {
    type:
      (appError && (like.type as string)) ||
      (TYPED.includes(status)
        ? errorTypeUri(
            status === 422 ? "validation-failed" : title.toLowerCase().replace(/ /g, "-"),
          )
        : "about:blank"),
    title,
    status,
    detail:
      (meantForClient || (options.exposeUnexpected && message)
        ? message
        : "An unexpected error occurred.") || undefined,
    instance: (appError && (like.instance as string)) || options.instance || undefined,
    errorCode: ownCode || (meantForClient ? undefined : "EXP2002"),
    details: told.details && typeof told.details === "object" ? told.details : undefined,
    validationErrors: Array.isArray(told.validationErrors) ? told.validationErrors : undefined,
  };
}

/**
 * The headers of a problem document. No cache keeps a refusal, 401 or 403,
 * and a 401 tells the `challenge`, where there is one.
 * @internal
 */
export function problemHeaders(status: number, challenge?: string): Record<string, string> {
  const headers: Record<string, string> = { "content-type": PROBLEM_JSON };
  if (status === 401 || status === 403) headers["cache-control"] = "no-store";
  if (status === 401 && challenge) headers["www-authenticate"] = challenge;
  return headers;
}

/**
 * A response carrying a problem document. With an adapter's `hooks` it is that
 * adapter's own, which costs less.
 * @internal
 */
export function problemResponse(
  problem: ProblemDocument,
  challenge?: string,
  hooks?: AdapterRequest,
): Response {
  return respond(
    JSON.stringify(problem),
    problem.status,
    problemHeaders(problem.status, challenge),
    hooks,
  );
}
