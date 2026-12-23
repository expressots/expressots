/**
 * What a client is told when a validator broke instead of giving a verdict.
 * @module @expressots/core/validation
 */

import type { ValidationFieldError } from "./validation.interface.js";

/**
 * The error of a validation that threw. The message is kept when the
 * application wrote it (`throw new Error("The list is closed")`). The
 * JavaScript engine's own errors quote the input they failed on, as in
 * `Unexpected token 'a', "abc" is not valid JSON`, so theirs is not sent.
 */
export function validatorFault(error: unknown): ValidationFieldError {
  const written =
    error instanceof Error &&
    !(error instanceof SyntaxError) &&
    !(error instanceof TypeError);
  return {
    path: "",
    message: written ? error.message : "Validation failed unexpectedly",
    code: "validation_error",
  };
}
