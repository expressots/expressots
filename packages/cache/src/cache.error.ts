import { FrameworkError } from "@expressots/core";

/** Use the framework's diagnostics for errors that stop application startup. */
export function startupError(
  code: "EXP4006" | "EXP4003",
  message: string,
  cause?: unknown,
): FrameworkError {
  const error = new FrameworkError(message, code, {
    fix:
      code === "EXP4006"
        ? "Check the application's CACHE_OPTIONS binding."
        : "Check the Redis endpoint, credentials and database.",
  });
  if (cause !== undefined)
    Object.defineProperty(error, "cause", {
      value: cause,
      configurable: true,
      writable: true,
    });
  return error;
}

/** An operation failed after configuration, or outside the provider lifecycle. */
export class CacheError extends Error {
  constructor(
    readonly code:
      "CACHE_STATE" | "CACHE_DATA" | "CACHE_UNAVAILABLE" | "CACHE_REDIS",
    message: string,
    cause?: unknown,
  ) {
    super(message, { cause });
    this.name = "CacheError";
  }
}
