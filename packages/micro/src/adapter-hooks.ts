/**
 * Hooks between the runtime-neutral core and an adapter that builds its own
 * request object, as the Node adapter does, so a request's hot path needs no
 * Fetch `Request`, `Headers` or `Response`. Not public API.
 *
 * A request that carries these symbols comes from such an adapter; any
 * other request takes the standard path. Such an adapter also leaves out
 * the body of a response to HEAD itself.
 */

/** The request's URL, already parsed by the adapter. */
export const PARSED_URL = Symbol.for("expressots.micro.parsedUrl");

/**
 * Read the body straight from its source: `null` when the request has none,
 * `undefined` when it must be read as the `Request`'s stream.
 */
export const READ_BODY = Symbol.for("expressots.micro.readBody");

/** Build the response for a handler's plain value without a Fetch `Response`. */
export const RESPOND = Symbol.for("expressots.micro.respond");

/** Explain an error the adapter's request object causes, or return it as it is. */
export const EXPLAIN_ERROR = Symbol.for("expressots.micro.explainError");

/**
 * Answer a request no route matched instead of the 404: the response, or
 * `undefined` to leave it to micro. Read from the request itself, so a real
 * `Request` can carry it alone, and only once no route has matched.
 */
export const UNMATCHED = Symbol.for("expressots.micro.unmatched");

/** A light response's parts while no code has touched it: body, status and headers. */
export const LIGHT_PARTS = /* @__PURE__ */ Symbol.for("expressots.micro.lightParts");

/**
 * Set on a request's context by middleware that changes whatever response
 * the request ends with: a route's, a 404, or an error's, which no `next()`
 * returns. Applied once, at the end.
 */
export const FINISH = Symbol.for("expressots.micro.finish");

/** Changes the response, or gives another in its place. */
export type FinishResponse = (response: Response) => Response;

/** A context as {@link FINISH} extends it. */
export interface FinishedContext {
  [FINISH]?: FinishResponse;
}

/** A body the adapter reads from its source. */
export interface DirectBody {
  /** The `Content-Type` header, or `""`. */
  contentType: string;
  /** The `Content-Length` header as a number: `NaN` when there is none. */
  contentLength: number;
  /** The bytes, refused with `tooLarge(limit)` past `limit` (0 for none). */
  read(limit: number, tooLarge: (limit: number) => Error): Promise<Uint8Array>;
  /** The body decoded as UTF-8, a byte order mark dropped, as `TextDecoder` decodes it. */
  text(limit: number, tooLarge: (limit: number) => Error): Promise<string>;
}

/** A request from an adapter that has the hooks. */
export interface AdapterRequest {
  [PARSED_URL]: URL;
  [READ_BODY](): DirectBody | null | undefined;
  [RESPOND](body: string | null, status: number, headers: Record<string, string>): Response;
  [EXPLAIN_ERROR](error: unknown): unknown;
  [UNMATCHED]?(): Promise<Response> | undefined;
}

/** The request's hooks, when an adapter that has them built it. */
export function adapterHooks(request: Request): AdapterRequest | undefined {
  return PARSED_URL in request ? (request as unknown as AdapterRequest) : undefined;
}
