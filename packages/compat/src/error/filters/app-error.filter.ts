import { AppError, type ProblemDetails } from "../app-error.js";
import { BaseExceptionFilter } from "../base-exception-filter.js";
import type { ExceptionContext } from "../exception-filter.interface.js";
import { ensureJsonType, PROBLEM_JSON, setRefusalHeaders } from "../problem.js";
import { BuiltInFilter, Catch } from "../exception-filter-decorators.js";

/**
 * Built-in exception filter for AppError instances.
 * Answers every `AppError` when the application calls
 * `setErrorHandler({ enableExceptionFilters: true })`. It needs no registration,
 * and the application's own filters are asked first.
 */
@BuiltInFilter
@Catch(AppError)
export class AppErrorFilter extends BaseExceptionFilter {
  catch(exception: AppError, context: ExceptionContext): void {
    this.logError(exception, context);

    const problemDetails: ProblemDetails = exception.toProblemDetails();

    // Set instance to request path if not provided
    if (!problemDetails.instance) {
      problemDetails.instance = context.request.path;
    }

    setRefusalHeaders(context.response, exception.statusCode);
    ensureJsonType(context.response, PROBLEM_JSON);
    this.sendErrorResponse(context, exception.statusCode, problemDetails);
  }
}
