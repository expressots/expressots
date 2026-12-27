import { connect } from "node:net";
import { request as httpRequest, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { CLIENT_ADDRESS } from "../adapter-hooks";
import { micro, type MicroApp, type Middleware } from "../micro";
import { cors } from "../middleware";
import { rateLimit, serve } from ".";

/** A request from an address, as an adapter's: no server needed. */
function from(address: string | undefined, path = "/", init?: RequestInit): Request {
  return Object.assign(new Request(`https://example.test${path}`, init), {
    [CLIENT_ADDRESS]: () => address,
  });
}

const limited = (limit: Middleware): MicroApp => micro().get("/", limit, () => "ok");
const status = async (app: MicroApp, address: string): Promise<number> =>
  (await app.handler(from(address))).status;
/** How many of `calls` requests are let through. */
async function passed(app: MicroApp, address: string, calls: number): Promise<number> {
  let count = 0;
  for (let call = 0; call < calls; call++) if ((await status(app, address)) === 200) count++;
  return count;
}

describe("rateLimit()", () => {
  let now = 0;
  beforeEach(() => {
    now = 1_000_000;
    jest.spyOn(performance, "now").mockImplementation(() => now);
  });
  afterEach(() => jest.restoreAllMocks());

  it("answers past the limit with 429, a problem document and Retry-After", async () => {
    const app = limited(rateLimit({ windowMs: 60_000, max: 2 }));
    expect(await passed(app, "203.0.113.9", 2)).toBe(2);
    const response = await app.handler(from("203.0.113.9"));
    expect(response.status).toBe(429);
    expect(response.headers.get("content-type")).toBe("application/problem+json");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("retry-after")).toBe("30");
    expect(await response.json()).toEqual({
      type: "about:blank",
      title: "Too Many Requests",
      status: 429,
      detail: "Too many requests. Try again in 30 seconds.",
      instance: "/",
    });
  });

  it("allows 100 a minute when given nothing", async () => {
    const app = limited(rateLimit());
    expect(await passed(app, "203.0.113.9", 150)).toBe(100);
    now += 600;
    expect(await passed(app, "203.0.113.9", 5)).toBe(1);
  });

  // 60000 / 7 and others have no exact double: their sum must still be the window.
  it.each([1, 3, 7, 11, 49, 333, 997])("lets exactly %i through at once", async (max) => {
    const app = limited(rateLimit({ windowMs: 60_000, max }));
    expect(await passed(app, "203.0.113.9", max + 3)).toBe(max);
  });

  it("gives requests back evenly, with no second burst when a window turns", async () => {
    const app = limited(rateLimit({ windowMs: 60_000, max: 6 }));
    expect(await passed(app, "203.0.113.9", 1)).toBe(1);
    now += 59_000;
    expect(await passed(app, "203.0.113.9", 10)).toBe(6);
    now += 2000; // into the next window
    expect(await passed(app, "203.0.113.9", 10)).toBe(0);
    now += 8000;
    expect(await passed(app, "203.0.113.9", 10)).toBe(1);
    now += 60_000;
    expect(await passed(app, "203.0.113.9", 10)).toBe(6);
  });

  it("lets a client in after Retry-After, also when it kept asking", async () => {
    const app = limited(rateLimit({ windowMs: 60_000, max: 7 }));
    await passed(app, "203.0.113.9", 500);
    const refused = await app.handler(from("203.0.113.9"));
    now += Number(refused.headers.get("retry-after")) * 1000;
    expect(await status(app, "203.0.113.9")).toBe(200);
  });

  it("counts each client alone, and a client's IPv6 /64 as one", async () => {
    const app = limited(rateLimit({ max: 1 }));
    expect(await status(app, "203.0.113.9")).toBe(200);
    expect(await status(app, "203.0.113.10")).toBe(200);
    expect(await status(app, "203.0.113.9")).toBe(429);
    expect(await status(app, "2001:db8:0:1::1")).toBe(200);
    expect(await status(app, "2001:db8::1:ffff:ffff:ffff:ffff")).toBe(429);
    expect(await status(app, "2001:DB8:0:1:2::")).toBe(429);
    expect(await status(app, "2001:db8:0:2::1")).toBe(200);
  });

  it("counts a link-local client, whatever its interface is called", async () => {
    const limit = rateLimit({ max: 1 });
    const url = new URL("http://localhost/");
    const ask = async (clientAddress: string): Promise<number> => {
      const ctx = { clientAddress, url } as never;
      return (
        (await limit(new Request(url), ctx, () => Promise.resolve(new Response("ok")))) as Response
      ).status;
    };
    expect(await ask("fe80::1%a-long-interface-name-with:colons")).toBe(200);
    expect(await ask("fe80::1%a-long-interface-name-with:colons")).toBe(429);
  });

  it("keeps separate limits for separate calls, and one for a shared one", async () => {
    const shared = rateLimit({ max: 1 });
    const app = micro()
      .get("/a", shared, () => "a")
      .get("/b", shared, () => "b")
      .get("/c", rateLimit({ max: 1 }), () => "c");
    const call = async (path: string) => (await app.handler(from("203.0.113.9", path))).status;
    expect([await call("/a"), await call("/b"), await call("/c")]).toEqual([200, 429, 200]);
  });

  it("forgets the client seen first past 100,000, and keeps the others", async () => {
    const limit = rateLimit({ max: 1 });
    // One request and URL for all: building 100,000 is most of the time this takes.
    const request = new Request("https://example.test/");
    const url = new URL(request.url);
    const ok = new Response("ok");
    const call = (clientAddress: string): unknown =>
      limit(request, { clientAddress, url } as never, () => Promise.resolve(ok));
    const address = (n: number): string => `10.${n >> 16}.${(n >> 8) & 255}.${n & 255}`;
    for (let n = 0; n < 100_010; n++) await call(address(n));
    expect(((await call(address(100_009))) as Response).status).toBe(429);
    expect(((await call(address(10))) as Response).status).toBe(429);
    expect(((await call(address(0))) as Response).status).toBe(200);
  });

  it("counts requests without an address together, and says so once a window", async () => {
    const warn = jest.spyOn(console, "warn").mockImplementation(() => undefined);
    const app = limited(rateLimit({ windowMs: 60_000, max: 2 }));
    const call = async () => (await app.handler(new Request("https://example.test/"))).status;
    expect([await call(), await call(), await call()]).toEqual([200, 200, 429]);
    expect(warn).toHaveBeenCalledTimes(1);
    const said = warn.mock.calls[0][0];
    expect(said).toContain("Fix: serve the application with serve()");
    expect(said).toContain("on Bun and Deno with serve() instead of an exported handler");
    expect(said).toContain("On Workers, use the platform's own rate limiting");
    now += 60_000;
    await call();
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it.each<[string, unknown, string]>([
    ["seconds for milliseconds", { windowMs: 60 }, "60_000 is a minute"],
    ["a missing variable", { max: Number(undefined) }, "cannot use NaN"],
    ["no requests at all", { max: 0 }, "1 or more"],
    ["a string", { max: "10" }, "Give a whole number"],
    ["Infinity", { max: Infinity }, "cannot use Infinity"],
    ["an option of another package", { limit: 5 }, "There is no such option. Use windowMs, max."],
    ["a call left out", new Request("https://example.test/"), "Write rateLimit({ ... })"],
  ])("refuses %s", (_, options, message) => {
    expect(() => rateLimit(options as object)).toThrow(message);
    expect(() => rateLimit(options as object)).toThrow("Code: EXP4006");
  });
});

describe("what rateLimit() covers", () => {
  // Every way of writing the path that reaches the route must be counted.
  const spellings = [
    "/api/auth/sign-in",
    "/API/Auth/SIGN-IN",
    "/api/auth/sign-in/",
    "/api/auth/sign-in?x=1",
    "/api/./auth/x/../sign-in",
    "/api/auth/%2e/sign-in",
    "/%61pi/auth/sign-in",
    "/api/%61uth/sign-in",
    "/api/auth/sign%2Din",
    "/api//auth/sign-in",
    "//api/auth/sign-in",
    "/api/auth/sign-in//",
    "/api/auth%2Fsign-in",
    "/api/auth/sign-in;a=b",
    "/api\\auth\\sign-in",
  ];
  const builds: Array<[string, () => { app: MicroApp; ran: () => number }]> = [
    ["on the route", () => build((app, limit, run) => app.post("/auth/sign-in", limit, run))],
    [
      "on a path above it",
      () => build((app, limit, run) => app.use("/api/auth", limit).post("/auth/sign-in", run)),
    ],
  ];
  function build(add: (app: MicroApp, limit: Middleware, run: () => string) => unknown) {
    let runs = 0;
    const app = micro({ globalPrefix: "/api" });
    add(app, rateLimit({ max: 1 }), () => `${++runs}`);
    return { app, ran: () => runs };
  }

  it.each(builds)("%s: no spelling of the path goes around it", async (_, make) => {
    const { app, ran } = make();
    const server = await serve(app, { port: 0, trustProxy: false, shutdown: false });
    const { port } = server.address() as AddressInfo;
    const statuses: Record<string, number> = {};
    // Sent as they are: fetch() would tidy them.
    for (const path of [...spellings, ...spellings]) {
      statuses[path] = await new Promise((resolve, reject) => {
        httpRequest({ port, path, method: "POST", agent: false }, (res: IncomingMessage) => {
          res.resume();
          resolve(res.statusCode ?? 0);
        })
          .on("error", reject)
          .end();
      });
    }
    await new Promise((resolve) => server.close(resolve));
    expect(ran()).toBe(1);
    // Each is refused, or is another path, which reaches no route.
    expect(new Set(Object.values(statuses))).toEqual(new Set([429, 404]));
    for (const path of spellings.slice(0, 6)) expect(statuses[path]).toBe(429);
  });

  it("leaves other routes alone, and gives its 429 the CORS headers", async () => {
    const app = micro()
      .use(cors({ origin: "https://app.example.com" }))
      .post("/sign-in", rateLimit({ max: 1 }), () => "in")
      .get("/", () => "home");
    const post = { method: "POST" };
    await app.handler(from("203.0.113.9", "/sign-in", post));
    const refused = await app.handler(from("203.0.113.9", "/sign-in", post));
    expect(refused.status).toBe(429);
    expect(refused.headers.get("access-control-allow-origin")).toBe("https://app.example.com");
    expect((await app.handler(from("203.0.113.9", "/"))).status).toBe(200);
  });
});

describe.each([true, false])("served, lightweight: %s", (lightweight) => {
  let server: Server;
  afterEach(() => new Promise((resolve) => server.close(resolve)));
  const start = async (app: MicroApp, trustProxy: false | number): Promise<string> => {
    server = await serve(app, { port: 0, lightweight, trustProxy, shutdown: false });
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  };
  const call = async (url: string, forwarded: string): Promise<number> => {
    const response = await fetch(url, { headers: { "x-forwarded-for": forwarded } });
    await response.text();
    return response.status;
  };

  it("ignores a forged header, so a client cannot get a new limit", async () => {
    const url = await start(limited(rateLimit({ max: 2 })), false);
    expect([await call(url, "1.1.1.1"), await call(url, "2.2.2.2")]).toEqual([200, 200]);
    expect(await call(url, "3.3.3.3")).toBe(429);
  });

  it("tells clients apart behind a proxy, whatever they put before its entry", async () => {
    const url = await start(limited(rateLimit({ max: 1 })), 1);
    expect(await call(url, "203.0.113.9")).toBe(200);
    expect(await call(url, "203.0.113.10")).toBe(200);
    expect(await call(url, "8.8.8.8, 203.0.113.9")).toBe(429);
  });

  it("does no work for a client that has gone", async () => {
    const warn = jest.spyOn(console, "warn").mockImplementation(() => undefined);
    const ran = jest.fn();
    let done: (response: Response) => void;
    const answered = new Promise<Response>((resolve) => (done = resolve));
    const app = micro()
      .use(async (request, ctx, next) => {
        await new Promise((resolve) => request.signal.addEventListener("abort", resolve));
        const response = await next();
        done(response);
        return response;
      })
      .get("/", rateLimit(), ran);
    const url = new URL(await start(app, false));
    const socket = connect(Number(url.port), "127.0.0.1", () => {
      socket.write("GET / HTTP/1.1\r\nHost: a\r\n\r\n", () =>
        setTimeout(() => socket.destroy(), 50),
      );
    });
    expect((await answered).status).toBe(429);
    expect(ran).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });
});
