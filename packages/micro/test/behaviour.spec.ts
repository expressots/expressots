/**
 * What a micro application does, checked through its fetch handler alone.
 *
 * This file runs under Jest on Node, on Bun and on Deno (test/runtimes),
 * against the source, and inside workerd, against the built package
 * (test/workerd). It uses only the globals every runner provides, so a
 * difference between the runtimes is a failing test rather than a report
 * from production.
 */

import { HttpError, micro, type Handler, type Middleware, type MicroApp } from "@expressots/micro";

type Call = (app: MicroApp, path: string, init?: RequestInit) => Promise<Response>;

// test/behaviour-node.spec.ts sets microCall to send each request over HTTP
// through the Node adapter, and runs this file a second time.
const call: Call =
  (globalThis as { microCall?: Call }).microCall ??
  ((app, path, init) => app.handler(new Request(`https://example.test${path}`, init)));

type Then = (resolve: (value: unknown) => void, reject: (error: unknown) => void) => void;
/** A native promise with a `then` of its own, which returns nothing. */
const own = (promise: Promise<unknown>, then: Then) =>
  Object.assign(promise, { then }) as Promise<unknown>;
/** The least a library's promise can be: a `then`, and no `catch`. */
const bare = (then: Then) => ({ then }) as unknown as Promise<unknown>;

describe("micro routing", () => {
  it("answers a route and decodes its parameters", async () => {
    const app = micro().get("/users/:id", (request, ctx) => ({ id: ctx.params.id }));
    const response = await call(app, "/users/caf%C3%A9");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(await response.json()).toEqual({ id: "café" });
  });

  it("matches as Express does: any case, with or without a trailing slash", async () => {
    const app = micro().get("/Users", () => "ok");
    expect((await call(app, "/users")).status).toBe(200);
    expect((await call(app, "/USERS/")).status).toBe(200);
  });

  it("takes the method as it is sent: letter case is part of its name", async () => {
    const app = micro().patch("/orders", () => "ok");
    // Not through call(): a Node server refuses such a method before the application.
    const send = (method: string) =>
      app.handler({
        url: "https://example.test/orders",
        method,
        headers: new Headers(),
        body: null,
      } as Request);
    expect((await send("PATCH")).status).toBe(200);
    expect((await send("patch")).status).toBe(404);
    expect((await send("Patch")).status).toBe(404);
  });

  it("puts the global prefix before every route", async () => {
    const app = micro({ globalPrefix: "/api/" }).get("/health", () => ({ ok: true }));
    expect((await call(app, "/api/health")).status).toBe(200);
    expect((await call(app, "/health")).status).toBe(404);
    expect(app.routes()).toEqual([{ method: "GET", path: "/api/health" }]);
  });

  it("takes parameters inside a segment and a named wildcard at the end", async () => {
    const app = micro()
      .get("/files/:name.:ext", (request, ctx) => ctx.params)
      .get("/static/*rest", (request, ctx) => ctx.params);
    expect(await (await call(app, "/files/report.pdf")).json()).toEqual({
      name: "report",
      ext: "pdf",
    });
    expect(await (await call(app, "/static/css/site.css")).json()).toEqual({
      rest: "css/site.css",
    });
  });

  it("ends a parameter at the first text before the next parameter", async () => {
    const app = micro()
      .get("/files/:name.:ext", (request, ctx) => ctx.params)
      .get("/days/:y-:m-:d.json", (request, ctx) => ctx.params);
    const params = async (path: string) => (await call(app, path)).json();
    expect(await params("/files/a.b.txt")).toEqual({ name: "a", ext: "b.txt" });
    expect(await params("/days/2026-12-24-25.json")).toEqual({ y: "2026", m: "12", d: "24-25" });
    expect((await call(app, "/files/readme")).status).toBe(404);
  });

  it("refuses a wildcard with no name, saying how to write one", () => {
    expect(() => micro().get("/*", () => "x")).toThrow("/*rest, last, for all others");
  });

  it("answers HEAD with the GET route's status and headers and no body", async () => {
    const app = micro().get("/page", () => "<p>hello</p>");
    const response = await call(app, "/page", { method: "HEAD" });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/plain");
    expect(await response.text()).toBe("");
  });

  it("answers OPTIONS with the methods the path has", async () => {
    const app = micro()
      .get("/items", () => [])
      .post("/items", () => ({}));
    const response = await call(app, "/items", { method: "OPTIONS" });
    expect(response.status).toBe(200);
    expect(response.headers.get("allow")).toBe("GET,HEAD,POST");
  });
});

describe("micro paths with characters a URL encodes", () => {
  const status = async (app: MicroApp, path: string) => (await call(app, path)).status;

  it("matches a route written in plain letters, or encoded in either case", async () => {
    for (const path of ["/café", "/caf%C3%A9", "/caf%c3%a9"]) {
      const app = micro().get(path, () => "ok");
      for (const sent of ["/café", "/caf%C3%A9", "/caf%c3%a9", "/CAF%C3%A9/"])
        expect([path, sent, await status(app, sent)]).toEqual([path, sent, 200]);
      expect(await status(app, "/cafe")).toBe(404);
    }
    const app = micro()
      .get("/a b", () => "ok")
      .get("/{x}", () => "ok")
      .get("/日本/🎉", () => "ok");
    for (const sent of ["/a%20b", "/{x}", "/%7bx%7D", "/日本/🎉"])
      expect([sent, await status(app, sent)]).toEqual([sent, 200]);
  });

  it("takes parameters and a wildcard beside such letters", async () => {
    const app = micro()
      .get("/menü/:id", (request, ctx) => ctx.params)
      .get("/von:fromé:to", (request, ctx) => ctx.params)
      .get("/größe/*rest", (request, ctx) => ctx.params);
    expect(await (await call(app, "/menü/crème")).json()).toEqual({ id: "crème" });
    expect(await (await call(app, "/von1é2")).json()).toEqual({ from: "1", to: "2" });
    expect(await (await call(app, "/größe/a/ü")).json()).toEqual({ rest: "a/ü" });
  });

  it.each(["/menü", "/men%C3%BC", "/men%c3%bc", "menü/"])(
    "runs middleware mounted at %s, whichever route answers",
    async (mount) => {
      const seen: Array<string> = [];
      const app = micro()
        .use(mount, (request, ctx, next) => {
          seen.push(ctx.url.pathname);
          return next();
        })
        .get("/:page/x", () => "page")
        .get("/*rest", () => "rest");
      for (const path of ["/men%C3%BC", "/men%c3%bc/x", "/MEN%C3%BC/y/z"]) await call(app, path);
      expect(seen).toEqual(["/men%C3%BC", "/men%c3%bc/x", "/MEN%C3%BC/y/z"]);
      await call(app, "/men%C3%BCs");
      await call(app, "/menu/x");
      expect(seen).toHaveLength(3);
    },
  );

  it("takes them in the global prefix, and lists every path as it was written", async () => {
    const app = micro({ globalPrefix: "/größe" })
      .get("/a b", () => "ok")
      .post("/caf%C3%A9", () => "ok")
      .get("/café", () => "ok");
    expect(await status(app, "/gr%C3%B6%C3%9Fe/a%20b")).toBe(200);
    expect(app.routes()).toEqual([
      { method: "GET", path: "/größe/a b" },
      { method: "POST", path: "/größe/caf%C3%A9" },
      { method: "GET", path: "/größe/café" },
    ]);
    const options = await call(app, "/größe/café", { method: "OPTIONS" });
    expect(options.headers.get("allow")).toBe("POST,GET,HEAD");
  });

  it("suggests such a route, as it was written", async () => {
    const app = micro({ environment: "development" }).post("/café", () => "ok");
    const suggested = async (path: string) =>
      (await (await call(app, path)).json()).suggestions[0] as object;
    expect(await suggested("/café")).toEqual({
      method: "POST",
      path: "/café",
      similarity: 100,
      reason: "Route exists but method is POST (you used GET)",
    });
    expect(await suggested("/cafés")).toMatchObject({
      path: "/café",
      reason: "Very similar route",
    });
  });

  it("decodes nothing of a request: an encoded plain letter is another path", async () => {
    let ran = 0;
    const app = micro()
      .use("/admin", (request, ctx, next) => (ran++, next()))
      .get("/admin", () => "admin")
      .get("/:page", (request, ctx) => ctx.params);
    expect(await (await call(app, "/%61dmin")).json()).toEqual({ page: "admin" });
    expect(ran).toBe(0);
    expect(await (await call(app, "/admin")).text()).toBe("admin");
    expect(ran).toBe(1);
  });

  it.each([
    ["/admin/*", "/admin"],
    ["/admin/*rest", "/admin"],
    ["/admin//*", "/admin"],
    ["api/v1/:id", "/api/v1"],
    ["/api/:id/admin/*", "/api"],
    ["/api/v:version", "/api"],
    ["/api/users?", "/api"],
    ["/api/a#b", "/api"],
    ["/api\\admin", ""],
    ["/admin*", ""],
    ["/*", ""],
    ["*", ""],
    ["/:id", ""],
  ])("refuses use(%j), which is no prefix, and names the line to write", (path, prefix) => {
    const app = micro();
    let error: unknown;
    try {
      app.use(path, () => undefined);
    } catch (thrown) {
      error = thrown;
    }
    const below = prefix && `use("${prefix}", ...) for ${prefix} and all below it, or `;
    expect(error).toMatchObject({
      name: "FrameworkError",
      code: "EXP4006",
      details: {
        requestedBy: `use("${path}")`,
        why: "the path is a prefix, which covers itself and all below it; it takes no pattern.",
        fix: `Write ${below}use(...) without a path for every request.`,
      },
    });
  });

  it("takes any plain path in use(), for itself and all below it, and none for all", async () => {
    for (const [path, below] of [
      ["/admin", "/admin/users"],
      ["/admin/", "/admin"],
      ["/caf\u00e9", "/caf%C3%A9/a"],
      ["/at/10:30", "/at/10:30/a"],
      ["/a.b+(c)", "/a.b+(c)"],
      ["/", "/any"],
      ["", "/any"],
    ]) {
      const app = micro().use(path, () => "ran");
      expect([path, await (await call(app, below)).text()]).toEqual([path, "ran"]);
    }
    const app = micro();
    expect(app.use(() => "ran")).toBe(app);
    expect(await (await call(app, "/any")).text()).toBe("ran");
  });

  it("takes a % as it stands, and é as one character or two as two paths", async () => {
    const app = micro()
      .get("/100%", () => "ok")
      .get("/caf\u00e9", () => "one")
      .get("/cafe\u0301", () => "two");
    expect(await status(app, "/100%")).toBe(200);
    expect(await status(app, "/100%25")).toBe(404);
    expect(await (await call(app, "/caf%C3%A9")).text()).toBe("one");
    expect(await (await call(app, "/cafe%CC%81")).text()).toBe("two");
  });
});

describe("micro routing among many routes", () => {
  it("answers the first route that matches, in the order they were added", async () => {
    const app = micro()
      .get("/users/:id", (request, ctx) => ({ route: "param", id: ctx.params.id }))
      .get("/users/me", () => ({ route: "static" }))
      .get("/teams/me", () => ({ route: "static" }))
      .get("/teams/:id", (request, ctx) => ({ route: "param", id: ctx.params.id }));
    expect(await (await call(app, "/users/me")).json()).toEqual({ route: "param", id: "me" });
    expect(await (await call(app, "/teams/me")).json()).toEqual({ route: "static" });
    expect(await (await call(app, "/teams/7")).json()).toEqual({ route: "param", id: "7" });
  });

  it("answers each of many routes, and one added after the first request", async () => {
    const app = micro({ globalPrefix: "/api" });
    for (let i = 0; i < 150; i++) {
      app.get(`/items${i}`, () => ({ list: i }));
      app.get(`/items${i}/:id`, (request, ctx) => ({ item: i, id: ctx.params.id }));
      app.post(`/items${i}`, () => ({ created: i }));
    }
    expect(await (await call(app, "/api/items0")).json()).toEqual({ list: 0 });
    expect(await (await call(app, "/api/ITEMS149/9/")).json()).toEqual({ item: 149, id: "9" });
    expect(await (await call(app, "/api/items77", { method: "POST" })).json()).toEqual({
      created: 77,
    });
    expect((await call(app, "/api/items150")).status).toBe(404);
    app.get("/items150", () => ({ late: true }));
    expect(await (await call(app, "/api/items150")).json()).toEqual({ late: true });
  });

  it("matches a percent-encoded path segment in any case", async () => {
    const app = micro().get("/caf%C3%A9/menu", () => ({ ok: true }));
    expect((await call(app, "/CAF%c3%a9/MENU")).status).toBe(200);
  });
});

describe("micro responses", () => {
  it("sends what a handler returns by its type", async () => {
    const app = micro()
      .get("/text", () => "<b>hi</b>")
      .get("/json", () => ({ a: 1 }))
      .get("/null", () => null)
      .get("/nothing", () => undefined)
      .get("/bytes", () => new Uint8Array([0, 255, 128]))
      .get("/own", () => new Response("made", { status: 202, headers: { "x-own": "yes" } }));

    const text = await call(app, "/text");
    // Never HTML: a string can carry what a caller sent.
    expect(text.headers.get("content-type")?.toLowerCase()).toBe("text/plain; charset=utf-8");
    expect(await text.text()).toBe("<b>hi</b>");
    expect(await (await call(app, "/json")).json()).toEqual({ a: 1 });
    expect(await (await call(app, "/null")).json()).toBeNull();
    const nothing = await call(app, "/nothing");
    expect(nothing.status).toBe(204);
    expect(nothing.body).toBeNull();
    expect([...new Uint8Array(await (await call(app, "/bytes")).arrayBuffer())]).toEqual([
      0, 255, 128,
    ]);
    const own = await call(app, "/own");
    expect(own.status).toBe(202);
    expect(own.headers.get("x-own")).toBe("yes");
  });

  it("names a type for bytes and streams: a Blob's own, or application/octet-stream", async () => {
    const bytes = new Uint8Array([1, 2]);
    const app = micro()
      .get("/typed-array", () => bytes)
      .get("/array-buffer", () => bytes.buffer)
      .get("/stream", () => new Response(bytes).body)
      .get("/blob", () => new Blob([bytes]))
      .get("/file", () => new File([bytes], "a.bin"))
      .get("/png", () => new Blob([bytes], { type: "image/png" }))
      .get("/own", () => new Response(bytes));
    for (const [path, type] of [
      ["/typed-array", "application/octet-stream"],
      ["/array-buffer", "application/octet-stream"],
      ["/stream", "application/octet-stream"],
      ["/blob", "application/octet-stream"],
      ["/file", "application/octet-stream"],
      ["/png", "image/png"],
      ["/own", null],
    ] as const) {
      const response = await call(app, path);
      expect([path, response.headers.get("content-type")]).toEqual([path, type]);
      expect([...new Uint8Array(await response.arrayBuffer())]).toEqual([1, 2]);
    }
  });

  it("answers with the status a handler sets, whatever the method", async () => {
    const app = micro().patch("/users/:id", (request, ctx) => ({ id: ctx.params.id }));
    const response = await call(app, "/users/7", { method: "PATCH" });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ id: "7" });
  });

  it("streams a ReadableStream as it is produced", async () => {
    const app = micro().get(
      "/stream",
      () =>
        new ReadableStream<Uint8Array>({
          start(controller) {
            const encoder = new TextEncoder();
            controller.enqueue(encoder.encode("one,"));
            controller.enqueue(encoder.encode("two"));
            controller.close();
          },
        }),
    );
    expect(await (await call(app, "/stream")).text()).toBe("one,two");
  });

  it("keeps every Set-Cookie header", async () => {
    const app = micro().get("/login", () => {
      const headers = new Headers();
      headers.append("set-cookie", "a=1; Path=/");
      headers.append("set-cookie", "b=2; Path=/");
      return new Response(null, { status: 204, headers });
    });
    const response = await call(app, "/login");
    expect(response.headers.getSetCookie()).toEqual(["a=1; Path=/", "b=2; Path=/"]);
  });
});

describe("micro requests", () => {
  it("keeps every value of a repeated query key, in order", async () => {
    const app = micro().get("/search", (request, ctx) => ctx.query);
    const body = await (await call(app, "/search?tag=a&tag=b&q=x")).json();
    expect(body).toEqual({ tag: ["a", "b"], q: "x" });
  });

  it("takes any name in a query or a form as a plain name", async () => {
    const app = micro()
      .get("/query", (request, ctx) => ({
        names: Object.keys(ctx.query),
        values: Object.values(ctx.query),
        inherited: String(ctx.query.constructor ?? "none"),
      }))
      .post("/form", async (request, ctx) => {
        const form = (await ctx.body()) as Record<string, unknown>;
        return [Object.keys(form), Object.values(form)];
      });
    const text = "constructor=1&__proto__=2&__proto__=3&toString=4";
    const names = ["constructor", "__proto__", "toString"];
    const values = ["1", ["2", "3"], "4"];
    expect(await (await call(app, `/query?${text}`)).json()).toEqual({
      names,
      values,
      inherited: "1",
    });
    for (const path of ["/query", "/query?a=1"])
      expect(await (await call(app, path)).json()).toMatchObject({ inherited: "none" });

    const multipart = new FormData();
    new URLSearchParams(text).forEach((value, name) => multipart.append(name, value));
    for (const body of [new URLSearchParams(text), multipart])
      expect(await (await call(app, "/form", { method: "POST", body })).json()).toEqual([
        names,
        values,
      ]);
  });

  it("parses a body by its content type", async () => {
    const app = micro().post("/echo", async (request, ctx) => ({ body: await ctx.body() }));
    const json = await call(app, "/echo", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Ada" }),
    });
    expect(await json.json()).toEqual({ body: { name: "Ada" } });

    const form = await call(app, "/echo", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: "a=1&a=2&b=3",
    });
    expect(await form.json()).toEqual({ body: { a: ["1", "2"], b: "3" } });

    const text = await call(app, "/echo", {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body: "plain",
    });
    expect(await text.json()).toEqual({ body: "plain" });
  });

  it("keeps a binary body byte for byte", async () => {
    const app = micro().post("/upload", async (request, ctx) => {
      const bytes = await ctx.body<Uint8Array>();
      return { length: bytes.byteLength, first: bytes[0], last: bytes[bytes.byteLength - 1] };
    });
    const sent = new Uint8Array([0xff, 0x00, 0xfe, 0x80, 0x01]);
    const response = await call(app, "/upload", {
      method: "POST",
      headers: { "content-type": "application/octet-stream" },
      body: sent,
    });
    expect(await response.json()).toEqual({ length: 5, first: 0xff, last: 0x01 });
  });

  it("parses a multipart form, a repeated field becoming an array and a file a File", async () => {
    const form = new FormData();
    form.append("name", "Ada");
    form.append("tag", "a");
    form.append("tag", "b");
    form.append("file", new Blob([new Uint8Array([1, 2, 3])]), "f.bin");
    const app = micro().post("/form", async (request, ctx) => {
      const fields = await ctx.body<Record<string, unknown>>();
      const file = fields.file as File;
      return { name: fields.name, tag: fields.tag, file: [file.name, file.size] };
    });
    const response = await call(app, "/form", { method: "POST", body: form });
    expect(await response.json()).toEqual({ name: "Ada", tag: ["a", "b"], file: ["f.bin", 3] });
  });

  it("answers a body over the limit with 413 as it streams in", async () => {
    const app = micro({ maxBodySize: 8 }).post("/echo", async (request, ctx) => ({
      body: await ctx.body(),
    }));
    const chunks = ["01234", "56789"];
    const streamed = await call(app, "/echo", {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body: new ReadableStream<Uint8Array>({
        pull(controller) {
          const chunk = chunks.shift();
          if (chunk === undefined) controller.close();
          else controller.enqueue(new TextEncoder().encode(chunk));
        },
      }),
      duplex: "half",
    } as RequestInit);
    expect(streamed.status).toBe(413);
    expect(await streamed.json()).toMatchObject({
      title: "Content Too Large",
      details: { limit: 8 },
    });

    const small = await call(app, "/echo", {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body: "short",
    });
    expect(await small.json()).toEqual({ body: "short" });
  });

  it("answers a promise that has its own then", async () => {
    const own = <T>(promise: Promise<T>): Promise<T> =>
      Object.assign(promise, {
        then(resolve: (value: T) => void, reject: (error: unknown) => void) {
          void Promise.prototype.then.call(promise, resolve as never, reject);
        },
      });
    const app = micro()
      .get("/gives", () => own(Promise.resolve({ ok: true })))
      .get("/fails", () => own(Promise.reject(new HttpError(409, "Taken"))));
    const gives = await call(app, "/gives");
    expect(gives.status).toBe(200);
    expect(await gives.json()).toEqual({ ok: true });
    const fails = await call(app, "/fails");
    expect(fails.status).toBe(409);
    expect(await fails.json()).toMatchObject({ status: 409, detail: "Taken" });
  });

  it("answers what a promise's own then gives, not what the promise holds", async () => {
    const promise = Promise.resolve({ from: "held" });
    const app = micro().get("/", () =>
      Object.assign(promise, {
        then: (resolve: (value: unknown) => void) => resolve({ from: "then" }),
      }),
    );
    expect(await (await call(app, "/")).json()).toEqual({ from: "then" });
  });

  it("joins a body that arrives in chunks of any size, in their order", async () => {
    const app = micro().post("/echo", (request, ctx) => ctx.body());
    const chunks = ["one ", "", "two and ", "3"];
    const response = await call(app, "/echo", {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body: new ReadableStream<Uint8Array>({
        pull(controller) {
          const chunk = chunks.shift();
          if (chunk === undefined) controller.close();
          else controller.enqueue(new TextEncoder().encode(chunk));
        },
      }),
      duplex: "half",
    } as RequestInit);
    expect(await response.text()).toBe("one two and 3");
  });

  it("stops reading a stream that passes the limit, and cancels it", async () => {
    const app = micro({ maxBodySize: 8 }).post("/echo", (request, ctx) => ctx.body());
    let pulled = 0;
    let cancelled = false;
    // Called directly: over a socket the stream is the client's to cancel.
    const request = new Request("http://localhost/echo", {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body: new ReadableStream<Uint8Array>({
        pull(controller) {
          // Without an end: only a reader that stops gets past it.
          pulled++;
          controller.enqueue(new Uint8Array(5));
        },
        cancel() {
          cancelled = true;
        },
      }),
      duplex: "half",
    } as RequestInit);
    const response = await app.handler(request);
    expect(response.status).toBe(413);
    expect(cancelled).toBe(true);
    expect(pulled).toBeLessThan(10);
  });

  it.each([NaN, -1, 1.5, Infinity, "5mb"])("does not start with a maxBodySize of %p", (limit) => {
    expect(() => micro({ maxBodySize: limit as number })).toThrow(
      `createApp() or micro() cannot use this ${typeof limit} as maxBodySize.\n  Requested by: createApp() or micro()\n  Why: it counts bytes.\n` +
        "  Fix: Use a whole number of bytes, or 0 for no limit.\n  Code: EXP4006",
    );
  });

  it("names the kind of a wrong maxBodySize, not its text", () => {
    let error: unknown;
    try {
      micro({ maxBodySize: "text of a setting" as unknown as number });
    } catch (thrown) {
      error = thrown;
    }
    expect((error as Error).message).toContain("cannot use this string as maxBodySize.");
    expect(`${(error as Error).stack} ${JSON.stringify(error)}`).not.toContain("text of a setting");
  });

  describe("with a streamed body over the limit", () => {
    // Not through call(): this is the fetch handler's own reading of a body.
    const send = (app: MicroApp, cancel: () => Promise<void> | void) => {
      let left = 40;
      const body = new ReadableStream<Uint8Array>({
        pull(controller) {
          if (left-- > 0) controller.enqueue(new Uint8Array(65536));
          else controller.close();
        },
        cancel,
      });
      return app.handler(
        new Request("https://example.test/", {
          method: "POST",
          body,
          duplex: "half",
        } as RequestInit),
      );
    };

    it("answers 413 while a middleware holds a clone nobody reads", async () => {
      const clones: Array<Request> = [];
      const app = micro({ maxBodySize: 100000 })
        .use((request, ctx, next) => (clones.push(request.clone()), next()))
        .post("/", (request, ctx) => ctx.body());
      let cancelled = 0;
      expect((await send(app, () => void cancelled++)).status).toBe(413);
      // The clone still has the whole body for whoever holds it.
      expect(cancelled).toBe(0);
      expect((await clones[0].arrayBuffer()).byteLength).toBe(40 * 65536);
    });

    it("cancels the body, and answers 413 also when that fails or never ends", async () => {
      const app = micro({ maxBodySize: 100000 }).post("/", (request, ctx) => ctx.body());
      let cancelled = 0;
      for (const end of [
        () => undefined,
        () => Promise.reject(new Error("no")),
        () => new Promise<void>(() => undefined),
      ])
        expect((await send(app, () => (cancelled++, end()))).status).toBe(413);
      expect(cancelled).toBe(3);
      // A rejection nobody handled would fail the run by now.
      await new Promise((resolve) => setTimeout(resolve, 5));
    });
  });

  it("reads any size with a maxBodySize of 0", async () => {
    const app = micro({ maxBodySize: 0 }).post("/size", async (request, ctx) => ({
      size: (await ctx.body<string>()).length,
    }));
    const body = "x".repeat(2 * 1024 * 1024);
    expect(await (await call(app, "/size", { method: "POST", body })).json()).toEqual({
      size: body.length,
    });
  });

  describe("with ctx.maxBodySize", () => {
    /** The body with its length declared, then with none: a stream. */
    const both = async (app: MicroApp, body: string): Promise<Array<Response>> => {
      const headers = { "content-type": "text/plain" };
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          for (const byte of new TextEncoder().encode(body))
            controller.enqueue(new Uint8Array([byte]));
          controller.close();
        },
      });
      return [
        await call(app, "/echo", { method: "POST", headers, body }),
        await call(app, "/echo", {
          method: "POST",
          headers,
          body: stream,
          duplex: "half",
        } as RequestInit),
      ];
    };
    const expectBoth = async (app: MicroApp, body: string, answer: object): Promise<void> => {
      for (const response of await both(app, body))
        expect({ status: response.status, ...(await response.json()) }).toMatchObject(answer);
    };
    const refusedAt = (limit: number): object => ({ status: 413, details: { limit } });

    it("reads up to the limit a route's middleware sets, larger or smaller", async () => {
      const app = (own: number): MicroApp =>
        micro({ maxBodySize: 8 }).post(
          "/echo",
          (request, ctx) => {
            ctx.maxBodySize = own;
          },
          async (request, ctx) => ({ body: await ctx.body() }),
        );
      await expectBoth(app(12), "123456789012", { status: 200, body: "123456789012" });
      await expectBoth(app(12), "1234567890123", refusedAt(12));
      await expectBoth(app(4), "1234", { status: 200, body: "1234" });
      await expectBoth(app(4), "12345", refusedAt(4));
    });

    it("holds a body a middleware has read to the route's smaller limit, in bytes", async () => {
      const app = micro({ maxBodySize: 8 })
        .use(async (request, ctx) => void (await ctx.body()))
        .post("/echo", async (request, ctx) => {
          ctx.maxBodySize = 4;
          return { body: await ctx.body(), again: await ctx.body() };
        });
      await expectBoth(app, "éé", { status: 200, body: "éé", again: "éé" });
      await expectBoth(app, "ééé", refusedAt(4));
      await expectBoth(app, "123456789", refusedAt(8));
    });

    it.each([NaN, -1, 1.5, Infinity, undefined, null, "5mb"])(
      "reads no body when a middleware sets it to %p, and answers 500 with the fix",
      async (limit) => {
        const quiet = console.error;
        console.error = () => undefined;
        let read = false;
        try {
          for (const readBefore of [false, true]) {
            const app = micro({ environment: "development" })
              .use(async (request, ctx) => {
                if (readBefore) await ctx.body();
                ctx.maxBodySize = limit as number;
              })
              .post("/echo", async (request, ctx) => {
                await ctx.body();
                read = true;
              });
            for (const response of await both(app, "12345")) {
              expect(response.status).toBe(500);
              const { detail, errorCode } = await response.json();
              expect(errorCode).toBe("EXP4006");
              expect(detail).toContain(`cannot use this ${typeof limit} as maxBodySize.`);
              expect(detail).toContain("Fix: Use a whole number of bytes, or 0 for no limit.");
            }
          }
        } finally {
          console.error = quiet;
        }
        expect(read).toBe(false);
      },
    );

    it("keeps a body the application's limit refused refused, whatever the route allows", async () => {
      const app = micro({ maxBodySize: 8 })
        .use(async (request, ctx) => {
          await ctx.body().catch(() => undefined);
        })
        .post("/echo", async (request, ctx) => {
          ctx.maxBodySize = 100;
          return { body: await ctx.body() };
        });
      await expectBoth(app, "12345678", { status: 200, body: "12345678" });
      await expectBoth(app, "123456789", refusedAt(8));
    });
  });

  it("answers a malformed JSON body with 400", async () => {
    const app = micro().post("/echo", async (request, ctx) => ctx.body());
    const response = await call(app, "/echo", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{not json",
    });
    expect(response.status).toBe(400);
    expect(response.headers.get("content-type")).toBe("application/problem+json");
    expect((await response.json()).detail).toBe("The request body is not valid JSON.");
  });

  it.each([
    ["has no part", "multipart/form-data; boundary=x", "not a form"],
    ["ends inside a part", "multipart/form-data; boundary=x", "--x\r\nContent-Disposition: form-d"],
    ["names no boundary", "multipart/form-data", "--x--"],
  ])("answers with 400 a multipart body that %s", async (what, type, body) => {
    const app = micro().post("/form", async (request, ctx) => ctx.body());
    const response = await call(app, "/form", {
      method: "POST",
      headers: { "content-type": type },
      body,
    });
    expect(response.status).toBe(400);
    expect(response.headers.get("content-type")).toBe("application/problem+json");
    expect((await response.json()).detail).toBe(
      "The request body is not valid multipart/form-data.",
    );
  });

  it("gives a Worker's env and execution context to handlers", async () => {
    const waited: Array<Promise<unknown>> = [];
    const app = micro<{ GREETING: string }>().get("/greet", (request, ctx) => {
      ctx.waitUntil(Promise.resolve("later"));
      return { greeting: ctx.env.GREETING };
    });
    const response = await app.handler(
      new Request("https://example.test/greet"),
      { GREETING: "hello" },
      { waitUntil: (promise) => waited.push(promise) },
    );
    expect(await response.json()).toEqual({ greeting: "hello" });
    expect(waited).toHaveLength(1);
  });

  it("gives an execution context a promise of what a promise's own then gives", async () => {
    const waited: Array<Promise<unknown>> = [];
    const app = micro().get("/", (request, ctx) => {
      ctx.waitUntil(own(Promise.resolve("held"), (resolve) => resolve("then")));
      ctx.waitUntil(bare((resolve) => resolve("bare")));
      return "ok";
    });
    await app.handler(new Request("https://example.test/"), undefined, {
      waitUntil: (promise) => waited.push(promise),
    });
    expect(await Promise.all(waited)).toEqual(["then", "bare"]);
  });

  it("logs what waitUntil() work fails with, without an execution context", async () => {
    const quiet = console.error;
    const logged: Array<string> = [];
    console.error = (...parts: Array<unknown>) => void logged.push(parts.map(String).join(" "));
    try {
      const app = micro({ environment: "production" }).get("/", (request, ctx) => {
        const fails: Then = (_resolve, reject) => reject(new Error("too late"));
        ctx.waitUntil(own(Promise.resolve("held"), fails));
        ctx.waitUntil(bare(fails));
        return "ok";
      });
      expect((await app.handler(new Request("https://example.test/"))).status).toBe(200);
      await new Promise((resolve) => setTimeout(resolve, 5));
    } finally {
      console.error = quiet;
    }
    expect(logged).toHaveLength(2);
    for (const line of logged) expect(line).toContain("too late");
  });
});

describe("micro middleware", () => {
  it("runs in the order it was added among the routes", async () => {
    const order: Array<string> = [];
    const app = micro()
      .use(async (request, ctx, next) => {
        order.push("before");
        const response = await next();
        order.push("after");
        response.headers.set("x-seen", "yes");
        return response;
      })
      .get("/a", () => {
        order.push("handler");
        return "a";
      })
      .use(() => {
        order.push("late");
      });
    const response = await call(app, "/a");
    expect(response.headers.get("x-seen")).toBe("yes");
    expect(order).toEqual(["before", "handler", "after"]);
  });

  it("gets the answer to an error from next(), and can change it as any other", async () => {
    const quiet = console.error;
    console.error = () => undefined;
    try {
      const app = micro({ environment: "production" })
        .use(async (request, ctx, next) => {
          const response = await next();
          response.headers.set("x-seen", String(response.status));
          return response;
        })
        .use("/refused", () => {
          throw new HttpError(403, "Not you");
        })
        .get("/missing", () => {
          throw new HttpError(404, "No such user");
        })
        .get(
          "/later",
          () => undefined,
          async () => {
            throw new Error("secret");
          },
        )
        .get("/fine", () => ({ ok: true }));
      for (const [path, status, code] of [
        ["/refused", 403],
        ["/missing", 404],
        ["/later", 500, "EXP2002"],
        ["/nowhere", 404, "EXP2003"],
      ] as const) {
        const response = await call(app, path);
        expect([path, response.status]).toEqual([path, status]);
        expect(response.headers.get("x-seen")).toBe(String(status));
        expect(response.headers.get("content-type")).toContain("application/problem+json");
        const body = (await response.json()) as { errorCode?: string };
        expect(body.errorCode).toBe(code);
        expect(JSON.stringify(body)).not.toContain("secret");
      }
      expect((await call(app, "/fine")).headers.get("x-seen")).toBe("200");
    } finally {
      console.error = quiet;
    }
  });

  it("gets what the error handler answers, which runs once", async () => {
    let runs = 0;
    const app = micro()
      .use(async (request, ctx, next) => {
        const response = await next();
        response.headers.set("x-seen", "yes");
        return response;
      })
      .use(() => undefined)
      .get("/boom", () => {
        throw new Error("boom");
      })
      .setErrorHandler(() => {
        runs++;
        return { sorry: true };
      });
    const response = await call(app, "/boom");
    expect(response.headers.get("x-seen")).toBe("yes");
    expect(await response.json()).toEqual({ sorry: true });
    expect(runs).toBe(1);
  });

  describe("changes the headers of what next() gives", () => {
    const stamp: Middleware = async (_request, _ctx, next) => {
      const response = await next();
      response.headers.set("server-timing", "1");
      response.headers.append("set-cookie", "last=3");
      return response;
    };
    const login = "https://example.test/login";
    const sentBack = async (app: MicroApp, path = "/"): Promise<void> => {
      const response = await call(app, path, { redirect: "manual" });
      expect(response.status).toBe(303);
      expect(response.headers.get("location")).toBe(login);
      expect(response.headers.get("server-timing")).toBe("1");
      expect(response.headers.getSetCookie()).toEqual(["last=3"]);
    };
    const away = (): Response => Response.redirect(login, 303);

    it("of a redirect, with use(), under a path and on the route alone", async () => {
      await sentBack(micro().use(stamp).get("/", away));
      await sentBack(
        micro()
          .use(stamp)
          .get("/", async () => away()),
      );
      await sentBack(micro().use("/in", stamp).get("/in", away), "/in");
      await sentBack(micro().get("/", stamp, away));
    });

    it("of a redirect another middleware or the error handler gives", async () => {
      const fails = (): never => {
        throw new Error("no session");
      };
      await sentBack(micro().use(stamp, away));
      await sentBack(micro().use(stamp).use(away));
      await sentBack(micro().use(stamp).get("/", away, fails));
      await sentBack(micro().use(stamp).setErrorHandler(away).get("/", fails));
      await sentBack(micro().setErrorHandler(away).get("/", stamp, fails));
    });

    it("of an answer passed on from fetch(), its body and its headers kept", async () => {
      const app = micro()
        .use(stamp)
        .get("/", () => fetch("data:text/x-note,hello"));
      const response = await call(app, "/");
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toBe("text/x-note");
      expect(response.headers.get("server-timing")).toBe("1");
      expect(await response.text()).toBe("hello");
    });

    // No server can send it. Where its headers are read-only it cannot be copied
    // either, as its status is 0, and next() gives the 500 in its place.
    it("of Response.error(), or of the answer in its place", async () => {
      const log = console.error;
      console.error = () => undefined;
      try {
        const app = micro()
          .use(stamp)
          .get("/", () => Response.error());
        const response = await app.handler(new Request("https://example.test/"));
        expect([500, Response.error().status]).toContain(response.status);
        expect(response.headers.get("server-timing")).toBe("1");
      } finally {
        console.error = log;
      }
    });

    it("of a response that allows it, which stays the same object with all it has", async () => {
      let made: Response | undefined;
      let given: Response | undefined;
      const app = micro()
        .use(stamp, async (_request, _ctx, next) => (given = await next()))
        .get("/", () => {
          const headers = new Headers({ "x-own": "a" });
          headers.append("set-cookie", "a=1");
          headers.append("set-cookie", "b=2");
          return (made = new Response("made", { status: 202, headers }));
        });
      const response = await call(app, "/");
      expect(given === made).toBe(true);
      expect(response.status).toBe(202);
      expect(response.headers.get("x-own")).toBe("a");
      expect(response.headers.getSetCookie()).toEqual(["a=1", "b=2", "last=3"]);
      expect(await response.text()).toBe("made");
    });

    // Read-only headers with more than a redirect has: a runtime gives such a
    // response from fetch() only, so this one refuses changes as they do.
    it("of a read-only response with cookies and a stream, read by nobody", async () => {
      let pulled = 0;
      const app = micro()
        .use(stamp)
        .get("/", () => {
          const headers = new Headers({ "content-type": "text/event-stream" });
          headers.append("set-cookie", "a=1");
          headers.append("set-cookie", "b=2");
          const body = new ReadableStream({
            pull(controller) {
              if (++pulled > 3) return controller.close();
              controller.enqueue(new TextEncoder().encode(`${pulled};`));
            },
          });
          const response = new Response(body, { status: 206, headers });
          const refuse = (): never => {
            throw new TypeError("immutable");
          };
          Object.assign(response.headers, { set: refuse, append: refuse, delete: refuse });
          return response;
        });
      const response = await app.handler(new Request("https://example.test/"));
      // A stream may ask for its first piece by itself, not for the rest.
      expect(pulled).toBeLessThan(2);
      expect(response.status).toBe(206);
      expect(response.headers.get("content-type")).toBe("text/event-stream");
      expect(response.headers.get("server-timing")).toBe("1");
      expect(response.headers.getSetCookie()).toEqual(["a=1", "b=2", "last=3"]);
      expect(await response.text()).toBe("1;2;3;");
    });
  });

  it("answers an error thrown after next() in the middleware around it", async () => {
    const app = micro()
      .use(async (request, ctx, next) => {
        const response = await next();
        response.headers.set("x-seen", String(response.status));
        return response;
      })
      .use(async (request, ctx, next) => {
        await next();
        throw new HttpError(409, "Too late");
      })
      .get("/", () => ({ ok: true }));
    const response = await call(app, "/");
    expect([response.status, response.headers.get("x-seen")]).toEqual([409, "409"]);
  });

  it("answers in place of the route when it returns a value", async () => {
    const app = micro()
      .use("/admin", (request) =>
        request.headers.get("authorization") ? undefined : new Response(null, { status: 401 }),
      )
      .get("/admin/stats", () => ({ visits: 3 }))
      .get("/public", () => ({ open: true }));
    expect((await call(app, "/admin/stats")).status).toBe(401);
    expect(
      (await call(app, "/admin/stats", { headers: { authorization: "Bearer x" } })).status,
    ).toBe(200);
    expect((await call(app, "/public")).status).toBe(200);
  });

  describe.each<[string, (app: MicroApp, middleware: Middleware, route: Handler) => MicroApp]>([
    ["for every request", (app, middleware, route) => app.use(middleware).get("/a/b", route)],
    ["under a path", (app, middleware, route) => app.use("/a", middleware).get("/a/b", route)],
    ["of a route", (app, middleware, route) => app.get("/a/b", middleware, route)],
  ])("%s, that returns a promise with its own then", (_where, add) => {
    /** What is answered, and whether the route ran. */
    const answered = async (middleware: Middleware): Promise<[number, unknown, boolean]> => {
      let ran = false;
      const app = add(micro(), middleware, () => {
        ran = true;
        return { from: "route" };
      });
      const response = await call(app, "/a/b");
      return [response.status, await response.json(), ran];
    };
    const refusal = () => Response.json({ from: "then" }, { status: 401 });

    it("is answered with what then gives, and the route does not run", async () => {
      for (const promise of [
        () => own(Promise.resolve(undefined), (resolve) => resolve(refusal())),
        () => own(Promise.resolve({ from: "held" }), (resolve) => resolve(refusal())),
        () => bare((resolve) => resolve(refusal())),
      ]) {
        expect(await answered(promise)).toEqual([401, { from: "then" }, false]);
      }
    });

    it("lets the request go on when then gives nothing", async () => {
      for (const promise of [
        () => own(Promise.resolve({ from: "held" }), (resolve) => resolve(undefined)),
        () => bare((resolve) => resolve(undefined)),
      ]) {
        expect(await answered(promise)).toEqual([200, { from: "route" }, true]);
      }
    });

    it("is answered with what then rejects with, or throws", async () => {
      const taken = new HttpError(409, "Taken");
      for (const promise of [
        () => own(Promise.resolve(undefined), (_resolve, reject) => reject(taken)),
        () =>
          own(Promise.resolve(undefined), () => {
            throw taken;
          }),
        () => bare((_resolve, reject) => reject(taken)),
      ]) {
        expect(await answered(promise)).toEqual([
          409,
          expect.objectContaining({ detail: "Taken" }),
          false,
        ]);
      }
    });

    // The runner fails a test that leaves a rejection unhandled.
    it("leaves no rejection unhandled that then does not hand on", async () => {
      const held = () => own(Promise.reject(new Error("held")), (resolve) => resolve(refusal()));
      expect(await answered(held)).toEqual([401, { from: "then" }, false]);
      await new Promise((resolve) => setTimeout(resolve, 5));
    });
  });

  it("runs route middleware with the route's parameters and passes state on", async () => {
    const app = micro().get(
      "/orders/:id",
      (request, ctx) => {
        ctx.state.loaded = `order ${ctx.params.id}`;
      },
      (request, ctx) => ({ loaded: ctx.state.loaded }),
    );
    expect(await (await call(app, "/orders/9")).json()).toEqual({ loaded: "order 9" });
  });
});

/** What `run` gives, with nothing logged meanwhile: a 5xx is. */
const quietly = async <T>(run: () => Promise<T>): Promise<T> => {
  const { error } = console;
  console.error = () => undefined;
  try {
    return await run();
  } finally {
    console.error = error;
  }
};

describe("micro errors", () => {
  it("answers a route that does not exist with a problem document and close matches", async () => {
    const app = micro({ environment: "development" }).get("/users", () => []);
    const response = await call(app, "/user?page=2");
    expect(response.status).toBe(404);
    expect(response.headers.get("content-type")).toBe("application/problem+json");
    const problem = await response.json();
    expect(problem).toMatchObject({
      type: "https://doc.expresso-ts.com/docs/errors/not-found",
      title: "Route Not Found",
      status: 404,
      detail: "Route 'GET /user' does not exist",
      instance: "/user",
      errorCode: "EXP2003",
    });
    expect(problem.suggestions[0]).toMatchObject({ method: "GET", path: "/users" });
  });

  it("names the method a path does have", async () => {
    const app = micro({ environment: "development" }).post("/users", () => ({}));
    const problem = await (await call(app, "/users")).json();
    expect(problem.suggestions[0].reason).toBe("Route exists but method is POST (you used GET)");
  });

  it("takes the environment from NODE_ENV, and is production without one", async () => {
    // A Worker has no process, unless it asks for nodejs_compat.
    const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process
      ?.env;
    const saved = env?.NODE_ENV;
    const showsRoutes = async (): Promise<boolean> => {
      const app = micro().get("/users", () => []);
      return (await (await call(app, "/user")).json()).suggestions !== undefined;
    };
    try {
      delete env?.NODE_ENV;
      expect(await showsRoutes()).toBe(false);
      if (!env) return;
      env.NODE_ENV = "";
      expect(await showsRoutes()).toBe(false);
      env.NODE_ENV = "development";
      expect(await showsRoutes()).toBe(true);
    } finally {
      if (env && saved !== undefined) env.NODE_ENV = saved;
    }
  });

  it("lists no routes in production", async () => {
    const app = micro({ environment: "production" }).get("/users", () => []);
    const problem = await (await call(app, "/user")).json();
    expect(problem.errorCode).toBe("EXP2003");
    expect(problem.suggestions).toBeUndefined();
  });

  it("answers an HttpError with its status and message", async () => {
    const app = micro().get("/users/:id", (request, ctx) => {
      throw new HttpError(404, `User ${ctx.params.id} not found`, { errorCode: "USER_404" });
    });
    const response = await call(app, "/users/4");
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({
      type: "https://doc.expresso-ts.com/docs/errors/not-found",
      title: "Not Found",
      status: 404,
      detail: "User 4 not found",
      instance: "/users/4",
      errorCode: "USER_404",
    });
  });

  it("lets no cache keep a 401 or 403, wherever it is thrown, and says so of no other status", async () => {
    const places: Array<[string, (fail: () => never) => MicroApp]> = [
      ["a handler", (fail) => micro().get("/", fail)],
      ["an async handler", (fail) => micro().get("/", async () => fail())],
      ["a library's promise", (fail) => micro().get("/", () => bare((_, no) => tell(fail, no)))],
      [
        "middleware",
        (fail) =>
          micro()
            .use(fail)
            .get("/", () => "ok"),
      ],
      [
        "async middleware",
        (fail) =>
          micro()
            .use(async () => fail())
            .get("/", () => "ok"),
      ],
      ["a route's middleware", (fail) => micro().get("/", fail, () => "ok")],
      [
        "a handler behind middleware",
        (fail) =>
          micro()
            .use((_, __, next) => next())
            .get("/", fail),
      ],
      [
        "the error handler",
        (fail) =>
          micro()
            .setErrorHandler(fail)
            .get("/", () => fail()),
      ],
    ];
    const tell = (fail: () => never, no: (error: unknown) => void) => {
      try {
        fail();
      } catch (error) {
        no(error);
      }
    };
    for (const [place, make] of places)
      for (const status of [400, 401, 402, 403, 404, 409, 422, 429, 503]) {
        const app = make(() => {
          throw new HttpError(status, "No");
        });
        const { headers, status: sent } = await quietly(() => call(app, "/"));
        expect([
          place,
          sent,
          headers.get("cache-control"),
          headers.get("www-authenticate"),
        ]).toEqual([place, status, status === 401 || status === 403 ? "no-store" : null, null]);
      }
  });

  it("lets no cache keep a 403 whose text is withheld", async () => {
    const app = micro({ environment: "production" }).get("/", () => {
      throw Object.assign(new Error("secret"), { status: 403 });
    });
    const response = await quietly(() => call(app, "/"));
    expect(response.status).toBe(403);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.text()).not.toContain("secret");
  });

  it("leaves the Cache-Control of the application's own 401 and 403 as it is", async () => {
    for (const status of [401, 403])
      for (const own of [{ "cache-control": "private, max-age=5" }, undefined]) {
        const answer = () => new Response("No", { status, headers: own });
        const app = micro()
          .setErrorHandler(answer)
          .get("/returned", answer)
          .get("/handled", () => {
            throw new HttpError(status, "No");
          });
        for (const path of ["/returned", "/handled"]) {
          const response = await call(app, path);
          expect(response.status).toBe(status);
          expect(response.headers.get("cache-control")).toBe(own ? own["cache-control"] : null);
        }
      }
  });

  it("sends the text of another error with a 4xx status only with expose: true in production", async () => {
    const detail = async (more: object) => {
      const error = Object.assign(new Error("No row for key 7"), { status: 404 }, more);
      const app = micro({ environment: "production" }).get("/", () => {
        throw error;
      });
      const response = await call(app, "/");
      expect(response.status).toBe(404);
      return ((await response.json()) as { detail: string }).detail;
    };
    expect(await detail({})).toBe("An unexpected error occurred.");
    expect(await detail({ expose: true })).toBe("No row for key 7");
  });

  it("hides an unexpected error's message in production and shows it elsewhere", async () => {
    const failing = (environment: string): MicroApp =>
      micro({ environment }).get("/boom", () => {
        throw new Error("database password rejected");
      });
    const quiet = console.error;
    console.error = (): void => undefined;
    try {
      const production = await (await call(failing("production"), "/boom")).json();
      expect(production).toMatchObject({
        status: 500,
        detail: "An unexpected error occurred.",
        errorCode: "EXP2002",
      });
      const development = await (await call(failing("development"), "/boom")).json();
      expect(development.detail).toBe("database password rejected");
    } finally {
      console.error = quiet;
    }
  });

  it("lets an error handler answer, and falls back when it answers nothing", async () => {
    const app = micro()
      .get("/teapot", () => {
        throw new HttpError(418, "short and stout");
      })
      .get("/other", () => {
        throw new HttpError(409, "taken");
      })
      .setErrorHandler((error) =>
        error instanceof HttpError && error.status === 418
          ? new Response("custom", { status: 418 })
          : undefined,
      );
    const custom = await call(app, "/teapot");
    expect(custom.status).toBe(418);
    expect(await custom.text()).toBe("custom");
    const fallback = await call(app, "/other");
    expect(fallback.status).toBe(409);
    expect((await fallback.json()).detail).toBe("taken");
  });

  it("answers what the then of an error handler's promise gives", async () => {
    const quiet = console.error;
    console.error = () => undefined;
    try {
      const sorry = { from: "then" };
      const failure = new HttpError(503, "Down");
      const held = { from: "held" };
      for (const [promise, status, body] of [
        [() => own(Promise.resolve(held), (resolve) => resolve(sorry)), 200, sorry],
        [() => own(Promise.reject(new Error("held")), (resolve) => resolve(sorry)), 200, sorry],
        [() => bare((resolve) => resolve(sorry)), 200, sorry],
        [() => own(Promise.resolve(held), (resolve) => resolve(undefined)), 409, "Taken"],
        [() => bare((resolve) => resolve(undefined)), 409, "Taken"],
        [() => own(Promise.resolve(held), (_resolve, reject) => reject(failure)), 503, "Down"],
        [() => bare((_resolve, reject) => reject(failure)), 503, "Down"],
      ] as const) {
        const app = micro()
          .get("/", () => {
            throw new HttpError(409, "Taken");
          })
          .setErrorHandler(promise);
        const response = await call(app, "/");
        expect(response.status).toBe(status);
        const answer = await response.json();
        expect(typeof body === "string" ? answer.detail : answer).toEqual(body);
      }
      await new Promise((resolve) => setTimeout(resolve, 5));
    } finally {
      console.error = quiet;
    }
  });
});
