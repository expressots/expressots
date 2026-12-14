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
import { Readable } from "node:stream";
import type { FetchHandler } from "../micro.js";
import { installRequestShim, LIGHT_PARTS, NodeRequest, type LightResponse } from "./light.js";
import { startStudio, type StudioOptions } from "./studio.js";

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
  /** Awaited by {@link serve} once the server has closed, or when it could not listen. */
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
   * ExpressoTS Studio. Left out, the agent starts in development when
   * `@expressots/studio-agent` is installed, as with adapter-express;
   * `true` or options start it in any environment, `false` never.
   * `EXPRESSOTS_STUDIO=false` turns it off too.
   */
  studio?: boolean | StudioOptions;
}

function urlOf(req: IncomingMessage): URL {
  const target = req.url ?? "/";
  // An origin-form target ("/path") is appended rather than resolved, so
  // "//x" stays a path instead of becoming the host "x".
  if (target.startsWith("/")) {
    const encrypted = (req.socket as { encrypted?: boolean }).encrypted === true;
    return new URL(`${encrypted ? "https" : "http"}://${req.headers.host ?? "localhost"}${target}`);
  }
  return new URL(target);
}

function toRequest(req: IncomingMessage, signal: AbortSignal): Request {
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (value === undefined) continue;
    for (const item of Array.isArray(value) ? value : [value]) headers.append(name, item);
  }
  const method = req.method ?? "GET";
  const init: RequestInit & { duplex?: "half" } = { method, headers, signal };
  if (method !== "GET" && method !== "HEAD") {
    init.body = Readable.toWeb(req) as ReadableStream<Uint8Array>;
    init.duplex = "half";
  }
  return new Request(urlOf(req), init);
}

async function writeResponse(
  response: Response,
  res: ServerResponse,
  head: boolean,
): Promise<void> {
  res.statusCode = response.status;
  if (response.statusText) res.statusMessage = response.statusText;
  response.headers.forEach((value, name) => {
    if (name !== "set-cookie") res.setHeader(name, value);
  });
  // Each cookie stays its own header; joined, a browser reads one cookie.
  const cookies = response.headers.getSetCookie();
  if (cookies.length > 0) res.setHeader("set-cookie", cookies);

  if (response.body === null || head) {
    await response.body?.cancel();
    res.end();
    return;
  }

  const reader = response.body.getReader();
  const closed = new Promise<void>((resolve) => res.once("close", resolve));
  void closed.then(() => {
    if (!res.writableFinished) reader.cancel().catch(() => undefined);
  });
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!res.write(value)) {
      await Promise.race([new Promise((resolve) => res.once("drain", resolve)), closed]);
    }
    if (res.destroyed) return;
  }
  res.end();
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
 * @public API
 */
export function toNodeHandler<TEnv = unknown>(
  app: Fetchable<TEnv>,
  options: NodeHandlerOptions<TEnv> = {},
): RequestListener {
  const fetch = typeof app === "function" ? app : app.handler;
  if (options.lightweight === false) return standardHandler(fetch, options);
  installRequestShim();
  return (req, res) => {
    let url: URL;
    try {
      url = urlOf(req);
    } catch {
      res.statusCode = 400;
      res.end();
      return;
    }
    const head = req.method === "HEAD";
    fetch(new NodeRequest(req, res, url) as unknown as Request, options.env)
      .then((response) => {
        const parts = (response as unknown as LightResponse)[LIGHT_PARTS];
        if (!parts) return writeResponse(response, res, head);
        const [body, status, headers] = parts;
        if (body !== null) headers["content-length"] = String(Buffer.byteLength(body));
        res.writeHead(status, headers);
        res.end(head ? undefined : (body ?? undefined));
      })
      .catch((error) => fail(error, req, res));
  };
}

function fail(error: unknown, req: IncomingMessage, res: ServerResponse): void {
  console.error("[micro] Could not answer %s %s", req.method, req.url, error);
  if (res.headersSent) {
    res.destroy();
  } else {
    res.statusCode = 500;
    res.end();
  }
}

/** A full Fetch `Request` for every request, as before the light objects. */
function standardHandler<TEnv>(
  fetch: FetchHandler<TEnv>,
  options: NodeHandlerOptions<TEnv>,
): RequestListener {
  return (req, res) => {
    const aborted = new AbortController();
    res.once("close", () => {
      if (!res.writableFinished) aborted.abort();
    });

    let request: Request;
    try {
      request = toRequest(req, aborted.signal);
    } catch {
      res.statusCode = 400;
      res.end();
      return;
    }

    fetch(request, options.env)
      .then((response) => writeResponse(response, res, request.method === "HEAD"))
      .catch((error) => fail(error, req, res));
  };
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
 * one with `stop()` is stopped after it closes.
 * @returns The listening server, once it listens.
 * @public API
 */
export async function serve<TEnv = unknown>(
  app: Fetchable<TEnv>,
  options: ServeOptions<TEnv> = {},
): Promise<Server> {
  type Listed = { routes: () => Array<{ method: string; path: string }> };
  const routes =
    typeof app === "object" && typeof (app as Partial<Listed>).routes === "function"
      ? (): ReturnType<Listed["routes"]> => (app as unknown as Listed).routes()
      : undefined;
  const lifecycle = typeof app === "object" ? app : undefined;
  // First, so an application that cannot start opens nothing: no agent, no port.
  await lifecycle?.start?.();
  const stopApp = async (): Promise<void> => {
    try {
      await lifecycle?.stop?.();
    } catch (error) {
      console.error("[micro] The application did not stop cleanly:", error);
    }
  };
  const describe =
    typeof app === "object" && typeof (app as { describe?: unknown }).describe === "function"
      ? (): unknown => (app as unknown as { describe: () => unknown }).describe()
      : undefined;
  const studio = await startStudio(routes, options.studio, undefined, describe);
  const handler = typeof app === "function" ? app : app.handler;
  const server = createServer(toNodeHandler(studio ? studio.wrap(handler) : handler, options));
  server.once("close", () => {
    void studio?.stop().catch(() => undefined);
    void stopApp();
  });
  return new Promise((resolve, reject) => {
    server.once("error", (error) => {
      void studio?.stop().catch(() => undefined);
      void stopApp().then(() => reject(error));
    });
    server.listen(Number(options.port ?? 3000), options.hostname, () => {
      server.removeAllListeners("error");
      const address = server.address();
      if (studio && address && typeof address === "object") studio.listening(address.port);
      resolve(server);
    });
  });
}
