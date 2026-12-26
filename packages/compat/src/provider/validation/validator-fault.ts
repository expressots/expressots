/**
 * What a client is told when a validator broke instead of giving a verdict.
 * @module @expressots/core/validation
 */

import { isMeantForClient, isWithheld } from "../../error/problem.js";
import { Logger } from "../logger/logger.provider.js";
import type { ValidationFieldError } from "./validation.interface.js";

/**
 * The error of a validation that threw. In production its message is sent
 * only when it is meant for the client: an `AppError`, or an error with
 * `expose: true`. The JavaScript engine's own errors quote the input they
 * failed on, as in `Unexpected token 'a', "abc" is not valid JSON`, so
 * theirs is never sent. What is withheld is logged.
 */
export function validatorFault(error: unknown): ValidationFieldError {
  const sent =
    error instanceof Error &&
    (isMeantForClient(error) ||
      !(
        isWithheld(error) ||
        error instanceof SyntaxError ||
        error instanceof TypeError
      ));
  if (!sent) {
    new Logger().error("A validator threw an error", "validation", error);
  }
  return {
    path: "",
    message: sent ? error.message : "Validation failed unexpectedly",
    code: "validation_error",
  };
}
