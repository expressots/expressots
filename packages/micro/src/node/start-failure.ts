import { exitProcess } from "./exit-process.js";

/** Failures `serve()` has logged and then rejected with, until the caller has had its turn. */
const logged = new Set<unknown>();

function onRejection(reason: unknown): void {
  if (logged.has(reason)) exitProcess(1);
  // Not ours: as without this listener, Node prints it and ends the process.
  throw reason;
}

/**
 * Have Node end the process without printing `error` again, over many lines,
 * when nobody handles the promise `serve()` rejects with it. A caller that
 * handles it, and a process with handlers of its own, see no difference.
 */
export function endQuietly(error: unknown): void {
  const names = ["unhandledRejection", "uncaughtException", "uncaughtExceptionMonitor"];
  if (logged.size === 0) {
    if (names.some((name) => process.listenerCount(name) > 0)) return;
    process.on("unhandledRejection", onRejection);
    // Node reports a rejection nobody handled before the next macrotask.
    setImmediate(() => {
      process.off("unhandledRejection", onRejection);
      logged.clear();
    });
  }
  logged.add(error);
}
