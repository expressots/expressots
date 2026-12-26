import { StatusCode } from "../status-code.js";
import { BaseExceptionFilter } from "../base-exception-filter.js";
import type { ExceptionContext } from "../exception-filter.interface.js";
import {
  ensureJsonType,
  isUndecodablePath,
  messageOf,
  PROBLEM_JSON,
  problemFromError,
  unreadableRequest,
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

    if (isUndecodablePath(exception)) {
      const { path } = context.request;
      const problem = problemFromError(exception, { instance: path });
      this.sendErrorResponse(context, problem.status, problem);
      return;
    }

    // Don't expose internal errors in production
    const isDevelopment =
      process.env.NODE_ENV === "development" || process.env.NODE_ENV === "test";

    // The parser's message, and the stack that holds it, quote the body.
    const unreadable = unreadableRequest(exception);

    const response: Record<string, unknown> = {
      type: errorTypeUri("internal-server-error"),
      title: isDevelopment
        ? (unreadable ??
          exception?.message ??
          (messageOf(exception) || UNEXPECTED_ERROR))
        : UNEXPECTED_ERROR,
      status: StatusCode.InternalServerError,
      instance: context.request.path,
      timestamp: new Date().toISOString(),
    };

    // Include stack trace in development mode
    if (isDevelopment && !unreadable && exception?.stack) {
      response.stack = exception.stack;
    }

    this.sendErrorResponse(context, StatusCode.InternalServerError, response);
  }
}
