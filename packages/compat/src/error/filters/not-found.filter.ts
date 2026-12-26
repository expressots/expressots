import { StatusCode } from "../status-code.js";
import { BaseExceptionFilter } from "../base-exception-filter.js";
import type { ExceptionContext } from "../exception-filter.interface.js";
import { BuiltInFilter, Catch } from "../exception-filter-decorators.js";
import { NotFoundError } from "../not-found.error.js";
import { errorTypeUri } from "@expressots/core-v5/diagnostics";
import { ensureJsonType, PROBLEM_JSON } from "../problem.js";

/**
 * Built-in exception filter for NotFoundError instances.
 * Answers every `NotFoundError` when the application calls
 * `setErrorHandler({ enableExceptionFilters: true })`. It needs no registration,
 * and the application's own filters are asked first.
 */
@BuiltInFilter
@Catch(NotFoundError)
export class NotFoundFilter extends BaseExceptionFilter {
  catch(exception: NotFoundError, context: ExceptionContext): void {
    this.logError(exception, context);

    const response = {
      type: errorTypeUri("not-found"),
      title: exception.message || "Resource not found",
      status: StatusCode.NotFound,
      instance: context.request.path,
      timestamp: new Date().toISOString(),
      ...(exception.details && { detail: exception.details }),
    };

    ensureJsonType(context.response, PROBLEM_JSON);
    this.sendErrorResponse(context, StatusCode.NotFound, response);
  }
}
