// The proxy's own answers: the caller reads the status, and the log holds the
// address of the service and the cause.

import { Logger } from "@expressots/core";
import express from "express";
import {
  createServer,
  request,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import { gzipSync } from "node:zlib";
import * as ts from "typescript";
import { compileApplication, runApplication } from "../../../../test/support/run-application";
import { createProxy, type ServiceProxyConfig } from "./service-proxy";

const listen = (server: Server) =>
  new Promise<number>((done) =>
    server.listen(0, "127.0.0.1", () => done((server.address() as AddressInfo).port)),
  );
const close = (server: Server) =>
  new Promise((done) => {
    server.closeAllConnections();
    server.close(done);
  });

describe("ServiceProxy answers", () => {
  let service: Server;
  let refused: string;
  let running: string;
  let logged: jest.SpyInstance;
  let warned: jest.SpyInstance;

  beforeAll(async () => {
    service = createServer((req, res) => {
      if (req.url === "/slow") return;
      res.statusCode = 404;
      res.end("the service's own answer");
    });
    running = `http://127.0.0.1:${await listen(service)}`;
    const gone = createServer();
    refused = `http://127.0.0.1:${await listen(gone)}`;
    await close(gone);
  });
  beforeEach(() => {
    logged = jest.spyOn(Logger.prototype, "error").mockImplementation(() => {});
    warned = jest.spyOn(Logger.prototype, "warn").mockImplementation(() => {});
  });
  afterEach(() => {
    logged.mockRestore();
    warned.mockRestore();
  });
  afterAll(() => close(service));

  /** Send `times` requests through one proxy and give the last answer. */
  const ask = async (config: ServiceProxyConfig, path = "/users", times = 1) => {
    const app = express();
    app.use(createProxy(config).handler());
    const gateway = createServer(app);
    const port = await listen(gateway);
    try {
      for (let sent = 1; ; sent++) {
        const answer = await fetch(`http://127.0.0.1:${port}${path}`);
        const text = await answer.text();
        if (sent === times) return { status: answer.status, text };
      }
    } finally {
      await close(gateway);
    }
  };

  const BAD_GATEWAY = {
    error: "Bad gateway",
    message: "The request could not be passed on to the service.",
  };

  it("passes on what the service answers", async () => {
    expect(await ask({ target: running })).toEqual({
      status: 404,
      text: "the service's own answer",
    });
    expect(logged).not.toHaveBeenCalled();
  });

  it("502: a refused connection is named in the log, with its address", async () => {
    // A password in the target must not reach the log either.
    const target = refused.replace("http://", "http://admin:hunter2@");
    const { status, text } = await ask({ target }, "/users?token=t0ken");

    expect(status).toBe(502);
    expect(JSON.parse(text)).toEqual(BAD_GATEWAY);
    expect(logged).toHaveBeenCalledTimes(1);
    const [message, context, error] = logged.mock.calls[0];
    expect(message).toMatch(
      `GET /users: the proxy to ${refused} answered 502: fetch failed: connect ECONNREFUSED`,
    );
    expect(message).not.toMatch(/hunter2|t0ken/);
    expect(context).toBe("service-proxy");
    expect(error.stack).toContain("fetch failed");
  });

  it.each(["user-service:3001", "user service"])(
    "502: a target that is no URL, %s",
    async (target) => {
      const { status, text } = await ask({ target });

      expect(status).toBe(502);
      expect(JSON.parse(text)).toEqual(BAD_GATEWAY);
      expect(logged.mock.calls[0][0]).toMatch(
        "GET /users: the proxy to a target that is not an http:// or https:// URL answered 502: ",
      );
    },
  );

  it("504: a service that takes too long", async () => {
    const { status, text } = await ask({ target: running, timeout: 50 }, "/slow");

    expect(status).toBe(504);
    expect(JSON.parse(text)).toEqual({ error: "Gateway timeout" });
    expect(logged).toHaveBeenCalledWith(
      `GET /slow: the proxy to ${running} answered 504: no answer within 50 ms`,
      "service-proxy",
      expect.objectContaining({ name: "AbortError" }),
    );
  });

  it("503: an open circuit, logged as a warning", async () => {
    const config = { target: refused, circuitBreaker: { failureThreshold: 1 } };
    const { status, text } = await ask(config, "/users", 2);

    expect(status).toBe(503);
    expect(JSON.parse(text)).toEqual({ error: "Service temporarily unavailable" });
    expect(logged).toHaveBeenCalledTimes(1);
    expect(warned).toHaveBeenCalledWith(
      `GET /users: the proxy to ${refused} answered 503: circuit breaker is open`,
      "service-proxy",
    );
  });
});

describe("ServiceProxy requests", () => {
  let service: Server;
  let target: string;
  let received: Array<string>;
  let requests: Array<Pick<IncomingMessage, "method" | "headers"> & { text: string }>;
  let logged: jest.SpyInstance;
  let warned: jest.SpyInstance;
  /** Where each address redirects to: set by the tests, never by a request. */
  const locations = new Map<string, string>();
  /** An address, however its query is encoded: the proxy encodes it anew. */
  const addressOf = (path: string) => {
    const { pathname, searchParams } = new URL(path, target);
    return `${pathname}?${searchParams}`;
  };
  /** Have the service redirect to `to`, and give the path that does it. */
  const redirect = (status: number, to: string, query = to) => {
    const path = `/status/${status}?to=${query}`;
    locations.set(addressOf(path), to);
    return path;
  };

  beforeAll(async () => {
    service = createServer(async (req, res) => {
      received.push(req.url!);
      let text = "";
      for await (const chunk of req) text += chunk;
      requests.push({ method: req.method, headers: req.headers, text });
      if (req.url === "/slow") return;
      const to = locations.get(addressOf(req.url!));
      if (to) res.setHeader("location", to);
      if (req.url === "/status/302/loop") res.setHeader("location", "/status/302/loop");
      res.statusCode = Number(/^\/status\/(\d+)/.exec(req.url!)?.[1] ?? 200);
      res.end("the service's own answer");
    });
    target = `http://127.0.0.1:${await listen(service)}`;
  });
  beforeEach(() => {
    received = [];
    requests = [];
    locations.clear();
    logged = jest.spyOn(Logger.prototype, "error").mockImplementation(() => {});
    warned = jest.spyOn(Logger.prototype, "warn").mockImplementation(() => {});
  });
  afterEach(() => {
    logged.mockRestore();
    warned.mockRestore();
  });
  afterAll(() => close(service));

  /** Send each path as it is written, `fetch` would change some of them. */
  const send = async (
    paths: Array<string>,
    config?: Partial<ServiceProxyConfig>,
    method = "GET",
    body?: object,
  ) => {
    const proxy = createProxy({ target, ...config });
    const app = express();
    app.use(express.json());
    app.use(proxy.handler());
    const gateway = createServer(app);
    const port = await listen(gateway);
    const headers = body ? { "content-type": "application/json" } : {};
    const answers: Array<{ status?: number; location?: string; text: string }> = [];
    try {
      for (const path of paths) {
        answers.push(
          await new Promise((done, failed) => {
            request(
              { host: "127.0.0.1", port, method, path, headers, agent: false },
              async (res) => {
                let text = "";
                for await (const chunk of res) text += chunk;
                done({ status: res.statusCode, location: res.headers.location, text });
              },
            )
              .on("error", failed)
              .end(body && JSON.stringify(body));
          }),
        );
      }
    } finally {
      await close(gateway);
    }
    return { answers, proxy };
  };

  it.each([
    "/users/../admin",
    "/users/./1",
    "/users/..",
    "/users/%2e%2e/admin",
    "/users/.%2E/admin",
    "/users/%2e/1",
    "/users/..%2Fadmin",
    "/users/x%2F..%2F..%2Fadmin",
    "/users/..%5Cadmin",
    "/users/..\\admin",
    "/users/..;/admin",
    "/users/..;v=1/admin",
    "/users/.;/1",
    "/users/%2e%2e%3Bv=1/admin",
    "/users/..%3b",
    "/users/%",
    "/users/%zz",
    "/users/%ff",
    "//other.example/users",
    "/\\other.example/users",
  ])("answers 400 to a segment that is not plain, number %#", async (path) => {
    const { answers } = await send([path]);

    expect(answers[0].status).toBe(400);
    expect(JSON.parse(answers[0].text)).toEqual({
      error: "Bad request",
      message: "The path of the request cannot be passed on to the service.",
    });
    expect(received).toEqual([]);
    expect(warned.mock.calls[0][0]).toContain(`the proxy to ${target} answered 400: the path has`);
  });

  it.each([
    "/users/a%20b",
    "/users/a%2Fb",
    "/users/a%5Cb",
    "/users/%C3%A9",
    "/users/50%25",
    "/users/%252e%252e/1",
    "/.well-known/a..b/...",
    "/users;v=1/a%3Bb;c/;..",
    "/users/1?next=../a&part=%2e%2e",
  ])("passes on a plain path as it is, number %#", async (path) => {
    const { answers } = await send([path]);

    expect(answers[0].status).toBe(200);
    expect(received).toHaveLength(1);
    expect(received[0].split("?")[0]).toBe(path.split("?")[0]);
  });

  it("looks at the path that pathRewrite returned", async () => {
    const { answers } = await send(["/users/1-x-", "/users/.-x-.", "/-x-/users"], {
      pathRewrite: (path) => path.replace("-x-", ""),
    });

    expect(answers.map(({ status }) => status)).toEqual([200, 400, 400]);
    expect(received).toEqual(["/users/1"]);
    expect(warned.mock.calls[0][0]).toContain("the path that pathRewrite returned has");
  });

  it("an empty path of pathRewrite is /", async () => {
    const { answers } = await send(["/api/users", "/api/users/1", "/api/users?page=2"], {
      pathRewrite: (path) => path.replace("/api/users", ""),
    });

    expect(answers.map(({ status }) => status)).toEqual([200, 200, 200]);
    expect(received).toEqual(["/", "/1", "/?page=2"]);
  });

  it("looks at a path that pathRewrite decoded, and keeps the query it added", async () => {
    const { answers } = await send(["/a%252e%252e", "/%252e%252e/a", "/%09.%09/a", "/.%09./a"], {
      pathRewrite: (path) => `${decodeURIComponent(path)}?v=50%`,
    });

    expect(answers.map(({ status }) => status)).toEqual([200, 400, 200, 200]);
    expect(received).toEqual(["/a%2e%2e?v=50%", "/%09.%09/a?v=50%", "/.%09./a?v=50%"]);
  });

  it("a refused path is no failure of the service, and is not tried again", async () => {
    const { answers, proxy } = await send(["/%", "/%", "/users"], {
      circuitBreaker: { failureThreshold: 1 },
      retries: 5,
    });

    expect(answers.map(({ status }) => status)).toEqual([400, 400, 200]);
    expect(proxy.getCircuitBreakerStats()).toMatchObject({ state: "CLOSED", totalCalls: 1 });
  });

  it("TRACE: a request that cannot be sent is no failure of the service", async () => {
    const config = { circuitBreaker: { failureThreshold: 1 }, retries: 5 };
    const { answers, proxy } = await send(["/users", "/users"], config, "TRACE");

    expect(answers.map(({ status }) => status)).toEqual([502, 502]);
    expect(received).toEqual([]);
    expect(proxy.getCircuitBreakerStats()).toMatchObject({ state: "CLOSED", failures: 0 });
  });

  it("a header that cannot be sent is no failure of the service", async () => {
    const config = {
      circuitBreaker: { failureThreshold: 1 },
      retries: 5,
      headers: { expect: "100-continue" },
    };
    const { answers, proxy } = await send(["/users", "/users"], config);

    expect(answers.map(({ status }) => status)).toEqual([502, 502]);
    expect(proxy.getCircuitBreakerStats()).toMatchObject({ state: "CLOSED", failures: 0 });
  });

  it.each([404, 429, 500, 503])(
    "%i is the service's answer: neither counted nor retried",
    async (status) => {
      const config = { circuitBreaker: { failureThreshold: 1 }, retries: 2 };
      const { answers, proxy } = await send([`/status/${status}`, `/status/${status}`], config);

      const answer = { status, location: undefined, text: "the service's own answer" };
      expect(answers).toEqual([answer, answer]);
      expect(received).toHaveLength(2);
      expect(proxy.getCircuitBreakerStats()).toMatchObject({ state: "CLOSED", failures: 0 });
    },
  );

  it("no answer in time is retried and counted", async () => {
    const config = { circuitBreaker: { failureThreshold: 1 }, retries: 1, timeout: 50 };
    const { answers, proxy } = await send(["/slow", "/users"], config);

    expect(answers.map(({ status }) => status)).toEqual([504, 503]);
    expect(received).toEqual(["/slow", "/slow"]);
    expect(proxy.getCircuitBreakerStats()).toMatchObject({ state: "OPEN", failures: 1 });
  });

  it.each([
    [301, "GET", undefined],
    [302, "GET", undefined],
    [303, "GET", undefined],
    [307, "POST", { a: 1 }],
    [308, "POST", { a: 1 }],
  ])("%i inside the service is followed, a POST as %s", async (status, method, body) => {
    const place = `${target}/docs/`;
    const { answers } = await send(
      [redirect(status, "/docs/"), redirect(status, place)],
      { headers: { "x-api-key": "key" } },
      "POST",
      { a: 1 },
    );

    const answer = { status: 200, location: undefined, text: "the service's own answer" };
    expect(answers).toEqual([answer, answer]);
    expect(received).toHaveLength(4);
    for (const at of [1, 3]) {
      expect(received[at]).toBe("/docs/");
      expect(requests[at]).toMatchObject({
        method,
        text: body ? JSON.stringify(body) : "",
        headers: { "x-api-key": "key" },
      });
      expect(requests[at].headers["content-type"]).toBe(body && "application/json");
    }
  });

  it.each([301, 302, 303, 307, 308])(
    "%i to another origin goes to the caller with its Location",
    async (status) => {
      const other: Array<string> = [];
      const elsewhere = createServer((req, res) => {
        other.push(req.url!);
        res.end();
      });
      const address = `http://127.0.0.1:${await listen(elsewhere)}/users`;
      try {
        const config = { circuitBreaker: { failureThreshold: 1 }, retries: 2 };
        const once = redirect(status, address);
        const paths = [once, redirect(307, once, encodeURIComponent(once))];
        const { answers, proxy } = await send(paths, config);

        expect(answers).toMatchObject([
          { status, location: address },
          { status, location: address },
        ]);
        expect(received).toHaveLength(3);
        expect(other).toEqual([]);
        expect(proxy.getCircuitBreakerStats()).toMatchObject({ state: "CLOSED", failures: 0 });
      } finally {
        await close(elsewhere);
      }
    },
  );

  it("follows a redirect to a plain path, and gives any other to the caller", async () => {
    const followed: Array<[string, string]> = [
      ["../list", "/list"],
      ["./list", "/status/list"],
      ["list/..", "/status/"],
      ["?page=2", "/status/302?page=2"],
      ["/users/../list?next=/..;/a", "/list?next=/..;/a"],
      [`${target}/users/../list;v=1`, "/list;v=1"],
      [`${target.replace("http:", "")}/a%20b//c`, "/a%20b//c"],
    ];
    const returned = [
      "/users/..;/list",
      "..;/list",
      "/users/..%2Flist",
      "%2e%2e/list",
      "/users/%2e%2e%2flist",
      "/users/.%2E/list",
      "..\\list",
      `${target}/users/%2e%2e/list`,
      `${target}\\%2e%2e/list`,
      "http:%2e%2e/list",
      `${target}//list`,
      "/users/%zz",
    ];
    const from = (to: string) => redirect(302, to, encodeURIComponent(to));
    const config = { circuitBreaker: { failureThreshold: 1 }, retries: 2 };

    const inside = await send(
      followed.map(([to]) => from(to)),
      config,
    );
    expect(inside.answers.map(({ location }) => location)).toEqual(followed.map(() => undefined));
    expect(received.filter((_, at) => at % 2)).toEqual(followed.map(([, path]) => path));

    received = [];
    const { answers, proxy } = await send(returned.map(from), config);
    expect(answers).toMatchObject(returned.map((location) => ({ status: 302, location })));
    expect(received).toHaveLength(returned.length);
    expect(proxy.getCircuitBreakerStats()).toMatchObject({ state: "CLOSED", failures: 0 });
  });

  it("502: more redirects than fetch follows, which is no failure of the service", async () => {
    const config = { circuitBreaker: { failureThreshold: 1 }, retries: 2 };
    const { answers, proxy } = await send(["/status/302/loop"], config);

    expect(answers[0].status).toBe(502);
    expect(received).toHaveLength(21);
    expect(logged.mock.calls[0][0]).toContain("The service redirects more than 20 times.");
    expect(proxy.getCircuitBreakerStats()).toMatchObject({ state: "CLOSED", failures: 0 });
  });
});

describe("the headers of the service's answer", () => {
  it.each([
    [["a=1; Path=/", "b=2; Expires=Wed, 21 Oct 2099 07:28:00 GMT", "a=3; Path=/x"]],
    [["a=1"]],
    [[]],
  ])("each cookie arrives as a header of its own: %j", async (cookies) => {
    const service = createServer((_req, res) => {
      if (cookies.length) res.setHeader("set-cookie", cookies);
      res.end("ok");
    });
    const target = `http://127.0.0.1:${await listen(service)}`;
    const gateway = createServer(express().use(createProxy({ target }).handler()));
    try {
      const answer = await fetch(`http://127.0.0.1:${await listen(gateway)}/`);
      expect(answer.headers.getSetCookie()).toEqual(cookies);
    } finally {
      await close(gateway);
      await close(service);
    }
  });

  /** A service that says how it sends its answer, which has a trailer. */
  const source = `
import { createProxy } from "@expressots/adapter-express";
import express from "express";
import { writeFileSync } from "node:fs";
import { createServer, get } from "node:http";
const service = createServer((req, res) => {
  res.writeHead(200, {
    "Content-Type": "text/plain", "X-Version": "7", ETag: '"a"', "Trailer": "X-Checksum",
    Connection: "Close, X-Hop", "X-Hop": "1", "Keep-Alive": "timeout=99", Upgrade: "h2c",
    "Proxy-Connection": "close", "Proxy-Authenticate": "Basic" });
  res.write("in ");
  res.addTrailers({ "X-Checksum": "1" });
  res.end("parts");
});
const listen = (server) => new Promise((done) =>
  server.listen(0, "127.0.0.1", () => done(server.address().port)));
const ask = (port, agent) => new Promise((done, failed) => {
  get({ host: "127.0.0.1", port, agent }, async (res) => {
    let text = "";
    for await (const chunk of res) text += chunk;
    done({ status: res.statusCode, headers: res.headers, text });
  }).on("error", failed);
});
(async () => {
  const app = express();
  app.use(createProxy({ target: "http://127.0.0.1:" + (await listen(service)) }).handler());
  const port = await listen(createServer(app));
  const answers = [await ask(port), await ask(port)];
  writeFileSync("results.json", JSON.stringify(answers));
  process.exit(0);
})();`;

  it("arrive without those about its own connection, for one request after another", () => {
    const { status, results, stderr } = runApplication({
      files: { "main.cjs": compileApplication(source, ts.ModuleKind.CommonJS) },
      command: ["main.cjs"],
      installed: ["@expressots/core", "class-validator", "class-transformer", "express"],
    });
    expect({ status, stderr }).toEqual({ status: 0, stderr: "" });
    const answers = results as Array<{ status: number; headers: object; text: string }>;
    expect(answers).toHaveLength(2);
    for (const { status, headers, text } of answers) {
      expect([status, text]).toEqual([200, "in parts"]);
      expect(headers).toMatchObject({ "x-version": "7", etag: '"a"', "content-length": "8" });
      // Node's own, for the connection to the caller.
      expect(headers).toMatchObject({ connection: "keep-alive", "keep-alive": "timeout=5" });
      for (const name of ["trailer", "transfer-encoding", "upgrade", "x-hop"]) {
        expect(headers).not.toHaveProperty(name);
      }
      expect(Object.keys(headers).filter((name) => name.startsWith("proxy-"))).toEqual([]);
    }
  }, 90_000); // longer than its process may take
});

describe("the body of the service's answer", () => {
  const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0xff, 0xfe, 0x80]);
  const UTF8 = "text/plain; charset=utf-8";
  const LATIN1 = "text/plain; charset=iso-8859-1";
  type Answer = { status?: number; headers?: Record<string, string>; body?: Buffer };
  /** What the service answers: set by each test. */
  let answer: (req: IncomingMessage, res: ServerResponse) => void;
  let asked: number;
  let service: Server;
  let target: string;

  beforeAll(async () => {
    service = createServer((req, res) => {
      asked++;
      answer(req, res);
    });
    target = `http://127.0.0.1:${await listen(service)}`;
  });
  beforeEach(() => {
    asked = 0;
    jest.spyOn(Logger.prototype, "error").mockImplementation(() => {});
    jest.spyOn(Logger.prototype, "warn").mockImplementation(() => {});
  });
  afterEach(() => jest.restoreAllMocks());
  afterAll(() => close(service));

  const answerWith = ({ status = 200, headers = {}, body }: Answer) => {
    answer = (_req, res) => {
      res.writeHead(status, headers);
      res.end(body);
    };
  };

  /** Ask through a proxy, and read the answer as it is on the wire. */
  const ask = async (
    config: Partial<ServiceProxyConfig> = {},
    options: { method?: string; headers?: Record<string, string> } = {},
  ) => {
    const proxy = createProxy({ target, ...config });
    const gateway = createServer(express().use(proxy.handler()));
    const port = await listen(gateway);
    try {
      return await new Promise<{
        status: number;
        headers: IncomingMessage["headers"];
        body: Buffer;
        stats: ReturnType<typeof proxy.getCircuitBreakerStats>;
      }>((done, failed) => {
        request({ host: "127.0.0.1", port, ...options }, async (res) => {
          const chunks: Array<Buffer> = [];
          for await (const chunk of res) chunks.push(chunk);
          done({
            status: res.statusCode!,
            headers: res.headers,
            body: Buffer.concat(chunks),
            stats: proxy.getCircuitBreakerStats(),
          });
        })
          .on("error", failed)
          .end();
      });
    } finally {
      await close(gateway);
    }
  };

  it.each([
    ["an image", "image/png", PNG],
    ["a zip, compressed on the way", "application/zip", PNG, true],
    ["a PDF that is all ASCII", "application/pdf", Buffer.from("%PDF-1.7")],
    ["text in another charset", LATIN1, Buffer.from("caf\u00e9", "latin1")],
    ["text in UTF-16", "text/plain; charset=utf-16le", Buffer.from("cafe", "utf16le")],
  ])("%s arrives byte for byte, with its type", async (_name, type, body, zipped = false) => {
    answerWith({
      headers: { "content-type": type, ...(zipped && { "content-encoding": "gzip" }) },
      body: zipped ? gzipSync(body) : body,
    });
    const got = await ask();
    expect(got.body).toEqual(body);
    expect(got.headers).toMatchObject({
      "content-type": type,
      "content-length": `${body.length}`,
    });
    expect(got.headers).not.toHaveProperty("content-encoding");
  });

  it("bytes without a type are not called a page", async () => {
    answerWith({ body: PNG });
    const got = await ask();
    expect(got.body).toEqual(PNG);
    expect(got.headers["content-type"]).toBe("application/octet-stream");
  });

  // These passed before the bytes were sent as they came.
  it.each([
    ["text/plain", UTF8, "caf\u00e9"],
    [UTF8, UTF8, "caf\u00e9"],
    ["application/json", "application/json; charset=utf-8", '{"a":"\u00e9"}'],
    ["application/problem+json", "application/problem+json; charset=utf-8", "{}"],
    ["", "text/html; charset=utf-8", "<p>\u00e9</p>"],
    ["text/csv", "text/csv; charset=utf-8", ""],
    // UTF-8 with another name on it, which reads right with the right one.
    [LATIN1, UTF8, "caf\u00e9"],
  ])("text of the type %j arrives as %j", async (type, arrives, text) => {
    answerWith({ headers: type ? { "content-type": type } : {}, body: Buffer.from(text) });
    const got = await ask();
    expect(got.body.toString()).toBe(text);
    expect(got.headers).toMatchObject({
      "content-type": arrives,
      "content-length": `${Buffer.byteLength(text)}`,
      etag: expect.any(String),
    });
  });

  it.each([
    ["image/png", "image/png"],
    ["application/json", "application/json; charset=utf-8"],
  ])("HEAD of %s has the headers of the answer to GET", async (type, arrives) => {
    answerWith({ headers: { "content-type": type, "content-length": "12" } });
    const { status, headers, body } = await ask({}, { method: "HEAD" });
    expect([status, body.length]).toEqual([200, 0]);
    expect(headers).toMatchObject({ "content-type": arrives, "content-length": "12" });
    expect(headers).not.toHaveProperty("etag");
  });

  it("HEAD of a compressed answer does not give the compressed length", async () => {
    answerWith({ headers: { "content-encoding": "gzip", "content-length": "12" } });
    const { headers } = await ask({}, { method: "HEAD" });
    expect(headers).not.toHaveProperty("content-length");
    expect(headers).not.toHaveProperty("content-encoding");
  });

  it.each([204, 304])("%i has no body and nothing about one", async (status) => {
    answerWith({ status, headers: { "content-type": "image/png", "x-version": "7" } });
    const got = await ask();
    expect([got.status, got.body.length]).toEqual([status, 0]);
    expect(got.headers).toMatchObject({ "x-version": "7" });
    for (const name of ["content-type", "content-length", "etag"]) {
      expect(got.headers).not.toHaveProperty(name);
    }
  });

  it.each(["GET", "HEAD"])("%s: 304 to a caller that has the answer", async (method) => {
    answerWith({ headers: { "content-type": "image/png", etag: '"a"' } });
    const got = await ask({}, { method, headers: { "if-none-match": '"a"' } });
    expect([got.status, got.body.length, got.headers.etag]).toEqual([304, 0, '"a"']);
    expect(got.headers).not.toHaveProperty("content-type");
  });

  it("504: an answer that stops in the middle, tried again and counted", async () => {
    answer = (_req, res) => {
      res.writeHead(200, { "content-type": "image/png", etag: '"a"' });
      res.write(PNG);
    };
    const got = await ask({ timeout: 100, retries: 1, circuitBreaker: { failureThreshold: 9 } });
    expect([got.status, JSON.parse(`${got.body}`)]).toEqual([504, { error: "Gateway timeout" }]);
    expect(got.headers).not.toHaveProperty("etag", '"a"');
    expect(asked).toBe(2);
    expect(got.stats).toMatchObject({ failures: 1 });
  });

  it("an answer that is still coming is not cut", async () => {
    answer = async (_req, res) => {
      for (let sent = 0; sent < 8; sent++) {
        res.write("x");
        await new Promise((done) => setTimeout(done, 100));
      }
      res.end();
    };
    const got = await ask({ timeout: 400 });
    expect([got.status, `${got.body}`]).toEqual([200, "xxxxxxxx"]);
  });
});
