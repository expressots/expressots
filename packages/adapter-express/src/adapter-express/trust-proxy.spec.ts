// this.setTrustProxy(): which address counts behind proxies, asked over HTTP.
// The proxies are the header they would send: each appends the address it was
// called from, and the last one calls from 127.0.0.1.
//
// The rules are those of `trustProxy` in v5, so every request is also read by
// v5's own reader. Core brings micro along and has it built; its package does
// not export the reader, hence the path.

import "reflect-metadata";
import { CreateModule, FrameworkError, Logger } from "@expressots/core";
import { createTestApp, type TestAppResult } from "@expressots/core/testing";
import express, { type Request, type Response } from "express";
import {
  createServer,
  request as httpRequest,
  type IncomingMessage,
  type RequestListener,
  type Server,
} from "node:http";
import type { AddressInfo } from "node:net";
import { AppExpress } from "./application-express";
import { controller, Get } from "./express-utils/decorators";
import { applyTrustProxy, type TrustProxy } from "./express-utils/trust-proxy";

const { addressReader } = jest.requireActual<{
  addressReader(value: TrustProxy): (req: IncomingMessage) => string | undefined;
}>("../../../micro/lib/cjs/node/client-address.js");

@controller("/")
class WhoController {
  @Get("/") who(): unknown {
    return { ok: true };
  }
}

type Where = "globalConfiguration" | "configureServices";
/** What the next application passes to setTrustProxy(), `undefined` for no call, and where. */
let trustProxy: TrustProxy | undefined;
let where: Where = "configureServices";
let max = 0;

/** What a middleware sees that is registered before the call. */
interface Seen {
  ip: string;
  ips: Array<string>;
  protocol: string;
  hostname: string;
  socket: string;
  v5?: string;
  setting: unknown;
}

class App extends AppExpress {
  constructor() {
    super();
    this.configContainer([CreateModule([WhoController])], { controllers: "listed" });
  }
  private name(at: Where): void {
    if (trustProxy !== undefined && at === where) this.setTrustProxy(trustProxy);
  }
  protected globalConfiguration(): void {
    this.name("globalConfiguration");
  }
  protected async configureServices(): Promise<void> {
    const v5 = trustProxy === undefined ? undefined : addressReader(trustProxy);
    if (max) this.Middleware.security({ headers: false, cors: false, rateLimit: { max } });
    this.Middleware.add((req: Request, res: Response, next: () => void) => {
      if (req.path !== "/seen") return next();
      const { ip, ips, protocol, hostname } = req;
      const socket = req.socket.remoteAddress;
      const setting = req.app.get("trust proxy");
      res.json({ ip, ips, protocol, hostname, socket, v5: v5?.(req), setting } as Seen);
    });
    await Promise.resolve();
    this.name("configureServices");
  }
}

type Headers = Record<string, string | Array<string>>;
function get(server: Server, path: string, headers: Headers = {}) {
  const { port } = server.address() as AddressInfo;
  return new Promise<{ status: number; body: any }>((resolve, reject) => {
    httpRequest(
      { host: "127.0.0.1", port, path, headers, agent: false },
      (res: IncomingMessage) => {
        let body = "";
        res
          .on("data", (chunk) => (body += chunk))
          .on("end", () => {
            const json = /json/.test(res.headers["content-type"] ?? "");
            resolve({ status: res.statusCode, body: json ? JSON.parse(body) : body });
          });
      },
    )
      .on("error", reject)
      .end();
  });
}

const closing: Array<() => unknown> = [];
/** Start the application with listen(). */
async function listening(value: TrustProxy | undefined): Promise<Server> {
  trustProxy = value;
  const app = new App();
  const server = await (await app.listen(0)).getHttpServer();
  closing.push(() => app.stop());
  return server;
}
/** Put a request listener behind a port. */
async function serving(listener: RequestListener): Promise<Server> {
  const server = createServer(listener);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  closing.push(() => new Promise((resolve) => server.close(resolve)));
  return server;
}
const seen = async (server: Server, header?: string | Array<string>, more: Headers = {}) =>
  (
    await get(server, "/seen", {
      ...(header !== undefined && { "x-forwarded-for": header }),
      ...more,
    })
  ).body as Seen;

beforeEach(() => {
  where = "configureServices";
  max = 0;
  jest.spyOn(process.stdout, "write").mockImplementation(() => true);
});
afterEach(async () => {
  for (const close of closing.splice(0)) await close();
  jest.restoreAllMocks();
});

const forged = { "x-forwarded-proto": "https", "x-forwarded-host": "shop.example" };

describe("an application that does not call setTrustProxy()", () => {
  it("answers as Express does by default", async () => {
    const got = await seen(await listening(undefined), "203.0.113.9", forged);
    expect(got).toEqual({
      ip: got.socket,
      ips: [],
      protocol: "http",
      hostname: "127.0.0.1",
      socket: expect.stringMatching(/^(::ffff:)?127\.0\.0\.1$/),
      setting: false,
    });
  });

  it("keeps Express's own way of reading the address", async () => {
    trustProxy = undefined;
    const listener = (await new App().getRequestListener()) as unknown as {
      request: object;
    };
    expect(Object.keys(listener.request)).not.toContain("ip");
    expect(Object.keys(listener.request)).not.toContain("ips");
  });
});

describe("an application with a field of its own named trustProxy", () => {
  // Compiled with the types an application sees: a clash would stop this file.
  class WithTrue extends App {
    trustProxy = true;
  }
  class WithText extends App {
    protected trustProxy = "10.0.0.0/8";
  }
  const start = async (Class: new () => App): Promise<Server> => {
    const app = new Class();
    const server = await (await app.listen(0)).getHttpServer();
    closing.push(() => app.stop());
    return server;
  };

  it.each<[string, new () => App]>([
    ["true", WithTrue],
    ["a text", WithText],
  ])("%s: it is not taken for the setting", async (_, Class) => {
    trustProxy = undefined;
    const got = await seen(await start(Class), "6.6.6.6", forged);
    expect(got).toEqual(await seen(await listening(undefined), "6.6.6.6", forged));
    expect([got.ip, got.setting]).toEqual([got.socket, false]);
    expect([got.protocol, got.hostname]).toEqual(["http", "127.0.0.1"]);
  });

  it("keeps it beside what setTrustProxy() was given", async () => {
    trustProxy = 1;
    const app = new WithTrue();
    const server = await serving(await app.getRequestListener());
    expect((await seen(server, "6.6.6.6, 203.0.113.9")).ip).toBe("203.0.113.9");
    expect(app.trustProxy).toBe(true);
  });
});

describe("the address behind proxies, which is v5's too", () => {
  it.each<[string, TrustProxy, string | Array<string> | undefined, string]>([
    // One proxy, and what a client sends to be somebody else.
    ["one proxy", 1, "203.0.113.9", "203.0.113.9"],
    ["a made-up address", 1, "6.6.6.6, 203.0.113.9", "203.0.113.9"],
    ["a made-up address, in a header of its own", 1, ["6.6.6.6", "203.0.113.9"], "203.0.113.9"],
    ["a made-up proxy", 1, "6.6.6.6, 127.0.0.1, 203.0.113.9", "203.0.113.9"],
    ["two proxies", 2, "6.6.6.6, 203.0.113.9, 10.0.0.2", "203.0.113.9"],
    ["two proxies, and a caller that goes past the first", 2, "6.6.6.6", "127.0.0.1"],
    ["a number that is too large", 9, "6.6.6.6, 7.7.7.7", "127.0.0.1"],
    ["no header", 1, undefined, "127.0.0.1"],
    // A new port for each connection must not be a new client.
    ["an address with its port", 1, "203.0.113.9:51234", "203.0.113.9"],
    ["an IPv6 address with its port", 1, "[2001:db8::9]:443", "2001:db8::9"],
    ["an entry that is no address", 1, "6.6.6.6, unknown", "127.0.0.1"],
    ["an empty entry", 1, "6.6.6.6, ", "127.0.0.1"],
    ["an endless entry", 1, "9".repeat(5000), "127.0.0.1"],
    ["IPv4 written as IPv6", 1, "::ffff:203.0.113.9", "203.0.113.9"],
    ["IPv4 written as IPv6 in hex", 1, "::FFFF:cb00:7109", "203.0.113.9"],
    ["an address that only looks so", 1, "::ffff:0:203.0.113.9", "::ffff:0:203.0.113.9"],
    // There is no proxy.
    ["false", false, "6.6.6.6", "127.0.0.1"],
    ["0", 0, "6.6.6.6", "127.0.0.1"],
    ["an empty list", [], "6.6.6.6", "127.0.0.1"],
    // A list.
    ["a listed address", ["127.0.0.1"], "6.6.6.6, 203.0.113.9", "203.0.113.9"],
    [
      "a listed range",
      ["127.0.0.0/8", "10.0.0.0/8"],
      "6.6.6.6, 203.0.113.9, 10.1.1.1",
      "203.0.113.9",
    ],
    ["a listed address as IPv6", ["::ffff:127.0.0.1"], "203.0.113.9", "203.0.113.9"],
    ["a listed range as IPv6", ["::ffff:127.0.0.0/104"], "203.0.113.9", "203.0.113.9"],
    [
      "a listed IPv6 proxy",
      ["127.0.0.1", "2001:db8::/32"],
      "203.0.113.9, 2001:db8::1",
      "203.0.113.9",
    ],
    ["a sender that is not listed", ["10.0.0.0/8"], "6.6.6.6", "127.0.0.1"],
    [
      "a client that is in the range",
      ["127.0.0.1", "10.0.0.0/8"],
      "10.0.0.3, 10.0.0.2",
      "10.0.0.3",
    ],
    ["garbage behind a listed proxy", ["127.0.0.1"], "6.6.6.6, unknown", "127.0.0.1"],
    ["the widest ranges", ["127.0.0.1", "fc00::/7"], "203.0.113.9, fd00::1", "203.0.113.9"],
  ])("%s", async (_, value, header, expected) => {
    const got = await seen(await listening(value), header);
    expect(got.ip).toBe(expected);
    expect(got.v5).toBe(expected);
    // Express says that the first of req.ips is the client.
    expect(got.ips[0] ?? expected).toBe(expected);
  });

  it("agrees with v5 on any header", async () => {
    // Repeatable: always the same 3,000 headers.
    let seed = 42;
    const pick = <T>(from: Array<T>): T => from[(seed = (seed * 48271) % 2147483647) % from.length];
    const entries = [
      ..."203.0.113.9|10.0.0.2|10.255.0.1:80|192.0.2.7|::1|[::1]:9|2001:db8:1::5|2001:db8:2::5".split(
        "|",
      ),
      ..."::ffff:10.0.0.9|[::ffff:a00:9]|0:0:0:0:0:ffff:10.0.0.9|::ffff:0:10.0.0.9|::a00:9".split(
        "|",
      ),
      ..."unknown||  |010.0.0.1|0x0a.0.0.1|167772161|10.1|10.0.0.1 10.0.0.2|fe80::1%eth0|1:2".split(
        "|",
      ),
    ];
    const values: Array<TrustProxy> = [
      ...[false as const, 0, 1, 2, 3],
      ...[[], ["10.0.0.0/8"], ["::ffff:10.0.0.0/104"], ["::ffff:10.0.0.9"], ["::a00:0/104"]],
      ["10.0.0.0/8", "192.0.2.7", "::1", "2001:db8:1::/48"],
    ];
    for (const value of values) {
      const app = express();
      applyTrustProxy(app, value);
      const v5 = addressReader(value);
      for (let i = 0; i < 3000 / values.length; i++) {
        const header = Array.from({ length: pick([0, 1, 2, 3, 4]) }, () => pick(entries));
        const remoteAddress = pick([
          "::ffff:10.0.0.1",
          "10.0.0.1",
          "::1",
          "198.51.100.1",
          undefined,
        ]);
        const req = Object.assign(Object.create((app as unknown as { request: object }).request), {
          headers: { "x-forwarded-for": header.join(pick([",", ", "])) },
          socket: { remoteAddress },
        });
        expect([value, req.headers, remoteAddress, req.ip]).toEqual([
          ...[value, req.headers, remoteAddress],
          v5(req),
        ]);
      }
    }
  });
});

describe("req.protocol and req.hostname", () => {
  it.each<[string, TrustProxy, boolean]>([
    ["a number", 1, true],
    ["a listed proxy", ["127.0.0.1"], true],
    ["a sender that is not listed", ["10.0.0.0/8"], false],
    ["false", false, false],
    ["0", 0, false],
    ["an empty list", [], false],
  ])("follow the headers of a trusted proxy only: %s", async (_, value, trusted) => {
    const got = await seen(await listening(value), "203.0.113.9", forged);
    expect([got.protocol, got.hostname]).toEqual(
      trusted ? ["https", "shop.example"] : ["http", "127.0.0.1"],
    );
    expect(got.setting).toEqual(value);
  });
});

describe("where it works", () => {
  it.each<Where>(["globalConfiguration", "configureServices"])(
    "listen(), from %s()",
    async (at) => {
      where = at;
      expect((await seen(await listening(1), "6.6.6.6, 203.0.113.9")).ip).toBe("203.0.113.9");
    },
  );

  it.each<Where>(["globalConfiguration", "configureServices"])(
    "getRequestListener(), from %s()",
    async (at) => {
      where = at;
      trustProxy = 1;
      const server = await serving(await new App().getRequestListener());
      expect((await seen(server, "6.6.6.6, 203.0.113.9")).ip).toBe("203.0.113.9");
    },
  );

  it.each<Where>(["globalConfiguration", "configureServices"])(
    "createTestApp(), from %s()",
    async (at) => {
      where = at;
      trustProxy = 1;
      const test: TestAppResult = await createTestApp(App, { autoCleanup: false });
      closing.push(() => test.cleanup());
      const { body } = await test.request
        .get("/seen")
        .set("x-forwarded-for", "6.6.6.6, 203.0.113.9")
        .execute();
      expect((body as Seen).ip).toBe("203.0.113.9");
    },
  );

  it("counts from there on when it is called after the start", async () => {
    trustProxy = undefined;
    const app = new App();
    const server = await serving(await app.getRequestListener());
    app.setTrustProxy(1);
    expect((await seen(server, "203.0.113.9")).ip).toBe("203.0.113.9");
    app.setTrustProxy(false);
    expect((await seen(server, "203.0.113.9")).ip).toBe("127.0.0.1");
  });

  it("holds in a mounted Express application, unless that has its own setting", async () => {
    const [outer, inner, own] = [express(), express(), express()];
    applyTrustProxy(outer, 1);
    own.set("trust proxy", "loopback");
    for (const app of [inner, own]) app.get("/", (req, res) => void res.json([req.ip, req.ips]));
    outer.use("/inner", inner).use("/own", own);
    const server = await serving(outer);
    const headers = { "x-forwarded-for": "203.0.113.9, 127.0.0.2" };
    expect((await get(server, "/inner", headers)).body).toEqual(["127.0.0.2", ["127.0.0.2"]]);
    expect((await get(server, "/own", headers)).body).toEqual([
      "203.0.113.9",
      ["203.0.113.9", "127.0.0.2"],
    ]);
  });

  it("does not trust what is added to the list later", async () => {
    trustProxy = undefined;
    const list = ["10.0.0.0/8"];
    class Listed extends App {
      protected globalConfiguration(): void {
        this.setTrustProxy(list);
      }
    }
    const app = new Listed();
    list.push("0.0.0.0/0");
    const server = await serving(await app.getRequestListener());
    expect((await seen(server, "6.6.6.6")).ip).toBe("127.0.0.1");
  });
});

describe("the framework's rate limit, for two clients behind one proxy", () => {
  /** Two requests from one client, then one from another. */
  const statuses = async (value: TrustProxy | undefined, forge = ""): Promise<Array<number>> => {
    max = 1;
    // express-rate-limit says that the header is there and trust proxy is not.
    jest.spyOn(console, "error").mockImplementation(() => undefined);
    const server = await listening(value);
    const answers: Array<number> = [];
    for (const [i, client] of ["203.0.113.1", "203.0.113.1", "203.0.113.2"].entries()) {
      const header = `${forge && `${forge}${i}, `}${client}`;
      answers.push((await get(server, "/", { "x-forwarded-for": header })).status);
    }
    return answers;
  };

  it("counts them together without the call", async () => {
    expect(await statuses(undefined)).toEqual([200, 429, 429]);
  });
  it("counts them apart with it", async () => {
    expect(await statuses(1)).toEqual([200, 429, 200]);
    expect(await statuses(["127.0.0.1"])).toEqual([200, 429, 200]);
  });
  it("is not escaped with a new made-up address for each request", async () => {
    expect(await statuses(1, "6.6.6.")).toEqual([200, 429, 200]);
  });
});

describe("a value that cannot be used is refused by the call", () => {
  const count = "Give the number of proxies in front of the application, e.g. 1";
  const item = 'Write an address or a range, e.g. "10.0.0.7" or "10.0.0.0/8".';
  const wide = "Name your proxies' own addresses or their network, no wider than";
  const chooses = /chooses its own address/;
  const form = /^it is not a whole number|^it is no IP address/;

  it.each<[string, unknown, string, string, RegExp]>([
    ["true", true, "true", count, chooses],
    ["a negative number", -1, "-1", count, form],
    ["a fraction", 1.5, "1.5", count, form],
    ["Infinity", Infinity, "Infinity", count, form],
    ["a missing variable as a number", Number(undefined), "NaN", count, form],
    ["null", null, "null", count, form],
    ["undefined", undefined, "undefined", count, form],
    ["text instead of a list", "10.0.0.0/8", '"10.0.0.0/8"', count, form],
    ["a function", () => true, "undefined", count, form],
    ["Express's name for a range", ["loopback"], '"loopback"', item, form],
    ["a host name", ["proxy.internal"], '"proxy.internal"', item, form],
    ["an empty text", [""], '""', item, form],
    ["a space", [" 10.0.0.7"], '" 10.0.0.7"', item, form],
    ["a netmask", ["10.0.0.0/255.0.0.0"], '"10.0.0.0/255.0.0.0"', item, form],
    ["a wrong length", ["10.0.0.0/33"], '"10.0.0.0/33"', item, form],
    ["a wrong IPv6 length", ["fc00::/129"], '"fc00::/129"', item, form],
    ["an address with a zone", ["fe80::1%eth0"], '"fe80::1%eth0"', item, form],
    ["a number in a list", [1], "1", item, form],
    ["a missing variable in a list", [undefined], "undefined", item, form],
    ["every IPv4 address", ["0.0.0.0/0"], '"0.0.0.0/0"', wide, chooses],
    ["half of them, after a good one", ["10.0.0.7", "128.0.0.0/1"], '"128.0.0.0/1"', wide, chooses],
    ["just too wide", ["10.0.0.0/7"], '"10.0.0.0/7"', wide, chooses],
    ["every IPv6 address", ["::/0"], '"::/0"', wide, chooses],
    ["every public IPv6 address", ["2000::/3"], '"2000::/3"', wide, chooses],
    ["every IPv4 address as IPv6", ["::ffff:0:0/96"], '"::ffff:0:0/96"', wide, chooses],
    ["half of them as IPv6", ["::ffff:128.0.0.0/97"], '"::ffff:128.0.0.0/97"', wide, chooses],
    ["an IPv6 range around them", ["::/64"], '"::/64"', wide, chooses],
  ])("%s", (_, value, named, fix, why) => {
    trustProxy = undefined;
    const app = new App();
    let error: FrameworkError;
    try {
      app.setTrustProxy(value as TrustProxy);
    } catch (thrown) {
      error = thrown as FrameworkError;
    }
    expect(error).toBeInstanceOf(FrameworkError);
    expect(error.code).toBe("EXP4006");
    expect(error.message.split("\n")[0]).toBe(`setTrustProxy() cannot use ${named}.`);
    expect(error.details.requestedBy).toBe("App.setTrustProxy()");
    expect(error.details.fix).toContain(fix);
    expect(error.details.why).toMatch(why);
    // v5 refuses it too: undefined is its option left out.
    if (value !== undefined) expect(() => addressReader(value as TrustProxy)).toThrow("EXP4006");
  });

  it.each<TrustProxy>([
    ...[false as const, 0, 1, 12],
    ...[[], ["10.0.0.0/8", "fc00::/7"], ["10.0.0.7", "::1"], ["::ffff:10.0.0.0/104"]],
  ])("takes %j, as v5 does", (value) => {
    trustProxy = undefined;
    expect(() => new App().setTrustProxy(value)).not.toThrow();
    expect(() => addressReader(value)).not.toThrow();
  });

  it.each<Where>(["globalConfiguration", "configureServices"])(
    "stops the start, from %s()",
    async (at) => {
      where = at;
      trustProxy = undefined;
      jest.spyOn(Logger.prototype, "error").mockImplementation(() => undefined);
      class Wrong extends App {
        protected globalConfiguration(): void {
          if (at === "globalConfiguration") this.setTrustProxy(true as never);
        }
        protected async configureServices(): Promise<void> {
          this.setTrustProxy(true as never);
        }
      }
      await expect((async () => new Wrong().listen(0))()).rejects.toMatchObject({
        code: "EXP4006",
        details: { requestedBy: "Wrong.setTrustProxy()" },
      });
    },
  );
});
