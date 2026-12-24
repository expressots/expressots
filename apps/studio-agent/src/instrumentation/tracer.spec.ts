// The tracer against the real OpenTelemetry SDK.
//
// Starts the SDK, runs code inside spans, and checks the traces Studio
// receives. This is what breaks first when the SDK's span shape changes
// between major versions, so it runs against the installed packages with
// nothing mocked.
//
// OpenTelemetry registers one global tracer provider per process, so the
// SDK is started once for the whole file.

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { trace as openTelemetry } from "@opentelemetry/api";
import { StudioTracer } from "./tracer.js";
import type { TraceInfo } from "../types/index.js";

const tracer = new StudioTracer("tracer-spec", "1.2.3");
const traces: TraceInfo[] = [];

beforeAll(async () => {
  await tracer.start((trace) => traces.push(trace));
});

afterAll(async () => {
  await tracer.stop();
});

/**
 * Wait for the trace whose root span has the given name. A trace is
 * delivered about one second after its last span ends.
 */
async function traceNamed(rootName: string): Promise<TraceInfo> {
  const deadline = Date.now() + 4000;
  while (Date.now() < deadline) {
    const found = traces.find((trace) => trace.rootSpan.name === rootName);
    if (found) return found;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`no trace with root span "${rootName}" was delivered`);
}

describe("StudioTracer", () => {
  it("delivers a finished span as a trace with its attributes", async () => {
    await tracer.createSpan("checkout", () => undefined, {
      "order.items": 3,
      "order.currency": "CAD",
      "order.express": true,
    });

    const trace = await traceNamed("checkout");

    expect(trace.spans).toHaveLength(1);
    const [span] = trace.spans;
    expect(trace.rootSpan).toBe(span);
    expect(trace.traceId).toBe(span.traceId);
    expect(span.kind).toBe("INTERNAL");
    expect(span.status).toBe("OK");
    expect(span.parentSpanId).toBeUndefined();
    expect(span.attributes).toMatchObject({
      "order.items": 3,
      "order.currency": "CAD",
      "order.express": true,
    });
    expect(span.traceId).toMatch(/^[0-9a-f]{32}$/);
    expect(span.spanId).toMatch(/^[0-9a-f]{16}$/);
    expect(span.endTime).toBeGreaterThanOrEqual(span.startTime);
    expect(span.duration).toBeGreaterThanOrEqual(0);
    expect(trace.duration).toBeGreaterThanOrEqual(0);
  });

  it("links a nested span to its parent and reports the root", async () => {
    await tracer.createSpan("request", async () => {
      await tracer.createSpan("query", () => undefined);
    });

    const trace = await traceNamed("request");

    expect(trace.spans.map((span) => span.name).sort()).toEqual([
      "query",
      "request",
    ]);
    const request = trace.spans.find((span) => span.name === "request");
    const query = trace.spans.find((span) => span.name === "query");
    expect(query?.parentSpanId).toBe(request?.spanId);
    expect(query?.traceId).toBe(request?.traceId);
  });

  it("marks a span as an error when the traced code throws", async () => {
    await expect(
      tracer.createSpan("payment", () => {
        throw new Error("card declined");
      }),
    ).rejects.toThrow("card declined");

    const trace = await traceNamed("payment");

    expect(trace.spans[0].status).toBe("ERROR");
  });

  it("keeps no query, header or URL credentials of any instrumentation", async () => {
    await tracer.createSpan("scrubbed", () => undefined, {
      "url.full": "https://ada:SECRET-pw@api.test/items?key=SECRET-key",
      "http.target": "/items?key=SECRET-key",
      "url.query": "key=SECRET-key",
      "user_agent.original": "SECRET-agent",
      "http.request.header.x_api_key": "SECRET-key",
      "url.path": "/items",
    });

    const trace = await traceNamed("scrubbed");

    expect(trace.rootSpan.attributes).toEqual({
      "url.full": "https://api.test/items",
      "http.target": "/items",
      "url.path": "/items",
    });
  });

  it("keeps the type of a recorded exception, not its message", async () => {
    await tracer.createSpan("failed", () => {
      openTelemetry
        .getActiveSpan()
        ?.recordException(new TypeError('invalid input: "SECRET-value"'));
    });

    const trace = await traceNamed("failed");

    expect(trace.rootSpan.events).toMatchObject([
      { name: "exception", attributes: { "exception.type": "TypeError" } },
    ]);
    expect(JSON.stringify(trace)).not.toContain("SECRET-");
  });

  it("drops a span that ends after its trace was delivered", async () => {
    let late: Promise<unknown> = Promise.resolve();
    await tracer.createSpan("answered", () => {
      late = tracer.createSpan(
        "background",
        () => new Promise((resolve) => setTimeout(resolve, 1200)),
      );
    });
    const trace = await traceNamed("answered");
    await late;
    await new Promise((resolve) => setTimeout(resolve, 1100));

    expect(traces.filter((t) => t.traceId === trace.traceId)).toEqual([trace]);
    expect(trace.spans).toHaveLength(1);
  });

  // Last: it stops the tracer the other tests share.
  it("records again after a stop and a start in the same process", async () => {
    await tracer.stop();
    await tracer.start((trace) => traces.push(trace));
    await tracer.createSpan("restarted", () => undefined);

    expect((await traceNamed("restarted")).spans).toHaveLength(1);
  });
});
