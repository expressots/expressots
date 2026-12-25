/**
 * An answer in one write. These compare what reaches the wire with what
 * `res.end(body)` sends, and count the pieces it takes.
 */

import { createServer, ServerResponse, type IncomingMessage, type Server } from "node:http";
import { connect, type AddressInfo, type Socket } from "node:net";
import { micro } from "../micro";
import { toNodeHandler } from "./index";
import { bodyWriter, type BodyWriter } from "./one-write";

type Listener = (req: IncomingMessage, res: ServerResponse) => void;

const servers: Array<Server> = [];
afterEach(async () => {
  jest.restoreAllMocks();
  await Promise.all(
    servers.splice(0).map((server) => new Promise((resolve) => server.close(resolve))),
  );
});

/** What comes back for `sent` without the time of day, and whether pieces were joined for it. */
async function exchange(
  listener: Listener,
  sent = "GET / HTTP/1.1\r\nHost: a.test\r\nConnection: close\r\n\r\n",
): Promise<{ answer: string; pieces: boolean }> {
  let pieces = false;
  const server = createServer(listener);
  servers.push(server);
  server.on("connection", (socket: Socket) => {
    const writev = socket._writev as NonNullable<Socket["_writev"]>;
    socket._writev = function (...args) {
      pieces = true;
      return writev.apply(this, args);
    };
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const answer = await new Promise<string>((resolve, reject) => {
    const socket = connect((server.address() as AddressInfo).port, "127.0.0.1");
    let received = "";
    socket.setEncoding("latin1");
    socket.on("data", (chunk: string) => (received += chunk));
    socket.on("error", reject);
    socket.on("close", () => resolve(received.replace(/^date: .*\r\n/gim, "")));
    socket.write(sent, "latin1");
  });
  return { answer, pieces };
}

const plain: BodyWriter = (res, body) => void res.end(body);

/** A listener that answers with `body`, and one that does with `res.end(body)`. */
const both = (
  body: string,
  prepare: (res: ServerResponse) => void = () => undefined,
  headers: Record<string, string> = {},
  status = 200,
): [Listener, Listener] =>
  [bodyWriter(), plain].map((endWith) => (_req, res) => {
    const length = Buffer.byteLength(body);
    prepare(res);
    res.writeHead(status, { "content-type": "text/plain", "content-length": length, ...headers });
    endWith(res, body, length);
  }) as [Listener, Listener];

/** `bodyWriter()` of a copy of the module loaded now. */
function loadedNow(): BodyWriter {
  let writer: BodyWriter = plain;
  jest.isolateModules(() => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- loaded again, which import does not do
    writer = (require("./one-write") as typeof import("./one-write")).bodyWriter();
  });
  return writer;
}

const answersOneWrite = (endWith: BodyWriter): Promise<{ answer: string; pieces: boolean }> =>
  exchange((_req, res) => {
    res.writeHead(200, { "content-length": "4" });
    endWith(res, "body", 4);
  });

describe("an answer in one write", () => {
  /** Whether this Node takes pieces for `res.end(body)`. 24.24 is one that does not. */
  let inPieces: boolean;
  beforeAll(async () => {
    inPieces = (await answersOneWrite(plain)).pieces;
    servers.splice(0).forEach((server) => server.close());
  });

  // When this fails on a new Node, answers are still right, but slower.
  it("is one piece, with the bytes of res.end(body)", async () => {
    const [joined, ended] = both('{"status":"ok"}');
    const wanted = await exchange(ended);
    expect(wanted).toMatchObject({ pieces: inPieces });
    expect(await exchange(joined)).toEqual({ answer: wanted.answer, pieces: false });
    expect(wanted.answer).toMatch(/\r\n\r\n\{"status":"ok"\}$/);
  });

  it("is what serve() and toNodeHandler() send", async () => {
    const app = micro({ environment: "production" }).get("/", () => ({ a: 1 }));
    const { answer, pieces } = await exchange(toNodeHandler(app));
    expect(answer).toMatch(/content-length: 7\r\n(?:.*\r\n)*\r\n\{"a":1\}$/i);
    expect(pieces).toBe(false);
  });

  it.each<[string, ...Parameters<typeof both>]>([
    ["a body beyond ASCII", "wörld ✓"],
    ["a header beyond ASCII", "body", undefined, { "x-name": "caf\u00e9" }],
    ["a long body", "a".repeat(20_000)],
    ["an empty body", ""],
    ["a 204", "body", undefined, {}, 204],
    ["a 304", "body", undefined, {}, 304],
    ["a chunked answer", "body", undefined, { "transfer-encoding": "chunked" }],
    ["strictContentLength", "body", (res) => void (res.strictContentLength = true)],
  ])("sends the same bytes for %s", async (_what, ...args) => {
    const [joined, ended] = both(...args);
    expect((await exchange(joined)).answer).toBe((await exchange(ended)).answer);
  });

  it("sends the body after a head that is already on its way", async () => {
    const { answer } = await exchange((_req, res) => {
      res.writeHead(200, { "content-length": "4" });
      res.flushHeaders();
      bodyWriter()(res, "body", 4);
    });
    expect(answer).toMatch(/\r\n\r\nbody$/);
  });

  it("sends the same bytes for a HEAD request, HTTP/1.0 and requests sent at once", async () => {
    const [joined, ended] = both("body");
    const get = "GET / HTTP/1.1\r\nHost: a.test\r\n\r\n";
    const last = get.replace("\r\n\r\n", "\r\nConnection: close\r\n\r\n");
    for (const sent of [last.replace("GET", "HEAD"), "GET / HTTP/1.0\r\n\r\n", get + get + last]) {
      const { answer } = await exchange(joined, sent);
      expect(answer).toBe((await exchange(ended, sent)).answer);
      expect(answer).toMatch(/^HTTP\/1\.1 200/);
    }
  });

  it("gives the body to an `end` or `writeHead` that was replaced", async () => {
    const given: Array<unknown> = [];
    const [joined] = both("body", (res) => {
      const { end } = res;
      res.end = function (this: ServerResponse, ...args: Array<unknown>) {
        given.push(args[0]);
        return (end as (...all: Array<unknown>) => ServerResponse).apply(this, args);
      } as ServerResponse["end"];
    });
    expect((await exchange(joined)).answer).toMatch(/\r\n\r\nbody$/);
    expect(given).toEqual(["body"]);

    const [behind] = both("body", (res) => {
      const { writeHead } = res;
      res.writeHead = function (this: ServerResponse, ...args: Array<unknown>) {
        return (writeHead as (...all: Array<unknown>) => ServerResponse).apply(this, args);
      } as ServerResponse["writeHead"];
    });
    expect(await exchange(behind)).toEqual({
      answer: expect.stringMatching(/\r\n\r\nbody$/),
      pieces: inPieces,
    });
  });

  it("leaves the response's head as Node made it, and finishes it", async () => {
    let head: unknown;
    let finished = false;
    const [joined] = both("body");
    await exchange((req, res) => {
      res.on("finish", () => (finished = true));
      joined(req, res);
      head = (res as unknown as { _header: unknown })._header;
      expect(res.headersSent && res.writableEnded).toBe(true);
    });
    expect(head).toMatch(/\r\n\r\n$/);
    expect(finished).toBe(true);
  });

  it("does nothing for a client that has gone", () => {
    const res = new ServerResponse({ method: "GET", httpVersionMajor: 1 } as IncomingMessage);
    res.writeHead(200, { "content-length": "4" });
    res.destroy();
    expect(() => bodyWriter()(res, "body", 4)).not.toThrow();
  });

  it("is left to res.end(body) on Bun and on Deno, and where Node sends something else", async () => {
    expect(await answersOneWrite(loadedNow())).toMatchObject({ pieces: false });

    for (const runtime of ["bun", "deno"]) {
      const versions = Object.getOwnPropertyDescriptor(process, "versions") as PropertyDescriptor;
      Object.defineProperty(process, "versions", {
        ...versions,
        value: { ...process.versions, [runtime]: "1.0.0" },
      });
      try {
        expect(await answersOneWrite(loadedNow())).toMatchObject({ pieces: inPieces });
      } finally {
        Object.defineProperty(process, "versions", versions);
      }
    }

    // As if Node no longer wrote the head from `_header`.
    const { end } = ServerResponse.prototype;
    jest.spyOn(ServerResponse.prototype, "end").mockImplementation(function (
      this: ServerResponse,
      ...args: Array<unknown>
    ) {
      const kept = this as unknown as { _header: string };
      kept._header = kept._header.replace(/\r\n\r\n[^]*$/, "\r\n\r\n");
      return (end as (...all: Array<unknown>) => ServerResponse).apply(this, args);
    } as ServerResponse["end"]);
    const writer = loadedNow();
    jest.restoreAllMocks();
    expect(await answersOneWrite(writer)).toEqual({
      answer: expect.stringMatching(/\r\n\r\nbody$/),
      pieces: inPieces,
    });
  });
});
