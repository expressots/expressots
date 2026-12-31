/**
 * A body that is read in `waitUntil()`, when the request was answered already.
 * On Node alone: Bun and Deno have servers of their own under `node:http`,
 * which see to such a body themselves.
 */
import type { Server } from "node:http";
import { connect, type AddressInfo } from "node:net";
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

/** What a read says that comes too late, and what to do instead. */
const DROPPED = expect.stringMatching(/dropped when the request was answered[^]*Fix: .*before/);

describe.each([
  ["light", true],
  ["full", false],
])("a body read after the answer, with %s objects", (_mode, lightweight) => {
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

  describe.each(Object.keys(READERS))(
    "%s in waitUntil(), answered before the body came",
    (reader) => {
      it.each([
        ["at once", 0, 4, true],
        ["after the answer", 20, 4, false],
        ["after the client left", 120, 4, false],
        ["at once, of a large body", 0, 400_000, true],
        ["after the answer, of a large body", 20, 400_000, false],
      ])("rejects when the client leaves, read %s", async (_when, late, length, left) => {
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
        expect(isClientLeft(settled?.error)).toBe(left);
        // What was dropped before the client left is the application's mistake, and logged.
        if (!left) expect(settled?.error).toMatchObject({ message: DROPPED });
        expect(logged).toHaveLength(left ? 0 : 1);
      });
    },
  );

  describe.each(Object.keys(READERS))("%s first read in waitUntil()", (reader) => {
    const STARTS: Record<string, () => Promise<unknown>> = {
      "a microtask after": () => Promise.resolve(),
      "20 ms after": () => wait(20),
    };
    const cases = Object.keys(STARTS).flatMap((start) =>
      [8, 200_000, 400_000].flatMap((length) =>
        ["at once", "in parts", "in chunks"].flatMap((how) =>
          ["keep-alive", "close"].map((kept) => [start, length, how, kept] as const),
        ),
      ),
    );
    it.each(cases)("%s the answer: all of %i bytes sent %s, or an error (%s)", async (...of) => {
      const [start, length, how, kept] = of;
      let settled: { value?: unknown; error?: unknown } | undefined;
      const app = micro({ maxBodySize: 0 });
      app.post("/", (request, ctx) => {
        const read = async (): Promise<void> => {
          await STARTS[start]();
          settled = await READERS[reader](request, ctx).then(
            (value) => ({ value }),
            (error) => ({ error }),
          );
        };
        ctx.waitUntil(read());
        return "answered";
      });
      server = await serve(app, { port: 0, hostname: "127.0.0.1", studio: false, lightweight });
      // One that still sends when the server has ended its side, after the answer.
      const client = connect({
        port: (server.address() as AddressInfo).port,
        host: "127.0.0.1",
        allowHalfOpen: true,
      });
      client.on("error", () => undefined).resume();
      const body = "abcdefgh".repeat(length / 8);
      const chunked = how === "in chunks";
      const part = (text: string): string =>
        chunked ? `${text.length.toString(16)}\r\n${text}\r\n` : text;
      const half = length / 2;
      client.write(
        `POST / HTTP/1.1\r\nHost: a.test\r\nConnection: ${kept}\r\nContent-Type: text/plain\r\n` +
          (chunked ? "Transfer-Encoding: chunked" : `Content-Length: ${length}`) +
          `\r\n\r\n${part(how === "at once" ? body : body.slice(0, half))}`,
      );
      if (how !== "at once") {
        await wait(30);
        client.write(part(body.slice(half)) + (chunked ? "0\r\n\r\n" : ""));
      }
      for (let turn = 0; turn < 100 && !settled; turn++) await wait(10);
      client.destroy();
      expect(settled).toBeDefined();
      if (settled?.error) expect(settled.error).toMatchObject({ message: DROPPED });
      else expect(settled?.value === body).toBe(true);
    });

    it("is empty for a request without a body, and no error", async () => {
      let late: unknown = "never";
      const app = micro();
      app.post("/", (request, ctx) => {
        if (reader === "request.body") return void (late = undefined);
        const read = wait(20).then(() => READERS[reader](request, ctx));
        ctx.waitUntil(read.then((value) => (late = value)));
        return "answered";
      });
      server = await serve(app, { port: 0, hostname: "127.0.0.1", studio: false, lightweight });
      const { port } = server.address() as AddressInfo;
      const init = { method: "POST", headers: { "content-type": "text/plain" } };
      await (await fetch(`http://127.0.0.1:${port}/`, init)).text();
      for (let turn = 0; turn < 50 && late === "never"; turn++) await wait(10);
      expect(late || undefined).toBe(undefined);
      expect(logged).toEqual([]);
    });
  });
});
