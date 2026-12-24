/**
 * What the detail view says about a request that has no trace (yet).
 *
 * The agent sends a trace one second after its last span, so it follows the
 * exchange. None follows when the agent had no tracer running (no `traceId`),
 * or when the application's own OpenTelemetry SDK receives the spans.
 */

import type { RecordedExchange } from '../types';

/** How long after the response a trace is still expected. */
export const TRACE_WAIT_MS = 5000;

/**
 * Milliseconds left to wait for the trace of an exchange; 0 when none is
 * expected. Never more than {@link TRACE_WAIT_MS}, also when the agent's
 * clock runs ahead of the browser's.
 */
export function traceWaitLeft(exchange: RecordedExchange, now: number): number {
  if (exchange.trace || !exchange.request.traceId) return 0;
  const left = exchange.response.timestamp + TRACE_WAIT_MS - now;
  return Math.min(TRACE_WAIT_MS, Math.max(0, left));
}
