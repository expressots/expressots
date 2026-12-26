import { StatusCode } from "../status-code.js";
import { BaseExceptionFilter } from "../base-exception-filter.js";
import type { ExceptionContext } from "../exception-filter.interface.js";
import { BuiltInFilter, Catch } from "../exception-filter-decorators.js";
import { ValidationError } from "../validation.error.js";
import { errorTypeUri } from "@expressots/core-v5/diagnostics";
import { ensureJsonType, PROBLEM_JSON } from "../problem.js";

/**
 * Built-in exception filter for ValidationError instances.
 * Answers every `ValidationErrorClass` when the application calls
 * `setErrorHandler({ enableExceptionFilters: true })`. It needs no registration,
 * and the application's own filters are asked first.
 */
@BuiltInFilter
@Catch(ValidationError)
export class ValidationErrorFilter extends BaseExceptionFilter {
  catch(exception: ValidationError, context: ExceptionContext): void {
    this.logError(exception, context);

    const response = {
      type: errorTypeUri("validation-failed"),
      title: "Validation Failed",
      status: StatusCode.BadRequest,
      instance: context.request.path,
      timestamp: new Date().toISOString(),
      validationErrors: exception.errors,
    };

    ensureJsonType(context.response, PROBLEM_JSON);
    this.sendErrorResponse(context, StatusCode.BadRequest, response);
  }
}
