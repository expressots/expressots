import type { Server, ServerResponse } from "node:http";
import type { Socket } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { FrameworkError } from "@expressots/core";
import type { ShutdownOptions } from "@expressots/shared";

/** The time limit of `serve()` in v5. */
export const DEFAULT_TIMEOUT = 10_000;

/**
 * What a stop that has `time` milliseconds keeps back for each of the steps
 * after the current one, so that a request or a provider that hangs leaves the
 * others a moment: requests, providers, `serverShutdown()`.
 */
export const reserveOf = (time: number): number => Math.min(1000, time / 10);

/** What the requests in progress have of it. */
export const requestTime = (time: number): number => time - 2 * reserveOf(time);

/** How often to look for connections whose request has been answered. */
const LOOK_AGAIN = 50;

/** Refuse, before anything starts, a timeout that `setTimeout()` would take for none. */
export function checkShutdown(app: string, options: false | ShutdownOptions | undefined): void {
  if (options === false || options === undefined) return;
  const isObject = typeof options === "object" && options !== null;
  const { timeout = DEFAULT_TIMEOUT } = isObject ? options : { timeout: options };
  if (isObject && typeof timeout === "number" && timeout >= 0 && timeout < 2 ** 31) return;
  const given = typeof timeout === "number" ? String(timeout) : JSON.stringify(timeout);
  throw new FrameworkError(
    isObject
      ? `shutdown.timeout is ${given}, which is no time to wait.`
      : `shutdown is ${given}, which is neither false nor { timeout }.`,
    "EXP4006",
    {
      requestedBy: app,
      why: "it is how many milliseconds a stop may take: requests in progress and the shutdown hooks together.",
      fix: "give a number of 0 or more, as in bootstrap(App, { shutdown: { timeout: 10_000 } }), or shutdown: false to handle signals yourself.",
    },
  );
}

/**
 * Whether the connection has a request that is not answered yet, once the idle
 * ones are closed. Node lets go of the HTTP parser when a connection becomes a
 * WebSocket: that one has no request left to finish.
 */
const isBusy = (socket: Socket): boolean =>
  !socket.destroyed && (socket as Socket & { parser?: unknown }).parser !== null;

/**
 * Node also closes a connection whose answer has ended and is still on its way
 * to a slow client, and `server.close()` does it too. While there is one, no
 * connection is closed for being idle.
 */
function keepUnsent(server: Server, connections: ReadonlySet<Socket>): void {
  const closeIdle = server.closeIdleConnections;
  server.closeIdleConnections = (): void => {
    for (const socket of connections) {
      if (socket.writableLength > 0 && isBusy(socket)) return;
    }
    closeIdle.call(server);
  };
}

/**
 * Take no new connection, and let the requests in progress finish.
 *
 * @param connections - Those that are open, kept up to date by the caller.
 * @param timeout - How long they may take, in milliseconds.
 * @returns Whether all of them did. Those that did not are cut off.
 */
export async function finishRequests(
  server: Server,
  connections: ReadonlySet<Socket>,
  timeout: number,
): Promise<boolean> {
  const until = performance.now() + timeout;
  keepUnsent(server, connections);
  server.close();
  // Node keeps a connection open for the client's next request.
  server.prependListener("request", (_, res: ServerResponse) => {
    res.shouldKeepAlive = false;
  });
  for (;;) {
    server.closeIdleConnections();
    let busy = false;
    for (const socket of connections) {
      // One that has sent nothing yet, as browsers open ahead of need, counts
      // for Node as one with a request.
      if (socket.bytesRead === 0) socket.destroy();
      else busy ||= isBusy(socket);
    }
    if (!busy) return true;
    const left = until - performance.now();
    if (left <= 0) break;
    await delay(Math.min(LOOK_AGAIN, left));
  }
  server.closeAllConnections();
  return false;
}
