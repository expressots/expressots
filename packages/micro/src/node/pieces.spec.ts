/** What a body that comes in many small pieces costs in memory. Node only: it asks V8. */
import type { IncomingMessage, Server } from "node:http";
import { connect, type AddressInfo, type Socket } from "node:net";
import { setTimeout } from "node:timers/promises";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { micro, type RouteContext } from "../micro";
import { serve } from "./index";

setFlagsFromString("--expose_gc");
const collect = runInNewContext("gc") as () => void;
const used = (): number => {
  collect();
  const { heapUsed, arrayBuffers } = process.memoryUsage();
  return heapUsed + arrayBuffers;
};

const LENGTH = 64 * 1024;
// Digits: JSON, a form and text.
const PIECES = Buffer.from("1\r\n1\r\n".repeat(LENGTH));

/** Each reads the whole body, and gives its length. */
const READERS: Record<string, (request: Request, ctx: RouteContext) => Promise<number>> = {
  "ctx.body()": async (_request, ctx) => ((await ctx.body()) as Uint8Array).byteLength,
  "ctx.body() after request.signal and a copy's headers": async (request, ctx) => {
    // Only the real request has it, so it is made here.
    expect(request.redirect).toBe("follow");
    return ((await ctx.body()) as Uint8Array).byteLength;
  },
  "request.text()": async (request) => (await request.text()).length,
  // A number of so many digits is Infinity.
  "request.json()": async (request) => ((await request.json()) === Infinity ? LENGTH : 0),
  "request.arrayBuffer()": async (request) => (await request.arrayBuffer()).byteLength,
  "request.blob()": async (request) => (await request.blob()).size,
  "request.formData()": async (request) => [...(await request.formData()).keys()][0].length,
  "request.clone()": async (request) => {
    const [copy, own] = await Promise.all([request.clone().text(), request.text()]);
    return copy === own ? own.length : 0;
  },
};

describe.each([
  ["light", true],
  ["full", false],
])("a body in pieces of one byte, with %s objects", (_mode, lightweight) => {
  let server: Server;
  afterEach(() => new Promise((resolve) => server.close(resolve)));

  it.each(Object.keys(READERS))("takes little more memory than its bytes in %s", async (reader) => {
    const app = micro();
    app.post("/", (request, ctx) => READERS[reader](request, ctx));
    server = await serve(app, { port: 0, hostname: "127.0.0.1", studio: false, lightweight });

    const connected = new Promise<Socket>((resolve) => server.once("connection", resolve));
    const socket = connect((server.address() as AddressInfo).port, "127.0.0.1");
    let answer = "";
    socket.on("data", (chunk) => (answer += String(chunk)));
    const head =
      `POST / HTTP/1.1\r\nHost: a.test\r\nConnection: close\r\n` +
      `Content-Type: application/${reader === "request.formData()" ? "x-www-form-urlencoded" : "octet-stream"}\r\n` +
      "Transfer-Encoding: chunked\r\n\r\n";
    const arrived = async (bytes: number): Promise<void> => {
      const connection = await connected;
      while (connection.bytesRead < bytes && !connection.destroyed) await setTimeout(5);
    };
    socket.write(head);
    await arrived(head.length);
    const before = used();
    socket.write(PIECES);
    // All of it is there, and the end is not.
    await arrived(head.length + PIECES.length);
    const more = used() - before;
    socket.write("0\r\n\r\n");
    await new Promise((resolve) => socket.on("close", resolve));
    expect(answer).toContain(` 200 `);
    expect(answer.endsWith(String(LENGTH)) || answer.includes(`\r\n${LENGTH}`)).toBe(true);

    expect(more / LENGTH).toBeLessThan(16);
  });
});

describe.each([
  ["light", true],
  ["full", false],
])("a body read as a stream, with %s objects", (_mode, lightweight) => {
  let server: Server;
  let socket: Socket;
  afterEach(() => {
    socket.destroy();
    return new Promise((resolve) => server.close(resolve));
  });

  /** The reader of a body whose head alone has come, and how to send the rest. */
  const reading = async (): Promise<{
    reader: ReadableStreamDefaultReader<Uint8Array>;
    req: IncomingMessage;
    send: (text: string) => void;
  }> => {
    let req: IncomingMessage | undefined;
    const reader = new Promise<ReadableStreamDefaultReader<Uint8Array>>((resolve) => {
      const app = micro().post("/", async (request) => {
        const taken = (request.body as ReadableStream<Uint8Array>).getReader();
        resolve(taken);
        await taken.closed;
        return "read";
      });
      void serve(app, { port: 0, hostname: "127.0.0.1", studio: false, lightweight }).then(
        (listening) => {
          server = listening;
          server.prependListener("request", (request) => (req = request));
          socket = connect((server.address() as AddressInfo).port, "127.0.0.1");
          socket.setNoDelay(true);
          socket.on("error", () => undefined);
          socket.write("POST / HTTP/1.1\r\nHost: a.test\r\nTransfer-Encoding: chunked\r\n\r\n");
        },
      );
    });
    return {
      reader: await reader,
      req: req as IncomingMessage,
      send: (text) => void socket.write(text),
    };
  };
  const textOf = (piece: { value?: Uint8Array }): string =>
    Buffer.from(piece.value as Uint8Array).toString();

  it("gives each piece when it came, and does not wait for the next", async () => {
    const { reader, send } = await reading();
    for (const text of ["a", "b", "c"]) {
      const piece = reader.read();
      send(`1\r\n${text}\r\n`);
      expect(textOf(await piece)).toBe(text);
    }
    send("0\r\n\r\n");
    expect((await reader.read()).done).toBe(true);
  });

  it("gives what came at once as one piece, in memory of its own", async () => {
    const { reader, send } = await reading();
    const piece = reader.read();
    send("1\r\nx\r\n".repeat(100));
    const { value } = await piece;
    expect(textOf({ value })).toBe("x".repeat(100));
    expect(value?.constructor.name).toBe("Uint8Array");
    expect(value?.buffer.byteLength).toBe(100);
  });

  it("gives several reads that wait their pieces in order", async () => {
    const { reader, send } = await reading();
    const reads = [reader.read(), reader.read(), reader.read()];
    send("1\r\na\r\n");
    expect(textOf(await reads[0])).toBe("a");
    send("1\r\nb\r\n0\r\n\r\n");
    expect(textOf(await reads[1])).toBe("b");
    expect((await reads[2]).done).toBe(true);
  });

  it("holds the client up while nobody reads on, and loses nothing", async () => {
    const { reader, req, send } = await reading();
    const first = reader.read();
    send("1\r\na\r\n");
    await first;
    const size = 8 * 1024 * 1024;
    send(`${size.toString(16)}\r\n${"x".repeat(size)}\r\n0\r\n\r\n`);
    while (!req.isPaused()) await setTimeout(5);
    await setTimeout(50);
    expect(req.socket.bytesRead).toBeLessThan(1024 * 1024);
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
    }
    expect(total).toBe(size);
  });

  it("gives what came before the client left, and then the error", async () => {
    const { reader, send } = await reading();
    reader.closed.catch(() => undefined);
    const piece = reader.read();
    send("1\r\na\r\n");
    expect(textOf(await piece)).toBe("a");
    const next = reader.read();
    socket.destroy();
    await expect(next).rejects.toThrow("The client closed the connection");
  });
});
