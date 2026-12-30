/**
 * Hooks between the runtime-neutral core and an adapter that builds its own
 * request object, as the Node adapter does, so a request's hot path needs no
 * Fetch `Request`, `Headers` or `Response`. Not public API.
 *
 * A request that carries these symbols comes from such an adapter; any
 * other request takes the standard path. Such an adapter also leaves out
 * the body of a response to HEAD itself.
 */

import type { ExecutionContextLike } from "./micro.js";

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

/**
 * The environment an application was given, `undefined` when it was given
 * none: on its fetch handler, for the server around it, and on `ctx`, for
 * middleware. What logs asks it, so one application logs in one format.
 */
export const ENVIRONMENT = Symbol.for("expressots.micro.environment");

/**
 * The client's address. Read from the request itself, so a real `Request`
 * can carry it alone, and only when code asks for the address.
 */
export const CLIENT_ADDRESS = /* @__PURE__ */ Symbol.for("expressots.micro.clientAddress");

/**
 * What answers a request as a fetch handler does, by that handler, but
 * without a promise where the answer is there already: an adapter then writes
 * it at once. It leaves the body of a response to HEAD to the adapter. A map,
 * and no property of the handler: code that wraps a handler, to check
 * something first, and copies its properties would take the way around itself.
 */
export const DIRECT = /* @__PURE__ */ new WeakMap<
  object,
  (
    request: Request,
    env?: unknown,
    executionContext?: ExecutionContextLike,
  ) => Response | Promise<Response>
>();

/** A light response's parts while no code has touched it: body, status and headers. */
export const LIGHT_PARTS = /* @__PURE__ */ Symbol.for("expressots.micro.lightParts");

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
  [CLIENT_ADDRESS]?(): string | undefined;
}

/** The request's hooks, when an adapter that has them built it. */
export function adapterHooks(request: Request): AdapterRequest | undefined {
  return PARSED_URL in request ? (request as unknown as AdapterRequest) : undefined;
}

/**
 * The address of the client that sent a request, as `ctx.clientAddress` has
 * it, where there is only the request: in a v5 handler, guard, interceptor or
 * authenticator. Under `createTestApp(app)` it is 127.0.0.1. `undefined` for a
 * request none of them made, such as a copy, or one passed to `app.handler()`.
 *
 * @example
 * ```typescript
 * import { clientAddress } from "@expressots/micro/node";
 *
 * @POST("/sign-in", { public: true, body: SignIn })
 * signIn({ body, request }: { body: SignIn; request: Request }) {
 *   return this.sessions.open(body, clientAddress(request));
 * }
 * ```
 * @public API
 */
export function clientAddress(request: Request): string | undefined {
  return (request as Partial<AdapterRequest>)[CLIENT_ADDRESS]?.();
}

/**
 * A response with a body made here: the adapter's own object, given its
 * hooks, which it writes without building a Fetch `Response`.
 * @internal
 */
export function respond(
  body: string | null,
  status: number,
  headers: Record<string, string>,
  hooks: AdapterRequest | undefined,
): Response {
  return hooks ? hooks[RESPOND](body, status, headers) : new Response(body, { status, headers });
}
