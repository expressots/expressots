/**
 * The micro application: routes, middleware and error handling over the
 * Fetch API's `Request` and `Response`, so one application runs unchanged
 * on Node, Cloudflare Workers, Vercel Edge, Deno and Bun.
 */

import {
  adapterHooks,
  CLIENT_ADDRESS,
  DIRECT,
  ENVIRONMENT,
  EXPLAIN_ERROR,
  PARSED_URL,
  READ_BODY,
  RESPOND,
  UNMATCHED,
  type AdapterRequest,
} from "./adapter-hooks.js";
import { failure } from "./failure.js";
import { environmentOf, log, requestFields } from "./log.js";
import { errorTypeUri, HttpError, problemFromError, problemResponse } from "./problem.js";
import {
  compilePath,
  encodePath,
  joinPath,
  matchPath,
  RouteIndex,
  suggestRoutes,
  type CompiledPath,
} from "./router.js";

/**
 * The query string as an object. A key given more than once is an array of
 * its values, in order; brackets have no meaning.
 * @public API
 */
export type Query = Record<string, string | Array<string>>;

/**
 * What the runtime hands a request besides the request itself: on Workers
 * the execution context, whose `waitUntil` keeps work running after the
 * response.
 * @public API
 */
export interface ExecutionContextLike {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException?(): void;
}

/**
 * Everything a handler or middleware gets besides the `Request`.
 * @public API
 */
export interface RouteContext<TEnv = unknown> {
  /** Path parameters of the matched route, decoded. Empty in middleware that runs before a route matches. */
  params: Record<string, string>;
  /** The query string. See {@link Query}. */
  query: Query;
  /** The request's URL, parsed. */
  url: URL;
  /** The runtime's bindings: a Worker's `env`. `undefined` where the runtime has none. */
  env: TEnv;
  /** Keep a promise running after the response is sent, where the runtime allows it. */
  waitUntil(promise: Promise<unknown>): void;
  /**
   * The request body, read once and parsed by its `Content-Type`: JSON, a
   * form (an object, a repeated field becoming an array), text, or bytes
   * (`Uint8Array`). `undefined` when there is no body. A malformed JSON body
   * is answered with 400, and one over {@link maxBodySize} with 413. The
   * promise can be kept, and awaited after something else.
   */
  body<T = unknown>(): Promise<T>;
  /**
   * The largest body `body()` reads for this request, in bytes, `0` for any:
   * {@link MicroOptions.maxBodySize} until a middleware or the handler sets
   * another, before it calls `body()`. A body already read is held to a
   * smaller limit set since, and one already refused stays refused. NaN or
   * another value that is no whole number of bytes answers 500, body unread.
   */
  maxBodySize: number;
  /** Values a middleware leaves for the handlers after it. */
  state: Record<string, unknown>;
  /**
   * The client's IP address on Node: the socket's or, with `serve()`'s
   * `trustProxy`, the one your proxies vouch for. `undefined` where the
   * runtime gives none, as on Workers, whose platform sends it in the
   * `cf-connecting-ip` header.
   */
  readonly clientAddress: string | undefined;
}

/**
 * A route handler. What it returns is the response: a `Response` as it is,
 * a string as plain text, `undefined` as 204 No Content, a stream, `Blob` or bytes
 * as the body, and anything else as JSON.
 * @public API
 */
export type Handler<TEnv = unknown> = (request: Request, ctx: RouteContext<TEnv>) => unknown;

/**
 * Middleware. It answers by returning a value, as a handler does, or lets
 * the request go on by returning `next()` (whose response it may change)
 * or by returning nothing. `next()` resolves with the response to an error
 * thrown further in, as to anything else: it does not reject, so what a
 * middleware does to a response it does to an error's too.
 * @public API
 */
export type Middleware<TEnv = unknown> = (
  request: Request,
  ctx: RouteContext<TEnv>,
  next: () => Promise<Response>,
) => unknown;

/**
 * Answers an error thrown by a handler or middleware. What it returns is the
 * response, as for a handler; when it returns nothing, the error is answered
 * with the default problem document.
 * @public API
 */
export type ErrorHandler<TEnv = unknown> = (
  error: unknown,
  request: Request,
  ctx: RouteContext<TEnv>,
) => unknown;

/**
 * The application's entry point for the runtime: `export default { fetch:
 * app.handler }` on Workers, `serve(app)` from `@expressots/micro/node` on
 * Node.
 * @public API
 */
export type FetchHandler<TEnv = unknown> = (
  request: Request,
  env?: TEnv,
  executionContext?: ExecutionContextLike,
) => Promise<Response>;

/**
 * A route of the application, as {@link MicroApp.routes} lists it.
 * @public API
 */
export interface RouteInfo {
  method: string;
  /** The full path, global prefix included. */
  path: string;
}

/**
 * Options of {@link micro}.
 * @public API
 */
export interface MicroOptions {
  /** A prefix for every route, e.g. `"/api"`. Middleware paths are not prefixed. */
  globalPrefix?: string;
  /**
   * The environment, which decides what an error response tells. In
   * `"development"` and `"test"`, and nowhere else, a 404 lists the closest
   * routes and an unexpected error's message is sent. In `"production"` logs
   * are JSON, elsewhere text. Defaults to `NODE_ENV`,
   * and to `"production"` where that is not set.
   */
  environment?: string;
  /**
   * The largest body `ctx.body()` reads, in bytes; a larger one is answered
   * with 413. Defaults to 1 MiB. `0` reads any size, which on Workers lets one
   * request use up the isolate's 128 MB. Anything else that is not a whole
   * number of bytes, such as NaN, stops the start (EXP4006).
   */
  maxBodySize?: number;
}

/**
 * A micro application.
 * @public API
 */
export interface MicroApp<TEnv = unknown> {
  /** Add a route for GET (and HEAD). Middleware for the route alone goes before the handler. */
  get(path: string, ...handlers: [...Array<Middleware<TEnv>>, Handler<TEnv>]): this;
  post(path: string, ...handlers: [...Array<Middleware<TEnv>>, Handler<TEnv>]): this;
  put(path: string, ...handlers: [...Array<Middleware<TEnv>>, Handler<TEnv>]): this;
  patch(path: string, ...handlers: [...Array<Middleware<TEnv>>, Handler<TEnv>]): this;
  delete(path: string, ...handlers: [...Array<Middleware<TEnv>>, Handler<TEnv>]): this;
  /**
   * Add middleware, for every request or for those under a path. As in
   * Express, it runs in the order it was added among the routes: middleware
   * added after a route does not run for requests that route answers.
   */
  use(...middleware: Array<Middleware<TEnv>>): this;
  use(path: string, ...middleware: Array<Middleware<TEnv>>): this;
  /** Answer errors with a handler of your own instead of the default problem document. */
  setErrorHandler(handler: ErrorHandler<TEnv>): this;
  /** The routes, in the order they match. */
  routes(): Array<RouteInfo>;
  /** The application's entry point for the runtime. Bound: pass it on as it is. */
  readonly handler: FetchHandler<TEnv>;
}

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

type Layer<TEnv> =
  // Only a route has a handler: that tells the two apart.
  // The mount encoded and in lower case, as a request's path is compared with it.
  | { mount: string; middleware: Array<Middleware<TEnv>>; handler?: undefined }
  | {
      method: Method;
      compiled: CompiledPath;
      middleware: Array<Middleware<TEnv>>;
      /** `createApp()` leaves a route's own body limit on its handler. */
      handler: Handler<TEnv> & { maxBodySize?: number };
    };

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

/** `Response` as it was when this module was loaded: a library may replace the global one. */
const LoadedResponse = globalThis.Response;

/**
 * Turn what a handler returned into the response. `status` is the route's
 * own, where it declares one: it holds for everything but a `Response`,
 * which has its own. Without one it is 200, or 204 for `undefined`. A status
 * that has no body (204, 205, 304) drops the value.
 *
 * `around` is above 0 where a middleware or an interceptor gets the response:
 * its headers can then be changed. Those of `Response.redirect()`, `fetch()`
 * and, on Node, `Response.error()` cannot, and only a change shows it, so one
 * that changes nothing is tried. Only what refuses it is copied, with its body
 * unread. `Response.error()` has a status no copy can have: that throws.
 * @internal
 */
export function toResponse(
  value: unknown,
  around?: number,
  hooks?: AdapterRequest,
  status?: number,
): Response {
  if (value instanceof LoadedResponse || value instanceof Response) {
    if (around && !(RESPOND in value)) {
      try {
        value.headers.delete("_");
      } catch {
        return new Response(value.body, value);
      }
    }
    return value;
  }
  status ??= value === undefined ? 204 : 200;
  if (value === undefined || status === 204 || status === 205 || status === 304)
    return respond(null, status, {}, hooks);
  // Text, not HTML: a string made from what a caller sent cannot run a script.
  if (typeof value === "string")
    return respond(value, status, { "content-type": "text/plain; charset=utf-8" }, hooks);
  if (
    value instanceof ReadableStream ||
    value instanceof Blob ||
    value instanceof ArrayBuffer ||
    ArrayBuffer.isView(value)
  ) {
    // A Blob may know its type. Without one a browser would guess from the bytes.
    const type = (value as Blob).type || "application/octet-stream";
    return new Response(value as BodyInit, { status, headers: { "content-type": type } });
  }
  const json = JSON.stringify(value);
  // undefined for a function or a symbol: Response.json() then throws as it always has.
  return json === undefined
    ? Response.json(value)
    : respond(json, status, { "content-type": "application/json" }, hooks);
}

/**
 * Whether a value has to be awaited. Told by its `then`, not by class: a
 * library may have promises of its own, or have replaced the global `Promise`.
 * Such a value may have no `catch`, and its `then` may return nothing or give
 * another value: {@link adopt} it before anything else.
 * @internal
 */
export const isPending = (value: unknown): value is Promise<unknown> =>
  typeof (value as { then?: unknown } | null | undefined)?.then === "function";

// Looks like it does nothing, and must stay: an async function that returns a
// value calls the value's own `then`. `await value` passes over it on a native
// promise, and `Promise.resolve(value)` gives that same promise back.
const ownThen = async <T>(value: T | PromiseLike<T>): Promise<T> => {
  // Its own `then` may never look at the rejection of the native promise it is
  // on. Nobody else would, and an unhandled rejection ends a Node process.
  if (value instanceof Promise) {
    try {
      Promise.prototype.then.call(value, undefined, () => undefined);
    } catch {
      // A proxy, or a class whose constructor takes no executor.
    }
  }
  return value;
};

/**
 * A promise of what a value's own `then` hands to its callbacks, whatever that
 * `then` returns: this is what counts wherever an application gives a promise.
 * Do not replace it with `await`, see `ownThen`. Where `then` is the native
 * one, both give the same, and the shorter way is faster.
 * @internal
 */
export const adopt = <T>(value: T | PromiseLike<T>): Promise<T> =>
  isPending(value) && value.then !== Promise.prototype.then
    ? ownThen(value as PromiseLike<T>)
    : Promise.resolve(value);

/**
 * A promise that whoever gets it may take later: it has a handler from the
 * start. It still rejects, for whoever awaits it.
 * @internal
 */
export const heldPromise = <T>(promise: Promise<T>): Promise<T> => {
  promise.catch(() => undefined);
  return promise;
};

// Its own function: a callback in `answerTo` would cost every request.
const answerLater = async (
  value: unknown,
  hooks?: AdapterRequest,
  status?: number,
): Promise<Response> => toResponse(await adopt(value), 0, hooks, status);

/**
 * The response to what a handler returned, with no promise where the value is
 * there already. `status` as {@link toResponse} takes it.
 * @internal
 */
export const answerTo = (
  value: unknown,
  hooks?: AdapterRequest,
  status?: number,
): Response | Promise<Response> =>
  isPending(value) ? answerLater(value, hooks, status) : toResponse(value, 0, hooks, status);

/**
 * The fields of a query or a form. A name given more than once becomes an
 * array, in order. The object inherits nothing, so `constructor` and
 * `__proto__` are names like any other.
 */
function fieldsOf<T>(source: {
  forEach(visit: (value: T, key: string) => void): void;
}): Record<string, T | Array<T>> {
  const fields = Object.create(null) as Record<string, T | Array<T>>;
  source.forEach((value, key) => {
    const existing = fields[key];
    if (existing === undefined) fields[key] = value;
    else if (Array.isArray(existing)) existing.push(value);
    else fields[key] = [existing, value];
  });
  return fields;
}

function tooLarge(limit: number): HttpError {
  return new HttpError(413, `The request body is larger than ${limit} bytes.`, {
    details: { limit },
  });
}

const REQUEST = /* @__PURE__ */ Symbol("request");
const BODY_SIZE = /* @__PURE__ */ Symbol("bodySize");

/**
 * Refuse a body limit that is not a whole number of bytes, `least` or more:
 * NaN, which an unset variable gives, would otherwise compare as no limit.
 * @internal
 */
export function checkLimit(limit: number, least: 0 | 1, requestedBy: string): void {
  if (Number.isInteger(limit) && limit >= least) return;
  throw failure(
    requestedBy,
    `cannot use this ${typeof limit} as maxBodySize`,
    "it counts bytes.",
    `Use a whole number of bytes${least ? " above 0" : ", or 0 for no limit"}.`,
  );
}

/** The part of a request's `ctx` that its body is held to. */
interface BodyLimit {
  maxBodySize: number;
  [BODY_SIZE]: number;
}

/** Leave a body's size on `ctx`, and refuse one over the limit `ctx` has now (0 for none). */
function checkSize(ctx: BodyLimit, size: number): void {
  const limit = ctx.maxBodySize;
  checkLimit(limit, 0, "ctx.maxBodySize");
  ctx[BODY_SIZE] = size;
  if (limit > 0 && size > limit) throw tooLarge(limit);
}

/** Decodes UTF-8. Without `stream` a decode keeps no state, so one serves every request. */
const utf8 = new TextDecoder();

/**
 * Read and parse a body. One over the limit `ctx` has now is refused from
 * its declared length before a byte is read, and counted as it arrives when
 * it declares none.
 */
async function readBody(
  request: Request,
  ctx: BodyLimit,
  hooks: AdapterRequest | undefined,
): Promise<unknown> {
  const limit = ctx.maxBodySize;
  const direct = hooks?.[READ_BODY]();
  if (direct === null || (!direct && request.body === null)) return undefined;
  const contentType = direct ? direct.contentType : (request.headers.get("content-type") ?? "");
  const declared = direct ? direct.contentLength : Number(request.headers.get("content-length"));
  checkSize(ctx, declared);
  const type =
    contentType === "application/json"
      ? contentType
      : contentType.split(";")[0].trim().toLowerCase();
  const json = type === "application/json" || type.endsWith("+json");
  const form = type === "application/x-www-form-urlencoded";

  const textual = json || form || type.startsWith("text/");
  let text: string;

  if (direct && textual && declared >= 0) {
    // An adapter decodes text from its own buffers, with no copy. Its server
    // ends the body at the declared length; without one, bytes are counted.
    text = await direct.text(limit, tooLarge);
    if (text === "") return undefined;
  } else {
    let bytes: Uint8Array;
    if (direct) bytes = await direct.read(limit, tooLarge);
    else {
      // Read the stream, stopping at `limit` bytes (0 for none) as it arrives.
      const reader = (request.body as ReadableStream<Uint8Array>).getReader();
      const chunks: Array<Uint8Array> = [];
      let total = 0;
      let part;
      while (!(part = await reader.read()).done) {
        total += part.value.byteLength;
        if (limit > 0 && total > limit) {
          // Not waited for: where a middleware holds a clone, it settles only
          // once the clone is read or cancelled.
          reader.cancel().catch(() => undefined);
          throw tooLarge(limit);
        }
        // A copy, as a view would keep all of the runtime's buffer. `slice()` of a `Buffer` is a view.
        chunks.push(new Uint8Array(part.value));
      }
      bytes = new Uint8Array(total);
      // From the last one back, so that `total` counts down to where each begins.
      for (const chunk of chunks.reverse()) bytes.set(chunk, (total -= chunk.byteLength));
    }
    if (!(ctx[BODY_SIZE] = bytes.byteLength)) return undefined;
    if (type === "multipart/form-data") {
      try {
        const headers = { "content-type": contentType };
        return fieldsOf(await new Response(bytes, { headers }).formData());
      } catch {
        throw new HttpError(400, "The request body is not valid multipart/form-data.");
      }
    }
    if (!textual) return bytes;
    // Text is decoded from the bytes: workerd warns that `text()` on a form
    // body may corrupt it.
    text = utf8.decode(bytes);
  }
  if (json) {
    try {
      return JSON.parse(text);
    } catch {
      throw new HttpError(400, "The request body is not valid JSON.");
    }
  }
  return form ? fieldsOf(new URLSearchParams(text)) : text;
}

/**
 * Create a micro application.
 *
 * @example
 * ```typescript
 * import { micro } from "@expressots/micro";
 *
 * const app = micro({ globalPrefix: "/api" });
 * app.get("/users/:id", (request, ctx) => ({ id: ctx.params.id }));
 *
 * export default { fetch: app.handler };
 * ```
 * `challenge` is for `createApp()`: the `WWW-Authenticate` of a 401 that is
 * thrown, which then no cache keeps.
 * @public API
 */
export function micro<TEnv = unknown>(
  options: MicroOptions = {},
  challenge?: string,
): MicroApp<TEnv> {
  const { environment } = options;
  // An error's own words are for whoever develops. Any other name, `prod` or
  // `staging`, is a place where strangers call.
  const shows = /^(development|test)$/.test(environmentOf(environment));

  // 1 MiB, as the Cloudflare adapter has.
  const maxBodySize = options.maxBodySize ?? 1024 * 1024;
  checkLimit(maxBodySize, 0, "createApp() or micro()");

  /**
   * What handlers get as `ctx`. A class, so that
   * `clientAddress` and the environment are getters every request shares:
   * one that reads neither makes nothing for them.
   */
  class Context implements RouteContext<TEnv> {
    // `declare`: the constructor sets these, so each is written once, not twice.
    declare readonly [REQUEST]: Request;
    declare url: URL;
    declare query: Query;
    declare env: TEnv;
    declare waitUntil: RouteContext["waitUntil"];
    declare body: RouteContext["body"];
    params: Record<string, string> = {};
    state: Record<string, unknown> = {};
    maxBodySize = maxBodySize;
    [BODY_SIZE] = 0;
    constructor(
      request: Request,
      url: URL,
      env: TEnv,
      waitUntil: RouteContext["waitUntil"],
      body: RouteContext["body"],
    ) {
      this[REQUEST] = request;
      this.url = url;
      this.query = url.search ? fieldsOf(url.searchParams) : Object.create(null);
      this.env = env;
      this.waitUntil = waitUntil;
      this.body = body;
    }
    get clientAddress(): string | undefined {
      return (this[REQUEST] as Partial<AdapterRequest>)[CLIENT_ADDRESS]?.();
    }
    get [ENVIRONMENT](): string | undefined {
      return environment;
    }
  }

  const stack: Array<Layer<TEnv>> = [];
  const index = new RouteIndex();
  let errorHandler: ErrorHandler<TEnv> | undefined;

  /** Refuse what no request could call: it would fail, or let requests by, much later. */
  const onlyFunctions = (requestedBy: string, list: ReadonlyArray<unknown>): void => {
    if (list.some((item) => typeof item !== "function"))
      throw failure(
        requestedBy,
        "lists something that is no function",
        "it is no middleware or handler, or not loaded yet: two files import each other.",
        "List functions, or move what both need into a third.",
      );
  };

  /** The function that registers routes for a method. */
  const adder =
    (method: Method) =>
    (path: string, ...handlers: Array<Middleware<TEnv> | Handler<TEnv>>): MicroApp<TEnv> => {
      const handler = handlers.pop() as Handler<TEnv>;
      onlyFunctions(`${method} ${path}`, [handler, ...handlers]);
      const compiled = compilePath(joinPath(options.globalPrefix ?? "", path));
      index.addRoute(
        stack.push({ method, compiled, middleware: handlers as Array<Middleware<TEnv>>, handler }) -
          1,
        method,
        compiled.path,
      );
      return app;
    };

  const answerError = async (
    error: unknown,
    request: Request,
    ctx: RouteContext<TEnv>,
    hooks: AdapterRequest | undefined,
    around?: number,
  ): Promise<Response> => {
    if (hooks) error = hooks[EXPLAIN_ERROR](error);
    if (errorHandler) {
      try {
        const answer = await adopt(errorHandler(error, request, ctx));
        if (answer !== undefined) return toResponse(answer, around, hooks);
      } catch (thrown) {
        error = thrown;
      }
    }
    // Once more as an unknown error, if reading this one threw, or its details
    // are not JSON.
    for (const failure of [error, undefined]) {
      try {
        const problem = problemFromError(failure, {
          instance: ctx.url.pathname,
          exposeUnexpected: shows,
        });
        const response = problemResponse(problem, challenge);
        // Also an error with a 4xx status whose text was withheld, which has
        // this type: here is where to find it.
        if (problem.status >= 500 || problem.type === errorTypeUri("internal-server-error")) {
          const at = requestFields(request.method, ctx.url.pathname);
          log(environment, "error", `Unhandled error in ${at.method} ${at.path}`, { ...at, error });
        }
        return response;
      } catch {
        // The next one says so.
      }
    }
    throw error;
  };

  const direct = (
    request: Request,
    env?: unknown,
    executionContext?: ExecutionContextLike,
  ): Response | Promise<Response> => {
    const hooks = adapterHooks(request);
    const url = hooks ? hooks[PARSED_URL] : new URL(request.url);
    const pathname = url.pathname;
    const method = request.method;
    let body: Promise<unknown> | undefined;
    const ctx: Context = new Context(
      request,
      url,
      env as TEnv,
      (promise) => {
        // Adopted for a runtime too: Workers would pass over its own `then`.
        const work = adopt(promise);
        if (executionContext) executionContext.waitUntil(work);
        else {
          work.catch((error) =>
            log(environment, "error", "A waitUntil() promise failed", { error }),
          );
        }
      },
      <T>() =>
        (body = heldPromise(
          body
            ? body.then((value) => {
                // Read under a middleware's limit, perhaps: this one may be smaller.
                checkSize(ctx, ctx[BODY_SIZE]);
                return value;
              })
            : readBody(request, ctx, hooks),
        )) as Promise<T>,
    );

    // A layer's middleware from `index` on, then its handler or, where it has
    // none, the layers from `after` on.
    const run = async (after: number, layer: Layer<TEnv>, index = 0): Promise<Response> => {
      // An error is answered where it is thrown, so the middleware around it
      // gets the response to it from next(), as it gets any other.
      try {
        let downstream: Promise<Response> | undefined;
        const next = (): Promise<Response> => (downstream ??= run(after, layer, index + 1));
        let answer = layer.middleware[index]
          ? layer.middleware[index](request, ctx, next)
          : layer.handler
            ? answerTo(layer.handler(request, ctx), hooks)
            : dispatch(after);
        // Asked first: a value that is there already costs no promise.
        if (isPending(answer)) answer = await adopt(answer);
        return answer === undefined ? next() : toResponse(answer, index, hooks);
      } catch (error) {
        return answerError(error, request, ctx, hooks, index);
      }
    };

    // The layers this request can reach, in stack order: every middleware
    // layer, and only the routes for its method whose paths can match.
    const reachable = index.candidates(method, pathname);
    const dispatch = (position: number): Response | Promise<Response> => {
      for (; position < reachable.length; position++) {
        const layer = stack[reachable[position]];
        if (layer.handler) {
          const params = matchPath(layer.compiled, pathname);
          if (!params) continue;
          ctx.params = params;
          // Before the route's own middleware, which may read the body too.
          ctx.maxBodySize = layer.handler.maxBodySize ?? ctx.maxBodySize;
          if (!layer.middleware[0]) return answerTo(layer.handler(request, ctx), hooks);
        } else if (
          // The mount path or below it, as Express's `app.use(path)` decides.
          layer.mount !== "/" &&
          !`${pathname.toLowerCase()}/`.startsWith(layer.mount + "/")
        )
          continue;
        return run(position + 1, layer);
      }
      // An OPTIONS request no route answers: the methods its path has, as
      // Express answers it.
      const allow =
        method === "OPTIONS" &&
        [
          ...new Set(
            stack.flatMap((layer) =>
              layer.handler && layer.compiled.regex.test(pathname)
                ? layer.method === "GET"
                  ? ["GET", "HEAD"]
                  : layer.method
                : [],
            ),
          ),
        ].join();
      const answer = allow
        ? respond(allow, 200, { allow, "content-type": "text/plain; charset=utf-8" }, hooks)
        : (request as Partial<AdapterRequest>)[UNMATCHED]?.();
      if (answer) return answer;
      const suggestions = shows ? suggestRoutes(app.routes(), method, pathname) : [];
      return problemResponse({
        type: errorTypeUri("not-found"),
        title: "Route Not Found",
        status: 404,
        detail: `Route '${method} ${pathname}' does not exist`,
        instance: pathname,
        errorCode: "EXP2003",
        timestamp: new Date().toISOString(),
        suggestions: suggestions[0] && suggestions,
      });
    };

    try {
      const answer = dispatch(0);
      return isPending(answer)
        ? answer.catch((error) => answerError(error, request, ctx, hooks))
        : answer;
    } catch (error) {
      return answerError(error, request, ctx, hooks);
    }
  };
  const handler: FetchHandler<TEnv> = async (request, env, executionContext) => {
    const response = await direct(request, env, executionContext);
    // An adapter with hooks leaves the body out itself.
    if (request.method === "HEAD" && !adapterHooks(request) && response.body) {
      void response.body.cancel().catch(() => undefined);
      return new Response(null, response);
    }
    return response;
  };

  DIRECT.set(handler, direct);

  const app: MicroApp<TEnv> = {
    get: adder("GET"),
    post: adder("POST"),
    put: adder("PUT"),
    patch: adder("PATCH"),
    delete: adder("DELETE"),

    use(...args: Array<string | Middleware<TEnv>>) {
      const path = typeof args[0] === "string" ? (args.shift() as string) : "";
      const mount = encodePath(joinPath(path, "")).toLowerCase();
      onlyFunctions("use()", args);
      index.addRoute(
        stack.push({ mount, middleware: args as Array<Middleware<TEnv>> }) - 1,
        "",
        "/",
      );
      return app;
    },

    setErrorHandler(handlerOfErrors) {
      errorHandler = handlerOfErrors;
      return app;
    },

    routes() {
      return stack.flatMap((layer) =>
        layer.handler ? { method: layer.method, path: layer.compiled.path } : [],
      );
    },

    handler: Object.assign(handler, { [ENVIRONMENT]: environment }),
  };
  return app;
}
