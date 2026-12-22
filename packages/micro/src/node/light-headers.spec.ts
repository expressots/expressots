/**
 * The light response's headers against the real ones: every input goes to
 * both, and what they answer, throw and hold is compared.
 */

import type { Server } from "node:http";
import { connect, type AddressInfo } from "node:net";
import { inspect } from "node:util";
import { LIGHT_PARTS } from "../adapter-hooks";
import { secureHeaders } from "../middleware";
import { micro, type Middleware } from "../micro";
import { serve } from "./index";
import { LightResponse } from "./light";

const TYPE = "text/plain; charset=utf-8";

const light = (headers: Record<string, string> = { "content-type": TYPE }): Response =>
  new LightResponse("hello", 200, { ...headers }) as unknown as Response;

const isLight = (response: Response): boolean =>
  (response as unknown as LightResponse)[LIGHT_PARTS] !== undefined;

/** Our response and the real one, both the answer to the same value. */
function both(headers: Record<string, string> = { "content-type": TYPE }): [Response, Response] {
  return [light(headers), new Response("hello", { status: 200, headers })];
}

/** What a call returns, or the error it throws. */
function outcome(run: () => unknown): unknown {
  try {
    return { value: run() };
  } catch (error) {
    return { name: (error as Error).name, message: (error as Error).message };
  }
}

type Loose = Record<string, (...args: Array<unknown>) => unknown>;
type Call = [method: string, ...args: Array<unknown>];

/** Run the calls on both, comparing each outcome and, at the end, all headers. */
function expectSame(calls: Array<Call>, start?: Record<string, string>): void {
  const [ours, real] = both(start);
  for (const [method, ...args] of calls) {
    expect([
      method,
      args,
      outcome(() => (ours.headers as unknown as Loose)[method](...args)),
    ]).toEqual([method, args, outcome(() => (real.headers as unknown as Loose)[method](...args))]);
  }
  expect([...ours.headers]).toEqual([...real.headers]);
}

describe("a light response's headers", () => {
  it("pass for Headers and leave the response light while read and set", () => {
    const response = light();
    const { headers } = response;
    expect(headers instanceof Headers).toBe(true);
    expect(Object.prototype.toString.call(headers)).toBe("[object Headers]");
    expect(response.headers).toBe(headers);
    headers.set("X-A", "1");
    headers.append("x-a", "2");
    headers.append("Set-Cookie", "a=1");
    headers.append("Set-Cookie", "b=2");
    headers.delete("x-none");
    expect(headers.get("x-A")).toBe("1, 2");
    expect(headers.has("X-a")).toBe(true);
    expect(headers.getSetCookie()).toEqual(["a=1", "b=2"]);
    expect(isLight(response)).toBe(true);
    expect(inspect(headers)).toContain("x-a");
  });

  it.each<[string, Array<Call>]>([
    [
      "names in any case",
      [
        ["set", "X-Id", "1"],
        ["get", "x-iD"],
        ["has", "X-ID"],
        ["delete", "x-ID"],
        ["get", "x-id"],
      ],
    ],
    [
      "append",
      [
        ["append", "Vary", "Origin"],
        ["append", "vary", "Accept"],
        ["get", "VARY"],
      ],
    ],
    [
      "append after an empty value",
      [
        ["set", "x-a", ""],
        ["get", "x-a"],
        ["append", "x-a", "b"],
        ["get", "x-a"],
      ],
    ],
    [
      "cookies",
      [
        ["append", "Set-Cookie", "a=1"],
        ["getSetCookie"],
        ["append", "set-cookie", "b=2, c"],
        ["append", "set-cookie", "d=3"],
        ["get", "set-cookie"],
        ["getSetCookie"],
      ],
    ],
    [
      "set after several cookies",
      [
        ["append", "set-cookie", "a=1"],
        ["append", "set-cookie", "b=2"],
        ["set", "set-cookie", "c=3"],
        ["getSetCookie"],
        ["delete", "set-cookie"],
        ["getSetCookie"],
        ["has", "set-cookie"],
      ],
    ],
    [
      "a cookie header, joined its own way",
      [
        ["append", "cookie", "a=1"],
        ["append", "cookie", "b=2"],
        ["get", "cookie"],
      ],
    ],
    [
      "names Object.prototype has",
      [
        ["get", "constructor"],
        ["has", "constructor"],
        ["append", "constructor", "a"],
        ["get", "constructor"],
        ["get", "__proto__"],
        ["has", "__proto__"],
        ["set", "__proto__", "x"],
        ["get", "__proto__"],
      ],
    ],
    [
      "the type a string body gets, deleted",
      [
        ["delete", "Content-Type"],
        ["get", "content-type"],
        ["set", "__proto__", "x"],
        ["get", "content-type"],
      ],
    ],
    ["no arguments", [["get"], ["has"], ["set"], ["set", "x-a"], ["append", "x-a"], ["delete"]]],
    [
      "undefined given as a value",
      [
        ["set", "x-a", undefined],
        ["get", "x-a"],
        ["get", undefined],
      ],
    ],
  ])("behave as the real ones do: %s", (_, calls) => {
    expectSame(calls);
  });

  const NAMES = [
    "x-a",
    "X-A",
    "",
    " ",
    "x a",
    "x-a ",
    "x:a",
    "x\r\ny",
    "x\n",
    "é",
    "x\0",
    "(x)",
    "~",
    5,
    null,
    undefined,
    {},
  ];
  const VALUES = [
    "",
    " ",
    "a",
    " a ",
    "\ta\t",
    "a\tb",
    "a  b",
    "a\rb",
    "a\nb",
    "a\r\nx-evil: 1",
    "a\r\n",
    "\r\na",
    "a\0b",
    "a\x01b",
    "a\x7fb",
    "é",
    "\u00ff",
    "\u0100",
    "\u2028",
    "日本",
    "😀",
    5,
    null,
    undefined,
    true,
    ["a", "b"],
    Symbol("s"),
  ];

  it.each(["get", "has", "delete"])(
    "%s() takes and refuses the names the real one does",
    (method) => {
      for (const name of NAMES) expectSame([[method, name]], { "content-type": TYPE, "x-a": "1" });
    },
  );

  it.each(["set", "append"])("%s() takes, trims and refuses what the real one does", (method) => {
    for (const name of NAMES)
      expectSame([[method, name, "v"]], { "content-type": TYPE, "x-a": "1" });
    for (const value of VALUES) {
      expectSame(
        [
          [method, "x-a", value],
          ["get", "x-a"],
        ],
        { "content-type": TYPE, "x-a": "1" },
      );
      expectSame([[method, "set-cookie", value], ["getSetCookie"]]);
    }
  });

  it("hold the same after any sequence of calls, wherever the response becomes a real one", () => {
    // A fixed seed: a failure comes back on the next run.
    let seed = 20261222;
    const pick = <T>(items: ReadonlyArray<T>): T => {
      seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
      return items[(seed >> 8) % items.length];
    };
    const names = ["x-a", "X-A", "Vary", "set-cookie", "Set-Cookie", "content-type", "constructor"];
    const values = ["1", "b, c", "", "a=1; Path=/", "a=1; Path=/", "é", " pad ", "bad\r\nx: y"];
    for (let round = 0; round < 400; round++) {
      const [ours, real] = both();
      const kept = ours.headers;
      const becomesRealAt = pick([0, 3, 6, 9, 12, 99]);
      for (let step = 0; step < 12; step++) {
        if (step === becomesRealAt) {
          ours.clone();
          expect(isLight(ours)).toBe(false);
        }
        const method = pick(["set", "append", "append", "delete", "get", "has", "getSetCookie"]);
        const args = method === "getSetCookie" ? [] : [pick(names)];
        if (method === "set" || method === "append") args.push(pick(values));
        const target = pick([kept, ours.headers]) as unknown as Loose;
        expect(outcome(() => target[method](...args))).toEqual(
          outcome(() => (real.headers as unknown as Loose)[method](...args)),
        );
      }
      expect([...kept]).toEqual([...real.headers]);
      expect([...ours.headers]).toEqual([...real.headers]);
    }
  });

  it("stay live when kept in a variable while the response becomes a real one", () => {
    const [ours, real] = both();
    for (const response of [ours, real]) {
      const kept = response.headers;
      kept.append("set-cookie", "a=1");
      kept.append("set-cookie", "b=2");
      const copy = response.clone();
      kept.set("x-after", "1");
      expect(response.headers.get("x-after")).toBe("1");
      response.headers.set("x-other", "2");
      expect(kept.get("x-other")).toBe("2");
      expect(response.headers).toBe(kept);
      // The clone has the headers of its moment, and its own from then on.
      expect(copy.headers.getSetCookie()).toEqual(["a=1", "b=2"]);
      expect(copy.headers.has("x-after")).toBe(false);
    }
    expect(isLight(ours)).toBe(false);
  });

  it("are the real ones when first read after the response became one", () => {
    const response = light();
    void response.body;
    response.headers.set("x-a", "1");
    expect(response.headers.get("x-a")).toBe("1");
    expect(response.clone().headers.get("x-a")).toBe("1");
  });

  it("reach a copy, iteration and everything else that reads Headers", async () => {
    const changed = (): [Response, Response] => {
      const pair = both();
      for (const { headers } of pair) {
        headers.set("x-a", "1");
        headers.append("set-cookie", "a=1");
        headers.append("set-cookie", "b=2");
      }
      return pair;
    };
    const views: Array<(response: Response) => unknown> = [
      (response) => [...new Response("other", response).headers],
      (response) => [...new Response("other", { headers: response.headers }).headers],
      (response) => [...new Headers(response.headers)],
      (response) => [...new Request("http://x.test/", { headers: response.headers }).headers],
      (response) => [...response.headers],
      (response) => [...response.headers.keys()],
      (response) => [...response.headers.values()],
      (response) => [...response.headers.entries()],
      (response) => {
        const seen: Array<string> = [];
        response.headers.forEach((value, name) => seen.push(`${name}: ${value}`));
        return seen;
      },
    ];
    for (const view of views) {
      // Each from a light response of its own, not one the last view made real.
      const [ours, real] = changed();
      expect(isLight(ours)).toBe(true);
      expect(view(ours)).toEqual(view(real));
      expect(await ours.text()).toBe("hello");
    }
  });
});

/** The response's bytes as they come from the socket, in Latin-1. */
function raw(server: Server, path: string, method = "GET"): Promise<string> {
  const { port } = server.address() as AddressInfo;
  return new Promise((resolve, reject) => {
    const chunks: Array<Buffer> = [];
    const socket = connect(port, "127.0.0.1", () =>
      socket.write(`${method} ${path} HTTP/1.1\r\nHost: x.test\r\nConnection: close\r\n\r\n`),
    );
    socket.on("data", (chunk) => chunks.push(chunk));
    socket.on("end", () => resolve(Buffer.concat(chunks).toString("latin1")));
    socket.on("error", reject);
  });
}

/** The status line and the header lines, sorted, with those that differ by design left out. */
function head(answer: string): Array<string> {
  return answer
    .split("\r\n\r\n")[0]
    .split("\r\n")
    .map((line) => line.replace(/^[^:]+(?=:)/, (name) => name.toLowerCase()))
    .filter((line) => !/^(date|content-length|transfer-encoding):/.test(line))
    .sort();
}

const lengthOf = (answer: string): string | undefined => /content-length: (.*)/i.exec(answer)?.[1];

describe("headers set by middleware, on the wire", () => {
  const servers: Array<Server> = [];

  /** The same application with light objects and with real ones. */
  async function serveBoth(
    change: (headers: Headers, query: string) => void,
  ): Promise<Array<Server>> {
    const middleware: Middleware = async (request, _ctx, next) => {
      const response = await next();
      change(response.headers, new URL(request.url).searchParams.get("q") ?? "");
      return response;
    };
    const started = [true, false].map((lightweight) =>
      serve(
        micro()
          .use(middleware)
          .get("/text", () => "hé")
          .get("/none", () => undefined),
        { port: 0, hostname: "127.0.0.1", lightweight },
      ),
    );
    const listening = await Promise.all(started);
    servers.push(...listening);
    return listening;
  }

  let logged: jest.SpyInstance;
  beforeEach(() => {
    logged = jest.spyOn(console, "error").mockImplementation(() => undefined);
  });
  afterEach(async () => {
    logged.mockRestore();
    for (const server of servers.splice(0)) {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it.each<[string, (headers: Headers) => void]>([
    ["one header", (headers) => headers.set("X-Request-Id", "1")],
    [
      "several cookies",
      (headers) => ["a=1", "b=2", "c=3"].forEach((c) => headers.append("Set-Cookie", c)),
    ],
    ["a deleted type", (headers) => headers.delete("content-type")],
    ["a value beyond ASCII", (headers) => headers.set("x-name", "é")],
    ["a control character", (headers) => headers.set("x-name", "a\x01b")],
    ["a transfer coding", (headers) => headers.set("transfer-encoding", "chunked")],
    ["a header named __proto__", (headers) => headers.set("__proto__", "1")],
    ["a connection header", (headers) => headers.set("connection", "close")],
  ])("are the same as with a real Response: %s", async (_, change) => {
    const [ours, real] = await serveBoth(change);
    for (const path of ["/text", "/none"]) {
      for (const method of ["GET", "HEAD"]) {
        const [a, b] = [await raw(ours, path, method), await raw(real, path, method)];
        expect([path, method, head(a)]).toEqual([path, method, head(b)]);
        // Never both: two ways to say where a body ends is request smuggling's way in.
        expect(/^content-length:/im.test(a) && /^transfer-encoding:/im.test(a)).toBe(false);
      }
    }
  });

  it("may name a trailer, which only a chunked answer can", async () => {
    const [ours, real] = await serveBoth((headers) => headers.set("trailer", "x-end"));
    const [a, b] = [await raw(ours, "/text"), await raw(real, "/text")];
    expect(a).toMatch(/^HTTP\/1\.1 200 /);
    expect(head(a)).toEqual(head(b));
  });

  it("never carry a line break to the socket", async () => {
    for (const method of ["set", "append"] as const) {
      const [ours, real] = await serveBoth((headers, query) => {
        headers[method]("x-echo", query);
        headers[method]("set-cookie", `q=${query}`);
      });
      for (const attack of [
        "a%0D%0Ax-evil:%201",
        "a%0Ax-evil:%201",
        "a%0Dx-evil:%201",
        "a%0D%0A%0D%0Ax-evil:%201",
        "a%E5%98%8D%E5%98%8Ax-evil:%201",
      ]) {
        const [a, b] = [await raw(ours, `/text?q=${attack}`), await raw(real, `/text?q=${attack}`)];
        expect(a).toMatch(/^HTTP\/1\.1 500 /);
        expect(a.toLowerCase()).not.toContain("\nx-evil");
        expect(a.toLowerCase()).not.toContain("\rx-evil");
        expect(head(a)).toEqual(head(b));
      }
      // In the name too, and a break at the end is trimmed, as Headers trims it.
      const trimmed = await raw(ours, "/text?q=a%0D%0A");
      expect(trimmed).toMatch(/^HTTP\/1\.1 200 /);
      expect(trimmed).toContain("x-echo: a\r\n");
    }
    const [ours] = await serveBoth((headers, query) => headers.set(query, "1"));
    const named = await raw(ours, "/text?q=x%0D%0Ax-evil");
    expect(named).toMatch(/^HTTP\/1\.1 500 /);
    // The problem document quotes the name, in JSON; the head does not have it.
    expect(named.split("\r\n\r\n")[0].toLowerCase()).not.toContain("x-evil");
  });

  it("send the body's own Content-Length, whatever middleware set", async () => {
    const [ours] = await serveBoth((headers) => headers.set("content-length", "999"));
    const got = await raw(ours, "/text");
    expect(lengthOf(got)).toBe("3");
    expect(got.endsWith("\r\n\r\nh\u00c3\u00a9")).toBe(true);
    // HEAD: what GET would send, and no body.
    const headed = await raw(ours, "/text", "HEAD");
    expect(lengthOf(headed)).toBe("3");
    expect(headed.endsWith("\r\n\r\n")).toBe(true);
    // A 204 has none.
    expect(lengthOf(await raw(ours, "/none"))).toBeUndefined();
  });

  it("let an answer with no body name a length only for HEAD and 304", async () => {
    const write = async (status: number, method: string): Promise<string | undefined> => {
      const server = await serve(
        async () => {
          const response = new LightResponse(null, status, {}) as unknown as Response;
          response.headers.set("content-length", "42");
          return response;
        },
        { port: 0, hostname: "127.0.0.1" },
      );
      servers.push(server);
      return lengthOf(await raw(server, "/", method));
    };
    expect(await write(200, "GET")).toBe("0");
    expect(await write(200, "HEAD")).toBe("42");
    expect(await write(304, "GET")).toBe("42");
    expect(await write(204, "GET")).toBeUndefined();
  });

  it("go with those cors() and secureHeaders() write", async () => {
    const own: Middleware = async (_request, _ctx, next) => {
      const response = await next();
      response.headers.set("x-frame-options", "DENY");
      response.headers.append("vary", "Accept");
      return response;
    };
    let after: Array<string | null> = [];
    const outer: Middleware = async (_request, _ctx, next) => {
      const response = await next();
      after = ["x-frame-options", "x-content-type-options"].map((n) => response.headers.get(n));
      expect(isLight(response)).toBe(true);
      return response;
    };
    const app = micro()
      .use(outer, secureHeaders(), own)
      .get("/text", () => "x");
    const server = await serve(app, { port: 0, hostname: "127.0.0.1" });
    servers.push(server);
    const answer = await raw(server, "/text");
    expect(after).toEqual(["DENY", "nosniff"]);
    expect(answer).toContain("x-frame-options: DENY");
  });
});
