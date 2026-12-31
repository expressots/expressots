import { createServer, request as httpRequest, type Server, type ServerResponse } from "node:http";
import { connect, createServer as createNetServer, type AddressInfo } from "node:net";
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

/** A port nothing listens on. */
async function freePort(): Promise<number> {
  const probe = createNetServer();
  await new Promise<void>((resolve) => probe.listen(0, "127.0.0.1", resolve));
  const { port } = probe.address() as AddressInfo;
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

/** Whether something accepts a connection on the port. */
function connects(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const client = connect(port, "127.0.0.1");
    client.once("connect", () => {
      client.destroy();
      resolve(true);
    });
    client.once("error", () => resolve(false));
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
    expect(answer.headers["content-type"]).toContain("text/plain");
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

  it.each([true, false])(
    "aborts the request's signal when the client goes away (lightweight: %s)",
    async (lightweight) => {
      let started: () => void = () => undefined;
      const handlerStarted = new Promise<void>((resolve) => (started = resolve));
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
            started();
          }),
      );
      server = await serve(app, { port: 0, hostname: "127.0.0.1", lightweight });
      const { port } = server.address() as AddressInfo;
      const req = httpRequest({ host: "127.0.0.1", port, path: "/slow" });
      req.on("error", () => undefined);
      req.end();
      // Only once the server has the request: on a slow runner a fixed delay
      // could close the connection before the request arrived.
      await handlerStarted;
      req.destroy();
      await expect(sawAbort).resolves.toBe(true);
    },
  );

  it("gives a signal already aborted to code that first reads it after the client left", async () => {
    let read: (aborted: boolean) => void = () => undefined;
    const readLate = new Promise<boolean>((resolve) => (read = resolve));
    let started: () => void = () => undefined;
    const handlerStarted = new Promise<void>((resolve) => (started = resolve));
    const app = micro().get("/late", async (request) => {
      started();
      await new Promise((resolve) => setTimeout(resolve, 100));
      read(request.signal.aborted);
      return "never sent";
    });
    server = await serve(app, { port: 0, hostname: "127.0.0.1" });
    const { port } = server.address() as AddressInfo;
    const req = httpRequest({ host: "127.0.0.1", port, path: "/late" });
    req.on("error", () => undefined);
    req.end();
    await handlerStarted;
    req.destroy();
    await expect(readLate).resolves.toBe(true);
  });

  it("starts an application before it listens, and stops it after it closes", async () => {
    const steps: Array<string> = [];
    const routes = micro().get("/state", () => ({ steps: [...steps] }));
    const app = {
      handler: routes.handler,
      async start() {
        await new Promise((resolve) => setTimeout(resolve, 20));
        steps.push("started");
      },
      async stop() {
        steps.push("stopped");
      },
    };
    server = await serve(app, { port: 0, hostname: "127.0.0.1" });
    const answer = await exchange(server, { path: "/state" });
    expect(JSON.parse(answer.body.toString())).toEqual({ steps: ["started"] });
    await new Promise((resolve) => server.close(resolve));
    await new Promise((resolve) => setImmediate(resolve));
    expect(steps).toEqual(["started", "stopped"]);
  });

  it("opens no port when the application cannot start", async () => {
    const port = await freePort();
    const app = {
      handler: micro().handler,
      start: () => Promise.reject(new Error("database unreachable")),
    };
    await expect(serve(app, { port, hostname: "127.0.0.1" })).rejects.toThrow(
      "database unreachable",
    );
    await expect(connects(port)).resolves.toBe(false);
  });

  it("stops a started application when the port is taken", async () => {
    const taken = createNetServer();
    await new Promise<void>((resolve) => taken.listen(0, "127.0.0.1", resolve));
    const { port } = taken.address() as AddressInfo;
    let stopped = false;
    const app = {
      handler: micro().handler,
      start: async () => undefined,
      stop: async () => {
        stopped = true;
      },
    };
    try {
      // Word for word as core's FrameworkError writes it, with its `details`.
      const requestedBy = `serve({ port: ${port} })`;
      const fix =
        "Stop that process, or start on another port: PORT=<n>, where the application passes it to serve(app, { port }).";
      const why =
        "two processes cannot listen on one port: often it is this application, started before.";
      const what = `cannot listen on 127.0.0.1: port ${port} is in use by another process`;
      await expect(serve(app, { port, hostname: "127.0.0.1" })).rejects.toMatchObject({
        name: "FrameworkError",
        code: "EXP4001",
        message: `${requestedBy} ${what}.\n  Requested by: ${requestedBy}\n  Why: ${why}\n  Fix: ${fix}\n  Code: EXP4001`,
        details: { requestedBy, why, fix },
      });
      expect(stopped).toBe(true);
    } finally {
      await new Promise((resolve) => taken.close(resolve));
    }
  });

  it.each(["no-such-host.invalid", "http://localhost"])(
    "says what to give for the hostname %s, which has no address",
    async (hostname) => {
      let stopped = false;
      const app = { handler: micro().handler, stop: () => void (stopped = true) };
      const failed = await serve(app, { port: 0, hostname, studio: false }).then(
        () => undefined,
        (thrown) => thrown,
      );
      expect(failed).toMatchObject({
        name: "FrameworkError",
        code: "EXP4006",
        details: {
          requestedBy: `serve({ hostname: "${hostname}" })`,
          why: expect.stringContaining("an address of this machine"),
          fix: expect.stringContaining('"127.0.0.1"'),
        },
      });
      expect(failed.message).toMatch(
        /no address was found for that name \((ENOTFOUND|EAI_AGAIN)\)/,
      );
      expect(stopped).toBe(true);
    },
    20_000,
  );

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

  // `Request` refuses the method, so no copy of the request could be made.
  describe.each([true, false])("with lightweight: %p", (lightweight) => {
    it("answers TRACE with 400, and runs no middleware, route or fallback", async () => {
      let ran = 0;
      const app = micro().use((request, ctx, next) => {
        ran++;
        new Request(request);
        return next();
      });
      app.get("/", () => "ok");
      const fallback = (_req: unknown, res: ServerResponse): void => {
        ran++;
        res.end();
      };
      for (const options of [{ lightweight }, { lightweight, fallback }]) {
        server = createServer(toNodeHandler(app, options));
        await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
        const answer = await exchange(server, { method: "TRACE", path: "/" });
        expect([answer.status, answer.body.toString(), ran]).toEqual([400, "", 0]);
        expect((await exchange(server, { path: "/" })).body.toString()).toBe("ok");
        expect(ran).toBe(1);
        ran = 0;
        await new Promise((resolve) => server.close(resolve));
      }
    });
  });
});

describe("the Node adapter's light objects", () => {
  let server: Server;
  const json = { "content-type": "application/json" };

  afterEach(async () => {
    server?.closeAllConnections();
    await new Promise((resolve) => server?.close(resolve));
  });

  async function start(app: ReturnType<typeof micro>): Promise<string> {
    server = await serve(app, { port: 0, hostname: "127.0.0.1" });
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }

  it("pass for a Request and a Response", async () => {
    let seen: Record<string, unknown> = {};
    const app = micro().get("/check", (request) => {
      seen = {
        request: request instanceof Request,
        tag: Object.prototype.toString.call(request),
        method: request.method,
        url: request.url,
      };
      return { ok: true };
    });
    const base = await start(app);
    expect((await fetch(`${base}/check?q=1`)).status).toBe(200);
    expect(seen).toEqual({
      request: true,
      tag: "[object Request]",
      method: "GET",
      url: `${base}/check?q=1`,
    });
    // A Request built after the global was replaced is still a Request.
    expect(new Request("http://x.test/") instanceof Request).toBe(true);
    expect(new Response("x") instanceof Response).toBe(true);
  });

  it("send a Content-Length with a JSON or text answer", async () => {
    const app = micro()
      .get("/json", () => ({ name: "Ada" }))
      .get("/text", () => "<p>é</p>");
    server = await serve(app, { port: 0, hostname: "127.0.0.1" });
    const jsonAnswer = await exchange(server, { path: "/json" });
    expect(jsonAnswer.headers["content-length"]).toBe(String(jsonAnswer.body.byteLength));
    expect(jsonAnswer.headers["content-type"]).toBe("application/json");
    const textAnswer = await exchange(server, { path: "/text" });
    expect(textAnswer.headers["content-length"]).toBe(String(Buffer.byteLength("<p>é</p>")));
    expect(textAnswer.body.toString()).toBe("<p>é</p>");
  });

  it("let middleware change the response a handler's value became", async () => {
    const app = micro()
      .use(async (request, ctx, next) => {
        const response = await next();
        response.headers.set("server-timing", "total;dur=1");
        return response;
      })
      .get("/timed", () => ({ timed: true }));
    const base = await start(app);
    const answer = await fetch(`${base}/timed`);
    expect(answer.headers.get("server-timing")).toBe("total;dur=1");
    expect(await answer.json()).toEqual({ timed: true });
  });

  it("let new Request(request) copy the request, body included", async () => {
    const app = micro().post("/copy", async (request) => {
      const copy = new Request(request);
      return { method: copy.method, path: new URL(copy.url).pathname, body: await copy.json() };
    });
    const base = await start(app);
    const answer = await fetch(`${base}/copy`, {
      method: "POST",
      headers: json,
      body: JSON.stringify({ a: 1 }),
    });
    expect(await answer.json()).toEqual({ method: "POST", path: "/copy", body: { a: 1 } });
  });

  it("forward with fetch(new Request(url, request)) and request.clone()", async () => {
    const app = micro()
      .post("/echo", async (request, ctx) => ({ got: await ctx.body() }))
      .post("/proxy", (request) => fetch(new Request(`${base}/echo`, request)))
      .post("/clone", (request) => fetch(new Request(`${base}/echo`, request.clone())));
    const base = await start(app);
    for (const path of ["/proxy", "/clone"]) {
      const answer = await fetch(`${base}${path}`, {
        method: "POST",
        headers: json,
        body: JSON.stringify({ n: 2 }),
      });
      expect(await answer.json()).toEqual({ got: { n: 2 } });
    }
  });

  it("say what to do instead when the request goes to fetch() as it is", async () => {
    const app = micro({ environment: "development" }).post("/self", (request) => fetch(request));
    const base = await start(app);
    const errors = jest.spyOn(console, "error").mockImplementation(() => undefined);
    const answer = await fetch(`${base}/self`, { method: "POST", body: "x" });
    errors.mockRestore();
    expect(answer.status).toBe(500);
    expect((await answer.json()).detail).toContain("Pass request.clone()");
  });

  it("leave the same words from the application's own code as they are", async () => {
    const app = micro({ environment: "development" }).get("/own", () => {
      const missing = undefined as unknown as { window: unknown };
      return { value: missing.window };
    });
    const base = await start(app);
    const errors = jest.spyOn(console, "error").mockImplementation(() => undefined);
    const answer = await fetch(`${base}/own`);
    errors.mockRestore();
    expect((await answer.json()).detail).toBe(
      "Cannot read properties of undefined (reading 'window')",
    );
  });

  it("leave Deno's words from the application's own code as they are", async () => {
    const words = "Argument 1 is not of type Request";
    const app = micro({ environment: "development" }).get("/own", () => {
      throw new TypeError(words);
    });
    const base = await start(app);
    const errors = jest.spyOn(console, "error").mockImplementation(() => undefined);
    const answer = await fetch(`${base}/own`);
    errors.mockRestore();
    expect((await answer.json()).detail).toBe(words);
  });

  it("read the body as the handler's own stream when no ctx.body() comes first", async () => {
    const app = micro().post("/text", async (request) => ({ text: await request.text() }));
    const base = await start(app);
    const answer = await fetch(`${base}/text`, { method: "POST", body: "plain" });
    expect(await answer.json()).toEqual({ text: "plain" });
  });

  it("give a binary body as its own Uint8Array, not a view of Node's buffer pool", async () => {
    let bytes = new Uint8Array();
    const app = micro().post("/upload", async (request, ctx) => {
      bytes = await ctx.body<Uint8Array>();
      return { length: bytes.byteLength };
    });
    const base = await start(app);
    await fetch(`${base}/upload`, {
      method: "POST",
      headers: { "content-type": "application/octet-stream" },
      body: new Uint8Array([1, 2, 3]),
    });
    expect(Object.getPrototypeOf(bytes)).toBe(Uint8Array.prototype);
    expect([...bytes]).toEqual([1, 2, 3]);
    expect(bytes.buffer.byteLength).toBe(3);
  });

  it("parse JSON, a form and text sent in many chunks, a byte order mark dropped", async () => {
    const app = micro().post("/echo", async (request, ctx) => ({ got: await ctx.body() }));
    server = await serve(app, { port: 0, hostname: "127.0.0.1" });
    const { port } = server.address() as AddressInfo;
    const send = (type: string, parts: Array<Buffer>): Promise<unknown> =>
      new Promise((resolve, reject) => {
        const req = httpRequest(
          {
            host: "127.0.0.1",
            port,
            method: "POST",
            path: "/echo",
            headers: { "content-type": type },
          },
          (res) => {
            const chunks: Array<Buffer> = [];
            res.on("data", (chunk: Buffer) => chunks.push(chunk));
            res.on("end", () => resolve(JSON.parse(Buffer.concat(chunks).toString()).got));
          },
        );
        req.on("error", reject);
        for (const part of parts) req.write(part);
        req.end();
      });
    const bom = Buffer.from([0xef, 0xbb, 0xbf]);
    // "é" split across two chunks, as a multi-byte character may arrive.
    const name = Buffer.from(JSON.stringify({ name: "José" }));
    const cut = name.indexOf(0xc3) + 1;
    expect(
      await send("application/json", [bom, name.subarray(0, cut), name.subarray(cut)]),
    ).toEqual({ name: "José" });
    expect(
      await send("application/x-www-form-urlencoded; charset=utf-8", [Buffer.from("a=1&a=2&b=x")]),
    ).toEqual({ a: ["1", "2"], b: "x" });
    expect(await send("text/plain", [Buffer.from("one "), Buffer.from("two")])).toBe("one two");
  });

  it("let request.text() read a body ctx.body() has read", async () => {
    const app = micro().post("/twice", async (request, ctx) => ({
      parsed: await ctx.body(),
      raw: await request.text(),
    }));
    const base = await start(app);
    const answer = await fetch(`${base}/twice`, {
      method: "POST",
      headers: json,
      body: JSON.stringify({ a: 1 }),
    });
    expect(await answer.json()).toEqual({ parsed: { a: 1 }, raw: '{"a":1}' });
  });

  it("answer 413 to a streamed body over the limit and close the connection", async () => {
    const app = micro({ maxBodySize: 8 }).post("/echo", async (request, ctx) => ({
      body: await ctx.body(),
    }));
    server = await serve(app, { port: 0, hostname: "127.0.0.1" });
    const { port } = server.address() as AddressInfo;
    const answer = await new Promise<{ status: number; connection?: string }>((resolve, reject) => {
      const req = httpRequest({ host: "127.0.0.1", port, method: "POST", path: "/echo" }, (res) => {
        res.resume();
        resolve({ status: res.statusCode ?? 0, connection: res.headers.connection });
      });
      req.on("error", reject);
      // A body with no declared length that keeps coming.
      req.write("0123456789");
      req.write("0123456789");
    });
    expect(answer).toEqual({ status: 413, connection: "close" });
  });

  it("answer HEAD with the headers of a light response and no body", async () => {
    const app = micro().get("/page", () => ({ page: 1 }));
    server = await serve(app, { port: 0, hostname: "127.0.0.1" });
    const answer = await exchange(server, { method: "HEAD", path: "/page" });
    expect(answer.status).toBe(200);
    expect(answer.headers["content-length"]).toBe(String(JSON.stringify({ page: 1 }).length));
    expect(answer.body.byteLength).toBe(0);
  });
});
