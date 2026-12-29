// Requests a client sends before the first is answered: every kind of v4
// server starts a bounded number of one connection's in a turn of the event
// loop, and the others see no difference. The rule itself is tested where
// `turns.ts` comes from, in `@expressots/micro`; here it has a whole Express
// application behind it.

import "reflect-metadata";
import { CreateModule, inject, Logger, provide } from "@expressots/core";
import express, { type Request } from "express";
import { AsyncLocalStorage } from "node:async_hooks";
import * as fs from "node:fs";
import { createServer, type RequestListener, type Server, type ServerResponse } from "node:http";
import * as net from "node:net";
import * as path from "node:path";
import { setImmediate as nextTurn, setTimeout as delay } from "node:timers/promises";
import * as ts from "typescript";
import { compileApplication, runApplication } from "../../test/support/run-application";
import { AppExpress } from "./application-express";
import { controller, Get, param, Post, request, response } from "./express-utils/decorators";
import { BOUND, inTurns } from "./express-utils/turns";
import { createMicroAPI } from "./micro-api/application-express-micro";
import { micro } from "./micro-api/micro";

// Some of these answer 2000 requests, which takes a second here and far more on
// a machine that runs other tests as well. None is about how fast that goes.
jest.setTimeout(90_000);

/** How many requests started in this turn of the event loop, the most in any, and all of them. */
let inThisTurn = 0;
let most = 0;
let started = 0;
const count = (): void => {
  if (inThisTurn === 0) setImmediate(() => (inThisTurn = 0));
  inThisTurn += 1;
  started += 1;
  most = Math.max(most, inThisTurn);
};

const caller = new AsyncLocalStorage<string>();

/** An answer larger than the socket takes, each a string of its own. */
const large = (n: number | string): string =>
  `<${n}>`.padEnd(256 * 1024, String.fromCharCode(97 + (Number(n) % 26)));

/** One for each request, shared by all that is created for it. */
@provide(Basket)
class Basket {
  owner?: string;
}
@provide(Prices)
class Prices {
  constructor(@inject(Basket) readonly basket: Basket) {}
}

@controller("/")
class HomeController {
  constructor(
    @inject(Basket) private readonly basket: Basket,
    @inject(Prices) private readonly prices: Prices,
  ) {}

  @Get("/n/:n") number(@param("n") n: string): string {
    return `<${n}>`;
  }
  @Get("/scope/:n") async scope(@param("n") n: string): Promise<string> {
    const before = this.basket.owner;
    this.basket.owner = n;
    // Later ones overtake earlier ones here.
    await delay(Number(n) % 7);
    return `<${n} ${before} ${this.prices.basket.owner} ${caller.getStore()}>`;
  }
  @Get("/stream/:n") async stream(
    @param("n") n: string,
    @response() res: ServerResponse,
  ): Promise<void> {
    res.write(`<${n}`);
    await nextTurn();
    res.end(">");
  }
  @Get("/throw/:n") throw(@param("n") n: string): string {
    if (Number(n) % 3 === 0) throw new Error("no");
    return `<${n}>`;
  }
  @Get("/leave") leave(@request() req: Request): Promise<void> {
    req.socket.destroy();
    return new Promise(() => undefined);
  }
  @Get("/large/:n") large(@param("n") n: string): string {
    return large(n);
  }
  @Get("/never") never(): Promise<void> {
    return new Promise(() => undefined);
  }
  @Post("/upload") async upload(@request() req: Request): Promise<string> {
    let length = 0;
    for await (const part of req) length += (part as Buffer).length;
    return `<${length}>`;
  }
}

class App extends AppExpress {
  constructor() {
    super();
    this.configContainer([CreateModule([HomeController])], { controllers: "listed" });
  }
  protected configureServices(): void {
    this.Middleware.add((req: Request, _res: ServerResponse, next: () => void) => {
      count();
      caller.run(req.url.split("/").pop(), next);
    });
  }
}

const get = (route: string, headers = ""): string =>
  `GET ${route} HTTP/1.1\r\nHost: a\r\n${headers}\r\n`;
const numbers = (length: number, from = 0): Array<number> =>
  Array.from({ length }, (_, n) => n + from);
const many = (length: number, route = "/n", from = 0): string =>
  numbers(length, from)
    .map((n) => get(`${route}/${n}`))
    .join("");
const answers = (length: number, from = 0): Array<string> =>
  numbers(length, from).map((n) => `<${n}>`);

/** A connection that keeps what it reads. */
class Client {
  text = "";
  readonly socket: net.Socket;
  readonly closed: Promise<void>;
  constructor(port: number) {
    this.socket = net.connect(port, "127.0.0.1");
    this.socket.setEncoding("latin1").on("data", (part) => (this.text += part));
    this.socket.on("error", () => undefined);
    this.closed = new Promise((resolve) => this.socket.once("close", () => resolve()));
    clients.push(this);
  }
  /** The answers' bodies, each `<…>`, without the frames of a streamed one. */
  get bodies(): Array<string> {
    return this.text.replace(/\r\n[0-9a-f]+\r\n/g, "").match(/<(?!anonymous)[^<>]*>/g) ?? [];
  }
  /** Once so many answers are there, and a moment later, to see one too many. */
  async read(length: number): Promise<Array<string>> {
    while (this.bodies.length < length && !this.socket.destroyed) await delay(5);
    await delay(20);
    return this.bodies;
  }
}

const clients: Array<Client> = [];
const warnings: Array<Error> = [];
const onWarning = (warning: Error): unknown => warnings.push(warning);
let app: App;
let server: Server;
let port: number;

const start = async (shutdown?: { timeout: number }): Promise<void> => {
  app = new App();
  await app.listen(0, undefined, { shutdown });
  server = await app.getHttpServer();
  port = await app.getPort();
};

beforeEach(() => {
  inThisTurn = most = started = 0;
  warnings.length = 0;
  process.on("warning", onWarning);
  jest.spyOn(process.stdout, "write").mockImplementation(() => true);
  for (const level of ["info", "warn", "error"] as const) {
    jest.spyOn(Logger.prototype, level).mockImplementation(() => undefined);
  }
});
afterEach(async () => {
  for (const client of clients.splice(0)) client.socket.destroy();
  await app?.stop();
  app = undefined;
  process.off("warning", onWarning);
  jest.restoreAllMocks();
});

it("is the file of @expressots/micro, word for word", () => {
  const read = (file: string): string =>
    fs.readFileSync(path.join(__dirname, file), "utf8").replace(/\r\n/g, "\n");
  expect(read("express-utils/turns.ts")).toBe(read("../../../micro/src/node/turns.ts"));
});

describe("every server the adapter opens gives a connection its share of a turn", () => {
  const signals = ["SIGTERM", "SIGHUP", "SIGBREAK", "SIGQUIT", "SIGINT"];
  const before = new Map(signals.map((signal) => [signal, process.listeners(signal as "SIGINT")]));
  let opened: Server | undefined;
  afterEach(() => {
    opened?.close();
    opened = undefined;
    // The two micro kinds leave theirs on the process.
    for (const signal of signals) {
      for (const listener of process.listeners(signal as "SIGINT")) {
        if (!before.get(signal).includes(listener)) process.off(signal, listener);
      }
    }
  });

  it.each<[string, () => Promise<Server>]>([
    [
      "AppExpress",
      async () => {
        await start();
        return server;
      },
    ],
    [
      "micro()",
      async () => {
        const api = micro({ showBanner: false });
        api.get("/n/:n", (req) => {
          count();
          return `<${(req as Request).params.n}>`;
        });
        await api.listen(0);
        return (opened = api.getHttpServer());
      },
    ],
    [
      "createMicroAPI()",
      async () => {
        const api = createMicroAPI();
        const web = api.build();
        web.Route.get("/n/:n", (req: Request, res: express.Response) => {
          count();
          res.send(`<${Number(req.params.n)}>`);
        });
        await web.listen(0);
        return (opened = api.getHttpServer());
      },
    ],
  ])("%s", async (_name, open) => {
    const client = new Client(((await open()).address() as net.AddressInfo).port);
    client.socket.write(many(1000));
    expect(await client.read(1000)).toEqual(answers(1000));
    expect(started).toBe(1000);
    // The first has none ahead of it, and is not counted.
    expect(most).toBeLessThanOrEqual(BOUND + 1);
  });
});

it("app.listen() gives back a server and calls back as before, with an error too", async () => {
  const listener = express();
  const called: Array<unknown> = [];
  const listen = (at: number): Promise<Server> =>
    new Promise((resolve) => {
      const opened: Server = listener.listen.call(inTurns(listener), at, (error?: Error) => {
        called.push(error);
        resolve(opened);
      });
    });
  const first = await listen(0);
  const second = await listen((first.address() as net.AddressInfo).port);
  expect(first.listening).toBe(true);
  expect(second.listening).toBe(false);
  expect(called).toEqual([undefined, expect.objectContaining({ code: "EADDRINUSE" })]);
  await new Promise((resolve) => first.close(resolve));
});

it.each([16, 64, 1000])(
  "answers %i requests at once in order, and the connection stays open",
  async (length) => {
    await start();
    const client = new Client(port);
    client.socket.write(many(length));
    expect(await client.read(length)).toEqual(answers(length));
    client.socket.write(many(length, "/n", length));
    expect(await client.read(2 * length)).toEqual(answers(2 * length));
    expect(started).toBe(2 * length);
    expect(client.socket.destroyed).toBe(false);
  },
);

it("answers another connection between the turns of the first", async () => {
  await start();
  const first = new Client(port);
  const second = new Client(port);
  first.socket.write(many(1));
  second.socket.write(many(1));
  await Promise.all([first.read(1), second.read(1)]);
  let ahead: number | undefined;
  server.on("request", (req) => {
    if (req.url === "/n/other") ahead ??= started;
  });
  first.socket.write(many(1000));
  second.socket.write(get("/n/other"));
  expect(await second.read(2)).toEqual(["<0>", "<other>"]);
  expect(await first.read(1001)).toHaveLength(1001);
  expect(ahead).toBeLessThan(1000);
});

describe("with answers larger than the socket takes", () => {
  const LENGTH = 320;
  /** A client that reads nothing yet and has asked for them, once no more of them start. */
  const unread = async (): Promise<Client> => {
    const client = new Client(port);
    client.socket.pause();
    client.socket.write(many(LENGTH, "/large"));
    for (let before = -1; before !== started || before === 0; await delay(100)) before = started;
    return client;
  };

  it("starts more as the client reads, whole and in order", async () => {
    await start();
    const before = process.memoryUsage();
    const client = await unread();
    const after = process.memoryUsage();
    // Some are under way when the first fills the socket.
    expect(started).toBeLessThanOrEqual(3 * BOUND);
    const grown = after.heapUsed + after.external - before.heapUsed - before.external;
    expect(grown).toBeLessThan((LENGTH * 256 * 1024 * 3) / 4);

    const other = new Client(port);
    other.socket.write(get("/n/other"));
    expect(await other.read(1)).toEqual(["<other>"]);
    expect(started).toBeLessThan(LENGTH);

    let length = 0;
    client.socket.on("data", (part: string) => (length += part.length)).resume();
    const bodies = (): Array<string> =>
      client.text
        .split("HTTP/1.1 200 OK\r\n")
        .slice(1)
        .map((answer) => answer.slice(answer.indexOf("\r\n\r\n") + 4));
    const whole = (): boolean => bodies()[LENGTH - 1]?.length === 256 * 1024;
    while (length < LENGTH * 256 * 1024 || !whole()) await delay(5);
    expect(bodies().every((body, n) => body === large(n))).toBe(true);
    expect(started).toBe(LENGTH + 1);
    // The connection goes on, read as before.
    client.text = "";
    client.socket.write(many(100));
    expect(await client.read(100)).toEqual(answers(100));
    expect(warnings).toEqual([]);
  });

  it("starts no more once the client has left", async () => {
    await start();
    const client = await unread();
    const before = started;
    client.socket.destroy();
    await delay(100);
    expect(started).toBe(before);
  });

  it("stops within its time while a client reads nothing", async () => {
    await start({ timeout: 500 });
    await unread();
    const begun = performance.now();
    await app.stop();
    expect(performance.now() - begun).toBeLessThan(5000); // 10 seconds when nothing is set
  });
});

it("reads an upload between such requests to its end", async () => {
  await start();
  const client = new Client(port);
  const length = 1024 * 1024;
  client.socket.write(many(100));
  client.socket.write(`POST /upload HTTP/1.1\r\nHost: a\r\nContent-Length: ${length}\r\n\r\n`);
  client.socket.write(Buffer.alloc(length, 97));
  client.socket.write(many(100, "/n", 100));
  expect(await client.read(201)).toEqual([...answers(100), `<${length}>`, ...answers(100, 100)]);
});

it("sends streamed answers whole and in order, without a warning", async () => {
  await start();
  const client = new Client(port);
  client.socket.write(many(200, "/stream"));
  expect(await client.read(200)).toEqual(answers(200));
  expect(warnings).toEqual([]);
});

it.each([3, 100])(
  "ends the connection after answer %i if its request asks for it",
  async (last) => {
    await start();
    const client = new Client(port);
    client.socket.write(many(last - 1) + get(`/n/${last - 1}`, "Connection: close\r\n"));
    await client.closed;
    expect(client.bodies).toEqual(answers(last));
    expect(client.text.match(/^connection: close/gim)).toHaveLength(1);
  },
);

it("still starts the waiting ones after handlers that throw", async () => {
  await start();
  const client = new Client(port);
  client.socket.write(many(300, "/throw"));
  expect(await client.read(200)).toEqual(answers(300).filter((_, n) => n % 3 !== 0));
  expect(client.text.match(/HTTP\/1\.1 \d+/g)).toEqual(
    numbers(300).map((n) => `HTTP/1.1 ${n % 3 === 0 ? 500 : 200}`),
  );
});

it("starts none of the waiting ones once the client has left, and serves the others", async () => {
  await start();
  const client = new Client(port);
  client.socket.write(get("/leave") + many(999));
  await client.closed;
  await delay(50);
  expect(started).toBeLessThanOrEqual(BOUND + 1);
  const other = new Client(port);
  other.socket.write(many(100));
  expect(await other.read(100)).toEqual(answers(100));
});

it.each([0, 10, 100])("hands over an upgraded connection after %i requests", async (length) => {
  await start();
  server.on("upgrade", (_req, socket) => {
    socket.on("error", () => undefined).on("data", (part) => socket.write(part));
    socket.write("HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: x\r\n\r\n");
  });
  const client = new Client(port);
  client.socket.write(many(length) + get("/", "Connection: Upgrade\r\nUpgrade: x\r\n"));
  while (!client.text.includes(" 101 ")) await delay(5);
  client.socket.write("<hello>");
  await client.read(length + 1);
  expect(client.bodies).toContain("<hello>");
});

it("keeps AsyncLocalStorage and what is created for a request apart", async () => {
  await start();
  const all = [new Client(port), new Client(port)];
  all.forEach((client, index) => client.socket.write(many(300, "/scope", index * 1000)));
  for (const [index, client] of all.entries()) {
    expect(await client.read(300)).toEqual(
      numbers(300, index * 1000).map((n) => `<${n} undefined ${n} ${n}>`),
    );
  }
});

describe("a stop while requests wait", () => {
  it("keeps to its time when they are never answered", async () => {
    await start({ timeout: 500 });
    const client = new Client(port);
    client.socket.write(many(500, "/never").replace(/never\/\d+/g, "never"));
    while (started === 0) await nextTurn();
    const begun = performance.now();
    await app.stop();
    await client.closed;
    expect(performance.now() - begun).toBeLessThan(5000); // 10 seconds when nothing is set
    expect(client.text).toBe("");
  });

  it("answers all of them on SIGTERM, then runs the hooks and ends with 0", () => {
    const source = `
import { AppExpress, controller, Get, param } from "@expressots/adapter-express";
import { CreateModule } from "@expressots/core";
import * as fs from "node:fs";
import * as net from "node:net";
let read = 0, started = 0, atSignal = 0, text = "";
@controller("/") class Home {
  @Get("/:n") async home(@param("n") n: string) {
    started++;
    await new Promise((resolve) => setTimeout(resolve, 20));
    return "<" + n + ">";
  }
}
class App extends AppExpress {
  modules = this.configContainer([CreateModule([Home])]);
  async serverShutdown() {
    await new Promise((resolve) => setTimeout(resolve, 100));
    fs.writeFileSync("results.json", JSON.stringify({ bodies: text.match(/<\\d+>/g), atSignal }));
  }
}
(async () => {
  const app = new App();
  // Ample time: a request that is cut off is no answer.
  await app.listen(0, undefined, { shutdown: { timeout: 50_000 } });
  process.once("SIGTERM", () => (atSignal = started));
  // Once all are read: the first one read during a stop is the connection's last.
  (await app.getHttpServer()).on("request", () => {
    if (++read < 1000) return;
    // Windows has no signals, and process.kill() ends the process there. A
    // signal comes between two turns, never inside a request.
    if (process.platform === "win32") setImmediate(() => process.emit("SIGTERM", "SIGTERM"));
    else process.kill(process.pid, "SIGTERM");
  });
  const socket = net.connect(await app.getPort(), "127.0.0.1");
  socket.on("data", (part) => (text += part)).on("error", () => undefined);
  socket.write(Array.from({ length: 1000 }, (_, n) => "GET /" + n + " HTTP/1.1\\r\\nHost: a\\r\\n\\r\\n").join(""));
})();`;
    const { status, results, stdout, stderr } = runApplication({
      files: { "main.cjs": compileApplication(source, ts.ModuleKind.CommonJS) },
      command: ["main.cjs"],
      env: { NO_COLOR: "1", NODE_ENV: "production" },
    });
    if (!results) throw new Error(stdout + stderr);
    const { bodies, atSignal } = results as { bodies: Array<string>; atSignal: number };
    expect(bodies).toEqual(answers(1000));
    if (process.platform !== "win32") expect(atSignal).toBeLessThan(1000);
    expect(status).toBe(0);
  });
});

describe("behind a v5 application in serve()", () => {
  // Core brings micro along and has it built, as in trust-proxy.spec.ts.
  type V5 = {
    get(path: string, handler: (_: unknown, ctx: { params: { n: string } }) => string): V5;
  };
  const v5 = jest.requireActual<{ micro(): V5 }>("../../../micro/lib/cjs/index.js");
  const node = jest.requireActual<{
    serve(app: V5, options: object): Promise<Server>;
    toNodeHandler(app: V5, options: object): RequestListener;
  }>("../../../micro/lib/cjs/node/index.js");
  /** A second copy of the file, as micro has one. */
  const outer = ((): typeof inTurns => {
    let copy: typeof inTurns;
    jest.isolateModules(() => (copy = jest.requireActual("./express-utils/turns").inTurns));
    return copy;
  })();

  it.each<[string, (half: V5, fallback: RequestListener) => Promise<Server>]>([
    ["serve()", (half, fallback) => node.serve(half, { port: 0, fallback })],
    [
      "a listener in turns around another one in turns",
      async (half, fallback) => {
        const handler = node.toNodeHandler(half, { fallback: inTurns(fallback) });
        const both = createServer(outer(handler));
        await new Promise<void>((resolve) => both.listen(0, resolve));
        return both;
      },
    ],
  ])("%s answers 200 requests at once in order, none twice", async (_name, open) => {
    app = new App();
    const half = v5.micro().get("/v5/:n", (_, { params }) => `<${params.n}>`);
    const both = await open(half, await app.getRequestListener());
    try {
      const client = new Client((both.address() as net.AddressInfo).port);
      const mixed = (from: number): string =>
        numbers(200, from)
          .map((n) => get(n % 3 === 0 ? `/v5/${n}` : `/n/${n}`))
          .join("");
      client.socket.write(mixed(0));
      expect(await client.read(200)).toEqual(answers(200));
      client.socket.write(mixed(200));
      expect(await client.read(400)).toEqual(answers(400));
      // Those of v4.
      expect(started).toBe(numbers(400).filter((n) => n % 3 !== 0).length);
      client.socket.destroy();
    } finally {
      await new Promise((resolve) => both.close(resolve));
    }
  });
});
