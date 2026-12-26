/**
 * Errors a handler, a guard or an authenticator throws to answer with a
 * status: v4's `AppError` and `StatusCode`, answered as micro answers its
 * own, as a problem document.
 */

import { HttpError } from "@expressots/micro";

export { StatusCode } from "./status-code.js";

/**
 * An error answered with its status, as in v4: `new AppError(message, status)`.
 * Its message is meant for the caller and is sent. Anything else thrown is
 * a failure nobody planned: logged, and answered with 500, or a 4xx status
 * of its own, and no detail in production, unless it has `expose: true`.
 *
 * @example
 * ```typescript
 * throw new AppError(`No user has id ${params.id}`, StatusCode.NotFound);
 * ```
 * @public API
 */
export class AppError extends HttpError {
  constructor(
    message: string,
    status: number = 500,
    options: { errorCode?: string; details?: Record<string, unknown> } = {},
  ) {
    super(status, message, options);
    this.name = "AppError";
  }
}
