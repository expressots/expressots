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
import { exitProcess } from "./exit-process.js";
import { isLingering } from "./unread.js";

/**
 * Options of `shutdown` in `serve()`.
 * @public API
 */
export interface ShutdownOptions {
  /**
   * How long the whole stop may take, in milliseconds: the requests in
   * progress, then the application's `stop()`, then what stops the `fallback`.
   * A second (a tenth, when the time is short) is kept back for each of the
   * last two, so of 8 000 the requests have 6 400 before they are cut off. On
   * a signal during the start `stop()` is called at once.
   * Defaults to 8 000. Keep it below what the platform waits before it kills
   * the process: 30 seconds on Kubernetes, 10 for `docker stop`.
   */
  timeout?: number;
}

const DEFAULT_TIMEOUT = 8_000;

/**
 * What a stop that has `time` milliseconds keeps back for each of the steps
 * after the current one, so that what hangs leaves the others a moment: the
 * requests, `stop()`, the `fallback`. The same rule as v4's adapter has.
 */
const reserveOf = (time: number): number => Math.min(1000, time / 10);

/** What the requests in progress have of it. */
const requestTime = (time: number): number => time - 2 * reserveOf(time);

const SIGNALS = ["SIGTERM", "SIGINT"] as const;

/**
 * How long after a signal another one is its echo, in milliseconds: `tsx`
 * passes on a SIGTERM its child has had already, some 30 ms later.
 */
const ECHO = 200;

/** Ends one server, within its timeout: resolves to whether nothing was cut off and nothing failed. */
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

/**
 * When a stop that begins now has to have ended, and when its application's
 * `stop()` has, on the clock of `performance.now()`. On a signal the time
 * runs from that on, whatever the requests took of it.
 */
export function stopTimes(options: false | ShutdownOptions | undefined): {
  appEnd: number;
  end: number;
} {
  const { timeout = DEFAULT_TIMEOUT } = options || {};
  const end = (stopping ? stoppingSince : performance.now()) + timeout;
  return { appEnd: end - reserveOf(timeout), end };
}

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
    // npm and the shell may both pass on one Ctrl+C: that is one. After it, who
    // presses Ctrl+C again wants the process to end, with the status a shell
    // gives for it. A platform may repeat its SIGTERM without meaning that: once
    // there are requests to lose, only the timeout ends the wait for them.
    if ((onlyStarting || signal === "SIGINT") && performance.now() - stoppingSince > ECHO) {
      exitProcess(128 + constants.signals[signal]);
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
    exitProcess(clean.every(Boolean) ? undefined : 1);
  });
}

/** Whether a part of an answer has yet to leave. On Bun the socket counts none of it, its response does. */
function hasUnsent(socket: Socket): boolean {
  const { _httpMessage: res } = socket as { _httpMessage?: ServerResponse | null };
  return socket.writableLength > 0 || (res?.writableLength ?? 0) > 0;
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
      if (hasUnsent(socket) && !socket.destroyed && !isLingering(socket)) return;
    }
    closeIdle.call(server);
  };
  if (!process.versions.bun) return;
  // Bun's close() does not call the method above but that of the server inside,
  // which closes the same connections. They are left to the method above.
  const inside = server as unknown as Record<symbol, { closeIdleConnections?: unknown } | null>;
  for (const key of Object.getOwnPropertySymbols(server)) {
    const native = inside[key];
    if (typeof native?.closeIdleConnections === "function") {
      native.closeIdleConnections = (): number => 0; // how many it closed
    }
  }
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

/**
 * Wait for a step of the stop until `end`, and say so when it takes longer.
 *
 * @param step - Resolves to whether it went well, and never rejects.
 * @param slow - Names what the step is waiting for.
 */
export async function stopBy(
  end: number,
  step: Promise<boolean>,
  environment: string | undefined,
  slow: () => string,
): Promise<boolean> {
  const time = Math.max(0, end - performance.now());
  const done = await within(step, time);
  if (done === undefined) {
    const what = slow();
    const fix = what.endsWith("start()")
      ? "Give a bootstrap() that can hang a time limit of its own."
      : "Give what it waits for a time limit of its own, or raise " +
        "serve(app, { shutdown: { timeout } }).";
    log(environment, "error", `${what} took longer than ${Math.round(time)} ms. ${fix}`);
  }
  return done === true;
}

/**
 * Run `start`, and have a signal during it stop what has started and end the
 * process. `stop` is called at once: it can keep what has not started from
 * starting, and waits for what is, within the timeout.
 *
 * @returns What `start` gives, and what ends the handling of signals: call it
 *   once {@link finishOnSignal} has taken over, or the start has failed.
 */
export function startOnSignal<T>(
  start: () => Promise<T>,
  { timeout = DEFAULT_TIMEOUT }: ShutdownOptions,
  stop: () => Promise<boolean>,
  environment: string | undefined,
): { started: Promise<T>; release: () => void } {
  const release = onceSignalled(async (signal) => {
    log(
      environment,
      "info",
      `${signal}: the application is still starting. It is stopped now, within ${timeout} ms. ` +
        "A second signal ends the process at once.",
    );
    return stop();
  }, false);
  return { started: start(), release };
}

/**
 * Have a signal finish `server`, which listens or is about to, and end the
 * process, until it closes or the function this returns is called.
 *
 * @param settled - Resolves when no work a handler gave `waitUntil()` is left.
 * @param stop - Stops what ran beside the server, by {@link stopTimes};
 *   `false` when that failed. Called once the server has closed or its time is
 *   up, and may have been called already.
 * @param environment - The application's, for what this logs.
 */
export function finishOnSignal(
  server: Server,
  { timeout = DEFAULT_TIMEOUT }: ShutdownOptions,
  settled: () => Promise<void>,
  stop: () => Promise<boolean>,
  environment: string | undefined,
): () => void {
  // Node counts a connection that has sent nothing yet, as browsers open
  // ahead of need, as one with a request, and would wait for it.
  const sockets = new Set<Socket>();
  server.on("connection", (socket: Socket) => {
    sockets.add(socket);
    socket.once("close", () => sockets.delete(socket));
  });

  const finish: Finish = async (signal) => {
    const time = requestTime(timeout);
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
      log(
        environment,
        "info",
        `${signal}: finishing the requests in progress, for ${Math.round(time)} ms. ` +
          "Ctrl+C (SIGINT) from now on ends the process at once.",
      );
    }
    const drained = await within(done, time);
    clearInterval(releasing);
    if (!drained) {
      log(
        environment,
        "warn",
        `Requests were still in progress after ${Math.round(time)} ms and were cut off: ` +
          `the rest of the ${timeout} ms is for stop(). ` +
          "Raise serve(app, { shutdown: { timeout } }) if they need longer.",
      );
      server.closeAllConnections();
    }
    return (await stop()) && drained === true;
  };

  const release = onceSignalled(finish, true);
  server.once("close", release);
  return release;
}
