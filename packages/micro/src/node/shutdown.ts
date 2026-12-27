/**
 * Stopping on a signal: what a container's SIGTERM and a terminal's Ctrl+C
 * mean to a server. No new request is accepted, the ones in progress are
 * answered, the application is stopped, and the process ends. While the
 * application still starts, it is stopped at once, and no port is opened.
 */

import { failure } from "../failure.js";
import { kindOf } from "../middleware/option-error.js";
import type { Server, ServerResponse } from "node:http";
import type { Socket } from "node:net";
import { constants } from "node:os";
import { log } from "../log.js";
import { isLingering } from "./unread.js";

/**
 * Options of `shutdown` in `serve()`.
 * @public API
 */
export interface ShutdownOptions {
  /**
   * How long requests in progress may take to finish, in milliseconds; what
   * is left is cut off. The application's `stop()`, and what stops the
   * `fallback` after it, then have as long again, together. On a signal
   * during the start `stop()` is called at once, and this is the time for
   * everything: what still starts, `stop()` and the `fallback`.
   * Defaults to 10 000. Keep twice this below what the platform waits before
   * it kills the process: 30 seconds on Kubernetes, 10 for `docker stop`.
   */
  timeout?: number;
}

export const DEFAULT_TIMEOUT = 10_000;
const SIGNALS = ["SIGTERM", "SIGINT"] as const;

/**
 * How long after a signal another one is its echo, in milliseconds: `tsx`
 * passes on a SIGTERM its child has had already, some 30 ms later.
 */
const ECHO = 200;

/** Ends one server: resolves to whether nothing was cut off and nothing failed. */
type Finish = (signal: string) => Promise<boolean>;

/**
 * The servers of this process, and whether each is past its start: one pair of
 * signal handlers serves them all.
 */
const serving = new Map<Finish, boolean>();
/** The signal being handled. */
let stopping: NodeJS.Signals | undefined;
let stoppingSince = 0;
/** Whether no server was past its start when the signal came. */
let onlyStarting = false;

/** The signal the servers are stopping on, if one is why. */
export const stoppingOn = (): NodeJS.Signals | undefined => stopping;

/** Handle the signals, or leave them to Node again, which ends the process. */
function listen(on: boolean): void {
  for (const signal of SIGNALS) process[on ? "on" : "off"](signal, onSignal);
}

/** Have a signal call `finish`, until the function this returns is called. */
function onceSignalled(finish: Finish, started: boolean): () => void {
  serving.set(finish, started);
  if (serving.size === 1 && !stopping) listen(true);
  return () => {
    serving.delete(finish);
    // While stopping, a repeated signal must not kill the process.
    if (serving.size === 0 && !stopping) listen(false);
  };
}

function onSignal(signal: NodeJS.Signals): void {
  if (stopping) {
    // npm and the shell may both pass on one Ctrl+C: once is enough, and the
    // timeout bounds the wait. During a start no request would be cut off, and
    // someone waits at a terminal: a second one ends the process, with the
    // status a shell gives for it.
    if (onlyStarting && performance.now() - stoppingSince > ECHO) {
      process.exit(128 + constants.signals[signal]);
    }
    return;
  }
  stopping = signal;
  stoppingSince = performance.now();
  onlyStarting = ![...serving.values()].includes(true);
  void Promise.all([...serving.keys()].map((finish) => finish(signal))).then((clean) => {
    stopping = undefined;
    listen(false);
    // With nothing wrong, the exit code the application may have set stands.
    process.exit(clean.every(Boolean) ? undefined : 1);
  });
}

/**
 * Node also closes a connection whose answer has ended and is still on its way
 * to a slow client, and `server.close()` does it too. While there is one, no
 * connection is closed for being idle.
 */
function keepUnsent(server: Server, sockets: ReadonlySet<Socket>): void {
  const closeIdle = server.closeIdleConnections;
  server.closeIdleConnections = (): void => {
    for (const socket of sockets) {
      if (socket.writableLength > 0 && !socket.destroyed && !isLingering(socket)) return;
    }
    closeIdle.call(server);
  };
}

/** Resolves to `undefined` when `promise` takes longer than `ms`. */
export function within<T>(promise: Promise<T>, ms: number): Promise<T | undefined> {
  let timer: NodeJS.Timeout;
  const late = new Promise<undefined>((resolve) => (timer = setTimeout(resolve, ms, undefined)));
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

/** Refuse, before anything starts, a timeout that `setTimeout()` would take for none. */
export function checkShutdown(options: false | ShutdownOptions | undefined): void {
  const { timeout = DEFAULT_TIMEOUT } = options || {};
  if (typeof timeout !== "number" || !(timeout >= 0 && timeout < 2 ** 31)) {
    throw failure(
      "serve({ shutdown })",
      `cannot use ${kindOf(timeout)} as shutdown.timeout`,
      "it counts milliseconds.",
      "Give milliseconds, 0 or more, such as 10_000, or shutdown: false to handle signals yourself.",
    );
  }
}

/** Call `stop`, for as long as it may take: whether it did stop, and cleanly. */
async function stopWithin(
  stop: () => Promise<boolean>,
  timeout: number,
  environment: string | undefined,
  slow: () => string,
): Promise<boolean> {
  const stopped = await within(stop(), timeout);
  if (stopped === undefined) {
    const what = slow();
    const fix = what.endsWith("start()")
      ? " Give a bootstrap() that can hang a time limit of its own."
      : "";
    log(environment, "error", `${what} took longer than ${timeout} ms.${fix}`);
  }
  return stopped === true;
}

/**
 * Run `start`, and have a signal during it stop what has started and end the
 * process. `stop` is called at once: it can keep what has not started from
 * starting, and waits for what is. One timeout bounds all of it.
 *
 * @returns What `start` gives, and what ends the handling of signals: call it
 *   once {@link finishOnSignal} has taken over, or the start has failed.
 */
export function startOnSignal<T>(
  start: () => Promise<T>,
  { timeout = DEFAULT_TIMEOUT }: ShutdownOptions,
  stop: () => Promise<boolean>,
  environment: string | undefined,
  slow: () => string,
): { started: Promise<T>; release: () => void } {
  const release = onceSignalled(async (signal) => {
    log(
      environment,
      "info",
      `${signal}: the application is still starting. It is stopped now, within ${timeout} ms. ` +
        "A second signal ends the process at once.",
    );
    return stopWithin(stop, timeout, environment, slow);
  }, false);
  return { started: start(), release };
}

/**
 * Have a signal finish `server`, which listens or is about to, and end the
 * process, until it closes or the function this returns is called.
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
): () => void {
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
    keepUnsent(server, sockets);
    server.close();
    // Node keeps a connection open for the client's next request.
    server.prependListener("request", (_, res: ServerResponse) => {
      res.shouldKeepAlive = false;
    });
    const release = (): void => {
      server.closeIdleConnections();
      for (const socket of sockets) {
        if (socket.bytesRead === 0 || isLingering(socket)) socket.destroy();
      }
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
    return (await stopWithin(stop, timeout, environment, slow)) && drained === true;
  };

  const release = onceSignalled(finish, true);
  server.once("close", release);
  return release;
}
