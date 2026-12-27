import { StatusCode } from "../status-code.js";
import { BaseExceptionFilter } from "../base-exception-filter.js";
import type { ExceptionContext } from "../exception-filter.interface.js";
import {
  ensureJsonType,
  isRefusedRequest,
  messageOf,
  PROBLEM_JSON,
  problemFromError,
  setRefusalHeaders,
} from "../problem.js";
import { BuiltInFilter, Catch } from "../exception-filter-decorators.js";
import { errorTypeUri } from "@expressots/core-v5/diagnostics";

const UNEXPECTED_ERROR = "An unexpected error occurred";

/**
 * Global exception filter that catches all unhandled exceptions.
 * Answers what no other filter did when the application calls
 * `setErrorHandler({ enableExceptionFilters: true })`. It needs no registration,
 * and the application's own filters are asked first.
 */
@BuiltInFilter
@Catch()
export class GlobalExceptionFilter extends BaseExceptionFilter {
  catch(exception: Error, context: ExceptionContext): void {
    this.logError(exception, context);
    ensureJsonType(context.response, PROBLEM_JSON);

    // Middleware refused the request, as the body parser does with a body
    // that is broken or too large: the answer has that status.
    if (isRefusedRequest(exception)) {
      const { path } = context.request;
      const problem = problemFromError(exception, { instance: path });
      setRefusalHeaders(context.response, problem.status);
      this.sendErrorResponse(context, problem.status, problem);
      return;
    }

    // Don't expose internal errors in production
    const isDevelopment =
      process.env.NODE_ENV === "development" || process.env.NODE_ENV === "test";

    const response: Record<string, unknown> = {
      type: errorTypeUri("internal-server-error"),
      title: isDevelopment
        ? (exception?.message ?? (messageOf(exception) || UNEXPECTED_ERROR))
        : UNEXPECTED_ERROR,
      status: StatusCode.InternalServerError,
      instance: context.request.path,
      timestamp: new Date().toISOString(),
    };

    // Include stack trace in development mode
    if (isDevelopment && exception?.stack) {
      response.stack = exception.stack;
    }

    this.sendErrorResponse(context, StatusCode.InternalServerError, response);
  }
}
