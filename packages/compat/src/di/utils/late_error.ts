import { isPromise } from "./async.js";

/*
 * When one of several things that run at once fails, the caller gets that
 * error, and nobody waits for the others. The error of one that fails later
 * is logged.
 */

type LateErrorLog = (what: string, error: unknown) => void;

/** For the log: the caller got the error of another dependency before. */
export const LATE_CREATION =
  "A dependency failed after another one had failed already";

/** For the log: the caller was told to ask with `getAsync()`. */
export const LATE_SYNC_CREATION =
  "An asynchronous dependency failed after it was asked for synchronously";

/** For the log: a binding was removed, and its deactivation failed late. */
export const LATE_REMOVAL =
  "A deactivation failed after another one had failed already";

/** For the log: the caller was told to remove with `unbindAsync()`. */
export const LATE_SYNC_REMOVAL =
  "An asynchronous deactivation failed after a synchronous removal";

/**
 * Given by a module that uses the Logger: that is a provider, so the
 * container cannot import it.
 */
let log: LateErrorLog = (what, error) => console.error(what, error);

export function setLateErrorLog(lateErrorLog: LateErrorLog): void {
  log = lateErrorLog;
}

/** The errors logged in this turn: one failure can reach several promises. */
const logged = new Set<unknown>();

function logOnce(what: string, error: unknown): void {
  if (logged.has(error)) return;
  logged.add(error);
  try {
    setTimeout(() => logged.delete(error), 0);
    log(what, error);
  } catch {
    // A log that fails must not become an error of its own.
    console.error(what);
  }
}

/** No error is this one: a promise can also reject with `undefined`. */
const NOBODY_HAS_ONE = Symbol();

/**
 * Log the later failure of each promise in `running`, and of each one in a
 * list there, which is how `@multiInject()` gives them.
 *
 * @param running - What was started and is no longer waited for.
 * @param what - What failed, for the log.
 * @param first - The error the caller gets, which is not logged.
 */
export function logLateErrors(
  running: Array<unknown>,
  what: string,
  first: unknown = NOBODY_HAS_ONE,
): void {
  for (const value of running) {
    for (const one of Array.isArray(value) ? value : [value]) {
      if (isPromise(one)) {
        Promise.resolve(one).catch((error: unknown) => {
          if (error !== first) logOnce(what, error);
        });
      }
    }
  }
}

/**
 * Like `items.map(start)`. When `start` throws, those that were started
 * before are still running, and their failures are logged.
 */
export function startEach<T, R>(
  items: Array<T>,
  start: (item: T) => R,
  what: string,
): Array<R> {
  const running: Array<R> = [];
  try {
    for (const item of items) running.push(start(item));
  } catch (error) {
    logLateErrors(running, what);
    throw error;
  }
  return running;
}

/**
 * Like `Promise.all()`, which reports the first failure and drops the
 * others: they are logged.
 */
export async function waitForEach(
  running: Array<unknown>,
  what: string,
): Promise<void> {
  let failed = false;
  await Promise.all(
    running.map(async (one) => {
      try {
        await one;
      } catch (error) {
        if (failed) return logOnce(what, error);
        failed = true;
        throw error;
      }
    }),
  );
}
