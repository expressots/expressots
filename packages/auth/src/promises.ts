/** Finds a promise where the application had to give a value. */

/** Anything with a `then` function, whichever library's promise it is. */
export const isPromise = (value: unknown): boolean =>
  typeof (value as { then?: unknown } | null | undefined)?.then === "function";

/** Whether a value that is to be written as JSON is a promise, or has one in it. */
export function holdsPromise(value: unknown): boolean {
  let found = false;
  JSON.stringify(value, function (this: Record<string, unknown>, key: string, written: unknown) {
    // From its holder: `written` is what a promise's own toJSON() gave.
    found ||= isPromise(this[key]);
    return found ? undefined : written;
  });
  return found;
}
