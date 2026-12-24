/**
 * An answer that is there is written in the event of its request, without the
 * handler's promise. These compare what reaches the wire with and without.
 */

import type { Server } from "node:http";
import { connect, type AddressInfo } from "node:net";
import { DIRECT } from "../adapter-hooks";
import { micro, type FetchHandler, type MicroApp } from "../micro";
import { serve } from "./index";

const thenable = { then: (resolve: (value: unknown) => void) => resolve({ from: "then" }) };

function application(): MicroApp {
  return micro({ environment: "production" })
    .get("/value", () => ({ hello: "wörld" }))
    .get("/text", () => "text")
    .get("/empty", () => undefined)
    .get("/null", () => null)
    .get("/later", async () => ({ later: true }))
    .get("/thenable", () => thenable)
    .get("/throws", () => {
      throw Object.assign(new Error("no"), { status: 418 });
    })
    .get("/rejects", async () => {
      throw Object.assign(new Error("no"), { status: 418 });
    })
    .get("/users/:id", (_request, ctx) => ({ id: ctx.params.id, query: ctx.query }))
    .get("/response", () => new Response("made", { status: 201, headers: { "x-a": "1" } }))
    .get("/not-modified", () => new Response(null, { status: 304, headers: { etag: '"1"' } }))
    .get("/cookies", () => {
      const headers = new Headers([
        ["set-cookie", "a=1"],
        ["set-cookie", "b=2"],
      ]);
      return new Response("c", { headers });
    })
    .get("/stream", () => {
      const parts = ["one", "two"];
      return new ReadableStream({
        pull(controller) {
          const part = parts.shift();
          if (part) controller.enqueue(new TextEncoder().encode(part));
          else controller.close();
        },
      });
    })
    .get("/function", () => () => 1)
    .get(
      "/middleware",
      async (_request, _ctx, next) => {
        const response = await next();
        response.headers.set("x-after", "yes");
        return response;
      },
      () => ({ inside: true }),
    )
    .post("/echo", async (_request, ctx) => ({ body: await ctx.body() }))
    .post("/ignores", () => "not read");
}

describe("an answer that is there", () => {
  const servers: Array<Server> = [];
  afterEach(async () => {
    await Promise.all(
      servers.splice(0).map((server) => new Promise((resolve) => server.close(resolve))),
    );
  });

  const start = async (app: MicroApp | FetchHandler): Promise<Server> => {
    const server = await serve(app, { port: 0, hostname: "127.0.0.1", studio: false });
    servers.push(server);
    return server;
  };

  /** Everything that comes back on one connection, without the time of day. */
  const raw = (server: Server, sent: string): Promise<string> =>
    new Promise((resolve, reject) => {
      const socket = connect((server.address() as AddressInfo).port, "127.0.0.1");
      let answer = "";
      socket.setEncoding("latin1");
      socket.on("data", (chunk: string) => (answer += chunk));
      socket.on("error", reject);
      socket.on("close", () =>
        resolve(answer.replace(/^date: .*\r\n/gim, "").replace(/"timestamp":"[^"]*"/, "")),
      );
      socket.write(sent, "latin1");
    });

  it("is the same on the wire as one the handler's promise brings", async () => {
    const app = application();
    const direct = await start(app);
    // A function around the handler has no way around its promise.
    const promised = await start((...args) => app.handler(...args));
    const head = (method: string, path: string, more = ""): string =>
      `${method} ${path} HTTP/1.1\r\nHost: a.test\r\nConnection: close\r\n${more}\r\n`;
    const paths = [
      ...["/value", "/text", "/empty", "/null", "/later", "/thenable", "/throws", "/rejects"],
      ...["/users/1?a=1&a=2&b", "/users/%zz", "/users/%C3%A9", "/response", "/not-modified"],
      ...["/cookies", "/stream", "/function", "/middleware", "/a/../value", "//value", "/VALUE/"],
    ];
    const logged = jest.spyOn(console, "error").mockImplementation(() => undefined);
    const requests = [
      ...paths.flatMap((path) => ["GET", "HEAD", "OPTIONS"].map((method) => head(method, path))),
      head("POST", "/echo", "Content-Type: application/json\r\nContent-Length: 7\r\n") + '{"a":1}',
      head("POST", "/echo", "Content-Type: application/json\r\nContent-Length: 2\r\n") + "{a",
      head("POST", "/echo", "Content-Length: 9999999\r\n"),
      head("POST", "/ignores", "Content-Length: 3\r\n") + "abc",
      // Two on one connection, the second sent before the first is answered.
      head("GET", "/value").replace("close", "keep-alive") + head("GET", "/later"),
    ];
    const answers = await Promise.all(
      requests.map(async (request) => [await raw(direct, request), await raw(promised, request)]),
    );
    logged.mockRestore();
    answers.forEach(([ours, wanted], index) => {
      expect([requests[index], ours]).toEqual([requests[index], wanted]);
      expect(ours).toMatch(/^HTTP\/1\.1 \d{3} /);
    });
    expect(new Set(answers.map(([ours]) => ours.slice(9, 12)))).toEqual(
      new Set(["200", "201", "204", "304", "400", "404", "413", "418", "500"]),
    );
  });

  it("is a promise to whoever calls the handler", async () => {
    const { handler } = application();
    const answer = handler(new Request("http://a.test/value"));
    expect(answer).toBeInstanceOf(Promise);
    expect(await (await answer).json()).toEqual({ hello: "wörld" });
  });

  it("never goes around code that wraps the handler, also with its properties", async () => {
    const app = application();
    const refuse: FetchHandler = async () => new Response("no", { status: 403 });
    const wrapped = Object.assign(refuse, app.handler);
    expect(DIRECT.has(app.handler)).toBe(true);
    expect(DIRECT.has(wrapped)).toBe(false);
    for (const guarded of [wrapped, { ...app, handler: wrapped }]) {
      const server = await start(guarded);
      const sent = "GET /value HTTP/1.1\r\nHost: a.test\r\nConnection: close\r\n\r\n";
      expect(await raw(server, sent)).toMatch(/^HTTP\/1\.1 403 /);
    }
  });
});
