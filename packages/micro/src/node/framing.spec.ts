/**
 * How requests are read and answers are written, seen from the socket: the
 * same in both modes, with light objects and with full ones.
 */
import { createReadStream, readFileSync, type ReadStream } from "node:fs";
import {
  createServer,
  request as httpRequest,
  type IncomingMessage,
  type RequestListener,
  type Server,
  type ServerResponse,
} from "node:http";
import { connect, type AddressInfo, type Socket } from "node:net";
import { join } from "node:path";
import {
  brotliCompressSync,
  brotliDecompressSync,
  deflateRawSync,
  deflateSync,
  gzipSync,
  inflateRawSync,
  unzipSync,
} from "node:zlib";
import { micro, type MicroApp } from "../micro";
import { cors } from "../middleware";
import { serve, type Fallback } from "./index";

const TEXT = JSON.stringify({ text: "an answer long enough to be worth packing. ".repeat(20) });
const THIS_FILE = join(process.cwd(), "src/node/framing.spec.ts");

const portOf = (server: Server): number => (server.address() as AddressInfo).port;

/** What comes back for these bytes, until the server closes the connection. */
function raw(server: Server, sent: string): Promise<string> {
  return new Promise((resolve) => {
    const socket = connect(portOf(server), "127.0.0.1");
    let answer = "";
    socket.setEncoding("latin1");
    socket.on("data", (chunk: string) => (answer += chunk));
    socket.on("error", () => undefined);
    socket.on("close", () => resolve(answer));
    socket.write(sent, "latin1");
  });
}

const get = (target: string, host: string | undefined, version = "1.1"): string =>
  `GET ${target} HTTP/${version}\r\n${host === undefined ? "" : `Host: ${host}\r\n`}Connection: close\r\n\r\n`;

const statusOf = (answer: string): number => Number(answer.slice(9, 12));
const bodyOf = (answer: string): string => answer.slice(answer.indexOf("\r\n\r\n") + 4);
/** An answer's text, unpacked from the coding it names: no `fetch()` knows all of them. */
async function read(server: Server): Promise<string> {
  const { headers, body } = await new Promise<{
    headers: IncomingMessage["headers"];
    body: Buffer;
  }>((resolve, reject) => {
    httpRequest({ port: portOf(server), host: "127.0.0.1", agent: false }, (res) => {
      const chunks: Array<Buffer> = [];
      res.on("data", (chunk: Buffer) => chunks.push(chunk));
      res.on("end", () => resolve({ headers: res.headers, body: Buffer.concat(chunks) }));
      res.on("error", reject);
    })
      .on("error", reject)
      .end();
  });
  const coding = headers["content-encoding"];
  if (coding === undefined) return body.toString();
  if (coding === "br") return brotliDecompressSync(body).toString();
  // Raw deflate, which some servers send, has no header to tell it by.
  const raw = coding === "deflate" && (body[0] & 0x0f) !== 8;
  return (raw ? inflateRawSync(body) : unzipSync(body)).toString();
}

/** A header's value in a raw answer. */
const header = (answer: string, name: string): string | undefined =>
  new RegExp(`^${name}: (.*)\r$`, "im").exec(answer.split("\r\n\r\n")[0] + "\r")?.[1];

async function until(met: () => boolean): Promise<void> {
  for (let time = 0; time < 200 && !met(); time++) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

describe.each([
  ["light", true],
  ["full", false],
])("on the wire, with %s objects", (_mode, lightweight) => {
  const servers: Array<Server> = [];
  const serving = async (app: MicroApp, fallback?: Fallback): Promise<Server> => {
    const server = await serve(app, {
      port: 0,
      hostname: "127.0.0.1",
      studio: false,
      shutdown: false,
      lightweight,
      fallback,
    });
    servers.push(server);
    return server;
  };
  /** Another server, which the application fetches from. */
  const upstream = async (listener: RequestListener): Promise<string> => {
    const server = createServer(listener);
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    return `http://127.0.0.1:${portOf(server)}/`;
  };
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
  const messages = (): string => logged.mock.calls.map((call) => call.map(String).join(" ")).join();

  describe("a request's address", () => {
    const seen: Array<string> = [];
    const start = (): Promise<Server> => {
      seen.length = 0;
      const app = micro();
      app.use((_request, ctx, next) => {
        seen.push(ctx.url.pathname);
        return next();
      });
      app.get("/own", (_request, ctx) => ctx.url.href);
      return serving(app, (req, res) => void res.end(`fallback ${req.url}`));
    };

    it("is refused when the Host is not a host with an optional port", async () => {
      const server = await start();
      for (const host of [
        ...["a.test/x", "a.test?", "a.test?x=", "a.test#", "a.test\\x", "/", "?", "#", "\\"],
        ...["", "u@a.test", "u:p@a.test", "a.test, b.test", "a.test:80:80", "a.test:x", ":80"],
        ...["[::1", "::1", "a%2fb", "a%zz", "a.test\xa0b"],
      ]) {
        for (const target of ["/own", "http://a.test/own"]) {
          const answer = await raw(server, get(target, host));
          // What the parser refuses is not looked at where the target names the host.
          if (!(target !== "/own" && host.startsWith("a%"))) {
            expect([host, target, statusOf(answer)]).toEqual([host, target, 400]);
          }
        }
      }
      expect(seen.filter((path) => path !== "/own")).toEqual([]);
    });

    it("is refused when the target is neither a path nor http(s):// and a host", async () => {
      const server = await start();
      for (const target of [
        ...["http:///own", "http:/own", "http:own", "http:\\\\a.test\\own", "https:///own"],
        ...[
          "http://?x",
          "http://#x",
          "http://u@a.test/own",
          "http://u:p@a.test/own",
          "http://:80/",
        ],
        ...["http://a.test:x/own", "http://a.test\\own@b.test/", "ftp://a.test/own", "*"],
      ]) {
        const answer = await raw(server, get(target, "a.test"));
        expect([target, statusOf(answer)]).toEqual([target, 400]);
      }
      expect(await raw(server, get("*", "a.test").replace("GET", "OPTIONS"))).toContain(" 400 ");
      expect(seen).toEqual([]);
    });

    it("is read from a plain Host, and without one in HTTP/1.0", async () => {
      const server = await start();
      for (const host of ["a.test", "a.test:81", "a.test:", "127.0.0.1:3000", "[::1]:80", "a_b"]) {
        const answer = await raw(server, get("/own?a=1", host));
        expect([host, statusOf(answer)]).toEqual([host, 200]);
        expect(bodyOf(answer)).toBe(new URL(`http://${host}/own?a=1`).href);
      }
      expect(await raw(server, get("/own", undefined, "1.0"))).toContain("http://localhost/own");
      expect(await raw(server, get("HTTP://B.test:82/own?a", "a.test"))).toContain(
        "http://b.test:82/own?a",
      );
    });

    it("is the same path to the fallback, whatever form the target has", async () => {
      const server = await start();
      for (const [target, url, path] of [
        ["/other?a=1", "/other?a=1", "/other"],
        ["//other", "//other", "//other"],
        ["http://b.test/other?a=1", "/other?a=1", "/other"],
        ["http://b.test;x/other", "/other", "/other"],
        ["http://b.test//other", "//other", "//other"],
        ["http://b.test", "/", "/"],
        ["http://b.test?a=/x", "/?a=/x", "/"],
      ]) {
        seen.length = 0;
        const answer = await raw(server, get(target, "a.test"));
        expect([target, bodyOf(answer), seen]).toEqual([target, `fallback ${url}`, [path]]);
      }
      for (const target of ["http://b.test/a/../other", "http://b.test/a\\b"]) {
        expect([target, statusOf(await raw(server, get(target, "a.test")))]).toEqual([target, 404]);
      }
      // Express drops this space at the end of a path. Node refuses it, others may not.
      expect(await raw(server, get("/other\xa0", "a.test"))).not.toContain("fallback");
    });
  });

  describe("an answer's Content-Length", () => {
    const stream = (...chunks: Array<string>): ReadableStream<Uint8Array> =>
      new ReadableStream({
        async pull(controller) {
          // One at a time, each in an event of its own.
          await new Promise((resolve) => setTimeout(resolve, 5));
          const chunk = chunks.shift();
          if (chunk === undefined) controller.close();
          else controller.enqueue(Buffer.from(chunk));
        },
      });
    const answering = (make: () => Response | Promise<Response>): Promise<Server> =>
      serving(micro().get("/", make));

    it("goes out with exactly that many bytes", async () => {
      const server = await answering(
        () => new Response(stream("ab", "cd"), { headers: { "content-length": "4" } }),
      );
      const answer = await raw(server, get("/", "a.test"));
      expect(header(answer, "content-length")).toBe("4");
      expect(bodyOf(answer)).toBe("abcd");
      expect(logged).not.toHaveBeenCalled();
    });

    it("is a 500 when the first piece is longer, or nothing comes", async () => {
      for (const chunks of [["abcdef"], []]) {
        const server = await answering(
          () =>
            new Response(stream(...chunks), {
              headers: { "content-length": "4", "set-cookie": "a=b", "cache-control": "public" },
            }),
        );
        const answer = await raw(server, get("/", "a.test"));
        expect(statusOf(answer)).toBe(500);
        expect(bodyOf(answer)).toBe("");
        expect(header(answer, "content-length")).toBe("0");
        expect(header(answer, "set-cookie")).toBeUndefined();
        expect(messages()).toContain("Content-Length");
      }
    });

    it("ends the connection, and sends nothing beyond it, when a later piece differs", async () => {
      for (const [chunks, sent] of [
        [["ab", "cdEXTRA"], "ab"],
        [["abcd", "EXTRA"], "abcd"],
        [["ab"], "ab"],
      ] as const) {
        const server = await answering(
          () => new Response(stream(...chunks), { headers: { "content-length": "4" } }),
        );
        // Kept alive: only the server ends this connection.
        const answer = await raw(server, "GET / HTTP/1.1\r\nHost: a.test\r\n\r\n");
        expect(statusOf(answer)).toBe(200);
        expect(bodyOf(answer)).toBe(sent);
      }
    });

    it("is a 500 when it is no number, also to a HEAD", async () => {
      for (const length of ["4, 5", "abc", "+4", "4.0", "-1", "0x4"]) {
        for (const body of ["abcd", null]) {
          const server = await serving(
            micro().get("/", () => new Response(body, { headers: { "content-length": length } })),
          );
          for (const method of ["GET", "HEAD"]) {
            const answer = await raw(server, get("/", "a.test").replace("GET", method));
            expect([length, body, method, statusOf(answer)]).toEqual([length, body, method, 500]);
          }
        }
      }
    });

    it("is a 500 when there is no body for it", async () => {
      const server = await answering(
        () => new Response(null, { headers: { "content-length": "4" } }),
      );
      expect(statusOf(await raw(server, get("/", "a.test")))).toBe(500);
      // The answer to a HEAD names the length of the one it stands for.
      const head = await raw(server, get("/", "a.test").replace("GET", "HEAD"));
      expect([statusOf(head), header(head, "content-length")]).toEqual([200, "4"]);
    });

    it("is the text's own when middleware set another, also once the answer was read", async () => {
      for (const touch of [() => undefined, (response: Response) => void response.clone()]) {
        const app = micro();
        app.use(async (_request, _ctx, next) => {
          const response = await next();
          touch(response);
          response.headers.set("content-length", "2");
          return response;
        });
        app.get("/", () => "é and more");
        app.get("/none", () => undefined);
        const server = await serving(app);
        const answer = await raw(server, get("/", "a.test"));
        expect([statusOf(answer), header(answer, "content-length")]).toEqual([200, "11"]);
        expect(Buffer.from(bodyOf(answer), "latin1").toString()).toBe("é and more");
        const none = await raw(server, get("/none", "a.test"));
        expect([statusOf(none), header(none, "content-length")]).toEqual([204, undefined]);
      }
      expect(logged).not.toHaveBeenCalled();
    });
  });

  describe("a request's body", () => {
    const post = (server: Server, type: string): Promise<string> =>
      raw(
        server,
        `POST / HTTP/1.1\r\nHost: a.test\r\nContent-Type: ${type}\r\nContent-Length: 8\r\nConnection: close\r\n\r\n{"a":1} `,
      );

    it("is read whole, also by a copy made before, and then counts as read", async () => {
      const app = micro();
      app.post("/", async (request, ctx) => {
        const copy = request.clone();
        const body = await ctx.body();
        return { body, copy: await copy.text(), used: request.bodyUsed };
      });
      const answer = await post(await serving(app), "application/json");
      expect(JSON.parse(bodyOf(answer))).toEqual({ body: { a: 1 }, copy: '{"a":1} ', used: true });
    });

    it("counts as read when it was read without a copy", async () => {
      const app = micro();
      app.post("/", async (request, ctx) => {
        request.headers.set("x-seen", "1");
        const bytes = (await ctx.body()) as Uint8Array;
        // No memory that other requests' bytes pass through.
        const own = bytes.buffer.byteLength === bytes.byteLength;
        return { size: bytes.byteLength, own, used: request.bodyUsed };
      });
      const answer = await post(await serving(app), "application/octet-stream");
      expect(JSON.parse(bodyOf(answer))).toEqual({ size: 8, own: true, used: true });
    });
  });

  describe("an answer that was fetched", () => {
    const PACKED: Array<[string, Buffer]> = [
      ["gzip", gzipSync(TEXT)],
      ["br", brotliCompressSync(TEXT)],
      ["deflate", deflateSync(TEXT)],
      ["deflate", deflateRawSync(TEXT)],
    ];

    it.each([
      ["as it is", (response: Response) => response],
      ["copied", (response: Response) => new Response(response.body, response)],
      ["cloned", (response: Response) => response.clone()],
    ])("is readable, %s, whatever coding it came in", async (_how, change) => {
      for (const [coding, packed] of PACKED) {
        const url = await upstream((_req, res) => {
          res.writeHead(200, { "content-encoding": coding, "content-length": packed.length });
          res.end(packed);
        });
        const server = await serving(micro().get("/", async () => change(await fetch(url))));
        expect(await read(server)).toBe(TEXT);
        const head = await raw(server, get("/", "a.test").replace("GET", "HEAD"));
        expect(statusOf(head)).toBe(200);
        // Either both say how the body is sent, or neither does.
        expect(header(head, "content-encoding") === undefined).toBe(
          header(head, "content-length") === undefined,
        );
      }
      expect(logged).not.toHaveBeenCalled();
    });

    it("is readable behind cors(), which copies it", async () => {
      const packed = gzipSync(TEXT);
      const url = await upstream((_req, res) => {
        res.writeHead(200, { "content-encoding": "gzip", "content-length": packed.length });
        res.end(packed);
      });
      const server = await serving(
        micro()
          .use(cors({ origin: "http://a.test" }))
          .get("/", () => fetch(url)),
      );
      const answer = await fetch(`http://127.0.0.1:${portOf(server)}/`, {
        headers: { origin: "http://a.test" },
      });
      expect(await answer.text()).toBe(TEXT);
    });

    it("keeps its length and an unknown coding when nothing was unpacked", async () => {
      const url = await upstream((_req, res) => {
        res.writeHead(200, { "content-encoding": "own", "content-length": 4 });
        res.end("abcd");
      });
      const server = await serving(micro().get("/", () => fetch(url)));
      const answer = await raw(server, get("/", "a.test"));
      expect(header(answer, "content-encoding")).toBe("own");
      expect(header(answer, "content-length")).toBe("4");
      expect(bodyOf(answer)).toBe("abcd");
    });

    it("leaves the headers of its own connection behind", async () => {
      const url = await upstream((_req, res) => {
        res.writeHead(200, {
          connection: "keep-alive, x-hop",
          "keep-alive": "timeout=77",
          "x-hop": "1",
          "x-kept": "1",
          trailer: "x-late",
          upgrade: "h2c",
          te: "trailers",
          "proxy-authenticate": "Basic",
          "proxy-connection": "keep-alive",
        });
        res.end("abcd");
      });
      const server = await serving(micro().get("/", () => fetch(url)));
      const answer = await raw(server, get("/", "a.test"));
      expect(statusOf(answer)).toBe(200);
      expect(header(answer, "x-kept")).toBe("1");
      expect(header(answer, "connection")).toBe("close");
      for (const name of [
        ...["x-hop", "keep-alive", "trailer", "upgrade", "te"],
        ...["proxy-authenticate", "proxy-connection"],
      ]) {
        expect([name, header(answer, name)]).toEqual([name, undefined]);
      }
    });
  });

  it("sends an application's own packed answers as they are", async () => {
    const packed: Record<string, Buffer> = {
      gzip: gzipSync(TEXT),
      br: brotliCompressSync(TEXT),
      deflate: deflateSync(TEXT),
    };
    const server = await serving(
      micro().get("/:coding", (_request, ctx) => {
        const body = packed[ctx.params.coding];
        const headers = {
          "content-encoding": ctx.params.coding,
          "content-length": String(body.length),
        };
        return new Response(new Uint8Array(body), { headers });
      }),
    );
    for (const [coding, body] of Object.entries(packed)) {
      for (const method of ["GET", "HEAD"]) {
        const answer = await raw(server, get(`/${coding}`, "a.test").replace("GET", method));
        expect(header(answer, "content-encoding")).toBe(coding);
        expect(header(answer, "content-length")).toBe(String(body.length));
        if (method === "GET") expect(bodyOf(answer)).toBe(body.toString("latin1"));
      }
    }
  });

  describe("a client that has left", () => {
    /** An answer's stream that never ends, and whether it was cancelled. */
    const endless = (): { response: () => Response; cancelled: () => number } => {
      let cancelled = 0;
      return {
        cancelled: () => cancelled,
        response: () =>
          new Response(
            new ReadableStream({
              pull: () => new Promise(() => undefined),
              cancel: () => void cancelled++,
            }),
          ),
      };
    };
    const leaving = (server: Server, sent: string): Socket => {
      const socket = connect(portOf(server), "127.0.0.1");
      socket.on("error", () => undefined);
      socket.write(sent);
      return socket;
    };

    it.each(["GET", "HEAD"])(
      "has the file closed that a %s would have been sent",
      async (method) => {
        let file: ReadStream | undefined;
        let begun = false;
        const server = await serving(
          micro().get("/", async (request) => {
            begun = true;
            await new Promise((resolve) => request.signal.addEventListener("abort", resolve));
            await new Promise((resolve) => setTimeout(resolve, 20));
            file = createReadStream(THIS_FILE);
            return new Response(file as unknown as BodyInit);
          }),
        );
        const socket = leaving(server, get("/", "a.test").replace("GET", method));
        await until(() => begun);
        socket.destroy();
        await until(() => file?.closed === true);
        expect(file?.closed).toBe(true);
        expect(logged).not.toHaveBeenCalled();
      },
    );

    it("has the file closed whose answer needs no body", async () => {
      const files: Array<ReadStream> = [];
      const server = await serving(
        micro().get("/", () => {
          files.push(createReadStream(THIS_FILE));
          return new Response(files[0] as unknown as BodyInit);
        }),
      );
      const answer = await raw(server, get("/", "a.test").replace("GET", "HEAD"));
      expect(statusOf(answer)).toBe(200);
      await until(() => files[0].closed);
      expect(files[0].closed).toBe(true);
    });

    it("cancels the stream when it leaves before the first piece", async () => {
      const { response, cancelled } = endless();
      let begun = false;
      const server = await serving(micro().get("/", () => ((begun = true), response())));
      const socket = leaving(server, get("/", "a.test"));
      await until(() => begun);
      await new Promise((resolve) => setTimeout(resolve, 20));
      socket.destroy();
      await until(() => cancelled() > 0);
      expect(cancelled()).toBe(1);
      expect(logged).not.toHaveBeenCalled();
    });

    it("cancels the stream of an answer that waits for the one before it", async () => {
      const [first, second] = [endless(), endless()];
      let begun = 0;
      const server = await serving(
        micro()
          .get("/1", () => (begun++, first.response()))
          .get("/2", () => (begun++, second.response())),
      );
      const socket = leaving(
        server,
        "GET /1 HTTP/1.1\r\nHost: a.test\r\n\r\nGET /2 HTTP/1.1\r\nHost: a.test\r\n\r\n",
      );
      await until(() => begun === 2);
      await new Promise((resolve) => setTimeout(resolve, 20));
      socket.destroy();
      await until(() => first.cancelled() + second.cancelled() === 2);
      expect([first.cancelled(), second.cancelled()]).toEqual([1, 1]);
    });

    it("cancels the stream of an answer whose headers cannot be sent", async () => {
      let cancelled = false;
      const server = await serving(
        micro().get("/", () => {
          const body = new ReadableStream({ cancel: () => void (cancelled = true) });
          return new Response(body, { headers: { "content-length": "x" } });
        }),
      );
      expect(statusOf(await raw(server, get("/", "a.test")))).toBe(500);
      await until(() => cancelled);
      expect(cancelled).toBe(true);
    });
  });

  describe("an answer that failed", () => {
    it("keeps nothing of the one it replaces", async () => {
      const server = await serving(
        micro().get("/", () => {
          const body = new ReadableStream({
            pull: (controller) => controller.error(new Error("no more")),
          });
          return new Response(body, {
            status: 206,
            statusText: "Some of it",
            headers: [
              ["content-length", "4"],
              ["set-cookie", "session=1"],
              ["set-cookie", "other=2"],
              ["cache-control", "public, max-age=600"],
              ["etag", '"1"'],
              ["content-encoding", "own"],
              ["content-type", "text/csv"],
              ["date", "Thu, 01 Jan 1970 00:00:00 GMT"],
            ],
          });
        }),
      );
      // Kept alive: the client knows where the answer ends.
      const { status, message, headers, body } = await new Promise<{
        status?: number;
        message?: string;
        headers: IncomingMessage["headers"];
        body: string;
      }>((resolve, reject) => {
        const req = httpRequest({ host: "127.0.0.1", port: portOf(server), path: "/" }, (res) => {
          let text = "";
          res.on("data", (chunk) => (text += chunk));
          res.on("end", () =>
            resolve({
              status: res.statusCode,
              message: res.statusMessage,
              headers: res.headers,
              body: text,
            }),
          );
        });
        req.on("error", reject);
        req.end();
      });
      expect([status, message, body]).toEqual([500, "Internal Server Error", ""]);
      const { date, connection, "keep-alive": _keepAlive, ...others } = headers;
      expect(others).toEqual({ "cache-control": "no-store", "content-length": "0" });
      expect(Date.parse(String(date))).toBeGreaterThan(Date.now() - 60_000);
      expect(connection).toBeDefined();
    });

    it("keeps nothing a fallback had prepared, but that the connection closes", async () => {
      const app = micro();
      app.use(async (_request, _ctx, next) => {
        await next();
        return new Response("x", { headers: { "content-length": "0" } });
      });
      const server = await serving(app, (_req, res: ServerResponse) => {
        res.statusMessage = "Mine";
        res.setHeader("set-cookie", "a=b");
        res.setHeader("connection", "close");
        res.setHeader("content-length", "9");
        throw new Error("no");
      });
      const answer = await raw(server, "GET /none HTTP/1.1\r\nHost: a.test\r\n\r\n");
      expect(answer.split("\r\n")[0]).toBe("HTTP/1.1 500 Internal Server Error");
      expect(header(answer, "set-cookie")).toBeUndefined();
      expect(header(answer, "connection")).toBe("close");
      expect(header(answer, "content-length")).toBe("0");
      expect(header(answer, "cache-control")).toBe("no-store");
      expect(header(answer, "date")).toBeDefined();
    });
  });

  describe("a body in many pieces", () => {
    /** Sends `body` in chunks of these sizes in turn, many of them in one write. */
    const send = (server: Server, path: string, body: Buffer, sizes: Array<number>) => {
      const pieces: Array<Buffer> = [];
      for (let at = 0, turn = 0; at < body.length; turn++) {
        const piece = body.subarray(at, at + sizes[turn % sizes.length]);
        pieces.push(Buffer.from(`${piece.length.toString(16)}\r\n`), piece, Buffer.from("\r\n"));
        at += piece.length;
      }
      pieces.push(Buffer.from("0\r\n\r\n"));
      return new Promise<string>((resolve) => {
        const socket = connect(portOf(server), "127.0.0.1");
        let answer = "";
        socket.on("data", (chunk) => (answer += chunk.toString("latin1")));
        socket.on("error", () => undefined);
        socket.on("close", () => resolve(answer));
        socket.write(
          `POST ${path} HTTP/1.1\r\nHost: a.test\r\nConnection: close\r\n` +
            "Content-Type: application/octet-stream\r\nTransfer-Encoding: chunked\r\n\r\n",
        );
        socket.write(Buffer.concat(pieces));
      });
    };
    /** Bytes in which a piece that is lost, doubled or moved shows. */
    const bytes = (length: number): Buffer =>
      Buffer.from(Uint32Array.from({ length: length / 4 }, (_, i) => i * 2654435761).buffer);

    it("arrives byte for byte, whatever their sizes, in memory of its own", async () => {
      let got = new Uint8Array();
      const server = await serving(
        micro()
          .post("/", async (_request, ctx) => ((got = (await ctx.body()) as typeof got), "ok"))
          .post("/clone", async (request, ctx) => {
            // Makes the real request, whose own stream is then read.
            expect(request.bodyUsed).toBe(false);
            request.clone();
            got = (await ctx.body()) as typeof got;
            return "ok";
          }),
      );
      const body = bytes(200_000);
      for (const path of ["/", "/clone"]) {
        for (const sizes of [[1, 0x1000, 3], [7], [4095, 4096, 4097], [70_000, 5], [200_000]]) {
          expect(statusOf(await send(server, path, body, sizes))).toBe(200);
          expect(got.byteLength).toBe(body.length);
          expect(got.buffer.byteLength).toBe(body.length);
          expect(Buffer.compare(got, body)).toBe(0);
        }
      }
    });

    it("is refused past the limit, and counted from its pieces", async () => {
      const app = micro({ maxBodySize: 1000 }).post("/", async (_request, ctx) => ctx.body());
      const server = await serving(app);
      expect(statusOf(await send(server, "/", bytes(1000), [1]))).toBe(200);
      expect(statusOf(await send(server, "/", bytes(1004), [1]))).toBe(413);
    });

    it("leaves the request's body used", async () => {
      const server = await serving(
        micro().post("/", async (request, ctx) => {
          await ctx.body();
          return { used: request.bodyUsed };
        }),
      );
      expect(await send(server, "/", bytes(400), [1])).toContain('{"used":true}');
    });
  });
});

it("has the file these tests send", () => {
  expect(readFileSync(THIS_FILE).length).toBeGreaterThan(1000);
});
