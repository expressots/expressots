/**
 * The Node adapter: serves a micro application with `node:http`.
 *
 * It converts in the direction the runtime-neutral core needs: Node's
 * request becomes a Fetch `Request` whose body streams from the socket,
 * and the `Response` is written back to Node's response as it streams.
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

/**
 * An application, or its fetch handler.
 * @public API
 */
export type Fetchable<TEnv = unknown> = FetchHandler<TEnv> | { handler: FetchHandler<TEnv> };

/**
 * Options of {@link toNodeHandler}.
 * @public API
 */
export interface NodeHandlerOptions<TEnv = unknown> {
  /** What handlers receive as `ctx.env`. */
  env?: TEnv;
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
      .catch((error) => {
        console.error("[micro] Could not answer %s %s", req.method, req.url, error);
        if (res.headersSent) {
          res.destroy();
        } else {
          res.statusCode = 500;
          res.end();
        }
      });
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
 * @returns The listening server, once it listens.
 * @public API
 */
export function serve<TEnv = unknown>(
  app: Fetchable<TEnv>,
  options: ServeOptions<TEnv> = {},
): Promise<Server> {
  const server = createServer(toNodeHandler(app, options));
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(Number(options.port ?? 3000), options.hostname, () => {
      server.off("error", reject);
      resolve(server);
    });
  });
}
