// The answer to a body that cannot be read carries the headers of helmet and
// cors, as every other answer of the application does, also where the parsers
// come before them. The order of the middleware stays as it was registered.
//
// Real applications over HTTP, with the real cors. helmet is a stand-in: once
// it is installed in the repository, core's specs of a missing helmet find it.

import "reflect-metadata";
import { createTestApp, CreateModule, Logger, type TestAppResult } from "@expressots/core";
import cors from "cors";
import express, { type RequestHandler } from "express";
import type { AddressInfo } from "node:net";
import { createServer } from "node:http";
import { AppExpress } from "./application-express";
import { body, controller, Post } from "./express-utils/decorators";
import { createMicroAPI } from "./micro-api/application-express-micro";
import { micro } from "./micro-api/micro";

/** The name, two of the headers and the removal that helmet 4 to 8 have. */
const helmet = (): RequestHandler =>
  function helmetMiddleware(_req, res, next) {
    res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.removeHeader("X-Powered-By");
    next();
  };

type Setup = (middleware: AppExpress["Middleware"]) => void;

const ORIGIN = "https://app.example.com";

@controller("/")
class EchoController {
  @Post("/echo") echo(@body() payload: unknown) {
    return { payload };
  }
}

const running: Array<TestAppResult> = [];
const environment = process.env.NODE_ENV;

async function start(setup: Setup, problemJson = true): Promise<string> {
  class App extends AppExpress {
    private readonly modules = this.configContainer([CreateModule([EchoController])]);
    globalConfiguration(): void {}
    configureServices(): void {
      setup(this.Middleware);
      if (problemJson) this.Middleware.setErrorHandler({ problemJson: true });
    }
    postServerInitialization(): void {}
    serverShutdown(): void {}
  }
  const testApp = await createTestApp(App, { autoCleanup: false });
  running.push(testApp);
  return testApp.baseUrl;
}

/** Headers that depend on the one answer, or on the time. */
const OF_ONE_ANSWER =
  /^(content-(type|length)|date|etag|connection|keep-alive|ratelimit.*|x-ratelimit.*)$/;

async function post(baseUrl: string, sent: BodyInit, headers = {}, method = "POST") {
  const answer = await fetch(`${baseUrl}/echo`, {
    method,
    body: sent,
    headers: { "content-type": "application/json", origin: ORIGIN, ...headers },
  });
  await answer.text();
  const all = [...answer.headers].filter(([name]) => !OF_ONE_ANSWER.test(name));
  return { status: answer.status, headers: Object.fromEntries(all) };
}

const unread: Array<[string, number, string, Record<string, string>]> = [
  ["broken JSON", 400, "{", {}],
  ["too large", 413, JSON.stringify("x".repeat(200)), {}],
  ["an unknown charset", 415, "{}", { "content-type": "application/json; charset=nope" }],
  ["an unknown encoding", 415, "{}", { "content-encoding": "nope" }],
  ["broken gzip", 400, "no gzip", { "content-encoding": "gzip" }],
];

const parse = { json: { limit: 100 } };

beforeEach(() => {
  for (const level of ["info", "warn", "error"] as const) {
    jest.spyOn(Logger.prototype, level).mockImplementation(() => undefined);
  }
});

afterEach(async () => {
  process.env.NODE_ENV = environment;
  await Promise.all(running.splice(0).map((testApp) => testApp.cleanup()));
  jest.restoreAllMocks();
});

describe("the answer to a body that cannot be read", () => {
  it.each<[string, Setup]>([
    ["the api preset", (m) => (m.applyPreset("api", { parse }), m.add(helmet()))],
    [
      "the web preset",
      (m) => (m.applyPreset("web", { parse: { ...parse, cookies: false } }), m.add(helmet())),
    ],
    ["the graphql preset", (m) => (m.applyPreset("graphql", { parse }), m.add(helmet()))],
    ["the production preset", (m) => (m.applyPreset("production", { parse }), m.add(helmet()))],
    ["the development preset", (m) => m.applyPreset("development", { parse, logger: false })],
    ["parse(), then security()", (m) => (m.parse(parse), m.security(), m.add(helmet()))],
    ["security(), then parse()", (m) => (m.security(), m.add(helmet()), m.parse(parse))],
    [
      "add() of each, the parser first",
      (m) => (m.add(express.json(parse.json)), m.add(helmet()), m.add(cors())),
    ],
    [
      "add() of all at one path",
      (m) => m.add({ path: "/", middlewares: [express.json(parse.json), helmet(), cors()] }),
    ],
  ])("has the headers of every other answer, with %s", async (_name, setup) => {
    const baseUrl = await start(setup);
    const good = await post(baseUrl, "{}");
    expect(good.status).toBe(201);
    // Without one of them the comparison below would say nothing.
    expect(
      good.headers["x-content-type-options"] ?? good.headers["access-control-allow-origin"],
    ).toBeDefined();
    for (const [what, status, sent, headers] of unread) {
      expect([what, await post(baseUrl, sent, headers)]).toEqual([
        what,
        { status, headers: good.headers },
      ]);
    }
  });

  it("has them without an error handler in production too", async () => {
    process.env.NODE_ENV = "production";
    const baseUrl = await start((m) => (m.applyPreset("api"), m.add(helmet())), false);
    const { status, headers } = await post(baseUrl, "{");
    expect(status).toBe(400);
    expect(headers).toMatchObject({
      "access-control-allow-origin": ORIGIN,
      "strict-transport-security": expect.any(String),
    });
    expect(headers).not.toHaveProperty("x-powered-by");
  });

  it("names no origin the application does not allow", async () => {
    const baseUrl = await start((m) => {
      m.parse();
      m.security({ headers: false, cors: { origin: ["https://other.example.com"] } });
    });
    const { status, headers } = await post(baseUrl, "{");
    expect(status).toBe(400);
    expect(headers).not.toHaveProperty("access-control-allow-origin");
  });

  it("stays the 400 when the settings of cors fail, or for OPTIONS", async () => {
    const failing = await start((m) => {
      m.parse();
      m.add(cors({ origin: (_origin, done) => done(new Error("no list of origins")) }));
    });
    expect((await post(failing, "{")).status).toBe(400);
    const throwing = await start((m) => {
      m.parse();
      m.add(
        cors((req, done) => done(null, { origin: (req as { body?: any }).body.origin as string })),
      );
    });
    expect((await post(throwing, "{")).status).toBe(400);
    const preset = await start((m) => (m.applyPreset("api"), m.add(helmet())));
    const options = await post(preset, "{", {}, "OPTIONS");
    expect(options.status).toBe(400);
    expect(options.headers).toHaveProperty("strict-transport-security");
  });

  it("has them from micro(), which parses before use()", async () => {
    const app = micro({ showBanner: false });
    app.use(helmet()).use("/echo", cors());
    app.post("/echo", () => ({ ok: true }));
    const server = createServer(app.getApp()).listen(0);
    try {
      const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      const good = await post(baseUrl, "{}");
      expect(good.headers).toHaveProperty("strict-transport-security");
      expect(await post(baseUrl, "{")).toEqual({ status: 400, headers: good.headers });
    } finally {
      server.closeAllConnections();
      server.close();
    }
  });
});

describe("the answer of createMicroAPI() to a body that cannot be read", () => {
  it("has the headers of every other answer", async () => {
    const api = createMicroAPI();
    const app = api.build();
    app.Middleware.parse();
    app.Middleware.add(helmet());
    app.Middleware.add({ path: "/echo", middlewares: [cors()] });
    app.Route.post("/echo", () => "ok");
    await app.listen(0);
    const server = api.getHttpServer();
    try {
      const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      const good = await post(baseUrl, "{}");
      expect(good.headers).toHaveProperty("access-control-allow-origin");
      expect(good.headers).toHaveProperty("strict-transport-security");
      expect(await post(baseUrl, "{")).toEqual({ status: 400, headers: good.headers });
    } finally {
      server.closeAllConnections();
      server.close();
    }
  });
});

describe("the application's own order", () => {
  const sees = (seen: Array<string>, name: string): RequestHandler =>
    Object.defineProperty<RequestHandler>(
      (req, _res, next) => {
        seen.push(`${name}: ${JSON.stringify(req.body)}`);
        next();
      },
      "name",
      { value: name },
    );

  it("is kept: what follows the parser has the body, and does not run without it", async () => {
    const seen: Array<string> = [];
    const baseUrl = await start((m) => {
      m.add(sees(seen, "first"));
      m.parse();
      m.add(sees(seen, "second"));
      m.security({ headers: false, cors: true, custom: [sees(seen, "third")] });
    });
    await post(baseUrl, '{"a":1}');
    expect(seen).toEqual(["first: undefined", 'second: {"a":1}', 'third: {"a":1}']);
    seen.length = 0;
    await post(baseUrl, "{");
    expect(seen).toEqual(["first: undefined"]);
  });

  it("decides the headers of any other error ahead of helmet", async () => {
    const baseUrl = await start((m) => {
      m.add(function refuses(_req, _res, next) {
        next(Object.assign(new Error("closed"), { status: 403 }));
      });
      m.add(helmet());
      m.add(cors());
    });
    const { status, headers } = await post(baseUrl, "{}");
    expect(status).toBe(403);
    expect(headers).not.toHaveProperty("strict-transport-security");
    expect(headers).not.toHaveProperty("access-control-allow-origin");
  });
});
