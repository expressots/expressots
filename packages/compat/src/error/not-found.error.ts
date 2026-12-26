import { AppError } from "./app-error.js";
import { StatusCode } from "./status-code.js";
import { errorTypeUri } from "@expressots/core-v5/diagnostics";

/**
 * NotFoundError - Specific error type for resource not found scenarios
 */
export class NotFoundError extends AppError {
  constructor(resource: string, id?: string) {
    super(
      `${resource}${id ? ` with id ${id}` : ""} not found`,
      StatusCode.NotFound,
      undefined,
      {
        type: errorTypeUri("not-found"),
        details: { resource, id },
      },
    );
  }
}
