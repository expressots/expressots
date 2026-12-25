import {
  request as httpRequest,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import { micro, type MicroApp } from "../micro";
import { cors, secureHeaders } from "../middleware";
import { serve, type Fallback, type ServableApp, type ServeOptions } from "./index";

const agentConstructor = jest.fn();
jest.mock("@expressots/studio-agent", () => ({ StudioAgent: agentConstructor }));

interface Answer {
  status: number;
  headers: IncomingMessage["headers"];
  body: string;
}

interface Sent {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
}

/** A raw exchange: `fetch()` would resolve the dot segments these tests send. */
function exchange(server: Server, path: string, sent: Sent = {}): Promise<Answer> {
  const { port } = server.address() as AddressInfo;
  return new Promise((resolve, reject) => {
    const { method, headers, body } = sent;
    const req = httpRequest({ host: "127.0.0.1", port, method, path, headers }, (res) => {
      let text = "";
      res.setEncoding("utf8");
      res.on("data", (chunk: string) => (text += chunk));
      res.on("error", reject);
      res.on("end", () =>
        resolve({ status: res.statusCode ?? 0, headers: res.headers, body: text }),
      );
    });
    req.on("error", reject);
    req.end(body);
  });
}

const JSON_POST = { method: "POST", headers: { "content-type": "application/json" } };

/** The fallback most tests use: it says what it was given, body included. */
const v4: Fallback = (req, res) => {
  let body = "";
  req.setEncoding("utf8");
  req.on("data", (chunk: string) => (body += chunk));
  req.on("end", () => {
    res.setHeader("x-served-by", "v4");
    res.end(JSON.stringify({ method: req.method, url: req.url, body }));
  });
};

const v5 = (): MicroApp =>
  micro()
    .get("/", () => "root")
    .get("/users/:id", (request, ctx) => ({ v5: ctx.params.id }))
    .post("/users", async (request, ctx) => ({ v5: await ctx.body() }))
    .get("/files/*rest", (request, ctx) => ({ v5: ctx.params.rest }))
    .get("/gone", () => new Response("gone", { status: 404 }));

let server: Server | undefined;
const start = async (
  app: MicroApp,
  fallback: Fallback | undefined,
  options: ServeOptions = {},
): Promise<Server> =>
  (server = await serve(app, {
    port: 0,
    hostname: "127.0.0.1",
    studio: false,
    fallback,
    ...options,
  }));

let logged: jest.SpyInstance;
beforeEach(() => {
  logged = jest.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(async () => {
  server?.closeAllConnections();
  await new Promise((resolve) => (server ? server.close(resolve) : resolve(undefined)));
  server = undefined;
  logged.mockRestore();
});

// Its light requests first, then a full Request for every one.
describe.each([{ lightweight: true }, { lightweight: false }])(
  "serve() with a fallback, %p",
  (mode) => {
    it("answers its own routes and hands over the rest", async () => {
      const on = await start(v5(), v4, mode);
      expect((await exchange(on, "/users/7")).body).toBe('{"v5":"7"}');
      const old = await exchange(on, "/orders/7?full=1");
      expect(old.headers["x-served-by"]).toBe("v4");
      expect(JSON.parse(old.body)).toEqual({ method: "GET", url: "/orders/7?full=1", body: "" });
      // The same path with a method no route has here is still the fallback's.
      expect((await exchange(on, "/users/7", { method: "DELETE" })).headers["x-served-by"]).toBe(
        "v4",
      );
    });

    it("answers preflights for both with cors(), and leaves the fallback's headers to it", async () => {
      const app = micro()
        .use(cors({ origin: "https://app.example.com" }), secureHeaders())
        .get("/users", () => ({ ok: true }));
      const on = await start(app, v4, mode);
      const origin = "https://app.example.com";
      const own = await exchange(on, "/users", { headers: { origin } });
      expect(own.headers).toMatchObject({
        "access-control-allow-origin": origin,
        "x-frame-options": "SAMEORIGIN",
      });
      const preflight = await exchange(on, "/orders", {
        method: "OPTIONS",
        headers: { origin, "access-control-request-method": "POST" },
      });
      expect(preflight.status).toBe(204);
      expect(preflight.headers["access-control-allow-origin"]).toBe(origin);
      const old = await exchange(on, "/orders", { ...JSON_POST, body: "{}" });
      expect(JSON.parse(old.body)).toEqual({ method: "POST", url: "/orders", body: "{}" });
      expect(old.headers["x-served-by"]).toBe("v4");
      expect(old.headers).not.toHaveProperty("access-control-allow-origin");
      expect(old.headers).not.toHaveProperty("x-frame-options");
      expect(logged).not.toHaveBeenCalled();
    });

    it("gives the fallback Node's own request, its body unread", async () => {
      let seen: { flowing: boolean | null; same: boolean } | undefined;
      const on = await start(
        v5(),
        (req, res) => {
          seen = { flowing: req.readableFlowing, same: res.req === req };
          v4(req, res);
        },
        mode,
      );
      const body = JSON.stringify({ text: "é".repeat(200_000) });
      const answer = await exchange(on, "/orders", { ...JSON_POST, body });
      expect(seen).toEqual({ flowing: null, same: true });
      expect(JSON.parse(answer.body).body === body).toBe(true);
    });

    it("still reads the body of a request it matches, both ways", async () => {
      const app = v5().post("/raw", async (request) => ({ raw: await request.text() }));
      const on = await start(app, v4, mode);
      const body = '{"a":1}';
      expect((await exchange(on, "/users", { ...JSON_POST, body })).body).toBe('{"v5":{"a":1}}');
      expect(JSON.parse((await exchange(on, "/raw", { ...JSON_POST, body })).body)).toEqual({
        raw: body,
      });
    });

    it("answers 500 when the fallback throws or rejects, and goes on", async () => {
      const on = await start(
        v5(),
        ((req: IncomingMessage, res: ServerResponse) => {
          if (req.url === "/ok") return void res.end("ok");
          res.setHeader("set-cookie", "session=half-made");
          res.statusCode = 201;
          res.statusMessage = "Half Made";
          if (req.url === "/throws") throw new Error("broken");
          return Promise.reject(new Error("broken"));
        }) as Fallback,
        mode,
      );
      for (const path of ["/throws", "/rejects"]) {
        const answer = await exchange(on, path);
        expect(answer.status).toBe(500);
        expect(answer.headers["content-type"]).toBe("application/problem+json");
        expect(answer.headers["set-cookie"]).toBeUndefined();
        expect(JSON.parse(answer.body)).toMatchObject({ status: 500, errorCode: "EXP2002" });
      }
      expect((await exchange(on, "/ok")).body).toBe("ok");
    });

    it("takes what the own then of the fallback's promise gives", async () => {
      const error = jest.spyOn(console, "error").mockImplementation(() => undefined);
      const on = await start(
        v5(),
        ((req: IncomingMessage, res: ServerResponse) =>
          Object.assign(Promise.resolve(), {
            then: (resolve: () => void, reject: (error: unknown) => void) => {
              if (req.url === "/rejects") return reject(new Error("broken"));
              resolve();
              setTimeout(() => res.end("ok"), 5);
            },
          })) as unknown as Fallback,
        mode,
      );
      const fine = await exchange(on, "/ok");
      expect([fine.status, fine.body, error.mock.calls]).toEqual([200, "ok", []]);
      expect((await exchange(on, "/rejects")).status).toBe(500);
      error.mockRestore();
    });

    it("closes the connection when the fallback fails halfway through its answer", async () => {
      const on = await start(
        v5(),
        (req, res) => {
          res.writeHead(200, { "content-length": "10" });
          res.write("half");
          throw new Error("broken");
        },
        mode,
      );
      await expect(exchange(on, "/orders")).rejects.toThrow();
      expect((await exchange(on, "/users/1")).status).toBe(200);
    });

    it("runs middleware first, which can answer, and shows it the status sent", async () => {
      const statuses: Array<number> = [];
      const app = micro().use(async (request, ctx, next) => {
        if (ctx.url.pathname === "/closed") return new Response("closed", { status: 503 });
        const response = await next();
        statuses.push(response.status);
        // The fallback has answered: what comes back here is not sent again.
        return new Response("changed", { status: 418 });
      });
      const on = await start(app, (req, res) => void res.writeHead(202).end("v4"), mode);
      expect((await exchange(on, "/closed")).status).toBe(503);
      expect(await exchange(on, "/orders")).toMatchObject({ status: 202, body: "v4" });
      expect(statuses).toEqual([202]);
    });

    it("writes the application's answer when middleware gave up and the fallback then failed", async () => {
      let reject: (error: Error) => void = () => undefined;
      const app = micro().use((request, ctx, next) => {
        next().catch(() => undefined);
        setTimeout(() => reject(new Error("late")), 20);
        return new Response("too slow", { status: 504 });
      });
      const on = await start(
        app,
        (() => new Promise((resolve, no) => (reject = no))) as Fallback,
        mode,
      );
      expect(await exchange(on, "/orders")).toMatchObject({ status: 504, body: "too slow" });
    });

    it("says so when middleware read the body the fallback needs", async () => {
      const fallback = jest.fn();
      const app = micro().use(async (request, ctx) => void (await ctx.body()));
      const on = await start(app, fallback, mode);
      const answer = await exchange(on, "/orders", { ...JSON_POST, body: "{}" });
      expect(answer.status).toBe(500);
      expect(JSON.parse(answer.body).detail).toMatch(/^Middleware read the body of POST \/orders/);
      expect(fallback).not.toHaveBeenCalled();
    });

    it("leaves the body unread when middleware only looks at the request", async () => {
      const app = micro().use((request) => {
        // Not something a light request has: it becomes a full one.
        void request.redirect;
      });
      const on = await start(app, v4, mode);
      const answer = await exchange(on, "/orders", { ...JSON_POST, body: '{"a":1}' });
      expect(JSON.parse(answer.body).body).toBe('{"a":1}');
    });
  },
);

describe("what a fallback is never given", () => {
  const reached = jest.fn((req: IncomingMessage, res: ServerResponse) => void res.end("v4"));
  beforeEach(() => reached.mockClear());

  it.each([
    ["GET", "/users/7/"],
    ["GET", "/USERS/7"],
    ["GET", "/users/a%2Fb"],
    ["GET", "/users/%2e%2e%2fadmin"],
    ["GET", "/users/7?x=/../y"],
    ["GET", "/users/7#part"],
    ["GET", "/orders/../users/7"],
    ["GET", "/orders/%2E%2e/users/7"],
    ["GET", "/users\\7"],
    ["GET", "http://elsewhere/users/7"],
    ["HEAD", "/users/7"],
    ["HEAD", "/Users/7/"],
    ["OPTIONS", "/users/7"],
    ["OPTIONS", "/USERS/"],
    ["POST", "/Users/"],
  ])("a request a route matches: %s %s", async (method, path) => {
    const on = await start(v5(), reached);
    const answer = await exchange(on, path, { method });
    expect(answer.status).toBeLessThan(300);
    expect(reached).not.toHaveBeenCalled();
  });

  it("a request a route answers with an error or a 404 of its own", async () => {
    const on = await start(v5(), reached);
    expect((await exchange(on, "/gone")).status).toBe(404);
    // A parameter that does not decode is this route's 400.
    expect((await exchange(on, "/users/%zz")).status).toBe(400);
    expect(reached).not.toHaveBeenCalled();
  });

  // Express would answer most of these with a route that has moved here, as
  // /users/:id with the id "..", where this application sees another path.
  it.each([
    "/users/..",
    "/users/%2e%2e",
    "/users/.%2E?x=1",
    "/files/../orders",
    "/files/./../orders",
    "/files/a/../../orders/1",
    "/users/7\\8",
    "/users/#/7",
    "http://elsewhere/files/../orders",
    "//",
    "/users//?x=1",
  ])("a target the two would read differently: %s", async (path) => {
    const app = micro()
      .get("/users/:id", () => "v5")
      .get("/files/*rest", () => "v5");
    const on = await start(app, reached);
    const answer = await exchange(on, path);
    expect(answer.status).toBe(404);
    expect(JSON.parse(answer.body).errorCode).toBe("EXP2003");
    expect(reached).not.toHaveBeenCalled();
  });

  it("a request whose Host makes no URL, or OPTIONS *", async () => {
    const on = await start(v5(), reached);
    expect((await exchange(on, "/orders", { headers: { host: "a b" } })).status).toBe(400);
    expect((await exchange(on, "*", { method: "OPTIONS" })).status).toBe(400);
    expect(reached).not.toHaveBeenCalled();
  });

  it.each(["/orders/a..b", "/orders/...", "/orders/.well-known", "/orders?next=/../x", "//orders"])(
    "but an ordinary path is handed over as it was sent: %s",
    async (path) => {
      const on = await start(v5(), reached);
      expect((await exchange(on, path)).body).toBe("v4");
      expect(reached.mock.calls[0][0].url).toBe(path);
    },
  );

  it("OPTIONS and HEAD go over where no route has the path", async () => {
    const on = await start(v5(), reached);
    expect((await exchange(on, "/orders", { method: "OPTIONS" })).body).toBe("v4");
    expect((await exchange(on, "/orders", { method: "HEAD" })).status).toBe(200);
    expect(reached).toHaveBeenCalledTimes(2);
  });
});

describe("serve() around a fallback", () => {
  it("answers the 404 problem document without one, as before", async () => {
    const on = await start(v5(), undefined);
    const answer = await exchange(on, "/orders");
    expect(answer.status).toBe(404);
    expect(answer.headers["content-type"]).toBe("application/problem+json");
    expect(JSON.parse(answer.body)).toMatchObject({
      title: "Route Not Found",
      instance: "/orders",
      errorCode: "EXP2003",
    });
  });

  it("finishes start() before it listens, so the fallback gets nothing earlier", async () => {
    const order: Array<string> = [];
    const app = micro();
    const on = (server = await serve(
      {
        handler: app.handler,
        start: async () => {
          await new Promise((resolve) => setTimeout(resolve, 20));
          order.push("started");
        },
      },
      {
        port: 0,
        hostname: "127.0.0.1",
        studio: false,
        fallback: (req, res) => {
          order.push("fallback");
          res.end();
        },
      },
    ));
    order.push("listening");
    await exchange(on, "/orders");
    expect(order).toEqual(["started", "listening", "fallback"]);
  });

  it("waits for what the own then of start()'s and stop()'s promise gives", async () => {
    const order: Array<string> = [];
    const later = (step: string) => () =>
      Object.assign(Promise.resolve(), {
        then: (resolve: () => void) =>
          void setTimeout(() => {
            order.push(step);
            resolve();
          }, 20),
      });
    const on = await serve(
      { handler: micro().handler, start: later("started"), stop: later("stopped") },
      {
        port: 0,
        hostname: "127.0.0.1",
        studio: false,
        fallback: Object.assign<Fallback, object>((_, res) => void res.end(), {
          [Symbol.for("expressots.micro.stop")]: () => void order.push("fallback stopped"),
        }),
      },
    );
    order.push("listening");
    await new Promise((resolve) => on.close(resolve));
    while (order.length < 4) await new Promise((resolve) => setTimeout(resolve, 5));
    expect(order).toEqual(["started", "listening", "stopped", "fallback stopped"]);
  });

  it("keeps Studio, which copies bodies, off the requests it hands over", async () => {
    const recorded: Array<string> = [];
    agentConstructor.mockImplementation(() => ({
      start: async () => undefined,
      stop: async () => undefined,
      wrapFetch:
        (handler: (request: Request, ...rest: Array<unknown>) => Promise<Response>) =>
        async (request: Request, ...rest: Array<unknown>) => {
          const copy = request.clone().text();
          const response = await handler(request, ...rest);
          recorded.push(`${request.method} ${new URL(request.url).pathname} ${await copy}`);
          return response;
        },
    }));
    const info = jest.spyOn(console, "info").mockImplementation(() => undefined);
    const on = await start(v5(), v4, { studio: { port: 4998 } });
    info.mockRestore();
    const own = await exchange(on, "/users/", { ...JSON_POST, body: '{"a":1}' });
    expect(own.body).toBe('{"v5":{"a":1}}');
    const old = await exchange(on, "/orders", { ...JSON_POST, body: '{"b":2}' });
    expect(JSON.parse(old.body).body).toBe('{"b":2}');
    await exchange(on, "/users/7", { method: "HEAD" });
    expect(recorded).toEqual(['POST /users/ {"a":1}', "HEAD /users/7 "]);
  });

  it("has Studio record what a v4 application answers, which runs no agent, and no other listener", async () => {
    const recorded: Array<string> = [];
    type Seen = IncomingMessage & { path: string; query: object; body?: unknown };
    agentConstructor.mockImplementation(() => ({
      start: async () => undefined,
      stop: async () => undefined,
      wrapFetch: (handler: unknown) => handler,
      // Reads what the agent's own does: `path` and `query` at once, `body` at the end.
      createMiddleware: () => (req: Seen, res: ServerResponse, next: () => void) => {
        const at = `${req.method} ${req.path} ${JSON.stringify(req.query)}`;
        res.on("finish", () => recorded.push(`${at} ${String(req.body)} ${res.statusCode}`));
        next();
      },
    }));
    const info = jest.spyOn(console, "info").mockImplementation(() => undefined);
    const error = jest.spyOn(console, "error").mockImplementation(() => undefined);
    // Parses the body as Express does, and fails as an async listener does.
    const app = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
      let body = "";
      for await (const chunk of req) body += String(chunk);
      (req as Seen).body = body;
      if (req.url === "/broken") throw new Error("v4 broke");
      res.end(JSON.stringify({ body, own: Object.keys(req).includes("path") }));
    };
    const started = Object.assign(app, { [Symbol.for("expressots.micro.stop")]: () => undefined });
    const studio = { studio: { port: 4998 } };
    const on = await start(v5(), started as unknown as Fallback, studio);
    const old = await exchange(on, "/orders?page=2", { ...JSON_POST, body: '{"b":2}' });
    expect(JSON.parse(old.body)).toEqual({ body: '{"b":2}', own: false });
    expect((await exchange(on, "/broken")).status).toBe(500);
    await exchange(on, "/users/7");
    await new Promise((resolve) => on.close(resolve));
    const other = await start(v5(), v4, studio);
    expect((await exchange(other, "/orders")).status).toBe(200);
    info.mockRestore();
    error.mockRestore();
    expect(recorded).toEqual(['POST /orders {"page":"2"} {"b":2} 200', "GET /broken {}  500"]);
  });
});

describe("serve() and what stops the fallback", () => {
  const STOP = Symbol.for("expressots.micro.stop");
  let steps: Array<string>;
  const options = { port: 0, hostname: "127.0.0.1", studio: false } as const;
  const fallback = (stop: () => unknown = () => void steps.push("v4")): Fallback =>
    Object.assign<Fallback, object>((_, res) => void res.end(), { [STOP]: stop });
  const app = (changes: Partial<ServableApp> = {}): ServableApp => ({
    handler: micro().handler,
    stop: () => void steps.push("v5"),
    ...changes,
  });
  const fails = (words: string) => async (): Promise<never> => {
    await new Promise((resolve) => setTimeout(resolve, 10));
    steps.push(words);
    throw new Error(words);
  };
  /** Close, and wait for that many steps, not for a time: a busy machine takes longer. */
  const closed = async (on: Server, count: number): Promise<void> => {
    await new Promise((resolve) => on.close(resolve));
    while (steps.length < count) await new Promise((resolve) => setTimeout(resolve, 5));
    // What follows the last step, a report or a step too many, needs no timer.
    await new Promise((resolve) => setImmediate(resolve));
  };

  beforeEach(() => (steps = []));

  it("stops the application, then the fallback, once, when the server closes", async () => {
    await closed(await serve(app(), { ...options, fallback: fallback() }), 2);
    expect(steps).toEqual(["v5", "v4"]);
  });

  it("stops the fallback when the application's stop() rejects, and reports both", async () => {
    const error = jest.spyOn(console, "error").mockImplementation(() => undefined);
    const stops = { ...options, fallback: fallback(fails("v4 fails")) };
    await closed(await serve(app({ stop: fails("v5 fails") }), stops), 2);
    const said = error.mock.calls.map(([words]) => words);
    error.mockRestore();
    expect(steps).toEqual(["v5 fails", "v4 fails"]);
    expect(said).toEqual([
      "[expressots] The application did not stop cleanly",
      "[expressots] The fallback did not stop cleanly",
    ]);
  });

  it("stops the fallback of an application given as its handler alone", async () => {
    await closed(await serve(micro().handler, { ...options, fallback: fallback() }), 1);
    expect(steps).toEqual(["v4"]);
  });

  it.each([
    ["an option is refused", {}, { shutdown: { timeout: -1 } }, "shutdown.timeout", ["v4"]],
    ["start() fails", { start: fails("no database") }, {}, "no database", ["no database", "v4"]],
    ["the port is no port", {}, { port: "abc" }, /port/i, ["v5", "v4"]],
  ])("stops the fallback when %s", async (_, changes, wrong, message, expected) => {
    const start = serve(app(changes), { ...options, ...wrong, fallback: fallback() });
    await expect(start).rejects.toThrow(message);
    expect(steps).toEqual(expected);
  });

  it("stops the application, then the fallback, once, when the port is taken", async () => {
    const taken = (server = await serve(micro(), options));
    const { port } = taken.address() as AddressInfo;
    const start = serve(app(), { ...options, port, fallback: fallback() });
    await expect(start).rejects.toMatchObject({ code: "EXP4001" });
    expect(steps).toEqual(["v5", "v4"]);
  });

  it("leaves alone a stop() of the listener's own", async () => {
    const own = Object.assign<Fallback, object>((_, res) => void res.end(), {
      stop: () => steps.push("its own"),
    });
    await closed(await serve(app(), { ...options, fallback: own }), 1);
    expect(steps).toEqual(["v5"]);
  });
});
