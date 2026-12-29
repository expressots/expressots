/**
 * Many requests at once on one connection: all are answered, in order, and the
 * other connections are served in between. Seen from the socket, with light
 * requests and with full ones.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { spawn } from "node:child_process";
import {
  createServer,
  get,
  IncomingMessage,
  type RequestListener,
  type Server,
  ServerResponse,
} from "node:http";
import { connect, Socket, type AddressInfo } from "node:net";
import { join } from "node:path";
import { within } from "../../../../scripts/test-support/child-process";
import { micro, type MicroApp } from "../micro";
import { rateLimit, serve, toNodeHandler, type NodeHandlerOptions } from "./index";
import { BOUND, inTurns, MOST_KEPT } from "./turns";

/** Several times what a connection gets in a turn, and still one piece from the socket. */
const MANY = 5 * BOUND;

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const numbers = (length: number): Array<number> => Array.from({ length }, (_, i) => i);
const ask = (path: string, headers = "", method = "GET"): string =>
  `${method} ${path} HTTP/1.1\r\nHost: a\r\n${headers}\r\n`;

let current = 0;
/** Until it is so. Jest's own limit is the only one. */
async function until(met: () => boolean): Promise<void> {
  const test = current;
  while (test === current && !met()) await wait(5);
}

/** A connection to the server, and what came back on it. */
class Client {
  readonly socket: Socket;
  received = "";
  closed = false;
  constructor(server: Server) {
    this.socket = connect({ port: (server.address() as AddressInfo).port, host: "127.0.0.1" });
    this.socket.setEncoding("latin1");
    this.socket.on("data", (chunk: string) => (this.received += chunk));
    this.socket.on("error", () => undefined);
    this.socket.on("close", () => (this.closed = true));
  }
  /** The statuses of the answers so far. */
  get statuses(): Array<number> {
    return [...this.received.matchAll(/HTTP\/1\.1 (\d{3}) /g)].map(([, status]) => Number(status));
  }
  /** The numbers the answers' bodies carry, as `<n>`. */
  get answers(): Array<number> {
    return [...this.received.matchAll(/<(\d+)>/g)].map(([, n]) => Number(n));
  }
}

describe.each([
  ["light", true],
  ["full", false],
])("many requests at once on a connection, with %s objects", (_mode, lightweight) => {
  let server: Server;
  let clients: Array<Client>;
  /** The requests that reached a handler. */
  let handled: Array<number>;
  let warnings: Array<string>;
  const warned = (warning: Error): void => void warnings.push(warning.name);

  const listen = async (listener: RequestListener): Promise<void> => {
    server = createServer(listener);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  };
  const serving = (app: MicroApp, options: NodeHandlerOptions = {}): Promise<void> =>
    listen(toNodeHandler(app, { lightweight, ...options }));
  /** By `serve()`, whose server the other tests make themselves. */
  const served = async (app: MicroApp): Promise<void> => {
    const local = { port: 0, hostname: "127.0.0.1", studio: false, shutdown: false } as const;
    server = await serve(app, { ...local, lightweight });
  };
  const client = (): Client => {
    const made = new Client(server);
    clients.push(made);
    return made;
  };
  /** Answers with the request's number: at once, later, or as a stream. */
  const application = (): MicroApp =>
    micro()
      .get("/now/:n", (_, { params }) => {
        handled.push(Number(params.n));
        return `<${params.n}>`;
      })
      .get("/later/:n", async (_, { params }) => {
        handled.push(Number(params.n));
        await wait(Number(params.n) % 7);
        return `<${params.n}>`;
      })
      .get("/stream/:n", async (_, { params }) => {
        await wait(Number(params.n) % 3);
        const parts = [`<${params.n}>`, "and", "more"].map((part) =>
          new TextEncoder().encode(part),
        );
        return new Response(
          new ReadableStream({
            pull: (controller): void => {
              const part = parts.shift();
              if (part) controller.enqueue(part);
              else controller.close();
            },
          }),
        );
      });

  beforeEach(() => {
    clients = [];
    handled = [];
    warnings = [];
    process.on("warning", warned);
  });
  afterEach(async () => {
    current += 1;
    process.off("warning", warned);
    for (const { socket } of clients) socket.destroy();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });

  describe.each(["now", "later", "stream"])("answered %s", (kind) => {
    it.each([16, 64, MANY])("answers %i in order, and keeps the connection", async (count) => {
      await serving(application());
      const one = client();
      // Twice: the second time the connection has been in line before.
      for (const round of [1, 2]) {
        one.socket.write(
          numbers(count)
            .map((n) => ask(`/${kind}/${n}`))
            .join(""),
        );
        await until(() => one.answers.length >= round * count);
      }
      expect(one.answers).toEqual([...numbers(count), ...numbers(count)]);
      expect(new Set(one.statuses)).toEqual(new Set([200]));
      one.socket.write(ask(`/${kind}/7`));
      await until(() => one.answers.length > 2 * count);
      expect(one.closed).toBe(false);
      expect(warnings).toEqual([]);
    });
  });

  it.each([
    ["serve()", served],
    ["toNodeHandler()", serving],
  ])("serves another connection before the rest of them, with %s", async (_name, start) => {
    let before = -1;
    const app = application().get("/other", () => {
      before = handled.length;
      return "other";
    });
    await start(app);
    const [one, other] = [client(), client()];
    // Both are connected and have been answered, so both are read in the same turn.
    for (const { socket } of [one, other]) socket.write(ask("/now/0"));
    await until(() => one.answers.length + other.answers.length === 2);
    handled = [];
    one.socket.write(
      numbers(1500)
        .map((n) => ask(`/now/${n}`))
        .join(""),
    );
    other.socket.write(ask("/other"));
    await until(() => before >= 0 && one.answers.length === 1501);
    expect(before).toBeLessThan(1500);
    expect(handled).toEqual(numbers(1500));
  });

  it("starts so many in a turn of the event loop, also while the first has no answer", async () => {
    let answer: (() => void) | undefined;
    const first = new Promise<void>((resolve) => (answer = resolve));
    let turn = 0;
    const started = new Map<number, number>();
    const app = application()
      .get("/first", async () => {
        await first;
        return "<0>";
      })
      .get("/count/:n", (_, { params }) => {
        handled.push(Number(params.n));
        started.set(turn, (started.get(turn) ?? 0) + 1);
        return `<${params.n}>`;
      });
    await serving(app);
    let counting = setImmediate(function next() {
      turn += 1;
      counting = setImmediate(next);
    });
    const one = client();
    one.socket.write(
      ask("/first") +
        numbers(2000)
          .map((n) => ask(`/count/${n}`))
          .join(""),
    );
    await until(() => handled.length === 2000);
    clearImmediate(counting);
    expect(Math.max(...started.values())).toBeLessThanOrEqual(BOUND);
    expect(one.answers).toEqual([]);
    answer?.();
    await until(() => one.answers.length === 2001);
    expect(one.answers).toEqual([0, ...numbers(2000)]);
    expect(handled).toEqual(numbers(2000));
    expect(warnings).toEqual([]);
  });

  it("answers all to a client that then ends its side", async () => {
    await serving(application());
    for (const count of [200, 1500]) {
      const one = client();
      await new Promise((resolve) => one.socket.once("connect", resolve));
      one.socket.end(
        numbers(count)
          .map((n) => ask(`/now/${n}`))
          .join(""),
      );
      await until(() => one.closed);
      expect(one.answers).toEqual(numbers(count));
    }
  });

  it("gives each body to its own request, also one that comes in pieces", async () => {
    const app = micro().post("/", async (request) => `<${await request.text()}>`);
    await serving(app);
    const one = client();
    const post = (n: number): string =>
      ask("/", `Content-Length: ${String(n).length}\r\n`, "POST") + String(n);
    const all = numbers(MANY).map(post).join("");
    one.socket.write(all.slice(0, -2));
    await wait(50);
    one.socket.write(all.slice(-2) + post(MANY));
    await until(() => one.answers.length > MANY);
    expect(one.answers).toEqual(numbers(MANY + 1));
  });

  it("answers those before and after a body nobody reads, and one over the limit", async () => {
    const app = application()
      .post("/unread", () => "unread")
      .post("/small", (_, ctx) => ctx.body());
    await serving(app);
    const one = client();
    const some = numbers(MANY)
      .map((n) => ask(`/now/${n}`))
      .join("");
    const text = "x".repeat(5000);
    const post = (path: string): string =>
      ask(path, `Content-Type: text/plain\r\nContent-Length: ${text.length}\r\n`, "POST") + text;
    one.socket.write(some + post("/unread") + some);
    await until(() => one.answers.length === 2 * MANY);
    expect(one.received).toContain("unread");
    expect(one.answers).toEqual([...numbers(MANY), ...numbers(MANY)]);
    // Declared far over the limit: the answer is sent, and the connection ends.
    one.socket.write(
      some +
        ask("/small", "Content-Type: application/json\r\nContent-Length: 99999999\r\n", "POST"),
    );
    await until(() => one.closed);
    expect(one.answers).toHaveLength(3 * MANY);
    expect(one.statuses.at(-1)).toBe(413);
  });

  it("ends the connection after an answer that says so, and no later one is sent", async () => {
    const app = application().get("/last/:n", (_, { params }) => {
      return new Response(`<${params.n}>`, { headers: { connection: "close" } });
    });
    await serving(app);
    const one = client();
    const at = BOUND + 10;
    one.socket.write(
      numbers(MANY)
        .map((n) => ask(n === at ? `/last/${n}` : `/now/${n}`))
        .join(""),
    );
    await until(() => one.closed);
    expect(one.answers).toEqual(numbers(at + 1));
    // What was still in line then has not run.
    expect(handled.length).toBeLessThan(MANY);
  });

  it("answers all before a request with Connection: close, and that one", async () => {
    await serving(application());
    const one = client();
    one.socket.write(
      numbers(MANY)
        .map((n) => ask(`/later/${n}`))
        .join("") + ask(`/later/${MANY}`, "Connection: close\r\n"),
    );
    await until(() => one.closed);
    expect(one.answers).toEqual(numbers(MANY + 1));
  });

  it("answers HEAD without a body, and the next request after it", async () => {
    await serving(application());
    const one = client();
    one.socket.write(
      numbers(MANY)
        .map((n) => ask(`/now/${n}`, "", n % 2 ? "HEAD" : "GET"))
        .join(""),
    );
    await until(() => one.statuses.length === MANY);
    await until(() => one.answers.length === MANY / 2);
    expect(one.answers).toEqual(numbers(MANY / 2).map((n) => 2 * n));
  });

  it("runs no handler for a client that has left", async () => {
    let accepted: Socket | undefined;
    const app = application().get("/leave", () => {
      accepted?.destroy();
      return "";
    });
    await serving(app);
    server.once("connection", (socket) => (accepted = socket));
    const one = client();
    one.socket.write(
      ask("/leave") +
        numbers(MANY)
          .map((n) => ask(`/now/${n}`))
          .join(""),
    );
    await until(() => one.closed);
    await wait(50);
    // Those of the same turn at most.
    expect(handled.length).toBeLessThanOrEqual(BOUND);
  });

  it("notices that a client leaves while an answer before the others is open", async () => {
    const app = application().get("/events", () => new Response(new ReadableStream({})));
    await serving(app);
    const open = (): Promise<number> =>
      new Promise((resolve) => server.getConnections((_, count) => resolve(count)));
    for (const count of [BOUND, MANY, 500]) {
      for (const leave of ["end", "resetAndDestroy"] as const) {
        handled = [];
        const one = client();
        one.socket.write(ask("/events") + ask("/now/1").repeat(count));
        await until(() => handled.length === count);
        one.socket[leave]();
        let left = 1;
        while (left > 0) {
          await wait(5);
          left = await open();
        }
      }
    }
  });

  it("reads no more from a connection while some of its requests wait", async () => {
    let accepted: Socket | undefined;
    const request = ask("/read", `X-Long: ${"a".repeat(400)}\r\n`);
    let ahead = 0;
    const app = micro().get("/read", () => {
      handled.push(1);
      const read = Number(accepted?.bytesRead) - handled.length * request.length;
      ahead = Math.max(ahead, read);
      return "<1>";
    });
    await serving(app);
    server.once("connection", (socket) => (accepted = socket));
    const one = client();
    one.socket.write(request.repeat(3000));
    await until(() => handled.length === 3000);
    // One piece from the socket, of at most 64 KiB, and the end of the one before it.
    expect(ahead).toBeLessThan(2 * 65_536);
    await until(() => one.statuses.length === 3000);
  });

  describe("with answers that wait to be sent", () => {
    const SIZE = 100_000;
    const large = (n: number): string => `<${n}>`.padEnd(SIZE, String.fromCharCode(97 + (n % 26)));
    let responses: Array<ServerResponse>;
    /** Ends the wait of the first answer in "behind". */
    let answer: () => void;

    /** At once, later, as a stream, or behind a first one that takes its time. */
    const opened = async (): Promise<void> => {
      responses = [];
      const first = new Promise<void>((resolve) => (answer = resolve));
      const body = (n: string): string => {
        handled.push(Number(n));
        return large(Number(n));
      };
      const app = application()
        .get("/large-now/:n", (_, { params }) => body(params.n))
        .get("/large-later/:n", async (_, { params }) => {
          const text = body(params.n);
          await wait(20);
          return text;
        })
        .get("/large-stream/:n", (_, { params }) => {
          const bytes = new TextEncoder().encode(body(params.n));
          const stream = new ReadableStream({
            pull: (controller): void => {
              controller.enqueue(bytes);
              controller.close();
            },
          });
          return new Response(stream, { headers: { "content-length": String(SIZE) } });
        })
        .get("/large-behind/:n", async (_, { params }) => {
          const text = body(params.n);
          if (params.n === "0") await first;
          return text;
        });
      await serving(app);
      server.prependListener("request", (_req, res) => responses.push(res));
    };
    /** How much of the answers is kept until their turn. */
    const kept = (): number => {
      let length = 0;
      for (const res of responses) {
        if (res.socket !== null) continue;
        const { outputData } = res as unknown as { outputData: Array<{ data: string | Buffer }> };
        for (const { data } of outputData) length += data.length;
      }
      return length;
    };
    /** Not one that Node has sent, which is destroyed as well. */
    const dropped = (res: ServerResponse): boolean => res.destroyed && !res.writableFinished;
    const askFor = (kind: string, count: number): string =>
      numbers(count)
        .map((n) => ask(`/large-${kind}/${n}`))
        .join("");
    /** A client that has not read yet. */
    const unread = (kind: string, count: number): Client => {
      const one = client();
      one.socket.pause();
      one.socket.write(askFor(kind, count));
      return one;
    };
    const bodies = (one: Client): Array<string> =>
      one.received
        .split("HTTP/1.1 200 OK\r\n")
        .slice(1)
        .map((text) => text.slice(text.indexOf("\r\n\r\n") + 4));
    /** That many bytes at least, the heads not counted. */
    const read = async (one: Client, count: number): Promise<void> => {
      await until(() => one.received.length >= count * SIZE);
      await until(() => bodies(one)[count - 1]?.length === SIZE);
    };
    const expectWhole = (one: Client): void => {
      const all = bodies(one);
      expect(all.findIndex((body, n) => body !== large(n))).toBe(-1);
    };

    it.each(["now", "later", "stream", "behind"])(
      "keeps a bounded amount, sends the one under way and closes, %s",
      async (kind) => {
        await opened();
        const one = unread(kind, 1000);
        let most = 0;
        await until(() => {
          most = Math.max(most, kept());
          return responses.some(dropped);
        });
        // No handler starts any more, and what those under way answer is not kept.
        const begun = handled.length;
        const other = client();
        other.socket.write(ask("/now/7"));
        await until(() => other.answers.length === 1);
        await wait(50);
        expect(handled).toHaveLength(begun + 1);
        expect(most).toBeLessThanOrEqual(MOST_KEPT);
        expect(kept()).toBe(0);

        answer();
        one.socket.resume();
        await until(() => one.closed);
        expect(bodies(one).length).toBeGreaterThan(0);
        expectWhole(one);
      },
      30_000,
    );

    const headers = { "content-length": String(SIZE) };
    it.each<[string, () => unknown]>([
      ["a string", (): unknown => large(1)],
      ["bytes", (): unknown => new Response(Buffer.from(large(1)), { headers })],
      [
        "a stream",
        (): unknown => {
          const pieces = Buffer.from(large(1));
          let at = 0;
          const stream = new ReadableStream({
            pull: async (controller): Promise<void> => {
              await new Promise(setImmediate);
              controller.enqueue(new Uint8Array(pieces.subarray(at, (at += SIZE / 10))));
              if (at === SIZE) controller.close();
            },
          });
          return new Response(stream, { headers });
        },
      ],
    ])("sends the answer under way that is written last, %s", async (_kind, last) => {
      responses = [];
      const waited: Array<boolean> = [];
      const written = new Promise<void>((resolve) => (answer = resolve));
      const app = micro().get("/:n", async (_, { params }) => {
        if (params.n === "0") return large(0);
        if (params.n !== "1") return "a".repeat(MOST_KEPT / 2);
        await written;
        return last();
      });
      await serving(app);
      server.prependListener("request", (_req, res) => {
        responses.push(res);
        waited.push(res.socket === null);
      });
      const one = client();
      one.socket.write(ask("/0") + ask("/1"));
      await until(() => responses.length === 2 && responses[1].socket !== null);
      expect(waited).toEqual([false, true]);
      one.socket.write(ask("/2") + ask("/3") + ask("/4"));
      await until(() => responses.some(dropped));

      answer();
      await until(() => one.closed);
      expect(bodies(one)).toHaveLength(2);
      expectWhole(one);
    });

    it.each(["now", "later", "stream", "behind"])(
      "sends all to a client that reads them late, whole and in order, %s",
      async (kind) => {
        await opened();
        const count = 150;
        const one = unread(kind, count);
        await until(() => handled.length === count);
        // The system has taken some of them.
        await until(() => kept() > 20 * SIZE);
        answer();
        one.socket.resume();
        await read(one, count);
        expectWhole(one);
        // The connection goes on, and its count is as before.
        one.received = "";
        one.socket.write(askFor(kind, count));
        await read(one, count);
        expectWhole(one);
        expect(kept()).toBe(0);
        expect(one.closed).toBe(false);
        expect(warnings).toEqual([]);
      },
      30_000,
    );
  });

  describe("behind middleware that is asynchronous", () => {
    /** `before` gets each request first, with its number, and hands it on by `next`. */
    const behind = (
      before: (n: number, res: ServerResponse, next: () => void) => void,
    ): Promise<void> => {
      const handler = toNodeHandler(application(), { lightweight });
      return listen((req, res) => {
        before(Number(req.url?.split("/")[2]), res, () => handler(req, res));
      });
    };
    const askAll = async (kind: string): Promise<Client> => {
      const one = client();
      const requests = numbers(MANY).map((n) => ask(`/${kind}/${n}`));
      one.socket.write(requests.join(""));
      await until(() => one.answers.length === MANY);
      expect(one.answers).toEqual(numbers(MANY));
      // The connection goes on, with as many places as before.
      one.socket.write(requests.join(""));
      await until(() => one.answers.length === 2 * MANY);
      expect(one.answers.slice(MANY)).toEqual(numbers(MANY));
      expect(one.closed).toBe(false);
      return one;
    };

    it.each(["now", "later"])("answers all where it holds some up, %s", async (kind) => {
      await behind((n, _res, next) => void setTimeout(next, (n * 7) % 5));
      await askAll(kind);
    });

    it("starts all of them although the first has no answer", async () => {
      let answer: (() => void) | undefined;
      await behind((n, res, next) => {
        if (n === 0) answer = (): void => void res.end("<0>");
        else setTimeout(next, (n * 7) % 5);
      });
      const one = client();
      one.socket.write(
        numbers(500)
          .map((n) => ask(`/now/${n}`))
          .join(""),
      );
      await until(() => handled.length === 499);
      expect(one.answers).toEqual([]);
      answer?.();
      await until(() => one.answers.length === 500);
      expect(one.answers).toEqual(numbers(500));
    });

    // The last one comes just when a turn has started all it may, and nothing else waits.
    it("reads on where an answer hands on the request after it", async () => {
      const last = 2 * BOUND + 1;
      let go: (() => void) | undefined;
      const answer = inTurns((req, res) => {
        const n = Number(req.url?.slice(1));
        res.end(`<${n}>`);
        if (n === last - 1) go?.();
      });
      await listen((req, res) => {
        if (req.url === `/${last}`) go = (): void => answer(req, res);
        else answer(req, res);
      });
      const one = client();
      one.socket.write(
        numbers(last + 1)
          .map((n) => ask(`/${n}`))
          .join(""),
      );
      await until(() => one.answers.length === last + 1);
      one.socket.write(ask(`/${last + 1}`));
      await until(() => one.answers.length === last + 2);
      expect(one.answers).toEqual(numbers(last + 2));
    });

    it.each(["now", "later"])("answers all that come in the reverse order, %s", async (kind) => {
      let held: Array<() => void> = [];
      await behind((_n, _res, next) => {
        if (held.push(next) < MANY) return;
        const all = held.reverse();
        held = [];
        for (const go of all) go();
      });
      await askAll(kind);
    });

    it("answers all where it answers some itself", async () => {
      await behind((n, res, next) => {
        const answers = n % 3 === 0;
        setTimeout(() => (answers ? res.end(`<${n}>`) : next()), (n * 7) % 5);
      });
      await askAll("later");
      expect(handled.some((n) => n % 3 === 0)).toBe(false);
    });

    it("answers all where it answers some that wait, whose handler does not run", async () => {
      await behind((n, res, next) => {
        next();
        if (n >= 2 * BOUND && n < 4 * BOUND) res.end(`<${n}>`);
      });
      await askAll("later");
      expect(handled.some((n) => n >= 2 * BOUND && n < 4 * BOUND)).toBe(false);
    });
  });

  it.each(["data", "readable"])(
    "leaves the socket to an upgrade after requests that wait, read by '%s'",
    async (event) => {
      for (const count of [2 * BOUND, 10 * BOUND]) {
        await serving(application());
        let got = "";
        server.on("upgrade", (_req, socket: Socket) => {
          socket.on("error", () => undefined).on("end", () => socket.end());
          if (event === "data") socket.on("data", (chunk) => (got += chunk));
          else socket.on("readable", () => (got += socket.read() ?? ""));
        });
        const one = client();
        one.socket.write(
          numbers(count)
            .map((n) => ask(`/later/${n}`))
            .join("") + ask("/", "Connection: Upgrade\r\nUpgrade: other\r\n"),
        );
        await until(() => handled.length > 0);
        one.socket.write("early");
        await until(() => got === "early");
        await until(() => one.answers.length === count);
        expect(one.answers).toEqual(numbers(count));
        one.socket.write(" late");
        await until(() => got === "early late");
        one.socket.destroy();
        if (count === 2 * BOUND) {
          server.closeAllConnections();
          await new Promise((resolve) => server.close(resolve));
        }
        handled = [];
      }
    },
  );

  it("counts each request once for rateLimit()", async () => {
    const app = micro().use(rateLimit({ max: 100, windowMs: 3_600_000 }));
    app.get("/now/:n", (_, { params }) => `<${params.n}>`);
    await serving(app);
    const one = client();
    one.socket.write(
      numbers(MANY)
        .map((n) => ask(`/now/${n}`))
        .join(""),
    );
    await until(() => one.statuses.length === MANY);
    expect(one.answers).toEqual(numbers(100));
    expect(one.statuses.filter((status) => status === 429)).toHaveLength(MANY - 100);
  });

  it("hands each to the fallback, also where that is another application", async () => {
    const inner = toNodeHandler(application(), { lightweight });
    // Later, so that others have been taken since.
    const app = micro().use(async (_request, _ctx, next) => {
      await wait(1);
      return next();
    });
    await serving(app, { fallback: inner });
    const one = client();
    one.socket.write(
      numbers(MANY)
        .map((n) => ask(`/later/${n}`))
        .join(""),
    );
    await until(() => one.answers.length === MANY);
    expect(one.answers).toEqual(numbers(MANY));
    expect(handled).toEqual(numbers(MANY));
    expect(warnings).toEqual([]);
  });

  it("does the work given to waitUntil() for each", async () => {
    const done: Array<number> = [];
    const app = micro().get("/:n", (_, ctx) => {
      ctx.waitUntil(wait(1).then(() => done.push(Number(ctx.params.n))));
      return `<${ctx.params.n}>`;
    });
    await served(app);
    const one = client();
    one.socket.write(
      numbers(MANY)
        .map((n) => ask(`/${n}`))
        .join(""),
    );
    await until(() => one.answers.length === MANY && done.length === MANY);
    expect(done.sort((a, b) => a - b)).toEqual(numbers(MANY));
  });
});

it("runs each request that a test makes on one socket of its own", async () => {
  const socket = new Socket();
  let ran = 0;
  const listener = inTurns((_req, res) => {
    ran += 1;
    res.end("ok");
  });
  for (let i = 0; i < 100; i += 1) {
    const req = new IncomingMessage(socket);
    listener(req, new ServerResponse(req));
  }
  current += 1;
  await until(() => ran === 100);
  socket.destroy();
});

it.each([5, 20, 100])(
  "sends all of %i answers to a client that has ended its side",
  async (count) => {
    const server = createServer(
      inTurns((req, res) => void res.end(`<${Number(req.url?.slice(1))}>`.padEnd(100_000, "a"))),
    );
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    current += 1;
    const one = new Client(server);
    one.socket.end(
      numbers(count)
        .map((n) => ask(`/${n}`))
        .join(""),
    );
    await until(() => one.closed);
    expect(one.answers).toEqual(numbers(count));
    expect(one.received.length).toBeGreaterThan(count * 100_000);
    await new Promise((resolve) => server.close(resolve));
  },
  30_000,
);

it("says once that it closed a connection, and with which limit", async () => {
  let fresh: typeof inTurns | undefined;
  jest.isolateModules(() => ({ inTurns: fresh } = jest.requireActual("./turns")));
  const warn = jest.spyOn(process, "emitWarning").mockImplementation(() => undefined);
  const server = createServer(fresh?.((_req, res) => void res.end("a".repeat(MOST_KEPT / 2))));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  current += 1;
  for (const _ of [1, 2]) {
    const one = new Client(server);
    one.socket.write(ask("/").repeat(4));
    await until(() => one.closed);
    expect(one.statuses).toEqual([200]);
  }
  const said = warn.mock.calls.map(([message]) => message);
  warn.mockRestore();
  expect(said).toEqual([expect.stringMatching(/^A connection was closed.* 16 MiB /)]);
  await new Promise((resolve) => server.close(resolve));
}, 30_000);

describe("a request that waited", () => {
  it("sees its own AsyncLocalStorage, where each request has one", async () => {
    const storage = new AsyncLocalStorage<string>();
    const wrong: Array<string> = [];
    let ran = 0;
    const listener = inTurns((req, res) => {
      const before = storage.getStore();
      setTimeout(() => {
        ran += 1;
        const url = String(req.url);
        if (before !== url || storage.getStore() !== url) wrong.push(url);
        res.end("ok");
      }, 1);
    });
    const server = createServer((req, res) =>
      storage.run(String(req.url), () => listener(req, res)),
    );
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as AddressInfo;
    const socket = connect(port, "127.0.0.1").on("error", () => undefined);
    socket.write(
      numbers(MANY)
        .map((n) => ask(`/${n}`))
        .join(""),
    );
    current += 1;
    await until(() => ran === MANY);
    expect(wrong).toEqual([]);
    socket.destroy();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });

  it("does not see what an earlier one put into its AsyncLocalStorage", async () => {
    const storage = new AsyncLocalStorage<string>();
    const seen: Array<string | undefined> = [];
    const server = createServer(
      inTurns((_req, res) => {
        seen.push(storage.getStore());
        // After the event of its request, as a handler that awaits something does.
        setImmediate(() => {
          storage.enterWith("another's");
          res.end("ok");
        });
      }),
    );
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as AddressInfo;
    const socket = connect(port, "127.0.0.1").on("error", () => undefined);
    socket.write(ask("/").repeat(MANY));
    current += 1;
    await until(() => seen.length === MANY);
    expect(new Set(seen)).toEqual(new Set([undefined]));
    // One that comes alone goes the short way.
    await new Promise((resolve) => get({ port, host: "127.0.0.1", agent: false }, resolve));
    socket.destroy();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });
});

it("starts the rest after a handler that throws, where the process goes on", async () => {
  // In a process of its own, as Jest listens for what nobody catches.
  const turns = JSON.stringify(join(__dirname, "../../lib/cjs/node/turns.js"));
  const script = `
    const { createServer } = require("node:http"); const { connect } = require("node:net");
    process.on("uncaughtException", (error) => console.log(error.message));
    const server = createServer(require(${turns}).inTurns((req, res) => {
      res.end("ok");
      if (req.url === "/throw") throw new Error("thrown"); }));
    server.listen(0, "127.0.0.1", () => {
      let received = ""; let answers = 0;
      const ask = (path) => "GET " + path + " HTTP/1.1\\r\\nHost: a\\r\\n\\r\\n";
      const socket = connect(server.address().port, "127.0.0.1").on("data", (chunk) => {
        received += chunk;
        const now = received.split("200 OK").length - 1;
        if (now === answers) return;
        answers = now;
        // One more, once all have been answered: the connection is still read.
        if (now === ${MANY + 1}) socket.write(ask("/"));
        if (now === ${MANY + 2}) { console.log("all"); process.exit(); } });
      socket.write(ask("/").repeat(${BOUND + 5}) + ask("/throw") + ask("/").repeat(${MANY - BOUND - 5}));
    });`;
  const child = spawn(process.execPath, ["-e", script], { stdio: ["ignore", "pipe", "ignore"] });
  try {
    let out = "";
    child.stdout.on("data", (chunk) => (out += String(chunk)));
    current += 1;
    await within(
      child,
      15_000,
      until(() => out.includes("all")),
    );
    expect(out).toBe("thrown\nall\n");
  } finally {
    child.kill("SIGKILL");
  }
}, 20_000);

/** The built package in a process of its own, as in shutdown.spec.ts. Windows has no signal to send. */
(process.platform === "win32" ? describe.skip : describe)("a stop by SIGTERM", () => {
  const LIB = JSON.stringify(join(__dirname, "../../lib/cjs"));
  /** Send `count` requests for `/<ms>`, stop the process, and see how it ended. */
  const stopped = async (
    ms: number,
    count: number,
    timeout: number,
  ): Promise<{ answers: number; code: number | null; time: number; out: string }> => {
    const script = `
      const { micro } = require(${LIB}); const { serve } = require(${LIB} + "/node");
      const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
      const app = micro().get("/:ms", async (_, { params }) => {
        console.log("begun"); await wait(Number(params.ms)); return "ok"; });
      serve({ handler: app.handler, stop: () => console.log("stopped") },
        { port: 0, hostname: "127.0.0.1", studio: false, shutdown: { timeout: ${timeout} } })
        .then((server) => console.log("port=" + server.address().port + ";"));`;
    const child = spawn(process.execPath, ["-e", script], { stdio: ["ignore", "pipe", "ignore"] });
    try {
      let out = "";
      child.stdout.on("data", (chunk) => (out += String(chunk)));
      const ended = within(
        child,
        15_000,
        new Promise<number | null>((resolve) => child.once("close", resolve)),
      );
      current += 1;
      // A process that ends or is killed before it serves is reported by `ended`.
      await Promise.race([until(() => out.includes(";")), ended]);
      let received = "";
      const socket = connect(Number(/port=(\d+);/.exec(out)?.[1]), "127.0.0.1");
      socket.on("data", (chunk) => (received += String(chunk))).on("error", () => undefined);
      socket.write(ask(`/${ms}`).repeat(count));
      await Promise.race([until(() => out.includes("begun")), ended]);
      const since = Date.now();
      child.kill("SIGTERM");
      const code = await ended;
      const answers = received.split("HTTP/1.1 200 OK").length - 1;
      return { answers, code, time: Date.now() - since, out };
    } finally {
      child.kill("SIGKILL");
    }
  };

  it("answers the requests that wait, and ends well", async () => {
    const { answers, code, out } = await stopped(20, MANY, 8000);
    expect([answers, code]).toEqual([MANY, 0]);
    expect(out).toMatch(/stopped\n$/);
  }, 20_000);

  it("ends within its time when they take longer than that", async () => {
    const { code, time, out } = await stopped(5000, MANY, 1000);
    expect(code).toBe(1);
    expect(time).toBeLessThan(2500);
    expect(out).toMatch(/stopped\n$/);
  }, 20_000);
});
