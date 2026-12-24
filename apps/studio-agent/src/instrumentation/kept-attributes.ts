/**
 * What Studio keeps of the attributes of a span. Applied to every span as it
 * ends, and once more to the traces an earlier version has stored.
 */

import {
  ATTR_EXCEPTION_MESSAGE,
  ATTR_EXCEPTION_STACKTRACE,
  ATTR_URL_FULL,
  ATTR_URL_QUERY,
  ATTR_USER_AGENT_ORIGINAL,
} from "@opentelemetry/semantic-conventions";
import type { SpanInfo, TraceInfo } from "../types/index.js";

/**
 * Attributes that hold a query string, a header, or an error's message,
 * which can repeat a value of the request: never kept.
 */
const DROPPED_ATTRIBUTES: ReadonlySet<string> = new Set([
  ATTR_URL_QUERY,
  ATTR_USER_AGENT_ORIGINAL,
  ATTR_EXCEPTION_MESSAGE,
  ATTR_EXCEPTION_STACKTRACE,
  "http.user_agent",
]);

/** Attributes that hold a URL: kept without its credentials and query. */
const URL_ATTRIBUTES: ReadonlySet<string> = new Set([
  ATTR_URL_FULL,
  "http.url",
  "http.target",
]);

function isDropped(key: string): boolean {
  return (
    DROPPED_ATTRIBUTES.has(key) ||
    key.startsWith("http.request.header.") ||
    key.startsWith("http.response.header.")
  );
}

function bareUrl(url: string): string {
  const end = url.search(/[?#]/);
  return (end === -1 ? url : url.slice(0, end)).replace(
    /^([a-z][a-z\d+.-]*:\/\/)[^/]*@/i,
    "$1",
  );
}

/** What Studio keeps of a span's or an event's attributes. */
export function keptAttributes(
  all: Readonly<Record<string, unknown>> = {},
): Record<string, string | number | boolean> {
  const kept: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(all)) {
    if (value === undefined || value === null || isDropped(key)) continue;
    if (typeof value === "string") {
      kept[key] = URL_ATTRIBUTES.has(key) ? bareUrl(value) : value;
    } else {
      kept[key] =
        typeof value === "number" || typeof value === "boolean"
          ? value
          : String(value);
    }
  }
  return kept;
}

/** A stored trace with only the attributes that are kept today. */
export function keptTrace(trace: TraceInfo): TraceInfo {
  const kept = (span: SpanInfo): SpanInfo => ({
    ...span,
    attributes: keptAttributes(span.attributes),
    events: span.events.map((event) => ({
      ...event,
      attributes: keptAttributes(event.attributes),
    })),
  });
  return {
    ...trace,
    rootSpan: kept(trace.rootSpan),
    spans: trace.spans.map(kept),
  };
}
