/**
 * Stopping on a signal: what a container's SIGTERM and a terminal's Ctrl+C
 * mean to a server. No new request is accepted, the ones in progress are
 * answered, the application is stopped, and the process ends.
 */

import type { Server, ServerResponse } from "node:http";
import type { Socket } from "node:net";
import { log } from "../log.js";

/**
 * Options of `shutdown` in `serve()`.
 * @public API
 */
export interface ShutdownOptions {
  /**
   * How long requests in progress may take to finish, in milliseconds; what
   * is left is cut off. The application's `stop()`, and what stops the
   * `fallback` after it, then have as long again, together.
   * Defaults to 10 000. Keep twice this below what the platform waits before
   * it kills the process: 30 seconds on Kubernetes, 10 for `docker stop`.
   */
  timeout?: number;
}

const DEFAULT_TIMEOUT = 10_000;
const SIGNALS = ["SIGTERM", "SIGINT"] as const;

/** Ends one server: resolves to whether nothing was cut off and nothing failed. */
type Finish = (signal: string) => Promise<boolean>;

/** The servers of this process: one pair of signal handlers serves them all. */
const serving = new Set<Finish>();
/** The signal being handled. */
let stopping: NodeJS.Signals | undefined;

/** The signal the servers are stopping on, if one is why. */
export const stoppingOn = (): NodeJS.Signals | undefined => stopping;

/** Handle the signals, or leave them to Node again, which ends the process. */
function listen(on: boolean): void {
  for (const signal of SIGNALS) process[on ? "on" : "off"](signal, onSignal);
}

function onSignal(signal: NodeJS.Signals): void {
  // npm and the shell may both pass on one Ctrl+C: once is enough, and the
  // timeout bounds the wait.
  if (stopping) return;
  stopping = signal;
  void Promise.all([...serving].map((finish) => finish(signal))).then((clean) => {
    stopping = undefined;
    listen(false);
    // With nothing wrong, the exit code the application may have set stands.
    process.exit(clean.every(Boolean) ? undefined : 1);
  });
}

/** Resolves to `undefined` when `promise` takes longer than `ms`. */
function within<T>(promise: Promise<T>, ms: number): Promise<T | undefined> {
  let timer: NodeJS.Timeout;
  const late = new Promise<undefined>((resolve) => (timer = setTimeout(resolve, ms, undefined)));
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

/** Refuse, before anything starts, a timeout that `setTimeout()` would take for none. */
export function checkShutdown(options: false | ShutdownOptions | undefined): void {
  const { timeout = DEFAULT_TIMEOUT } = options || {};
  if (typeof timeout !== "number" || !(timeout >= 0 && timeout < 2 ** 31)) {
    throw new RangeError(
      `serve() was given shutdown.timeout ${JSON.stringify(timeout) ?? String(timeout)}. ` +
        "Give milliseconds, 0 or more, or shutdown: false to handle signals yourself.",
    );
  }
}

/**
 * Have a signal finish a listening `server` and end the process, until it closes.
 *
 * @param settled - Resolves when no work a handler gave `waitUntil()` is left.
 * @param stop - Stops what ran beside the server; `false` when that failed.
 *   Called once the server has closed or its time is up, and may have been
 *   called already.
 * @param environment - The application's, for what this logs.
 * @param slow - Names what `stop` is waiting for, when it takes too long.
 */
export function finishOnSignal(
  server: Server,
  { timeout = DEFAULT_TIMEOUT }: ShutdownOptions,
  settled: () => Promise<void>,
  stop: () => Promise<boolean>,
  environment: string | undefined,
  slow: () => string,
): void {
  // Node counts a connection that has sent nothing yet, as browsers open
  // ahead of need, as one with a request, and would wait for it.
  const sockets = new Set<Socket>();
  server.on("connection", (socket: Socket) => {
    sockets.add(socket);
    socket.once("close", () => sockets.delete(socket));
  });

  const finish: Finish = async (signal) => {
    const done = new Promise<void>((resolve) => server.once("close", () => resolve()))
      .then(settled)
      .then(() => true);
    server.close();
    // Node keeps a connection open for the client's next request.
    server.prependListener("request", (_, res: ServerResponse) => {
      res.shouldKeepAlive = false;
    });
    const release = (): void => {
      server.closeIdleConnections();
      for (const socket of sockets) if (socket.bytesRead === 0) socket.destroy();
    };
    release();
    const releasing = setInterval(release, 50);
    const busy = (): boolean => [...sockets].some((socket) => !socket.destroyed);
    // Bun destroys the idle ones a moment later; Node just did.
    if (busy()) await new Promise((resolve) => setImmediate(resolve));
    if (busy()) {
      log(environment, "info", `${signal}: finishing the requests in progress, for ${timeout} ms.`);
    }
    const drained = await within(done, timeout);
    clearInterval(releasing);
    if (!drained) {
      log(
        environment,
        "warn",
        `Requests were still in progress after ${timeout} ms and were cut off. ` +
          "Raise serve(app, { shutdown: { timeout } }) if they need longer.",
      );
      server.closeAllConnections();
    }
    const stopped = await within(stop(), timeout);
    if (stopped === undefined) {
      log(environment, "error", `${slow()} took longer than ${timeout} ms.`);
    }
    return drained === true && stopped === true;
  };

  serving.add(finish);
  if (serving.size === 1 && !stopping) listen(true);
  server.once("close", () => {
    serving.delete(finish);
    // While stopping, a repeated signal must not kill the process.
    if (serving.size === 0 && !stopping) listen(false);
  });
}
