/**
 * The three modules v4 and v5 both use: `FrameworkError`, the error codes and
 * the error type URIs. `@expressots/core` 4.x takes them from here, so that
 * there is one `FrameworkError` and `instanceof` holds across both APIs.
 *
 * Not public API: 5.0 moves the three files back to `@expressots/core` and
 * removes this entry. It must import nothing else of v4: v5 runs on Workers
 * without `nodejs_compat` (tsconfig.neutral.json checks it).
 *
 * @internal
 */
export * from "./diagnostics/framework-error.js";
export * from "./diagnostics/error-codes.js";
export * from "./error/error-type.js";
