/** A body that is read only after its client has closed the connection. */
import type { Server } from "node:http";
import { connect, type AddressInfo, type Socket } from "node:net";
import { micro, type RouteContext } from "../micro";
import { isClientLeft } from "./client-left";
import { serve } from "./index";

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const READERS: Record<string, (request: Request, ctx: RouteContext) => Promise<unknown>> = {
  "ctx.body()": (_request, ctx) => ctx.body(),
  "request.text()": (request) => request.text(),
  "request.body": async (request) => {
    let text = "";
    const reader = (request.body as ReadableStream<Uint8Array>).getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return text;
      text += Buffer.from(value).toString();
    }
  },
};

describe.each([
  ["light", true],
  ["full", false],
])("a body read late, with %s objects", (_mode, lightweight) => {
  let server: Server;
  let logged: Array<unknown>;
  const { error, warn } = console;
  beforeEach(() => {
    logged = [];
    console.error = console.warn = (entry: unknown): void => void logged.push(entry);
  });
  afterEach(async () => {
    Object.assign(console, { error, warn });
    await new Promise((resolve) => server.close(resolve));
  });

  /** Send a request, and read its body once `ready` is over; what came of it. */
  const read = async (
    reader: string,
    sent: string,
    ready: (client: Socket, atServer: Socket) => unknown,
  ): Promise<{ value?: unknown; error?: unknown; finished: boolean; answer: string }> => {
    const result = { finished: false, answer: "" } as Awaited<ReturnType<typeof read>>;
    let client: Socket | undefined;
    let over = (): void => undefined;
    const settled = new Promise<void>((resolve) => (over = resolve));
    const app = micro();
    app.use(async (_request, _ctx, next) => {
      try {
        return await next();
      } finally {
        result.finished = true;
        over();
      }
    });
    app.post("/", async (request, ctx) => {
      await ready(client as Socket, await connected);
      try {
        result.value = await READERS[reader](request, ctx);
      } catch (error) {
        result.error = error;
        throw error;
      }
      return "read";
    });
    server = await serve(app, { port: 0, hostname: "127.0.0.1", studio: false, lightweight });
    const connected = new Promise<Socket>((resolve) => server.once("connection", resolve));
    client = connect((server.address() as AddressInfo).port, "127.0.0.1");
    client.on("data", (chunk) => (result.answer += String(chunk)));
    client.on("error", () => undefined);
    const closed = new Promise((resolve) => client?.once("close", resolve));
    client.write(
      "POST / HTTP/1.1\r\nHost: a.test\r\nConnection: close\r\n" +
        `Content-Type: text/plain\r\nContent-Length: 4\r\n\r\n${sent}`,
    );
    // A body that never settles fails its test here, and not at the test's own timeout.
    await Promise.race([settled, wait(1500)]);
    await Promise.race([closed, wait(500)]);
    client.destroy();
    return result;
  };

  describe.each(Object.keys(READERS))("%s", (reader) => {
    it.each([
      ["all", "text"],
      ["a part", "te"],
    ])("rejects when the client left after sending %s of it", async (_how, sent) => {
      const { finished, value, error } = await read(reader, sent, async (client, atServer) => {
        const gone = new Promise((resolve) => atServer.once("close", resolve));
        await wait(20);
        client.destroy();
        await gone;
        await wait(20);
      });
      expect(finished).toBe(true);
      expect(value).toBe(undefined);
      expect(isClientLeft(error)).toBe(true);
      expect(logged).toEqual([]);
    });

    it("gives a body that waited whole on an open connection", async () => {
      const { value, answer } = await read(reader, "text", () => wait(50));
      expect(value).toBe("text");
      expect(answer).toMatch(/^HTTP\/1.1 200 [^]*read$/);
    });
  });

  describe.each(Object.keys(READERS))(
    "%s in waitUntil(), answered before the body came",
    (reader) => {
      it.each([
        ["at once", 0, 4],
        ["after the answer", 20, 4],
        ["after the client left", 120, 4],
        ["at once, of a large body", 0, 400_000],
        ["after the answer, of a large body", 20, 400_000],
      ])("rejects when the client leaves, read %s", async (_when, late, length) => {
        let settled: { value?: unknown; error?: unknown } | undefined;
        const app = micro();
        app.post("/", (request, ctx) => {
          const read = async (): Promise<void> => {
            if (late > 0) await wait(late);
            await READERS[reader](request, ctx).then(
              (value) => (settled = { value }),
              (error) => {
                settled = { error };
                throw error;
              },
            );
          };
          ctx.waitUntil(read());
          return "answered";
        });
        server = await serve(app, { port: 0, hostname: "127.0.0.1", studio: false, lightweight });
        const client = connect((server.address() as AddressInfo).port, "127.0.0.1");
        client.on("error", () => undefined);
        const answer = new Promise((resolve) =>
          client.once("data", (data) => resolve(String(data))),
        );
        client.write(
          "POST / HTTP/1.1\r\nHost: a.test\r\n" +
            `Content-Type: text/plain\r\nContent-Length: ${length}\r\n\r\nte`,
        );
        expect(await answer).toMatch(/^HTTP\/1.1 200 /);
        await wait(50);
        client.destroy();
        for (let turn = 0; turn < 100 && !settled; turn++) await wait(10);
        expect(isClientLeft(settled?.error)).toBe(true);
        expect(logged).toEqual([]);
      });
    },
  );

  it("request.text() stays empty after the answer, for a request without a body", async () => {
    let late: unknown;
    const app = micro();
    app.post("/", (request, ctx) => {
      ctx.waitUntil(wait(50).then(async () => (late = await request.text())));
      return "answered";
    });
    server = await serve(app, { port: 0, hostname: "127.0.0.1", studio: false, lightweight });
    const { port } = server.address() as AddressInfo;
    const answer = await fetch(`http://127.0.0.1:${port}/`, { method: "POST" });
    expect(await answer.text()).toBe("answered");
    await wait(100);
    expect(late).toBe("");
    expect(logged).toEqual([]);
  });
});
