// `ctx.body()` in the application's middleware and `next()` in an interceptor
// give promises that can be kept: what they reject with is answered when they
// are awaited, however late, and so is the next request.

import type { Middleware } from "@expressots/micro";
import {
  head,
  ownServer,
  runApart,
  send,
  wait,
} from "../../test/next/own-process";
import {
  AppError,
  GET,
  POST,
  controller,
  createApp,
  createModule,
  type Interceptor,
} from "./index";

const APP = `
  const { AppError, createApp, createModule, defineController } = require("./lib/cjs/next");
  const { serve } = require("@expressots/micro/node");
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const keepsBody = async (request, ctx, next) => {
    const body = ctx.body();
    await wait(40);
    await body;
    return next();
  };
  const keepsNext = { name: "keepsNext", intercept: async (context, next) => {
    const result = next();
    await wait(10);
    return result;
  } };
  const answers = { name: "answers", intercept: async (context, next) => {
    void next();
    await wait(10);
    return "its own";
  } };
  const failing = {
    "app-error": () => { throw new AppError("No such thing", 404); },
    error: () => { throw new Error("the cause"); },
    later: async () => { await wait(5); throw new AppError("No such thing", 404); },
  };
  const Routes = defineController("/", { name: "Routes", routes: (route) => ({
    next: route.GET("/next", { public: true }, () => "next"),
    body: route.POST("/body", { public: true, maxBodySize: 64, middleware: [keepsBody] },
      ({ body }) => body),
    ...Object.fromEntries(Object.entries(failing).flatMap(([name, handler]) => [
      [name + 1, route.GET("/one/" + name, { public: true, interceptors: [keepsNext] }, handler)],
      [name + 2, route.GET("/two/" + name, { public: true,
        interceptors: [keepsNext, { ...keepsNext, name: "again" }] }, handler)],
      [name + 3, route.GET("/own/" + name, { public: true, interceptors: [answers] }, handler)],
    ])),
  }) });
  const app = createApp(createModule([Routes], { name: "Root" }), { environment: "production" });`;
const SERVED = `${APP}
  const serving = serve(app, { port: 0, hostname: "127.0.0.1", studio: false });`;

const long = JSON.stringify({ text: "x".repeat(100) });

jest.setTimeout(20_000);

describe("over serve(), in a process of its own", () => {
  const { running, stop } = ownServer(SERVED);
  afterAll(stop);

  /** Send a request, then another, and give what the first was answered with. */
  const ask = async (pieces: Array<string>, hangUp = false) => {
    const { child, port } = await running();
    const answer = await send(port, pieces, hangUp);
    await wait(50);
    expect(await send(port, [head("GET /next")])).toMatch(
      /^HTTP\/1.1 200 [^]*next$/,
    );
    expect(child.exitCode).toBeNull();
    return answer;
  };

  it.each<[string, number, Array<string>]>([
    ["malformed", 400, [head("POST /body", "Content-Length: 4") + "{bad"]],
    [
      "said to be too large",
      413,
      [head("POST /body", `Content-Length: ${long.length}`) + long],
    ],
    [
      "too large once read",
      413,
      [
        head("POST /body", "Transfer-Encoding: chunked"),
        `${long.length.toString(16)}\r\n${long}\r\n0\r\n\r\n`,
      ],
    ],
    ["sound", 200, [head("POST /body", "Content-Length: 7") + '{"a":1}']],
  ])("a body kept by middleware: %s, %i", async (_name, status, pieces) => {
    expect(await ask(pieces)).toMatch(new RegExp(`^HTTP/1.1 ${status} `));
  });

  it("a body kept by middleware: the client hangs up", async () => {
    await ask([head("POST /body", "Content-Length: 7") + '{"a"'], true);
  });

  describe.each([
    ["one", "kept by an interceptor"],
    ["two", "kept by two interceptors"],
  ])("next(), %s", (path) => {
    it.each([
      ["app-error", 404, "No such thing"],
      ["error", 500, "An unexpected error occurred."],
      ["later", 404, "No such thing"],
    ])("a handler's %s: %i", async (name, status, detail) => {
      const answer = await ask([head(`GET /${path}/${name}`)]);
      expect(answer).toMatch(new RegExp(`^HTTP/1.1 ${status} `));
      expect(answer).toContain(`"detail":"${detail}"`);
      expect(answer).not.toContain("the cause");
    });
  });

  it.each(["app-error", "error", "later"])(
    "an interceptor's own answer stands: %s",
    async (name) => {
      expect(await ask([head(`GET /own/${name}`)])).toMatch(
        /^HTTP\/1.1 200 [^]*its own$/,
      );
    },
  );
});

describe("over app.handler", () => {
  const keepsBody: Middleware = async (_request, ctx, next) => {
    const body = ctx.body();
    await wait(5);
    await body;
    return next();
  };
  const keepsNext: Interceptor = {
    async intercept(_context, next) {
      const result = next();
      await wait(5);
      return result;
    },
  };

  @controller("/")
  class Routes {
    @POST("/body", { public: true, maxBodySize: 64, middleware: [keepsBody] })
    body({ body }: { body: unknown }) {
      return body;
    }
    @GET("/app-error", { public: true, interceptors: [keepsNext] })
    appError() {
      throw new AppError("No such thing", 404);
    }
    @GET("/error", { public: true, interceptors: [keepsNext] })
    error() {
      throw new Error("the cause");
    }
    @GET("/later", { public: true, interceptors: [keepsNext] })
    async later() {
      await wait(1);
      throw new AppError("No such thing", 404);
    }
  }
  const app = createApp([createModule([Routes])], {
    environment: "production",
  });

  let logged: jest.SpyInstance;
  beforeEach(() => {
    logged = jest.spyOn(console, "error").mockImplementation(() => undefined);
  });
  afterEach(() => logged.mockRestore());

  const ask = async (path: string, body?: BodyInit) => {
    const response = await app.handler(
      new Request(`http://a.test${path}`, {
        method: body === undefined ? "GET" : "POST",
        headers: { "content-type": "application/json" },
        body,
        ...(body instanceof ReadableStream && { duplex: "half" }),
      }),
    );
    const text = await response.text();
    return [response.status, text];
  };

  it("in a process of its own", () => {
    const asked: Array<[path: string, body?: string]> = [
      ["/body", '{"a":1}'],
      ["/body", "{bad"],
      ["/body", long],
      ["/one/app-error"],
      ["/one/error"],
      ["/one/later"],
      ["/two/later"],
      ["/own/error"],
      ["/next"],
    ];
    const printed = runApart(`${APP}
      (async () => {
        const statuses = [];
        for (const [path, body] of ${JSON.stringify(asked)}) {
          const { status } = await app.handler(new Request("http://a.test" + path, {
            method: body === undefined ? "GET" : "POST",
            headers: { "content-type": "application/json" },
            body,
          }));
          await wait(20);
          statuses.push(status);
        }
        console.log(JSON.stringify(statuses));
      })();`);
    expect(JSON.parse(printed)).toEqual([
      200, 400, 413, 404, 500, 404, 404, 200, 200,
    ]);
  }, 130_000);

  it("a body kept by middleware", async () => {
    expect(await ask("/body", '{"a":1}')).toEqual([200, '{"a":1}']);
    expect((await ask("/body", "{bad"))[0]).toBe(400);
    expect((await ask("/body", long))[0]).toBe(413);
    const gone = new ReadableStream({
      pull: (controller) => controller.error(new Error("the cause")),
    });
    const [status, text] = await ask("/body", gone);
    expect(status).toBe(500);
    expect(text).not.toContain("the cause");
  });

  it.each([
    ["/app-error", 404],
    ["/error", 500],
    ["/later", 404],
  ])("next() kept by an interceptor: %s", async (path, status) => {
    const [given, text] = await ask(path);
    expect(given).toBe(status);
    expect(text).not.toContain("the cause");
  });
});
