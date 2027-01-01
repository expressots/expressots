// One trace per incoming request, through both ways into the agent, and
// none for the agent's own work. Real SDK, real HTTP servers.
//
// OpenTelemetry registers one tracer provider per process, so one agent
// serves the whole file.

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import { createRequire } from "node:module";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { trace } from "@opentelemetry/api";
import { StudioAgent } from "./agent.js";
import { openServerSpan, untraced } from "./instrumentation/server-span.js";
import type { RecordedExchange, TraceInfo } from "./types/index.js";

vi.mock("./security/npm-audit.js", async (original) => ({
  ...(await original<object>()),
  runNpmAudit: async () => ({
    state: "ok",
    findings: [],
    fixAvailability: new Map(),
  }),
}));

interface Internals {
  config: { enableRecording: boolean };
  httpServer: Server;
  recorder: { getRecentExchanges(limit: number): RecordedExchange[] };
  tracer: { spanProcessor: { traceCompletionDelay: number } };
  metrics: { requestCount: number; errorCount: number };
  handleTrace(trace: TraceInfo): void;
  proxyApiRequest(params: object, socket: object): Promise<void>;
}

type Handler = (req: AppRequest, res: ServerResponse) => unknown;
type AppRequest = IncomingMessage & {
  path: string;
  baseUrl?: string;
  route?: { path: string };
};

const LIGHT_PARTS = Symbol.for("expressots.micro.lightParts");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "studio-agent-"));
// The agent looks at the project it runs in: an almost empty one.
fs.writeFileSync(
  path.join(dir, "package.json"),
  '{"dependencies":{"left-pad":"1.3.0"}}',
);
vi.spyOn(process, "cwd").mockReturnValue(dir);
const agent = new StudioAgent({ port: 0, dbPath: path.join(dir, "studio.db") });
const internals = agent as unknown as Internals;
const traces: TraceInfo[] = [];
const servers: Server[] = [];
const upstreamHits: string[] = [];
let upstream = "";
let app = "";

async function listen(server: Server): Promise<string> {
  servers.push(server);
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

/** The test's own requests are not the application's: no span for them. */
const request = (url: string, init?: RequestInit): Promise<Response> =>
  untraced(() => fetch(url, init));

const handlers = new Map<string, Handler>(
  Object.entries<Handler>({
    "/ok": (_req, res) => res.end("ok"),
    "/boom": (_req, res) => {
      res.statusCode = 503;
      res.end();
    },
    "/users/7": (req, res) => {
      req.baseUrl = "/users";
      req.route = { path: "/:id" };
      res.end("ada");
    },
    "/unmounted/boom": (req, res) => {
      req.route = { path: "/boom" };
      res.end();
    },
    "/calls": async (_req, res) => {
      await (await fetch(`${upstream}/api?key=SECRET-key`)).text();
      res.end("ok");
    },
    "/slow": async (_req, res) => {
      await (await fetch(`${upstream}/api`)).text();
      await new Promise((done) => setTimeout(done, 500));
      res.end("ok");
    },
    "/hangs": () => undefined,
  }),
);

/** The traces of the requests for a path, once `count` have arrived. */
async function tracesOf(urlPath: string, count = 1): Promise<TraceInfo[]> {
  const matching = (): TraceInfo[] =>
    traces.filter((t) =>
      t.spans.some(
        (s) => s.kind === "SERVER" && s.attributes["url.path"] === urlPath,
      ),
    );
  await vi.waitFor(() => expect(matching()).toHaveLength(count), 4000);
  return matching();
}

beforeAll(async () => {
  upstream = await listen(
    createServer((req, res) => {
      upstreamHits.push(req.url ?? "");
      res.setHeader("content-type", "application/json");
      res.end('{"results":[]}');
    }),
  );
  // OSV is asked on the local server, with the real fetch.
  const realFetch = globalThis.fetch;
  vi.stubGlobal("fetch", (url: string, init?: RequestInit) =>
    realFetch(String(url).replace("https://api.osv.dev", upstream), init),
  );

  const handle = internals.handleTrace.bind(agent);
  internals.handleTrace = (info) => {
    traces.push(info);
    handle(info);
  };
  const middleware = agent.createMiddleware();
  await agent.start();
  // Deliver a trace after 200 ms, not a second, so the file runs quickly.
  internals.tracer.spanProcessor.traceCompletionDelay = 200;
  app = await listen(
    createServer((incoming, res) => {
      const req = incoming as AppRequest;
      req.path = (req.url ?? "/").split("?")[0];
      middleware(req as never, res as never, () => {
        const handler = handlers.get(req.path);
        if (typeof handler === "function") handler(req, res);
        else res.writeHead(404).end();
      });
    }),
  );
});

afterAll(async () => {
  await agent.stop();
  vi.unstubAllGlobals();
  for (const server of servers) {
    server.closeAllConnections();
    server.close();
  }
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("tracing through createMiddleware()", () => {
  it("gives each request on a kept-alive connection its own trace, without its secrets", async () => {
    const init = {
      method: "POST",
      body: "SECRET-body",
      headers: {
        authorization: "Bearer SECRET-token",
        cookie: "sid=SECRET-cookie",
        "user-agent": "SECRET-agent",
        // "Not sampled", and the same for both: neither hides nor merges them.
        traceparent: "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-00",
      },
    };
    await (await request(`${app}/ok?token=SECRET-query`, init)).text();
    await (await request(`${app}/ok?token=SECRET-query`, init)).text();

    const found = await tracesOf("/ok", 2);

    expect(found[0].traceId).not.toBe(found[1].traceId);
    for (const { rootSpan, spans } of found) {
      expect(spans).toEqual([rootSpan]);
      expect(rootSpan).toMatchObject({
        kind: "SERVER",
        name: "POST /ok",
        status: "UNSET",
        attributes: {
          "http.request.method": "POST",
          "url.path": "/ok",
          "http.response.status_code": 200,
        },
      });
      expect(rootSpan.duration).toBeGreaterThan(0);
    }
    expect(JSON.stringify(found)).not.toContain("SECRET-");
  });

  it("marks a 5xx as an error", async () => {
    await request(`${app}/boom`);
    const [{ rootSpan }] = await tracesOf("/boom");
    expect(rootSpan.status).toBe("ERROR");
    expect(rootSpan.attributes["http.response.status_code"]).toBe(503);
  });

  it("names the route Express matched, and the path when its prefix is lost", async () => {
    await request(`${app}/users/7`);
    await request(`${app}/unmounted/boom`);
    const [mounted] = await tracesOf("/users/7");
    expect(mounted.rootSpan.name).toBe("GET /users/:id");
    expect(mounted.rootSpan.attributes["http.route"]).toBe("/users/:id");
    const [unmounted] = await tracesOf("/unmounted/boom");
    expect(unmounted.rootSpan.name).toBe("GET /unmounted/boom");
    expect(unmounted.rootSpan.attributes).not.toHaveProperty("http.route");
  });

  it("nests what the handler calls, the query left out", async () => {
    await request(`${app}/calls`);
    const [{ rootSpan, spans }] = await tracesOf("/calls");
    expect(spans).toHaveLength(2);
    const call = spans.find((span) => span.kind === "CLIENT");
    expect(call?.parentSpanId).toBe(rootSpan.spanId);
    expect(call?.attributes["url.full"]).toBe(`${upstream}/api`);
    expect(JSON.stringify(spans)).not.toContain("SECRET-");
  });

  it("keeps a request that goes on long after its calls in one trace", async () => {
    await request(`${app}/slow`);
    const [{ rootSpan, spans }] = await tracesOf("/slow");
    expect(rootSpan.kind).toBe("SERVER");
    expect(spans).toHaveLength(2);
    expect(traces.filter((t) => t.traceId === rootSpan.traceId)).toHaveLength(
      1,
    );
  });

  it("ends the span when the client goes away", async () => {
    await expect(
      request(`${app}/hangs`, { signal: AbortSignal.timeout(100) }),
    ).rejects.toThrow();
    const [{ rootSpan }] = await tracesOf("/hangs");
    expect(rootSpan.attributes).not.toHaveProperty("http.response.status_code");
  });

  it("stores the trace with the recorded request", async (ctx) => {
    if (!internals.config.enableRecording) return ctx.skip();
    const [found] = await tracesOf("/calls");
    const exchange = internals.recorder
      .getRecentExchanges(100)
      .find((e) => e.request.path === "/calls");
    expect(exchange?.request.traceId).toBe(found.traceId);
    expect(exchange?.trace?.spans).toHaveLength(2);
  });

  it("traces, and counts the request, with recording off", async () => {
    const { enableRecording } = internals.config;
    internals.config.enableRecording = false;
    handlers.set("/unrecorded", handlers.get("/boom")!);
    try {
      const before = { ...internals.metrics };
      await request(`${app}/unrecorded`);
      await tracesOf("/unrecorded");
      expect(internals.metrics.requestCount).toBe(before.requestCount + 1);
      expect(internals.metrics.errorCount).toBe(before.errorCount + 1);
    } finally {
      internals.config.enableRecording = enableRecording;
    }
  });
});

describe("tracing through wrapFetch()", () => {
  const send = (
    urlPath: string,
    handler: (request: Request) => Promise<Response>,
  ): Promise<Response> =>
    agent.wrapFetch(handler)(new Request(`http://app.test${urlPath}`));

  it("traces a request with its calls, without its query", async () => {
    await send("/fetch?token=SECRET-query", async () => {
      await (await fetch(`${upstream}/api?key=SECRET-key`)).text();
      return new Response("ok", { status: 201 });
    });
    const [{ rootSpan, spans }] = await tracesOf("/fetch");
    expect(rootSpan).toMatchObject({
      kind: "SERVER",
      name: "GET /fetch",
      attributes: { "http.response.status_code": 201 },
    });
    expect(spans).toHaveLength(2);
    expect(spans.find((s) => s !== rootSpan)?.parentSpanId).toBe(
      rootSpan.spanId,
    );
    expect(JSON.stringify(spans)).not.toContain("SECRET-");
  });

  it("reads the status of micro's light response without building a Response", async () => {
    const light = {
      [LIGHT_PARTS]: ["{}", 500, {}],
      get status(): number {
        throw new Error("a Response was built");
      },
    };
    await send("/light", async () => light as unknown as Response);
    const [{ rootSpan }] = await tracesOf("/light");
    expect(rootSpan.status).toBe("ERROR");
    expect(rootSpan.attributes["http.response.status_code"]).toBe(500);
  });

  it("marks a handler that throws as a 500 and lets the error through", async () => {
    await expect(
      send("/throws", () => Promise.reject(new Error("SECRET-message"))),
    ).rejects.toThrow("SECRET-message");
    const [{ rootSpan }] = await tracesOf("/throws");
    expect(rootSpan.status).toBe("ERROR");
    expect(JSON.stringify(rootSpan)).not.toContain("SECRET-");
  });
});

describe("one span per request", () => {
  it("joins a SERVER span that is open, and names its route", async () => {
    const outer = openServerSpan("GET", "/joined");
    outer?.run(() => {
      const inner = openServerSpan("GET", "/joined");
      expect(inner?.traceId).toBe(outer.traceId);
      inner?.run(() => undefined);
      inner?.end(200, "/:any");
    });
    outer?.end(204);
    const [{ rootSpan, spans }] = await tracesOf("/joined");
    expect(spans).toHaveLength(1);
    expect(rootSpan.name).toBe("GET /:any");
    expect(rootSpan.attributes["http.response.status_code"]).toBe(204);
  });

  it("does not join the ended span of an earlier request", async () => {
    const earlier = openServerSpan("GET", "/earlier");
    earlier?.end(200);
    earlier?.run(() => {
      const later = openServerSpan("GET", "/later");
      expect(later?.traceId).not.toBe(earlier.traceId);
      later?.end(200);
    });
    expect((await tracesOf("/later"))[0].spans).toHaveLength(1);
  });

  it("adds none when something loads `http` after the agent", async () => {
    // This is what makes OpenTelemetry patch `http`.
    createRequire(import.meta.url)("http");
    handlers.set("/patched", handlers.get("/ok")!);
    await request(`${app}/patched`);
    expect((await tracesOf("/patched"))[0].spans).toHaveLength(1);
  });
});

describe("the spans of Express", () => {
  /** An application of the real Express, patched as it loads. */
  const newExpress = () => {
    const express = createRequire(import.meta.url)(
      "express",
    ) as typeof import("express");
    return { express, application: express() };
  };

  /**
   * The sorted names of the spans the Express instrumentation made for a
   * request. The one of `router` makes spans of its own for the same layers.
   */
  async function namesOf(
    urlPath: string,
    application: unknown,
  ): Promise<string[]> {
    handlers.set(urlPath, application as Handler);
    expect((await request(`${app}${urlPath}`)).status).toBe(200);
    const [{ spans }] = await tracesOf(urlPath);
    return spans
      .filter((span) => "express.type" in span.attributes)
      .map((span) => span.name)
      .sort();
  }

  it("name the route of a handler, and leave a middleware's name", async () => {
    const { application } = newExpress();
    application.use(function audit(_req, _res, next) {
      next();
    });
    application.get("/plain/:id", (_req, res) => void res.end("ok"));

    expect(await namesOf("/plain/7", application)).toEqual([
      "middleware - audit",
      "request handler - /plain/:id",
    ]);
  });

  it("name the full route in a mounted router, and leave the router's name", async () => {
    const { express, application } = newExpress();
    const router = express.Router();
    router.get("/items/:id", (_req, res) => void res.end("ok"));
    application.use("/shop", router);

    expect(await namesOf("/shop/items/7", application)).toEqual([
      "request handler - /shop/items/:id",
      "router - /items/:id",
    ]);
  });

  it("name the route once when the instrumentation adds it itself", async () => {
    const { application } = newExpress();
    application.get("/once/:id", (_req, res) => void res.end("ok"));
    // What `router` set before 2.3, and the instrumentation looks at.
    const [layer] = application.router.stack;
    Object.assign(layer, { path: "/once/7" });

    expect(await namesOf("/once/7", application)).toEqual([
      "request handler - /once/:id",
    ]);
  });

  it("keep the name of a handler without a route", async () => {
    const { application } = newExpress();
    application.get("/{*any}", (_req, res) => void res.end("ok"));

    expect(await namesOf("/anything", application)).toEqual([
      "request handler",
    ]);
  });
});

describe("the agent's own requests", () => {
  it("are not traced: advisories, its server, the API client", async () => {
    await vi.waitFor(() => expect(upstreamHits).toContain("/v1/querybatch"));
    const { port } = internals.httpServer.address() as AddressInfo;
    expect((await request(`http://127.0.0.1:${port}/health`)).status).toBe(200);
    // Even when asked from inside a request of the application.
    handlers.set("/client", handlers.get("/ok")!);
    await trace.getTracer("test").startActiveSpan("inside", async (span) => {
      await internals.proxyApiRequest(
        { url: `${app}/client` },
        { emit: () => undefined },
      );
      span.end();
    });

    expect((await tracesOf("/client"))[0].rootSpan.kind).toBe("SERVER");
    await vi.waitFor(
      () => expect(traces.map((t) => t.rootSpan.name)).toContain("inside"),
      3000,
    );
    // Every other trace is a request of the application.
    expect(
      traces.filter(
        (t) => t.rootSpan.kind !== "SERVER" && t.rootSpan.name !== "inside",
      ),
    ).toEqual([]);
    const spans = traces.flatMap((t) => t.spans);
    expect(
      spans.filter(
        (s) =>
          s.attributes["url.path"] === "/v1/querybatch" ||
          s.attributes["url.path"] === "/health",
      ),
    ).toEqual([]);
    expect(
      spans.filter(
        (s) => s.kind === "CLIENT" && s.attributes["url.path"] !== "/api",
      ),
    ).toEqual([]);
  });
});
