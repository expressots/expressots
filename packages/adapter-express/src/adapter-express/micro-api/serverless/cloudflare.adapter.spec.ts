import express from "express";
import { createServer, IncomingHttpHeaders, Server } from "http";
import { createRequire } from "module";
import { AddressInfo } from "net";
import { createProxy } from "../gateway/service-proxy";
import { micro } from "../micro";
import { cloudflareAdapter, CloudflareContext, CloudflareHandler } from "./cloudflare.adapter";

const context: CloudflareContext = {
  waitUntil: () => undefined,
  passThroughOnException: () => undefined,
};

function createBodyEchoWorker(): CloudflareHandler {
  const app = micro({
    autoParseJson: false,
    showBanner: false,
    studio: { enabled: false },
  });
  app.post("/echo", (request) => ({
    body: request.body === undefined ? null : request.body,
  }));

  return cloudflareAdapter(app.getApp());
}

describe("cloudflareAdapter request bodies", () => {
  it.each(["application/json", "application/problem+json; charset=utf-8"])(
    "parses %s payloads as JSON",
    async (contentType) => {
      const worker = createBodyEchoWorker();
      const response = await worker.fetch(
        new Request("https://worker.example/echo", {
          method: "POST",
          headers: { "content-type": contentType },
          body: JSON.stringify({ name: "widget" }),
        }),
        {},
        context,
      );

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        body: { name: "widget" },
      });
    },
  );

  it("keeps an empty JSON request body safe", async () => {
    const worker = createBodyEchoWorker();
    const response = await worker.fetch(
      new Request("https://worker.example/echo", {
        method: "POST",
        headers: { "content-type": "application/json" },
      }),
      {},
      context,
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ body: null });
  });

  it("returns a controlled 400 response for malformed JSON", async () => {
    const worker = createBodyEchoWorker();
    const response = await worker.fetch(
      new Request("https://worker.example/echo", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: '{"name":',
      }),
      {},
      context,
    );

    expect(response.status).toBe(400);
    expect(response.headers.get("content-type")).toBe("application/json");
    expect(await response.json()).toEqual({ error: "Bad Request" });
  });

  it("returns a 404 JSON response for an unmatched route", async () => {
    const worker = createBodyEchoWorker();
    const response = await worker.fetch(
      new Request("https://worker.example/missing", {
        method: "POST",
        headers: { "content-type": "text/plain" },
        body: "plain text",
      }),
      {},
      context,
    );

    expect(response.status).toBe(404);
    expect(response.headers.get("content-type")).toBe("application/json; charset=utf-8");

    // micro() finalizes its middleware stack on the first request now, so the
    // RFC-7807 body reaches serverless targets too rather than being wired
    // only inside listen(). The adapter's plain {"error":"Not Found"} remains
    // as defence in depth for apps that are not micro apps.
    expect(await response.json()).toMatchObject({
      type: "https://doc.expresso-ts.com/docs/errors/not-found",
      title: "Route Not Found",
      status: 404,
      detail: "Route 'POST /missing' does not exist",
      instance: "/missing",
    });
  }, 1000);

  it("still falls back to a plain 404 when the app is not a micro app", async () => {
    const bareApp = express();
    bareApp.post("/echo", (_req, res) => {
      res.json({ ok: true });
    });

    const worker = cloudflareAdapter(bareApp);
    const response = await worker.fetch(
      new Request("https://worker.example/missing", { method: "POST" }),
      {},
      context,
    );

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "Not Found" });
  }, 1000);

  it.each([["text/plain", "plain text"]])(
    "keeps %s payloads as text",
    async (contentType, requestBody) => {
      const worker = createBodyEchoWorker();
      const response = await worker.fetch(
        new Request("https://worker.example/echo", {
          method: "POST",
          headers: { "content-type": contentType },
          body: requestBody,
        }),
        {},
        context,
      );

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ body: requestBody });
    },
  );

  it("parses URL-encoded payloads into a key/value object", async () => {
    const worker = createBodyEchoWorker();
    const response = await worker.fetch(
      new Request("https://worker.example/echo", {
        method: "POST",
        headers: {
          "content-type": "application/x-www-form-urlencoded; charset=utf-8",
        },
        body: "name=Jane+Doe&role=admin",
      }),
      {},
      context,
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      body: { name: "Jane Doe", role: "admin" },
    });
  });
});

describe("cloudflareAdapter response fidelity", () => {
  function workerFor(register: (app: ReturnType<typeof micro>) => void): CloudflareHandler {
    const app = micro({
      autoParseJson: false,
      showBanner: false,
      studio: { enabled: false },
    });
    register(app);
    return cloudflareAdapter(app.getApp());
  }

  it("emits one Set-Cookie header per cookie instead of collapsing them", async () => {
    const worker = workerFor((app) => {
      app.get("/cookies", (_req, res) => {
        res.cookie("a", "1");
        res.cookie("b", "2");
        return { ok: true };
      });
    });

    const response = await worker.fetch(new Request("https://worker.example/cookies"), {}, context);

    // getSetCookie() is the only accessor that exposes the individual
    // entries; get() joins them, which is exactly the bug being guarded.
    const cookies = response.headers.getSetCookie();
    expect(cookies).toHaveLength(2);
    expect(cookies[0]).toContain("a=1");
    expect(cookies[1]).toContain("b=2");
  });

  it("honours a directly assigned res.statusCode", async () => {
    const worker = workerFor((app) => {
      app.get("/created", (_req, res) => {
        res.statusCode = 201;
        return { ok: true };
      });
    });

    const response = await worker.fetch(new Request("https://worker.example/created"), {}, context);

    expect(response.status).toBe(201);
  });

  it.each([204, 205, 304])("returns %i without a body under Node/undici", async (status) => {
    const worker = workerFor((app) => {
      app.get("/empty", (_req, res) => {
        res.status(status).end();
      });
    });

    const response = await worker.fetch(new Request("https://worker.example/empty"), {}, context);

    // Passing even an empty Buffer for these statuses throws in undici and
    // would surface as a 500 from the adapter's catch-all.
    expect(response.status).toBe(status);
    expect(response.body).toBeNull();
  });
});

describe("cloudflareAdapter serverless guards", () => {
  it("serves requests with micro()'s default auto-parsing enabled", async () => {
    // No autoParseJson: false — the adapter must stand the parsers down
    // itself, or body-parser reaches for req.socket and 500s every request.
    const app = micro({ showBanner: false, studio: { enabled: false } });
    app.post("/echo", (request) => ({ body: request.body }));

    const worker = cloudflareAdapter(app);
    const response = await worker.fetch(
      new Request("https://worker.example/echo", {
        method: "POST",
        headers: { "content-type": "application/json", "content-length": "13" },
        body: JSON.stringify({ hi: "there" }),
      }),
      {},
      context,
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ body: { hi: "there" } });
  });

  it("throws a named error when stream-reading middleware is registered", () => {
    const app = micro({
      autoParseJson: false,
      showBanner: false,
      studio: { enabled: false },
    });
    app.use(express.json());

    expect(() => cloudflareAdapter(app)).toThrow(/cloudflareAdapter: express\.json\(\)/);
    expect(() => cloudflareAdapter(app)).toThrow(/req\.body/);
  });

  it("accepts a MicroApp, an app.getApp() result, and a bare express app", async () => {
    const build = (): ReturnType<typeof micro> => {
      const app = micro({
        autoParseJson: false,
        showBanner: false,
        studio: { enabled: false },
      });
      app.get("/", () => ({ ok: true }));
      return app;
    };

    const bare = express();
    bare.get("/", (_req, res) => {
      res.json({ ok: true });
    });

    for (const handler of [
      cloudflareAdapter(build()),
      cloudflareAdapter(build().getApp()),
      cloudflareAdapter(bare),
    ]) {
      const response = await handler.fetch(new Request("https://worker.example/"), {}, context);
      expect(await response.json()).toEqual({ ok: true });
    }
  });
});

describe("micro() finalize outside listen()", () => {
  it("runs setErrorHandler on a serverless target", async () => {
    const app = micro({
      autoParseJson: false,
      showBanner: false,
      studio: { enabled: false },
    });
    app.get("/boom", () => {
      throw new Error("nope");
    });
    app.setErrorHandler((_err, _req, res, _next) => {
      res.status(418).json({ handled: true });
    });

    const worker = cloudflareAdapter(app);
    const response = await worker.fetch(new Request("https://worker.example/boom"), {}, context);

    expect(response.status).toBe(418);
    expect(await response.json()).toEqual({ handled: true });
  });
});

describe("cloudflareAdapter request fidelity", () => {
  function echoWorker(config?: Parameters<typeof cloudflareAdapter>[1]): CloudflareHandler {
    const app = micro({ showBanner: false, studio: { enabled: false } });
    app.post("/echo", (request) => {
      const body = request.body as unknown;
      if (Buffer.isBuffer(body)) {
        return { kind: "buffer", bytes: Array.from(body) };
      }
      return { kind: typeof body, body: body ?? null };
    });
    app.get("/query", (request) => ({ query: request.query }));
    return cloudflareAdapter(app, config);
  }

  it("round-trips binary bodies byte for byte", async () => {
    // 0xFF/0xFE/0xC8 are invalid UTF-8. text() would replace each with U+FFFD
    // and lose the original irrecoverably.
    const bytes = new Uint8Array([0x00, 0x01, 0x02, 0xff, 0xfe, 0xc8]);
    const worker = echoWorker();

    const response = await worker.fetch(
      new Request("https://worker.example/echo", {
        method: "POST",
        headers: { "content-type": "application/octet-stream" },
        body: bytes,
      }),
      {},
      context,
    );

    expect(await response.json()).toEqual({
      kind: "buffer",
      bytes: [0x00, 0x01, 0x02, 0xff, 0xfe, 0xc8],
    });
  });

  it("parses multipart/form-data without corrupting file bytes", async () => {
    const form = new FormData();
    form.append("name", "widget");
    form.append(
      "file",
      new Blob([new Uint8Array([0xff, 0x00, 0xc8])], { type: "application/octet-stream" }),
      "raw.bin",
    );

    const app = micro({ showBanner: false, studio: { enabled: false } });
    app.post("/upload", (request) => {
      const body = request.body as Record<string, unknown>;
      const file = body.file as { filename: string; size: number; data: Buffer };
      return {
        name: body.name,
        filename: file.filename,
        size: file.size,
        bytes: Array.from(file.data),
      };
    });

    const worker = cloudflareAdapter(app);
    const response = await worker.fetch(
      new Request("https://worker.example/upload", { method: "POST", body: form }),
      {},
      context,
    );

    expect(await response.json()).toEqual({
      name: "widget",
      filename: "raw.bin",
      size: 3,
      bytes: [0xff, 0x00, 0xc8],
    });
  });

  it.each([
    ["tag=a&tag=b", { tag: ["a", "b"] }],
    ["n[]=x&n[]=y", { n: ["x", "y"] }],
    ["u[name]=jo", { u: { name: "jo" } }],
  ])("parses urlencoded %s the way express.urlencoded does", async (raw, expected) => {
    const worker = echoWorker();
    const response = await worker.fetch(
      new Request("https://worker.example/echo", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: raw,
      }),
      {},
      context,
    );

    expect(await response.json()).toEqual({ kind: "object", body: expected });
  });

  it("keeps duplicate query keys instead of letting the last one win", async () => {
    const worker = echoWorker();
    const response = await worker.fetch(
      new Request("https://worker.example/query?tag=a&tag=b&u[name]=jo"),
      {},
      context,
    );

    expect(await response.json()).toEqual({
      query: { tag: ["a", "b"], u: { name: "jo" } },
    });
  });

  it("rejects a body larger than maxBodySize with 413 from content-length", async () => {
    const worker = echoWorker({ maxBodySize: 16 });
    const response = await worker.fetch(
      new Request("https://worker.example/echo", {
        method: "POST",
        headers: { "content-type": "text/plain" },
        body: "x".repeat(64),
      }),
      {},
      context,
    );

    expect(response.status).toBe(413);
    expect(await response.json()).toEqual({ error: "Payload Too Large", limit: 16 });
  });

  it("allows a body at the limit", async () => {
    const worker = echoWorker({ maxBodySize: 16 });
    const response = await worker.fetch(
      new Request("https://worker.example/echo", {
        method: "POST",
        headers: { "content-type": "text/plain" },
        body: "x".repeat(16),
      }),
      {},
      context,
    );

    expect(response.status).toBe(200);
  });

  it("treats maxBodySize: 0 as unlimited", async () => {
    const worker = echoWorker({ maxBodySize: 0 });
    const response = await worker.fetch(
      new Request("https://worker.example/echo", {
        method: "POST",
        headers: { "content-type": "text/plain" },
        body: "x".repeat(4096),
      }),
      {},
      context,
    );

    expect(response.status).toBe(200);
  });
});

describe("cloudflareAdapter errors on a deployed Worker", () => {
  const savedEnv = process.env.NODE_ENV;
  const savedNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const secret = "connect ECONNREFUSED db.internal:5432 user=admin";

  beforeEach(() => {
    // What a Worker looks like at runtime: no NODE_ENV unless one is
    // configured, and the user agent workerd reports.
    delete process.env.NODE_ENV;
    Object.defineProperty(globalThis, "navigator", {
      value: { userAgent: "Cloudflare-Workers" },
      configurable: true,
    });
    jest.spyOn(console, "error").mockImplementation(() => undefined);
  });

  afterEach(() => {
    if (savedEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = savedEnv;
    if (savedNavigator) Object.defineProperty(globalThis, "navigator", savedNavigator);
    else delete (globalThis as { navigator?: unknown }).navigator;
    jest.restoreAllMocks();
  });

  function failingWorker(problemJson: boolean): CloudflareHandler {
    const app = micro({ showBanner: false, studio: { enabled: false } });
    app.get("/boom", () => {
      throw new Error(secret);
    });
    if (problemJson) app.setErrorHandler({ problemJson: true });
    return cloudflareAdapter(app.getApp());
  }

  it("sends neither the message nor the stack when no error handler is set", async () => {
    const response = await failingWorker(false).fetch(
      new Request("https://worker.example/boom"),
      {},
      context,
    );
    const text = await response.text();
    expect(response.status).toBe(500);
    expect(text).not.toContain("ECONNREFUSED");
    expect(text).not.toContain("at ");
  });

  it("answers with the fixed sentence when problem documents are on", async () => {
    const response = await failingWorker(true).fetch(
      new Request("https://worker.example/boom"),
      {},
      context,
    );
    const problem = await response.json();
    expect(response.status).toBe(500);
    expect(problem.detail).toBe("An unexpected error occurred.");
    expect(JSON.stringify(problem)).not.toContain("ECONNREFUSED");
  });

  it("still tells everything when NODE_ENV says development, as in .dev.vars", async () => {
    process.env.NODE_ENV = "development";
    const response = await failingWorker(true).fetch(
      new Request("https://worker.example/boom"),
      {},
      context,
    );
    expect((await response.json()).detail).toBe(secret);
  });
});

describe("cloudflareAdapter: the caller's address and protocol", () => {
  const forged = { "x-forwarded-for": "198.51.100.1", "x-forwarded-proto": "http" };
  const headers = { ...forged, "cf-connecting-ip": "203.0.113.7" };

  async function ask(
    read: (req: express.Request) => unknown,
    init: { url?: string; headers?: Record<string, string>; trustProxy?: unknown } = {},
  ): Promise<unknown> {
    const app = micro({ showBanner: false, studio: { enabled: false } });
    if (init.trustProxy !== undefined) app.getApp().set("trust proxy", init.trustProxy);
    app.get("/", (req) => ({ value: read(req as express.Request) }));
    const response = await cloudflareAdapter(app).fetch(
      new Request(init.url ?? "https://worker.example/", { headers: init.headers ?? headers }),
      {},
      context,
    );
    expect(response.status).toBe(200);
    return (await response.json()).value;
  }

  it("reads req.ip from cf-connecting-ip, not from x-forwarded-for", async () => {
    expect(await ask((req) => req.ip)).toBe("203.0.113.7");
  });

  it("has no req.ips without `trust proxy`", async () => {
    expect(await ask((req) => req.ips)).toEqual([]);
  });

  it("leaves `trust proxy` to Express", async () => {
    const both = (req: express.Request): unknown => [req.ip, req.ips];
    expect(await ask(both, { trustProxy: 1 })).toEqual(["198.51.100.1", ["198.51.100.1"]]);
    expect(await ask(both, { trustProxy: "loopback" })).toEqual(["203.0.113.7", []]);
  });

  it.each(["https", "http"])("knows a request over %s by its URL", async (protocol) => {
    const read = (req: express.Request): unknown => [req.protocol, req.secure];
    const other = { "x-forwarded-proto": protocol === "https" ? "http" : "https" };
    expect(await ask(read, { url: `${protocol}://worker.example/`, headers: other })).toEqual([
      protocol,
      protocol === "https",
    ]);
  });

  it("ignores X-Forwarded-Host in req.hostname without `trust proxy`", async () => {
    const hosts = { host: "worker.example", "x-forwarded-host": "other.example" };
    expect(await ask((req) => req.hostname, { headers: hosts })).toBe("worker.example");
  });

  it("has no req.ip when Cloudflare names no address", async () => {
    const read = (req: express.Request): unknown => [typeof req.ip, req.ips];
    expect(await ask(read, { headers: forged })).toEqual(["undefined", []]);
  });

  it("lets a middleware listen for the end of the request", async () => {
    const onFinished = createRequire(require.resolve("express"))("on-finished");
    expect(await ask((req) => onFinished(req, () => undefined) === req)).toBe(true);
  });

  describe("ServiceProxy", () => {
    let service: Server;
    let received: IncomingHttpHeaders | undefined;

    beforeAll(async () => {
      service = createServer((req, res) => {
        received = req.headers;
        res.end("from the service");
      });
      await new Promise<void>((resolve) => service.listen(0, "127.0.0.1", resolve));
    });

    afterAll(() => {
      service.closeAllConnections();
      service.close();
    });

    it("passes the request on, with the caller's address", async () => {
      const app = micro({ showBanner: false, studio: { enabled: false } });
      const { port } = service.address() as AddressInfo;
      app.getApp().get("/users", createProxy({ target: `http://127.0.0.1:${port}` }).handler());

      const response = await cloudflareAdapter(app).fetch(
        new Request("https://worker.example/users", { headers }),
        {},
        context,
      );

      expect([response.status, await response.text()]).toEqual([200, "from the service"]);
      expect(received).toMatchObject({
        "x-forwarded-for": "203.0.113.7",
        "x-forwarded-proto": "https",
      });
    });
  });
});

describe("cloudflareAdapter: a body parser inside a router", () => {
  const parsers = {
    "no parser": undefined,
    "express.json()": express.json(),
    "express.raw()": express.raw({ type: () => true }),
    "express.text()": express.text({ type: () => true }),
    "express.urlencoded()": express.urlencoded({ extended: true }),
  };

  /** What the handler saw, or a failure when the request gets no answer. */
  async function seen(
    parser: express.RequestHandler | undefined,
    headers: Record<string, string>,
    body: string,
  ): Promise<string> {
    const app = micro({ showBanner: false, studio: { enabled: false } });
    const router = express.Router();
    if (parser) router.use(parser);
    router.post("/echo", (req, res) => {
      const { body: value } = req;
      res.json({ type: Buffer.isBuffer(value) ? "buffer" : typeof value, value });
    });
    app.getApp().use("/in", router);

    const answer = cloudflareAdapter(app)
      .fetch(
        new Request("https://worker.example/in/echo", { method: "POST", headers, body }),
        {},
        context,
      )
      .then((response) => response.text());

    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error("The request got no answer")), 1000);
    });
    return Promise.race([answer, late]).finally(() => clearTimeout(timer));
  }

  describe.each([
    ["content-length", "7"],
    ["transfer-encoding", "chunked"],
  ])("with %s: %s", (name, value) => {
    it.each(Object.entries(parsers))("leaves the parsed body alone: %s", async (_name, parser) => {
      const json = { "content-type": "application/json", [name]: value };
      const form = { "content-type": "application/x-www-form-urlencoded", [name]: value };
      const text = { "content-type": "text/plain", [name]: value };

      expect(await seen(parser, json, '{"a":1}')).toBe('{"type":"object","value":{"a":1}}');
      expect(await seen(parser, form, "a=1&b=2")).toBe(await seen(undefined, form, "a=1&b=2"));
      expect(await seen(parser, text, "a=1&b=2")).toBe('{"type":"string","value":"a=1&b=2"}');
    });
  });
});
