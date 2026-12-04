import { request as httpRequest, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { micro } from "../micro";
import { serve, toNodeHandler } from "./index";

/** A raw HTTP exchange, so the test sees what Node puts on the wire. */
function exchange(
  server: Server,
  options: { method?: string; path: string; headers?: Record<string, string>; body?: Buffer },
): Promise<{ status: number; headers: Record<string, string | Array<string>>; body: Buffer }> {
  const { port } = server.address() as AddressInfo;
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      {
        host: "127.0.0.1",
        port,
        method: options.method ?? "GET",
        path: options.path,
        headers: options.headers,
      },
      (res) => {
        const chunks: Array<Buffer> = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () =>
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers as Record<string, string | Array<string>>,
            body: Buffer.concat(chunks),
          }),
        );
      },
    );
    req.on("error", reject);
    req.end(options.body);
  });
}

describe("the Node adapter", () => {
  let server: Server;

  afterEach(async () => {
    await new Promise((resolve) => server?.close(resolve));
  });

  it("serves an application on a port", async () => {
    const app = micro().get("/users/:id", (request, ctx) => ({ id: ctx.params.id }));
    server = await serve(app, { port: 0, hostname: "127.0.0.1" });
    const answer = await exchange(server, { path: "/users/5" });
    expect(answer.status).toBe(200);
    expect(answer.headers["content-type"]).toContain("application/json");
    expect(JSON.parse(answer.body.toString())).toEqual({ id: "5" });
  });

  it("streams a request body into the handler and keeps it byte for byte", async () => {
    const app = micro().post("/upload", async (request) => {
      const bytes = new Uint8Array(await request.arrayBuffer());
      return new Response(bytes, { headers: { "content-type": "application/octet-stream" } });
    });
    server = await serve(app, { port: 0, hostname: "127.0.0.1" });
    const sent = Buffer.from([0xff, 0x00, 0xfe, 0x80, 0x01, 0xc3, 0x28]);
    const answer = await exchange(server, {
      method: "POST",
      path: "/upload",
      headers: { "content-type": "application/octet-stream" },
      body: sent,
    });
    expect(answer.body.equals(sent)).toBe(true);
  });

  it("parses a JSON body sent over the socket", async () => {
    const app = micro().post("/echo", async (request, ctx) => ctx.body());
    server = await serve(app, { port: 0, hostname: "127.0.0.1" });
    const answer = await exchange(server, {
      method: "POST",
      path: "/echo",
      headers: { "content-type": "application/json" },
      body: Buffer.from(JSON.stringify({ name: "Ada" })),
    });
    expect(JSON.parse(answer.body.toString())).toEqual({ name: "Ada" });
  });

  it("refuses a body over the limit from its declared length", async () => {
    let read = false;
    const app = micro({ maxBodySize: 8 }).post("/echo", async (request, ctx) => {
      const body = await ctx.body();
      read = true;
      return { body };
    });
    server = await serve(app, { port: 0, hostname: "127.0.0.1" });
    const answer = await exchange(server, {
      method: "POST",
      path: "/echo",
      headers: { "content-type": "text/plain" },
      body: Buffer.from("0123456789"),
    });
    expect(answer.status).toBe(413);
    expect(answer.headers["content-type"]).toBe("application/problem+json");
    expect(read).toBe(false);
  });

  it("writes each Set-Cookie header separately", async () => {
    const app = micro().get("/login", () => {
      const headers = new Headers();
      headers.append("set-cookie", "a=1; Path=/");
      headers.append("set-cookie", "b=2; Path=/");
      return new Response("in", { headers });
    });
    server = await serve(app, { port: 0, hostname: "127.0.0.1" });
    const answer = await exchange(server, { path: "/login" });
    expect(answer.headers["set-cookie"]).toEqual(["a=1; Path=/", "b=2; Path=/"]);
  });

  it("sends a streamed response as it is produced", async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const app = micro().get(
      "/events",
      () =>
        new ReadableStream<Uint8Array>({
          async start(controller) {
            controller.enqueue(new TextEncoder().encode("first\n"));
            await gate;
            controller.enqueue(new TextEncoder().encode("second\n"));
            controller.close();
          },
        }),
    );
    server = await serve(app, { port: 0, hostname: "127.0.0.1" });
    const { port } = server.address() as AddressInfo;
    const firstChunk = await new Promise<string>((resolve, reject) => {
      const req = httpRequest({ host: "127.0.0.1", port, path: "/events" }, (res) => {
        res.once("data", (chunk: Buffer) => {
          resolve(chunk.toString());
          release();
          res.resume();
        });
      });
      req.on("error", reject);
      req.end();
    });
    expect(firstChunk).toBe("first\n");
  });

  it("answers HEAD with headers and no body", async () => {
    const app = micro().get("/page", () => "<p>hello</p>");
    server = await serve(app, { port: 0, hostname: "127.0.0.1" });
    const answer = await exchange(server, { method: "HEAD", path: "/page" });
    expect(answer.status).toBe(200);
    expect(answer.headers["content-type"]).toContain("text/html");
    expect(answer.body.byteLength).toBe(0);
  });

  it("keeps a path that starts with two slashes a path", async () => {
    const app = micro().get("/*rest", (request, ctx) => ({
      path: ctx.url.pathname,
      host: ctx.url.host,
    }));
    server = await serve(app, { port: 0, hostname: "127.0.0.1" });
    const answer = await exchange(server, { path: "//evil.example/x" });
    const body = JSON.parse(answer.body.toString());
    expect(body.path).toBe("//evil.example/x");
    expect(body.host).not.toBe("evil.example");
  });

  it("aborts the request's signal when the client goes away", async () => {
    let aborted: (reason: unknown) => void = () => undefined;
    const sawAbort = new Promise((resolve) => (aborted = resolve));
    const app = micro().get(
      "/slow",
      (request) =>
        new Promise((resolve) => {
          request.signal.addEventListener("abort", () => {
            aborted(true);
            resolve("never sent");
          });
        }),
    );
    server = await serve(app, { port: 0, hostname: "127.0.0.1" });
    const { port } = server.address() as AddressInfo;
    const req = httpRequest({ host: "127.0.0.1", port, path: "/slow" });
    req.on("error", () => undefined);
    req.end();
    setTimeout(() => req.destroy(), 50);
    await expect(sawAbort).resolves.toBe(true);
  });

  it("answers 400 to a request whose Host header makes no URL", async () => {
    const handler = toNodeHandler(micro().get("/", () => "ok"));
    let status = 0;
    const res = {
      statusCode: 200,
      once: () => res,
      end: () => {
        status = res.statusCode;
      },
    };
    handler(
      { url: "/", method: "GET", headers: { host: "bad host" }, socket: {} } as never,
      res as never,
    );
    expect(status).toBe(400);
  });
});
