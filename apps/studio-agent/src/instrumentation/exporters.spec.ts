// What the tracer sends to an OpenTelemetry collector: nothing, unless the
// environment asks for it. The collector is a local server, also in place of
// localhost:4318, where OpenTelemetry sends by default.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { logs, metrics } from "@opentelemetry/api";
import * as http from "node:http";
import * as net from "node:net";
import { StudioTracer } from "./tracer.js";

// Only for a test that hangs: each one takes well under a second.
vi.setConfig({ testTimeout: 30_000 });

let collector: http.Server;
let port: number;
let received: Set<string>;

beforeEach(async () => {
  received = new Set();
  collector = http.createServer((request, response) => {
    received.add(request.url!);
    request.resume().on("end", () => response.end());
  });
  await new Promise<void>((resolve) =>
    collector.listen(0, "127.0.0.1", resolve),
  );
  port = (collector.address() as net.AddressInfo).port;

  for (const name of Object.keys(process.env)) {
    if (name.startsWith("OTEL_")) vi.stubEnv(name, undefined);
  }
  // Nothing is sent before the machine's id is known, and Windows starts a
  // program to read that. The tracer's end does not wait so long.
  vi.stubEnv("OTEL_NODE_RESOURCE_DETECTORS", "none");
  const connect = net.Socket.prototype.connect;
  vi.spyOn(net.Socket.prototype, "connect").mockImplementation(function (
    this: net.Socket,
    ...args: unknown[]
  ) {
    const [options] = args.flat() as [{ host?: string; port?: number }];
    if (Number(options?.port) === 4318) {
      Object.assign(options, { host: "127.0.0.1", port });
    }
    return Reflect.apply(connect, this, args);
  } as typeof connect);
});

afterEach(async () => {
  metrics.disable();
  logs.disable();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  collector.closeAllConnections();
  await new Promise((resolve) => collector.close(resolve));
});

/** Run the tracer while the application counts and logs something. */
async function run(env: Record<string, string>): Promise<void> {
  for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
  const tracer = new StudioTracer("exporters-spec");
  await tracer.start(() => undefined);
  metrics.getMeter("spec").createCounter("orders").add(1);
  logs.getLogger("spec").emit({ body: "ordered" });
  // Its end sends what is left.
  await tracer.stop();
}

/** Wait for these requests. The tracer's end may give up on a slow machine. */
const arrive = (...urls: string[]): Promise<void> =>
  vi.waitFor(() => expect([...received].sort()).toEqual(urls), 20_000);

describe("the metrics and logs of OpenTelemetry", () => {
  it("are not sent when nobody asks for them", async () => {
    await run({});
    expect([...received]).toEqual([]);
  });

  it("are not sent when the variables are empty", async () => {
    await run({
      OTEL_METRICS_EXPORTER: "",
      OTEL_LOGS_EXPORTER: " ",
      OTEL_EXPORTER_OTLP_ENDPOINT: "",
    });
    expect([...received]).toEqual([]);
  });

  it("are both sent to the collector that the environment names", async () => {
    await run({ OTEL_EXPORTER_OTLP_ENDPOINT: `http://127.0.0.1:${port}` });
    await arrive("/v1/logs", "/v1/metrics");
  });

  describe.each(["metrics", "logs"])("one without the other: %s", (what) => {
    const name = what.toUpperCase();

    it("are sent to an endpoint of their own", async () => {
      const url = `http://127.0.0.1:${port}/only`;
      await run({ [`OTEL_EXPORTER_OTLP_${name}_ENDPOINT`]: url });
      await arrive("/only");
    });

    it("are sent by the exporter that is named", async () => {
      await run({ [`OTEL_${name}_EXPORTER`]: "otlp" });
      await arrive(`/v1/${what}`);
    });
  });
});
