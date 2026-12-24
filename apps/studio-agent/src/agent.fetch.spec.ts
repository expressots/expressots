// What the agent records for a fetch-native application through wrapFetch(),
// and the routes it takes from appRoutes. Needs `node:sqlite` (Node >= 22.5)
// for the recording tests; on older runtimes they skip.

import { describe, it, expect, afterEach } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { StudioAgent } from "./agent.js";
import { REDACTED } from "./access/redaction.js";
import type { AgentConfig, RecordedExchange } from "./types/index.js";

interface RecorderLike {
  initialize(): Promise<void>;
  isAvailable(): boolean;
  getRecentExchanges(limit: number): RecordedExchange[];
  close(): void;
}

const cleanups: Array<() => void> = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

async function recordingAgent(
  config: Partial<AgentConfig> = {},
): Promise<{ agent: StudioAgent; recorder: RecorderLike } | null> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "studio-agent-"));
  const agent = new StudioAgent({
    port: 0,
    dbPath: path.join(dir, "studio.db"),
    enableRecording: true,
    ...config,
  });
  const recorder = (agent as unknown as { recorder: RecorderLike }).recorder;
  await recorder.initialize();
  cleanups.push(() => {
    recorder.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return recorder.isAvailable() ? { agent, recorder } : null;
}

/** The exchanges once the agent has stored them: it finishes after the response is returned. */
async function exchanges(
  recorder: RecorderLike,
  count = 1,
): Promise<RecordedExchange[]> {
  for (let i = 0; i < 50; i++) {
    const found = recorder.getRecentExchanges(count);
    // Until its response is stored, an exchange has one with status 0.
    if (found.length >= count && found.every((e) => e.response?.statusCode)) {
      return found;
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  return recorder.getRecentExchanges(count);
}

const LIGHT_PARTS = Symbol.for("expressots.micro.lightParts");

describe("StudioAgent.wrapFetch", () => {
  it("records a JSON exchange, the handler still reading the body, with secrets redacted", async (ctx) => {
    const setup = await recordingAgent();
    if (!setup) return ctx.skip();
    let seen: unknown;
    const handler = setup.agent.wrapFetch(async (request: Request) => {
      seen = await request.json();
      return Response.json(
        { ok: true, access_token: "SECRET-JWT" },
        { status: 201, headers: { "set-cookie": "sid=SECRET-SESSION" } },
      );
    });

    const response = await handler(
      new Request("http://app.test/login?next=%2Fhome", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: "Bearer SECRET-TOKEN",
          cookie: "theme=dark",
        },
        body: JSON.stringify({ user: "alice", password: "SECRET-PASSWORD" }),
      }),
    );

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({
      ok: true,
      access_token: "SECRET-JWT",
    });
    expect(seen).toEqual({ user: "alice", password: "SECRET-PASSWORD" });
    const [exchange] = await exchanges(setup.recorder);
    expect(exchange.request).toMatchObject({
      method: "POST",
      path: "/login",
      url: "/login?next=%2Fhome",
      query: { next: "/home" },
      body: { user: "alice", password: REDACTED },
    });
    expect(exchange.request.headers.authorization).toBe(REDACTED);
    expect(exchange.response).toMatchObject({
      statusCode: 201,
      body: { ok: true, access_token: REDACTED },
    });
    expect(JSON.stringify(exchange)).not.toContain("SECRET-");
  });

  it("blanks the credentials of a query, in the address and parsed", async (ctx) => {
    const setup = await recordingAgent();
    if (!setup) return ctx.skip();
    let seen = "";
    const handler = setup.agent.wrapFetch(async (request: Request) => {
      seen = request.url;
      return new Response(null, {
        status: 302,
        headers: { location: "/login#access_token=SECRET-b" },
      });
    });
    const url = "http://app.test/cb?token=SECRET-a&token=SECRET-b&page=2";

    await handler(new Request(url));

    expect(seen).toBe(url);
    const [exchange] = await exchanges(setup.recorder);
    expect(exchange.request).toMatchObject({
      url: `/cb?token=${REDACTED}&token=${REDACTED}&page=2`,
      query: { token: `${REDACTED}, ${REDACTED}`, page: "2" },
    });
    expect(exchange.response?.headers.location).toBe(
      `/login#access_token=${REDACTED}`,
    );
  });

  it("blanks the fields of a form, in the request and in an answer", async (ctx) => {
    const setup = await recordingAgent();
    if (!setup) return ctx.skip();
    let seen = "";
    const type = "application/x-www-form-urlencoded";
    const handler = setup.agent.wrapFetch(async (request: Request) => {
      seen = await request.text();
      return new Response("access_token=SECRET-b&scope=all", {
        headers: { "content-type": `${type}; charset=utf-8` },
      });
    });
    const body = "user=ada&password=SECRET-a%26&remember=on";

    await handler(
      new Request("http://app.test/login", {
        method: "POST",
        headers: { "content-type": type },
        body,
      }),
    );

    expect(seen).toBe(body);
    const [exchange] = await exchanges(setup.recorder);
    expect(exchange.request.body).toBe(
      `user=ada&password=${REDACTED}&remember=on`,
    );
    expect(exchange.response?.body).toBe(`access_token=${REDACTED}&scope=all`);
  });

  it("does not read a multipart form", async (ctx) => {
    const setup = await recordingAgent();
    if (!setup) return ctx.skip();
    let seen: unknown;
    const handler = setup.agent.wrapFetch(async (request: Request) => {
      seen = (await request.formData()).get("password");
      return new Response(null, { status: 204 });
    });
    const body = new FormData();
    body.set("password", "SECRET-a");

    await handler(
      new Request("http://app.test/login", { method: "POST", body }),
    );

    expect(seen).toBe("SECRET-a");
    const [exchange] = await exchanges(setup.recorder);
    expect(exchange.request.body).toBeUndefined();
  });

  it("reads micro's light response without turning it into a Response", async (ctx) => {
    const setup = await recordingAgent();
    if (!setup) return ctx.skip();
    const light = {
      [LIGHT_PARTS]: [
        '{"id":"7"}',
        200,
        { "content-type": "application/json" },
      ],
    };
    const handler = setup.agent.wrapFetch(
      async () => light as unknown as Response,
    );

    const response = await handler(new Request("http://app.test/users/7"));

    expect(response).toBe(light);
    const [exchange] = await exchanges(setup.recorder);
    expect(exchange.response).toMatchObject({
      statusCode: 200,
      body: { id: "7" },
    });
    expect((light as Record<symbol, unknown>)[LIGHT_PARTS]).toBeDefined();
  });

  it("returns a stream of events at once and does not hold it to read it", async (ctx) => {
    const setup = await recordingAgent();
    if (!setup) return ctx.skip();
    const encoder = new TextEncoder();
    const handler = setup.agent.wrapFetch(
      async () =>
        new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(encoder.encode("data: one\n\n"));
              // never closed, as a stream of events stays open
            },
          }),
          { headers: { "content-type": "text/event-stream" } },
        ),
    );

    const response = await handler(new Request("http://app.test/events"));
    const reader = (response.body as ReadableStream<Uint8Array>).getReader();
    const first = await reader.read();
    expect(new TextDecoder().decode(first.value)).toBe("data: one\n\n");
    await reader.cancel();
    const [exchange] = await exchanges(setup.recorder);
    expect(exchange.response?.statusCode).toBe(200);
    expect(exchange.response?.body).toBeUndefined();
  });

  it("records a failing handler as 500 and lets the error through", async (ctx) => {
    const setup = await recordingAgent();
    if (!setup) return ctx.skip();
    const handler = setup.agent.wrapFetch(async (): Promise<Response> => {
      throw new Error("boom");
    });

    await expect(handler(new Request("http://app.test/boom"))).rejects.toThrow(
      "boom",
    );
    const [exchange] = await exchanges(setup.recorder);
    expect(exchange.response?.statusCode).toBe(500);
  });
});

describe("StudioAgent appRoutes", () => {
  it("adds the routes a fetch-native application lists to the scan", async () => {
    const agent = new StudioAgent({
      port: 0,
      enableRecording: false,
      appRoutes: () => [
        { method: "GET", path: "/api/users/:id" },
        { method: "post", path: "/api/users" },
      ],
    });
    await agent.scanRoutes();
    const routes = agent
      .getRoutes()
      .map(({ method, path }) => `${method} ${path}`);
    expect(routes).toEqual(
      expect.arrayContaining(["GET /api/users/:id", "POST /api/users"]),
    );
  });
});

describe("StudioAgent appDescription", () => {
  it("draws the routes and the map from a v5 application's describe()", async () => {
    const agent = new StudioAgent({
      port: 0,
      enableRecording: false,
      appDescription: () => ({
        version: 1,
        modules: [
          {
            name: "AppModule",
            controllers: ["UserController"],
            providers: ["UserService", "API_KEY"],
            imports: [],
            source: { file: "src/app.module.ts", line: 4 },
          },
        ],
        routes: [
          {
            method: "GET",
            path: "/api/users/:id",
            controller: "UserController",
            handler: "get",
            guards: ["RequireAuth"],
            interceptors: [],
            public: false,
            source: { file: "src/user.controller.ts", line: 9 },
          },
          {
            method: "GET",
            path: "/api/health",
            controller: "UserController",
            handler: "health",
            guards: [],
            interceptors: ["Timing"],
            public: true,
          },
        ],
        providers: [
          {
            token: "UserService",
            kind: "class",
            scope: "application",
            module: "AppModule",
          },
          {
            token: "API_KEY",
            kind: "value",
            scope: "application",
            module: "AppModule",
          },
        ],
        edges: [
          { from: "UserController", to: "UserService" },
          { from: "UserService", to: "API_KEY" },
        ],
        middleware: [],
      }),
    });
    await agent.scanRoutes();

    expect(
      agent
        .getRoutes()
        .map(({ method, path, controller, controllerMethod, middleware }) => ({
          method,
          path,
          controller,
          controllerMethod,
          middleware,
        })),
    ).toEqual([
      {
        method: "GET",
        path: "/api/users/:id",
        controller: "UserController",
        controllerMethod: "get",
        middleware: ["RequireAuth"],
      },
      {
        method: "GET",
        path: "/api/health",
        controller: "UserController",
        controllerMethod: "health",
        middleware: ["Timing"],
      },
    ]);
    const structure = agent.getAppStructure();
    expect(
      structure?.controllers.map((c) => [c.name, c.dependencies, c.filePath]),
    ).toEqual([["UserController", ["UserService"], "src/user.controller.ts"]]);
    expect(structure?.services.map((s) => [s.name, s.dependencies])).toEqual([
      ["UserService", ["API_KEY"]],
    ]);
    expect(structure?.providers.map((p) => p.name)).toEqual(["API_KEY"]);
    expect(structure?.dependencies).toEqual([
      { source: "UserController", target: "UserService", type: "controller" },
      { source: "UserService", target: "API_KEY", type: "service" },
    ]);
    expect(structure?.modules).toEqual([
      {
        name: "AppModule",
        filePath: "src/app.module.ts",
        members: ["UserController", "UserService", "API_KEY"],
        line: 4,
      },
    ]);
    expect(structure?.middleware.map((m) => [m.name, m.scope])).toEqual([
      ["RequireAuth", "route"],
      ["Timing", "route"],
    ]);
  });
});
