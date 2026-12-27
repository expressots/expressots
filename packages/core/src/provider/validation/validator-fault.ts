/**
 * What a client is told when a validator broke instead of giving a verdict.
 * @module @expressots/core/validation
 */

import { AppError } from "../../error/app-error.js";
import { isProductionEnvironment } from "../../error/environment.js";
import { Logger } from "../logger/logger.provider.js";
import type { ValidationFieldError } from "./validation.interface.js";

/**
 * Whether the application wrote the message for the client, as in
 * `throw new Error("The list is closed")`.
 *
 * The JavaScript engine's own errors quote the input they failed on, as in
 * `Unexpected token 'a', "abc" is not valid JSON`. An error with a `code`
 * comes from a system call or a library, a database driver for example: its
 * message is shown in development only.
 */
function isWritten(error: unknown): error is Error {
  if (error instanceof AppError) return true;
  if (
    !(error instanceof Error) ||
    error instanceof SyntaxError ||
    error instanceof TypeError
  ) {
    return false;
  }
  const { code } = error as { code?: unknown };
  return code === undefined || code === null || !isProductionEnvironment();
}

/**
 * The error of a validation that threw. A message that is not sent is
 * logged with its error.
 */
export function validatorFault(error: unknown): ValidationFieldError {
  const written = isWritten(error);
  if (!written) {
    new Logger().error("A validator threw an error", "validation", error);
  }
  return {
    path: "",
    message: written ? error.message : "Validation failed unexpectedly",
    code: "validation_error",
  };
}
