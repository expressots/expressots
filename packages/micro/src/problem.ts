/**
 * Error responses: RFC 9457 problem documents.
 *
 * The same documents `@expressots/core` sends, with the same type URIs,
 * titles and `EXP` codes, built without Express so they work on every
 * runtime. Core cannot be imported here: it brings the dependency
 * injection stack and Node's modules with it. A test in core
 * (`src/error/micro-problem.spec.ts`) compares the two.
 */

/** Media type of a problem document. */
export const PROBLEM_JSON = "application/problem+json";

/** Where the page for each problem type is published. */
export const ERROR_TYPE_BASE_URI = "https://doc.expresso-ts.com/docs/errors/";

/** What the response says about an error it must not describe. */
const UNEXPECTED_ERROR = "An unexpected error occurred.";

const errorTypeNames: Record<number, string> = {
  400: "bad-request",
  401: "unauthorized",
  403: "forbidden",
  404: "not-found",
  409: "conflict",
  415: "unsupported-media-type",
  422: "validation-failed",
  500: "internal-server-error",
};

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
 */
export function errorTypeUri(name: string): string {
  return `${ERROR_TYPE_BASE_URI}${name}`;
}

/**
 * The type URI for an error known only by its status: the status's own
 * type when it has one, and `about:blank` (RFC 9457, section 4.2.1) when it
 * does not.
 */
export function errorTypeUriForStatus(status: number): string {
  const name = errorTypeNames[status];
  return name ? errorTypeUri(name) : "about:blank";
}

/** The reason phrase of an error status, e.g. `"Not Found"`. */
export function statusTitle(status: number): string {
  return statusTitles[status] ?? (status >= 500 ? "Server Error" : "Client Error");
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
  readonly status: number;
  /** A code for the problem, sent as `errorCode`. */
  readonly errorCode?: string;
  /** More about the problem, sent as `details`. */
  readonly details?: Record<string, unknown>;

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
  return Number.isInteger(value) && (value as number) >= 400 && (value as number) <= 599;
}

/**
 * Whether the error is core's `AppError`. Checked by shape and name, since
 * importing core would bring its whole stack into a Worker.
 */
function isAppError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { constructor?: { name?: unknown } }).constructor?.name === "AppError" &&
    isErrorStatus((error as ErrorLike).statusCode)
  );
}

/** The status an error asks for, and 500 for an error that asks for none. */
export function statusOfError(error: unknown): number {
  const like = (error ?? {}) as ErrorLike;
  if (isErrorStatus(like.status)) return like.status;
  if (isErrorStatus(like.statusCode)) return like.statusCode;
  return 500;
}

function isMeantForClient(error: unknown, status: number): boolean {
  if (error instanceof HttpError || isAppError(error)) return true;
  const like = (error ?? {}) as ErrorLike;
  const carriesStatus = isErrorStatus(like.status) || isErrorStatus(like.statusCode);
  return carriesStatus && status < 500 && like.expose !== false;
}

function frameworkCodeOf(error: unknown): string | undefined {
  const code = (error as ErrorLike | null)?.code;
  return typeof code === "string" && /^EXP\d{4}$/.test(code) ? code : undefined;
}

/**
 * Build the problem document for an error, as core's `problemFromError`
 * does: the error's own status, the status's title, the message when it
 * was meant for the client, and `EXP2002` for an error nobody planned for.
 */
export function problemFromError(
  error: unknown,
  options: { instance?: string; exposeUnexpected?: boolean } = {},
): ProblemDocument {
  const status = statusOfError(error);
  const meantForClient = isMeantForClient(error, status);
  const like = (error ?? {}) as ErrorLike;
  // Only an error's message is ever sent. A thrown value that is not an
  // error, such as a string, is not echoed back, even outside production.
  const message = typeof like.message === "string" ? like.message : "";

  const problem: ProblemDocument = {
    type:
      typeof like.type === "string" && isAppError(error)
        ? like.type
        : meantForClient
          ? errorTypeUriForStatus(status)
          : errorTypeUri("internal-server-error"),
    title: statusTitle(status),
    status,
  };

  const detail =
    meantForClient || (options.exposeUnexpected && message) ? message : UNEXPECTED_ERROR;
  if (detail) problem.detail = detail;

  const instance =
    isAppError(error) && typeof like.instance === "string" ? like.instance : options.instance;
  if (instance) problem.instance = instance;

  const ownCode =
    (meantForClient && typeof like.errorCode === "string" ? like.errorCode : undefined) ??
    frameworkCodeOf(error);
  if (ownCode) {
    problem.errorCode = ownCode;
  } else if (!meantForClient) {
    problem.errorCode = "EXP2002";
  }

  if (meantForClient && like.details && typeof like.details === "object") {
    problem.details = like.details;
  }
  if (meantForClient && Array.isArray(like.validationErrors)) {
    problem.validationErrors = like.validationErrors;
  }
  return problem;
}

/** A response carrying a problem document. */
export function problemResponse(problem: ProblemDocument): Response {
  return new Response(JSON.stringify(problem), {
    status: problem.status,
    headers: { "content-type": PROBLEM_JSON },
  });
}
