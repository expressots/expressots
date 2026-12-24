/**
 * A check run: `expressots check` starts `main.ts` with `EXPRESSOTS_CHECK=1` to
 * learn whether the v4 application behind this one would start. That run ends
 * in `getRequestListener()`, so `serve()` is reached only when `main.ts` has
 * not called it yet, or does so under a condition that does not hold.
 */

import { log } from "../log.js";

/** Whether this process only checks. The same rule as `isCheckRun()` in core, which micro cannot import. */
export function isCheckRun(): boolean {
  return /^\s*(1|true)\s*$/i.test(process.env.EXPRESSOTS_CHECK ?? "");
}

/** Say that nothing was started: `check` prints it where the run reported nothing else. */
export function logCheckRun(environment: string | undefined): void {
  log(
    environment,
    "info",
    "This is a check run (EXPRESSOTS_CHECK): serve() started nothing and opened no port. " +
      "To have a v4 application checked, call its getRequestListener() in this run too.",
  );
}
