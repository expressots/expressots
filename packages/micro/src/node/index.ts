/**
 * The Node adapter: serves a micro application with `node:http`.
 *
 * It converts in the direction the runtime-neutral core needs: Node's
 * request becomes a Fetch `Request` whose body streams from the socket,
 * and the `Response` is written back to Node's response as it streams.
 * By default both are light objects (./light.ts) that become real Fetch
 * objects only when code needs one.
 */

import {
  createServer,
  type IncomingMessage,
  type RequestListener,
  type Server,
  type ServerResponse,
} from "node:http";
import {
  CLIENT_ADDRESS,
  DIRECT,
  ENVIRONMENT,
  EXPLAIN_ERROR,
  LIGHT_PARTS,
  PARSED_URL,
  READ_BODY,
  RESPOND,
  UNMATCHED,
  type AdapterRequest,
} from "../adapter-hooks.js";
import { environmentOf, log, requestFields } from "../log.js";
import { adopt, type FetchHandler } from "../micro.js";
import { bodySource, wholeBody, type BodySource } from "./body.js";
import { isClientLeft } from "./client-left.js";
import { watchBootstrap } from "./bootstrap.js";
import { checkServe } from "./check-serve.js";
import { isCheckRun, logCheckRun } from "./check-run.js";
import { addressReader, type TrustProxy } from "./client-address.js";
import { handOver, isV4, stopperOf, type Fallback, type StopFallback } from "./fallback.js";
import {
  HANDOVER,
  installRequestShim,
  NodeRequest,
  sentWith,
  type LightResponse,
} from "./light.js";
import { urlReader } from "./light-url.js";
import { bodyWriter, type BodyWriter } from "./one-write.js";
import { listenError } from "./port-in-use.js";
import {
  checkShutdown,
  finishOnSignal,
  startOnSignal,
  stopBy,
  stoppingOn,
  stopTimes,
  within,
  type ShutdownOptions,
} from "./shutdown.js";
import { endQuietly } from "./start-failure.js";
import { onlyRoutes, startStudio, type StudioOptions, type StudioSession } from "./studio.js";
import { inTurns } from "./turns.js";
import { isClosing, settleBody } from "./unread.js";
import { clearHead, lengthOf, textResponse, writeResponse } from "./write.js";

export { clientAddress } from "../adapter-hooks.js";
export type { TrustProxy } from "./client-address.js";
export type { Fallback } from "./fallback.js";
export { rateLimit, type RateLimitOptions } from "./rate-limit.js";
export type { ShutdownOptions } from "./shutdown.js";
export type { StudioOptions } from "./studio.js";

/**
 * An application, or its fetch handler.
 * @public API
 */
export type Fetchable<TEnv = unknown> = FetchHandler<TEnv> | ServableApp<TEnv>;

/**
 * An application with its fetch handler and, optionally, what has to run
 * before it serves and after it stops, such as the `onBootstrap()` and
 * `onShutdown()` hooks of an ExpressoTS v5 application.
 * @public API
 */
export interface ServableApp<TEnv = unknown> {
  handler: FetchHandler<TEnv>;
  /** Awaited by {@link serve} before the server listens. If it fails, no port is opened. */
  start?(): unknown;
  /**
   * Awaited by {@link serve} once the server has closed, or when it could not
   * listen. On a signal during the start it is called at once, while `start()`
   * still runs.
   */
  stop?(): unknown;
}

/**
 * Options of {@link toNodeHandler}.
 * @public API
 */
export interface NodeHandlerOptions<TEnv = unknown> {
  /** What handlers receive as `ctx.env`. */
  env?: TEnv;
  /**
   * Hand handlers a light request, and write a plain value's response
   * without building a Fetch `Response`: two to three times less work per
   * request. The request becomes a real `Request` the first time code needs
   * one, and `globalThis.Request` is replaced, once, by a subclass that
   * accepts it, so `new Request(request)` works; `instanceof Request` still
   * holds for every request. Node's `fetch()` takes no light request as it
   * is: pass `request.clone()`. `false` builds a full `Request` for every
   * request and touches no global. Defaults to `true`.
   */
  lightweight?: boolean;
  /**
   * Answers every request no route matches, instead of the 404: a Node
   * request listener, such as an Express application, given Node's own
   * request with its body unread. It runs where the 404 would be made, so
   * the application's middleware runs first. Left out, such a request is
   * answered with the 404 problem document. The application has to be built
   * with `micro()` or `createApp()`.
   *
   * The application keeps what its routes match: HEAD where there is a GET
   * route, OPTIONS on a route's path, any case, a trailing slash. A target
   * the two could read as different paths (dot segments, a backslash, a
   * `#`, two slashes at the end) is answered with the 404, not handed over.
   * One that names its host (`GET http://host/path`) reaches the listener as
   * its path, `/path`.
   *
   * {@link serve} stops the listener of `AppExpress.getRequestListener()`
   * (ExpressoTS v4) after the application, however the server ends. Pass that
   * listener itself: a function around it is not stopped.
   *
   * Studio, where {@link serve} runs it, records what that listener answers
   * too. Any other listener may have an agent of its own, so what it answers
   * is not in Studio.
   */
  fallback?: Fallback;
  /**
   * The proxies in front of the application, so that `ctx.clientAddress` is
   * the client's address and not the proxy's: how many there are (`1` behind
   * one load balancer), or their addresses and ranges, e.g. `["10.0.0.0/8"]`.
   * `X-Forwarded-For` is then read from its right end, past those proxies and
   * no further, so a client cannot choose its address by sending the header.
   * Left out, the header is ignored, and a request that has one is reported
   * once; `false` says there is no proxy.
   */
  trustProxy?: TrustProxy;
}

/**
 * Options of {@link serve}.
 * @public API
 */
export interface ServeOptions<TEnv = unknown> extends NodeHandlerOptions<TEnv> {
  /** Port to listen on. `0` picks a free one. Defaults to 3000. */
  port?: number | string;
  /** Address to listen on. Defaults to every address. */
  hostname?: string;
  /**
   * ExpressoTS Studio. Left out, the agent starts when
   * `@expressots/studio-agent` is installed and the environment, the
   * application's or `NODE_ENV`, is `"development"`; `true` or options start it in any environment, `false` never.
   * `EXPRESSOTS_STUDIO=false` turns it off too.
   */
  studio?: boolean | StudioOptions;
  /**
   * On SIGTERM and SIGINT the server stops accepting requests, finishes those
   * in progress and their `waitUntil()` work, runs the application's `stop()`,
   * stops the v4 application given as `fallback`, and ends the process: with status 1 if anything was cut off or failed.
   * All of it together has 8 seconds.
   * During the start it stops what has started instead, and opens no port; there a second signal ends the process at once.
   * `{ timeout }` changes how long; `false` leaves signals to you.
   */
  shutdown?: false | ShutdownOptions;
}

/** The environment the application was given, for what is logged about it. */
function environmentGiven(handler: object): string | undefined {
  return (handler as { [ENVIRONMENT]?: string })[ENVIRONMENT];
}

function toRequest(
  req: IncomingMessage,
  url: URL,
  signal: AbortSignal,
  source: BodySource | undefined,
): Request {
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (value === undefined) continue;
    for (const item of Array.isArray(value) ? value : [value]) headers.append(name, item);
  }
  const method = req.method ?? "GET";
  const init: RequestInit & { duplex?: "half" } = { method, headers, signal };
  if (source) {
    init.body = source.stream;
    init.duplex = "half";
  }
  return new Request(url, init);
}

/**
 * A `node:http` request listener for an application, to pass to
 * `http.createServer()`, `https.createServer()` or a framework that takes one.
 *
 * @example
 * ```typescript
 * import { createServer } from "node:http";
 * import { toNodeHandler } from "@expressots/micro/node";
 *
 * createServer(toNodeHandler(app)).listen(3000);
 * ```
 * It has no life cycle: it starts and stops neither the application nor a
 * `fallback`. Call their `stop()` yourself, or use {@link serve}.
 * @public API
 */
export function toNodeHandler<TEnv = unknown>(
  app: Fetchable<TEnv>,
  options: NodeHandlerOptions<TEnv> = {},
): RequestListener {
  checkServe("toNodeHandler()", app, options);
  const fetch = typeof app === "function" ? app : app.handler;
  if (options.lightweight === false) return standardHandler(fetch, options);
  installRequestShim();
  const { env, fallback } = options;
  const environment = environmentGiven(fetch);
  const adapter = {
    fallback,
    environment,
    addressOf: addressReader(options.trustProxy, "toNodeHandler", environment),
  };
  const readUrl = urlReader();
  const endWith = bodyWriter();
  const answerTo = DIRECT.get(fetch) ?? fetch;
  return inTurns((req, res) => {
    if (isClosing(req)) return;
    let url: URL | undefined;
    try {
      // `Request` refuses TRACE, so a full one could not be made when code needs it.
      if (req.method !== "TRACE") url = readUrl(req);
    } catch {
      // No URL: answered below.
    }
    if (!url) {
      settleBody(req, res);
      res.statusCode = 400;
      res.end();
      return;
    }
    const head = req.method === "HEAD";
    const request = new NodeRequest(req, res, url, adapter);
    const failed = (error: unknown): void =>
      failUnlessAnswered(request[HANDOVER], error, request, res, environment);
    const write = (response: Response): Promise<void> | void => {
      const handover = request[HANDOVER];
      if (handover) {
        return unlessAnswered(handover, () => writeLight(response, req, res, head, endWith)).catch(
          failed,
        );
      }
      try {
        return writeLight(response, req, res, head, endWith)?.catch(failed);
      } catch (error) {
        return failed(error);
      }
    };
    try {
      const answer = answerTo(request as unknown as Request, env);
      // An answer that is there is written at once, in the event of its request.
      // Told by its `then`, not by class: a library may have replaced the global
      // `Response` or `Promise`. What is no answer at all fails in write().
      if (typeof (answer as Partial<Promise<Response>> | undefined)?.then === "function") {
        (answer as Promise<Response>).then(write, failed);
      } else {
        void write(answer as Response);
      }
    } catch (error) {
      failed(error);
    }
  });
}

/** Write a response, straight from its parts while it is still a light one. */
function writeLight(
  response: Response,
  req: IncomingMessage,
  res: ServerResponse,
  head: boolean,
  endWith: BodyWriter,
): Promise<void> | void {
  const parts = (response as unknown as LightResponse)[LIGHT_PARTS];
  if (!parts) return writeResponse(response, res, head);
  const [body, status, headers] = parts;
  // The body's own length, whatever middleware set. Without a body only a
  // HEAD or a 304 can name one, that of the answer it stands for.
  const length = body === null ? 0 : Buffer.byteLength(body);
  if (body !== null) headers["content-length"] = String(length);
  else if (status === 204) delete headers["content-length"];
  else if (status !== 304 && !(head && "content-length" in headers)) {
    headers["content-length"] = "0";
  } else lengthOf(headers["content-length"] as string | undefined);
  settleBody(req, res);
  res.writeHead(status, headers);
  if (body === null || head) res.end();
  else endWith(res, body, length);
}

/**
 * For a request the fallback was given: its answer stands, whatever the
 * application's middleware returned after it. Only when it failed before
 * answering is the application's response, the error's, written.
 */
function unlessAnswered(
  handover: Promise<Response>,
  write: () => Promise<void> | void,
): Promise<void> {
  return handover.then(() => undefined, write);
}

function failUnlessAnswered(
  handover: Promise<Response> | undefined,
  error: unknown,
  request: Pick<Request, "method" | "url">,
  res: ServerResponse,
  environment: string | undefined,
): void {
  if (handover) void unlessAnswered(handover, () => fail(error, request, res, environment));
  else fail(error, request, res, environment);
}

function fail(
  error: unknown,
  request: Pick<Request, "method" | "url">,
  res: ServerResponse,
  environment: string | undefined,
): void {
  if (!isClientLeft(error)) {
    // The path alone, as the application has it: a query holds tokens.
    const at = requestFields(request.method, new URL(request.url).pathname);
    log(environment, "error", `Could not answer ${at.method} ${at.path}`, { ...at, error });
  }
  if (res.headersSent) {
    res.destroy();
  } else {
    clearHead(res);
    if (res.req) settleBody(res.req, res);
    res.statusCode = 500;
    res.setHeader("cache-control", "no-store");
    res.setHeader("content-length", 0);
    res.end();
  }
}

const NODE_REQUEST = Symbol("nodeRequest");

/** What every full request carries for the core: its answers then know the length of their text. */
const HOOKS = {
  [RESPOND]: textResponse,
  [EXPLAIN_ERROR]: (error: unknown): unknown => error,
};

/** A full Fetch `Request` for every request, as before the light objects. */
function standardHandler<TEnv>(
  fetch: FetchHandler<TEnv>,
  { env, fallback, trustProxy }: NodeHandlerOptions<TEnv>,
): RequestListener {
  const environment = environmentGiven(fetch);
  const addressOf = addressReader(trustProxy, "toNodeHandler", environment);
  const readUrl = urlReader();
  function readAddress(this: { [NODE_REQUEST]: IncomingMessage }): string | undefined {
    return addressOf(this[NODE_REQUEST]);
  }
  return inTurns((req, res) => {
    if (isClosing(req)) return;
    const aborted = new AbortController();
    res.once("close", () => {
      if (!res.writableFinished) aborted.abort();
    });

    let request: Request;
    let url: URL;
    const source = req.method === "GET" || req.method === "HEAD" ? undefined : bodySource(req);
    try {
      // Node's `Request` refuses it below, Bun's does not.
      if (req.method === "TRACE") throw new TypeError("TRACE is refused.");
      url = readUrl(req);
      request = toRequest(req, url, aborted.signal, source);
    } catch {
      settleBody(req, res);
      res.statusCode = 400;
      res.end();
      return;
    }

    Object.assign(request, {
      [NODE_REQUEST]: req,
      [CLIENT_ADDRESS]: readAddress,
      [PARSED_URL]: url,
      [READ_BODY]: (): ReturnType<AdapterRequest[typeof READ_BODY]> =>
        wholeBody(request, source, req),
      ...HOOKS,
    });
    let handover: Promise<Response> | undefined;
    if (fallback) {
      Object.defineProperty(request, UNMATCHED, {
        value: () => (handover ??= handOver(req, res, fallback, environment)?.then(sentWith)),
      });
    }
    // Async, so a function that throws, or returns no promise, is a 500 too.
    (async (): Promise<Response> => fetch(request, env))()
      .then((response) => {
        const write = (): Promise<void> => writeResponse(response, res, request.method === "HEAD");
        return handover ? unlessAnswered(handover, write) : write();
      })
      .catch((error) => failUnlessAnswered(handover, error, request, res, environment));
  });
}

/**
 * Serve an application on Node.
 *
 * @example
 * ```typescript
 * import { micro } from "@expressots/micro";
 * import { serve } from "@expressots/micro/node";
 *
 * const app = micro();
 * app.get("/", () => ({ hello: "world" }));
 *
 * await serve(app, { port: 3000 });
 * ```
 * An application with `start()` is started before the server listens, and
 * one with `stop()` is stopped after it closes, which SIGTERM and SIGINT make
 * it do once it has answered the requests in progress, and during the start at
 * once. With `fallback`, an Express
 * application answers what no route matches, on the same port:
 * `serve(app, { port: 3000, fallback: express })`. A v4 application is stopped
 * too, after this one: `fallback: await v4.getRequestListener()`.
 *
 * In production it logs one line of JSON when it listens, when it has
 * stopped, and when it cannot start.
 *
 * In a check run (`EXPRESSOTS_CHECK=1`, which `expressots check` sets) it starts
 * nothing and opens no port: it returns the server without listening.
 * @throws FrameworkError EXP4001 when another process has the port, EXP4006
 *   when an option cannot be used, such as a `hostname` that is not this machine's,
 *   EXP4003 when a provider's `bootstrap()` fails: it names the provider, and
 *   the error is its `cause`.
 * @returns The listening server, once it listens.
 * @public API
 */
export async function serve<TEnv = unknown>(
  app: Fetchable<TEnv>,
  options: ServeOptions<TEnv> = {},
): Promise<Server> {
  // Neither has been checked yet: what a wrong call left running is stopped too.
  const environment = environmentGiven((typeof app === "function" ? app : app?.handler) ?? {});
  const stopFallback = stopperOf(options?.fallback, environment);
  try {
    checkServe("serve()", app, options);
    return await listen(app, options, environment, stopFallback);
  } catch (error) {
    if (isStopping(options)) {
      // The signal's handler is stopping what has started, and gives the exit
      // status. A rejection nobody handles would end the process before that.
      if (!isStopped(error)) log(environment, "error", "The server did not start", { error });
      return new Promise(() => undefined);
    }
    // The fallback had started already, so whatever failed, it is stopped.
    await stopFallback?.();
    // Elsewhere Node prints it, in colour, when nobody handles it.
    if (environmentOf(environment) === "production") {
      log(environment, "error", "The server did not start", { error });
      endQuietly(error);
    }
    throw error;
  }
}

/** Whether a signal is ending this process and `serve()` handles it: then no port is opened any more. */
function isStopping(options: Pick<ServeOptions, "shutdown"> | null): boolean {
  return options?.shutdown !== false && stoppingOn() !== undefined;
}

/**
 * Whether `start()` ended because `stop()` was called, which is no failure:
 * what `createApp()` of `@expressots/core/next` rejects with then.
 */
function isStopped(error: unknown): boolean {
  return error instanceof Error && error.message === "stop() was called.";
}

async function listen<TEnv>(
  app: Fetchable<TEnv>,
  options: ServeOptions<TEnv>,
  environment: string | undefined,
  stopFallback: StopFallback | undefined,
): Promise<Server> {
  type Listed = { routes: () => Array<{ method: string; path: string }> };
  const routes =
    typeof app === "object" && typeof (app as Partial<Listed>).routes === "function"
      ? (): ReturnType<Listed["routes"]> => (app as unknown as Listed).routes()
      : undefined;
  const lifecycle = typeof app === "object" ? app : undefined;
  checkShutdown(options.shutdown);
  addressReader(options.trustProxy); // a setting it refuses stops the start here
  if (isCheckRun()) {
    // The wiring is checked: createApp() did that. bootstrap() is no part of a
    // check. The server is given closed, not an error and no exit: what called
    // serve() may start the v4 application next, or be the CLI's loader, and
    // either has yet to report. Nothing is open, so the process ends by itself.
    logCheckRun(environment);
    return createServer();
  }
  const never = new Promise<never>(() => undefined);
  if (isStopping(options)) {
    await stopFallback?.(stoppingOn());
    return never;
  }
  const stopApp = async (): Promise<boolean> => {
    try {
      await adopt(lifecycle?.stop?.());
      return true;
    } catch (error) {
      log(environment, "error", "The application did not stop cleanly", { error });
      return false;
    }
  };
  const describe =
    typeof app === "object" && typeof (app as { describe?: unknown }).describe === "function"
      ? (): unknown => (app as unknown as { describe: () => unknown }).describe()
      : undefined;
  let studio: StudioSession | undefined;
  // Once, whichever comes first: the server closed, or a signal's time is up.
  let stopped: Promise<boolean> | undefined;
  const { shutdown = {} } = options;
  /** What of the start still runs, and whether the start ends without an error. */
  let begins: string | undefined;
  let begun: Promise<boolean> | undefined;
  // The fallback last, as it started first, and also when the application's
  // stop() failed or hangs. During the start, stop() waits for the bootstrap()
  // that runs, or does not know that start() does.
  const stopBoth = async (): Promise<boolean> => {
    const { appEnd, end } = stopTimes(shutdown);
    const app = Promise.all([stopApp(), begun]);
    const clean = await stopBy(
      stopFallback ? appEnd : end,
      app.then((ends) => !ends.includes(false)),
      environment,
      () => begins ?? "The application's stop()",
    );
    if (!stopFallback) return clean;
    // Less a little: the fallback can then say itself what it waited for, and
    // still run the hooks after that.
    const time = Math.max(0, end - performance.now()) * 0.95;
    const stopped = stopFallback(stoppingOn(), time);
    return (await stopBy(end, stopped, environment, () => "Stopping the fallback")) && clean;
  };
  let listening = false;
  const production = environmentOf(environment) === "production";
  const stopStudio = async (): Promise<boolean> => {
    const { appEnd, end } = stopTimes(shutdown);
    // It may start just now. stopBoth() names a start that hangs.
    if (begins && begun) await within(begun, Math.max(0, appEnd - performance.now()));
    if (!studio) return true;
    const stopped = studio.stop().then(
      () => true,
      () => true,
    );
    return stopBy(end, stopped, environment, () => "Stopping Studio");
  };
  const stop = (): Promise<boolean> =>
    (stopped ??= Promise.all([stopBoth(), stopStudio()]).then(([clean]) => {
      if (production && listening) log(environment, "info", "The server stopped");
      return clean;
    }));
  const begin = async (): Promise<void> => {
    // First, so an application that cannot start opens nothing: no agent, no port.
    begins = "The application's start()";
    if (lifecycle?.start) {
      const watch = watchBootstrap(lifecycle, environment, () => isStopping(options));
      try {
        await adopt(lifecycle.start());
      } catch (error) {
        throw isStopped(error) ? error : watch.explain(error);
      } finally {
        watch.end();
      }
    }
    if (isStopping(options)) return;
    begins = "The start of Studio";
    studio = await startStudio(routes, options.studio, undefined, describe, environment);
  };
  const start = (): Promise<void> => {
    const ends = begin().finally(() => (begins = undefined));
    begun = ends.then(() => true, isStopped);
    return ends;
  };
  const starting = shutdown && startOnSignal(start, shutdown, stop, environment);
  try {
    await (starting ? starting.started : start());
  } catch (error) {
    if (starting) starting.release();
    throw error;
  }
  if (isStopping(options)) return never;
  let handler = typeof app === "function" ? app : app.handler;
  let { fallback } = options;
  if (studio) {
    const recorded = studio.wrap(handler);
    handler = fallback ? onlyRoutes(routes, recorded, handler) : recorded;
    if (fallback && isV4(fallback)) fallback = studio.wrapFallback(fallback);
  }
  // Work that outlives its response, such as a deferred event listener: the
  // application is stopped only after it.
  const pending = new Set<Promise<unknown>>();
  const context = {
    waitUntil(promise: Promise<unknown>): void {
      const ended = async (): Promise<void> => {
        try {
          await adopt(promise);
        } catch (error) {
          if (isClientLeft(error)) return;
          log(environment, "error", "A waitUntil() promise failed", { error });
        }
      };
      const work = ended().finally(() => pending.delete(work));
      pending.add(work);
    },
  };
  const settled = async (): Promise<void> => {
    while (pending.size > 0) await Promise.all(pending);
  };
  const served: FetchHandler<TEnv> = Object.assign(
    (request: Request, env?: TEnv) => handler(request, env, context),
    { [ENVIRONMENT]: environment },
  );
  const direct = DIRECT.get(handler);
  if (direct) DIRECT.set(served, (request, env) => direct(request, env, context));
  const { env, lightweight, trustProxy } = options;
  const server = createServer(toNodeHandler(served, { env, lightweight, fallback, trustProxy }));
  // Before the port opens, and before the start's own handling ends: a signal
  // in between must not find none.
  const release = shutdown && finishOnSignal(server, shutdown, settled, stop, environment);
  if (starting) starting.release();
  server.once("close", () => void settled().then(stop));
  const port = Number(options.port ?? 3000);
  return new Promise<Server>((resolve, reject) => {
    server.once("error", (error) => {
      void stop().then(() => reject(error));
    });
    server.listen(port, options.hostname, () => {
      server.removeAllListeners("error");
      const address = server.address();
      if (studio && address && typeof address === "object") studio.listening(address.port);
      listening = true;
      if (production && address && typeof address === "object") {
        const { address: ip, port } = address;
        const url = `http://${ip.includes(":") ? `[${ip}]` : ip}:${port}`;
        const count = routes?.().length;
        const fields = { address: ip, port, routes: count, environment: "production" };
        log(environment, "info", `Listening on ${url}`, fields);
      }
      resolve(server);
    });
  }).catch(async (error) => {
    if (release) release();
    await stop(); // listen() throws, and emits nothing, for a port that is none
    throw listenError(error, port, options.hostname);
  });
}
