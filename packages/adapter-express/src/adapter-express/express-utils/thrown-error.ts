/** The text of a thrown value, for one that may refuse to become text. */
function textOf(value: unknown): string {
  try {
    return typeof value === "string" ? JSON.stringify(value) : String(value);
  } catch {
    return "An object without a text";
  }
}

/**
 * What to give `next()` for a value that was thrown.
 *
 * Express takes `next(undefined)`, `next("route")` and `next("router")` for
 * "go on". Whoever throws one of these did not say that: the request failed,
 * and is answered as any unexpected error. A middleware that calls
 * `next("route")` itself does not come here.
 *
 * @param thrown - The caught value.
 * @returns The same value, or an `Error` in place of one that means "go on",
 *   and of one that has no `toString()`, which Express calls to log it.
 */
export function thrownError(thrown: unknown): unknown {
  if (
    thrown &&
    thrown !== "route" &&
    thrown !== "router" &&
    typeof (thrown as { toString?: unknown }).toString === "function"
  ) {
    return thrown;
  }
  return new Error(
    `${textOf(thrown)} was thrown. Throw an Error, such as new AppError(message, status).`,
  );
}

/** The caught value as an `Error`, for what records a request's failure. */
export function recordedError(thrown: unknown): Error {
  return thrown instanceof Error ? thrown : new Error(textOf(thrown));
}

/**
 * What a middleware given as an instance returns, for Express and for a chain.
 * A promise that rejects, with whatever value, rejects with an error.
 */
export function rejectsWithError(result: unknown): void | Promise<void> {
  if (typeof (result as { then?: unknown } | null)?.then !== "function") return result as void;
  return Promise.resolve(result as Promise<void>).catch((error: unknown) => {
    throw thrownError(error);
  });
}
