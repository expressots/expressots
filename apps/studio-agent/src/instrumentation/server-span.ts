/**
 * The SERVER span of an incoming request, opened by the agent itself.
 *
 * OpenTelemetry's HTTP instrumentation patches `http` when it is loaded,
 * and by the time the agent starts the application has loaded it. The
 * agent sees every request anyway, in `createMiddleware()` and
 * `wrapFetch()`, on any server; so it opens the span there.
 */

import {
  ROOT_CONTEXT,
  SpanKind,
  SpanStatusCode,
  context,
  trace,
} from "@opentelemetry/api";
import {
  RPCType,
  getRPCMetadata,
  setRPCMetadata,
  suppressTracing,
} from "@opentelemetry/core";
import {
  ATTR_ERROR_TYPE,
  ATTR_HTTP_REQUEST_METHOD,
  ATTR_HTTP_RESPONSE_STATUS_CODE,
  ATTR_HTTP_ROUTE,
  ATTR_URL_PATH,
} from "@opentelemetry/semantic-conventions";

const UNTRACED = suppressTracing(ROOT_CONTEXT);

/**
 * Run the agent's own work: nothing it does, or leaves running (timers,
 * servers, promises), becomes a span among the application's.
 */
export function untraced<T>(fn: () => T): T {
  return context.with(UNTRACED, fn);
}

/** The open span of one incoming request. */
export interface ServerSpan {
  readonly traceId: string;
  /** Run the rest of the request; the spans opened there become children. */
  run<T>(fn: () => T): T;
  /**
   * The request was answered. Only the first call counts.
   *
   * @param status - Left out when the client went away before an answer.
   * @param route - The route's pattern, when known: `/users/:id`.
   */
  end(status?: number, route?: string): void;
}

/**
 * Open the SERVER span of a request, or join the one an instrumentation
 * has already opened for it, which that instrumentation then ends.
 *
 * It always starts a new trace. A `traceparent` header is not followed:
 * one that says "not sampled" would hide the request, and one that is
 * reused would merge several requests into one trace.
 *
 * @param method - The request's method.
 * @param path - Its path, without the query string.
 * @returns `undefined` when no tracer is running.
 */
export function openServerSpan(
  method: string,
  path: string,
): ServerSpan | undefined {
  const active = getRPCMetadata(context.active());
  // A span that has ended belongs to an earlier request.
  const joined = active?.span.isRecording() ? active.span : undefined;
  const span =
    joined ??
    trace.getTracer("studio-agent").startSpan(
      `${method} ${path}`,
      {
        kind: SpanKind.SERVER,
        attributes: {
          [ATTR_HTTP_REQUEST_METHOD]: method,
          [ATTR_URL_PATH]: path,
        },
      },
      ROOT_CONTEXT,
    );
  if (!span.isRecording()) return undefined;

  let ended = false;
  return {
    traceId: span.spanContext().traceId,
    run: (fn) =>
      joined
        ? fn()
        : context.with(
            setRPCMetadata(trace.setSpan(context.active(), span), {
              type: RPCType.HTTP,
              span,
            }),
            fn,
          ),
    end: (status, route) => {
      if (ended) return;
      ended = true;
      if (route !== undefined) {
        span.updateName(`${method} ${route}`);
        span.setAttribute(ATTR_HTTP_ROUTE, route);
      }
      if (joined) return;
      if (status !== undefined) {
        span.setAttribute(ATTR_HTTP_RESPONSE_STATUS_CODE, status);
        if (status >= 500) {
          span.setAttribute(ATTR_ERROR_TYPE, String(status));
          span.setStatus({ code: SpanStatusCode.ERROR });
        }
      }
      span.end();
    },
  };
}
