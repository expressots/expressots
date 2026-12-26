/**
 * What becomes of the connection when a request's body is not read to its
 * end, and of the log when its client leaves. Seen from the socket, with
 * light requests and with full ones.
 */
import type { IncomingMessage, Server } from "node:http";
import { connect, type AddressInfo, type Socket } from "node:net";
import { micro, type MicroApp } from "../micro";
import { requestLog } from "../middleware";
import { serve } from "./index";

const KB = 1024;
const MB = 1024 * KB;

/** The test that runs: one that failed must not go on waiting. */
let current = 0;

/** Until it is so. Jest's own limit is the only one. */
async function until(met: () => boolean): Promise<void> {
  const test = current;
  while (test === current && !met()) await new Promise((resolve) => setTimeout(resolve, 5));
}

/** A connection to the server, and what came back on it. */
class Client {
  readonly socket: Socket;
  received = "";
  ended = false;
  closed = false;
  error: Error | undefined;

  constructor(server: Server) {
    const { port } = server.address() as AddressInfo;
    // Its own side stays open when the server ends the other one.
    this.socket = connect({ port, host: "127.0.0.1", allowHalfOpen: true });
    this.socket.setEncoding("latin1");
    this.socket.on("data", (chunk: string) => (this.received += chunk));
    this.socket.on("end", () => (this.ended = true));
    this.socket.on("error", (error) => (this.error = error));
    this.socket.on("close", () => (this.closed = true));
  }
  send(data: string | Buffer): Promise<void> {
    return new Promise((resolve) => this.socket.write(data, () => resolve()));
  }
  post(path: string, framing: string): Promise<void> {
    return this.send(
      `POST ${path} HTTP/1.1\r\nHost: a\r\nContent-Type: text/plain\r\n${framing}\r\n\r\n`,
    );
  }
  /** The statuses of the answers so far. */
  statuses(): Array<number> {
    return [...this.received.matchAll(/HTTP\/1\.1 (\d{3}) /g)].map(([, status]) => Number(status));
  }
  async next(): Promise<void> {
    await this.send("GET /next HTTP/1.1\r\nHost: a\r\n\r\n");
  }
}

const chunk = (size: number): string => `${size.toString(16)}\r\n${"x".repeat(size)}\r\n`;

describe.each([
  ["light", true],
  ["full", false],
])("a request's body, with %s objects", (_mode, lightweight) => {
  let server: Server;
  let clients: Array<Client>;
  let requests: Array<IncomingMessage>;
  let errors: jest.SpyInstance;
  const serving = async (app: MicroApp): Promise<void> => {
    app.get("/next", () => "the next answer");
    server = await serve(app, {
      port: 0,
      hostname: "127.0.0.1",
      studio: false,
      shutdown: false,
      lightweight,
    });
    server.prependListener("request", (req) => requests.push(req));
  };
  const client = (): Client => {
    const made = new Client(server);
    clients.push(made);
    return made;
  };
  beforeEach(() => {
    clients = [];
    requests = [];
    errors = jest.spyOn(console, "error").mockImplementation(() => undefined);
  });
  afterEach(async () => {
    current++;
    errors.mockRestore();
    for (const { socket } of clients) socket.destroy();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });

  /** Handlers that answer without all of the body, and the status of the answer. */
  const partial = (app = micro({ maxBodySize: 10 })): MicroApp =>
    app
      .post("/unread", () => "answered")
      .post("/later", async () => {
        await new Promise((resolve) => setImmediate(resolve));
        return "answered";
      })
      .post("/touched", (request) => (request.body ? "answered" : "no body"))
      .post("/cancelled", async (request) => {
        const reader = request.body!.getReader();
        await reader.read();
        await reader.cancel();
        return "answered";
      })
      .post("/limit", (_request, ctx) => ctx.body())
      .post("/touched-limit", (request, ctx) => (request.body ? ctx.body() : "no body"))
      .post("/copied-limit", (request, ctx) => {
        void request.clone();
        return ctx.body();
      });
  const ROUTES: Array<[string, number]> = [
    ["/unread", 200],
    ["/later", 200],
    ["/touched", 200],
    ["/cancelled", 200],
    ["/limit", 413],
    ["/touched-limit", 413],
    ["/copied-limit", 413],
  ];

  describe.each(ROUTES)("that %s does not read to its end", (path, status) => {
    it.each([100, 150 * KB])(
      "leaves the connection to the next request: %i bytes",
      async (size) => {
        await serving(partial());
        const one = client();
        await one.post(path, `Content-Length: ${size}`);
        await one.send("x".repeat(size));
        await one.next();
        await until(() => one.statuses().length === 2);
        expect(one.statuses()).toEqual([status, 200]);
        expect(one.received).not.toMatch(/^connection: close/im);
        expect(one.received).toContain("the next answer");
        expect(one.ended).toBe(false);
      },
    );

    it("ends the connection when it is large, and lets the client finish", async () => {
      await serving(partial());
      const one = client();
      await one.post(path, `Content-Length: ${3 * MB}`);
      await one.send("x".repeat(MB));
      // The answer and the end of the connection are there before the body is.
      await until(() => one.ended);
      expect(one.statuses()).toEqual([status]);
      expect(one.received).toMatch(/^connection: close\r$/im);
      await one.send("x".repeat(2 * MB));
      await until(() => one.closed || one.socket.destroyed || requests[0].socket.destroyed);
      expect(one.error).toBeUndefined();
    });

    it("ends the connection when it turns out to be large", async () => {
      await serving(partial());
      const one = client();
      await one.post(path, "Transfer-Encoding: chunked");
      for (let i = 0; i < 16; i++) await one.send(chunk(64 * KB));
      await until(() => one.ended);
      expect(one.statuses()).toEqual([status]);
      await one.send(`${chunk(64 * KB)}0\r\n\r\n`);
      await until(() => requests[0].socket.destroyed);
      expect(one.error).toBeUndefined();
    });
  });

  it("is read no further once enough was dropped, and the connection closes in time", async () => {
    const timers = jest.spyOn(global, "setTimeout");
    try {
      await serving(partial());
      const one = client();
      await one.post("/unread", `Content-Length: ${1024 * MB}`);
      const piece = Buffer.alloc(MB);
      const send = (): void => {
        if (!one.socket.destroyed) one.socket.write(piece, (error) => error ?? send());
      };
      send();
      await until(() => requests[0]?.isPaused());
      expect(requests[0].socket.bytesRead).toBeLessThan(80 * MB);
      expect(one.statuses()).toEqual([200]);
      const lingering = (): Array<unknown> | undefined =>
        timers.mock.calls.find(([, time]) => time === 30_000);
      await until(() => lingering() !== undefined);
      expect(requests[0].socket.destroyed).toBe(false);
      (lingering()![0] as () => void)();
      await until(() => one.closed);
    } finally {
      timers.mockRestore();
    }
  });

  it("is followed by no request once the connection was told to close", async () => {
    const seen: Array<string> = [];
    const app = micro();
    app.use((_request, ctx, next) => {
      seen.push(ctx.url.pathname);
      return next();
    });
    await serving(partial(app));
    const one = client();
    await one.post("/unread", `Content-Length: ${MB}`);
    await until(() => one.ended);
    await one.send("x".repeat(MB) + "GET /next HTTP/1.1\r\nHost: a\r\n\r\n");
    await until(() => requests[0].socket.destroyed);
    expect(seen).toEqual(["/unread"]);
    expect(one.statuses()).toEqual([200]);
  });

  it("can still be read by work that goes on after the answer", async () => {
    let read: string | undefined;
    const app = micro().post("/background", (request, ctx) => {
      ctx.waitUntil(request.text().then((text) => (read = text)));
      return "answered";
    });
    await serving(app);
    const one = client();
    await one.post("/background", `Content-Length: ${MB}`);
    await until(() => one.statuses().length === 1);
    await one.send("x".repeat(MB));
    await one.next();
    await until(() => one.statuses().length === 2);
    expect(read).toHaveLength(MB);
  });

  describe("that something still holds after the answer", () => {
    let held: ReadableStreamDefaultReader<Uint8Array>;
    const holding = (): MicroApp =>
      micro()
        .post("/half", async (request) => {
          held = request.body!.getReader() as typeof held;
          const { value } = await held.read();
          return `read ${value!.byteLength}`;
        })
        .post("/released", async (request) => {
          const reader = request.body!.getReader();
          await reader.read();
          reader.releaseLock();
          held = request.body!.getReader() as typeof held;
          return "answered";
        })
        .post("/unbegun", (request) => {
          held = request.body!.getReader() as typeof held;
          return "answered";
        });
    const FRAMINGS: Array<[string, string, string]> = [
      ["70,000 bytes", "Content-Length: 70000", "x".repeat(69_999)],
      ["250 KiB", `Content-Length: ${250 * KB}`, "x".repeat(250 * KB - 1)],
      ["chunks", "Transfer-Encoding: chunked", `${chunk(64 * KB).repeat(3)}0\r\n\r\n`],
    ];

    describe.each(["/half", "/released", "/unbegun"])("%s", (path) => {
      it.each(FRAMINGS)(
        "leaves the connection to the next request, and can be read to its end: %s",
        async (_name, framing, rest) => {
          await serving(holding());
          const one = client();
          await one.post(path, framing);
          await one.send(framing.startsWith("T") ? chunk(1) : "x");
          await until(() => one.statuses().length === 1);
          await one.send(rest);
          await one.next();
          await until(() => one.statuses().length === 2);
          expect(one.received).toContain("the next answer");
          expect(one.received).not.toMatch(/^connection: close/im);
          let total = path === "/unbegun" ? 0 : 1;
          for (;;) {
            const { done, value } = await held.read();
            if (done) break;
            total += value.byteLength;
          }
          expect(total).toBe(rest.replace(/[^x]/g, "").length + 1);
        },
      );
    });

    it("is not taken in without limit", async () => {
      await serving(holding());
      const one = client();
      await one.post("/half", `Content-Length: ${64 * MB}`);
      void one.send(Buffer.alloc(64 * MB));
      await until(() => one.statuses().length === 1);
      await until(() => requests[0].readableLength >= 256 * KB);
      for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve));
      expect(requests[0].readableLength).toBeLessThan(MB);
      let total = Number(/read (\d+)/.exec(one.received)![1]);
      for (;;) {
        const { done, value } = await held.read();
        if (done) break;
        total += value.byteLength;
      }
      expect(total).toBe(64 * MB);
    });
  });

  it("can still be sent back while it arrives", async () => {
    await serving(micro().post("/echo", (request) => new Response(request.body)));
    const one = client();
    await one.post("/echo", `Content-Length: ${MB}`);
    await one.send("x".repeat(MB));
    await one.next();
    await until(() => one.statuses().length === 2);
    expect(one.received.replace(/ex|[^x]/g, "")).toHaveLength(MB);
  });

  describe("whose client leaves before it is there", () => {
    const READERS: Array<[string, (request: Request, body: () => Promise<unknown>) => unknown]> = [
      ["ctx.body()", (_request, body) => body()],
      ["request.text()", (request) => request.text()],
      ["request.json()", (request) => request.json()],
      ["request.arrayBuffer()", (request) => request.arrayBuffer().then(() => "read")],
      ["the body's stream", (request) => new Response(request.body).text()],
      ["a copy", (request) => request.clone().text()],
    ];

    /** The client leaves in the middle of the body. Resolves once the request is over. */
    const leave = async (app: MicroApp, path = "/upload"): Promise<void> => {
      await serving(app);
      const one = client();
      await one.post(path, "Content-Length: 1000");
      await one.send("half");
      await until(() => requests.length === 1);
      const closed = new Promise((resolve) => requests[0].once("close", resolve));
      one.socket.destroy();
      await closed;
    };
    /** An application that says when it has answered, or has nothing left to do. */
    const answering = (): { app: MicroApp; answered: Promise<Response> } => {
      const app = micro();
      const answered = new Promise<Response>((resolve) => {
        app.use(async (_request, _ctx, next) => {
          const response = await next();
          resolve(response);
          return response;
        });
      });
      return { app, answered };
    };
    const settled = async (): Promise<void> => {
      for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve));
    };

    it.each(READERS)("is no error in the log: %s", async (_name, read) => {
      const { app, answered } = answering();
      app.post("/upload", (request, ctx) => read(request, () => ctx.body()) as Promise<string>);
      await leave(app);
      expect((await answered).status).toBe(400);
      await settled();
      expect(errors.mock.calls).toEqual([]);
    });

    it("is one line of the request log, where the application has one", async () => {
      const info = jest.spyOn(console, "info").mockImplementation(() => undefined);
      try {
        const app = micro();
        app.use(requestLog());
        app.post("/upload", (_request, ctx) => ctx.body());
        const lines = (): Array<string> =>
          info.mock.calls.map(String).filter((line) => line.includes("/upload"));
        await leave(app);
        await until(() => lines().length > 0);
        await settled();
        expect(lines()).toEqual([expect.stringContaining("400")]);
        expect(errors.mock.calls).toEqual([]);
      } finally {
        info.mockRestore();
      }
    });

    it("is no failure of the work in waitUntil() that reads it", async () => {
      const { app, answered } = answering();
      app.post("/upload", async (request, ctx) => {
        const work = request.text();
        ctx.waitUntil(work);
        await work.catch(() => undefined);
        return "answered";
      });
      await leave(app);
      await answered;
      await settled();
      expect(errors.mock.calls).toEqual([]);
    });

    it("hides no error of the handler", async () => {
      const { app, answered } = answering();
      app.post("/upload", async (_request, ctx) => {
        await ctx.body().catch(() => undefined);
        throw new Error("the disk is full");
      });
      await leave(app);
      expect((await answered).status).toBe(500);
      await until(() => errors.mock.calls.length > 0);
      expect(String(errors.mock.calls[0])).toContain("/upload");
      expect(errors.mock.calls.flat().map(String).join()).toContain("the disk is full");
    });
  });
});
