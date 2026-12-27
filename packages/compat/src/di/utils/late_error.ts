import { isPromise } from "./async.js";

/*
 * When one of several things that run at once fails, the caller gets that
 * error, and nobody waits for the others. One that fails later would be an
 * unhandled rejection, which ends the process. It is logged instead.
 */

type LateErrorLog = (what: string, error: unknown) => void;

/**
 * Given by a module that uses the Logger: that is a provider, so the
 * container cannot import it.
 */
let log: LateErrorLog = (what, error) => console.error(what, error);

export function setLateErrorLog(lateErrorLog: LateErrorLog): void {
  log = lateErrorLog;
}

/**
 * Log the later failure of each promise in `running`, also within an array.
 *
 * @param running - What was started and is no longer waited for.
 * @param what - What failed, for the log.
 */
export function logLateErrors(running: Array<unknown>, what: string): void {
  for (const value of running) {
    if (Array.isArray(value)) logLateErrors(value, what);
    else if (isPromise(value)) {
      Promise.resolve(value).catch((error: unknown) => log(what, error));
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
        if (failed) return log(what, error);
        failed = true;
        throw error;
      }
    }),
  );
}
