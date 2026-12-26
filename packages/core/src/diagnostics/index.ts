/**
 * The error catalogue, `FrameworkError` and the error type addresses, which
 * `@expressots/compat` shares with v5: one catalogue, one class. Apart from
 * the root so that a v4 application does not load v5 for them.
 *
 * @internal
 */

export * from "./error-codes.js";
export * from "./framework-error.js";
export * from "../error/error-type.js";
