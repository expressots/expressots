import express, { type Application, type Request } from "express";
import { createServer, IncomingHttpHeaders, Server } from "http";
import { AddressInfo, connect } from "net";
import { createRequire } from "module";
import { createProxy } from "../gateway/service-proxy";
import { micro } from "../micro";
import { awsLambdaAdapter, LambdaContext, LambdaEvent } from "./aws-lambda.adapter";

function makeContext(): LambdaContext {
  return {
    awsRequestId: "req-1",
    functionName: "fn",
    functionVersion: "1",
    invokedFunctionArn: "arn",
    memoryLimitInMB: "128",
    logGroupName: "lg",
    logStreamName: "ls",
    getRemainingTimeInMillis: () => 30000,
  };
}

describe("awsLambdaAdapter", () => {
  it("returns 200 with JSON body when the express handler responds via res.json", async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const expressApp = (req: any, res: any, _next: any) => {
      res.statusCode = 200;
      res.json({ hello: req.path });
    };

    const handler = awsLambdaAdapter(expressApp as unknown as Application);
    const event: LambdaEvent = {
      httpMethod: "GET",
      path: "/users",
    };

    const response = await handler(event, makeContext());

    expect(response.statusCode).toBe(200);
    expect(response.headers["content-type"]).toBe("application/json");
    expect(JSON.parse(response.body)).toEqual({ hello: "/users" });
    expect(response.isBase64Encoded).toBe(false);
  });

  it("parses JSON request bodies before invoking the express app", async () => {
    let observedBody: unknown;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const expressApp = (req: any, res: any, _next: any) => {
      observedBody = req.body;
      res.statusCode = 201;
      res.end();
    };

    const handler = awsLambdaAdapter(expressApp as unknown as Application);
    const event: LambdaEvent = {
      httpMethod: "POST",
      path: "/items",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "widget" }),
    };

    const response = await handler(event, makeContext());

    expect(observedBody).toEqual({ name: "widget" });
    expect(response.statusCode).toBe(201);
  });

  it("falls back to a 500 response when the express app throws", async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const expressApp = (_req: any, _res: any, _next: any) => {
      throw new Error("kaboom");
    };

    const handler = awsLambdaAdapter(expressApp as unknown as Application);
    jest.spyOn(console, "error").mockImplementation(() => undefined);
    const response = await handler({ httpMethod: "GET", path: "/" }, makeContext());
    jest.restoreAllMocks();

    // The message stays in the log: it can name a host, a table or a secret.
    expect(response.statusCode).toBe(500);
    expect(JSON.parse(response.body)).toEqual({ error: "Internal Server Error" });
  });

  describe("on a deployed function with no NODE_ENV", () => {
    const savedEnv = process.env.NODE_ENV;
    const secret = "connect ECONNREFUSED db.internal:5432 user=admin";

    beforeEach(() => {
      // What Lambda sets, and what it does not.
      delete process.env.NODE_ENV;
      process.env.AWS_LAMBDA_FUNCTION_NAME = "orders";
      jest.spyOn(console, "error").mockImplementation(() => undefined);
    });

    afterEach(() => {
      if (savedEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = savedEnv;
      delete process.env.AWS_LAMBDA_FUNCTION_NAME;
      jest.restoreAllMocks();
    });

    function failing(problemJson: boolean): ReturnType<typeof awsLambdaAdapter> {
      const app = micro({ showBanner: false, studio: { enabled: false } });
      app.get("/boom", () => {
        throw new Error(secret);
      });
      if (problemJson) app.setErrorHandler({ problemJson: true });
      return awsLambdaAdapter(app);
    }

    it("sends neither the message nor the stack when no error handler is set", async () => {
      const response = await failing(false)({ httpMethod: "GET", path: "/boom" }, makeContext());
      expect(response.statusCode).toBe(500);
      expect(response.body).not.toContain("ECONNREFUSED");
      expect(response.body).not.toContain("at ");
    });

    it("answers with the fixed sentence when problem documents are on", async () => {
      const response = await failing(true)({ httpMethod: "GET", path: "/boom" }, makeContext());
      expect(response.statusCode).toBe(500);
      expect(JSON.parse(response.body).detail).toBe("An unexpected error occurred.");
    });
  });

  it("accepts a wrapper exposing getExpressApp()", async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const expressApp = (_req: any, res: any, _next: any) => {
      res.statusCode = 200;
      res.end("ok");
    };
    const wrapper = { getExpressApp: () => expressApp };

    const handler = awsLambdaAdapter(wrapper as unknown as { getExpressApp?: () => Application });
    const response = await handler({ httpMethod: "GET", path: "/" }, makeContext());

    expect(response.statusCode).toBe(200);
    expect(response.body).toBe("ok");
  });
});

describe("awsLambdaAdapter: the caller's address and protocol", () => {
  const apiGateway = { requestId: "r", stage: "prod", identity: { sourceIp: "203.0.113.7" } };
  const loadBalancer = { elb: { targetGroupArn: "arn" } };
  const forged = { "x-forwarded-for": "198.51.100.1", "x-forwarded-proto": "http" };

  async function ask(
    read: (req: Request) => unknown,
    event: Partial<LambdaEvent> = {},
    trustProxy?: unknown,
  ): Promise<unknown> {
    const app = micro({ showBanner: false, studio: { enabled: false } });
    if (trustProxy !== undefined) app.getApp().set("trust proxy", trustProxy);
    app.get("/", (req) => ({ value: read(req as Request) }));
    const response = await awsLambdaAdapter(app)(
      { httpMethod: "GET", path: "/", requestContext: apiGateway, ...event },
      makeContext(),
    );
    expect(response.statusCode).toBe(200);
    return JSON.parse(response.body).value;
  }

  it("reads req.ip from the event, not from a header", async () => {
    expect(await ask((req) => req.ip, { headers: forged })).toBe("203.0.113.7");
  });

  it("has no req.ips without `trust proxy`", async () => {
    expect(await ask((req) => req.ips, { headers: forged })).toEqual([]);
  });

  it("leaves `trust proxy` to Express", async () => {
    const both = (req: Request): unknown => [req.ip, req.ips];
    expect(await ask(both, { headers: forged }, 1)).toEqual(["198.51.100.1", ["198.51.100.1"]]);
    expect(await ask(both, { headers: forged }, "loopback")).toEqual(["203.0.113.7", []]);
  });

  it.each([
    ["API Gateway, which serves HTTPS only", { headers: forged }, "https"],
    [
      "a load balancer's HTTPS listener",
      { requestContext: loadBalancer, headers: { "x-forwarded-proto": "https" } },
      "https",
    ],
    [
      "a load balancer's HTTP listener",
      { requestContext: loadBalancer, headers: { "x-forwarded-proto": "http" } },
      "http",
    ],
    ["a load balancer's health check", { requestContext: loadBalancer }, "http"],
  ])("knows the protocol behind %s", async (_name, event, protocol) => {
    expect(await ask((req) => [req.protocol, req.secure], event)).toEqual([
      protocol,
      protocol === "https",
    ]);
  });

  it("ignores X-Forwarded-Host in req.hostname without `trust proxy`", async () => {
    const headers = { host: "api.example.com", "x-forwarded-host": "other.example" };
    expect(await ask((req) => req.hostname, { headers })).toBe("api.example.com");
  });

  it.each([
    ["no request context", undefined],
    ["no identity", { requestId: "r" }],
    ["an empty address", { identity: { sourceIp: "" } }],
    ["a load balancer", loadBalancer],
  ])("has no req.ip with %s", async (_name, requestContext) => {
    const read = (req: Request): unknown => [typeof req.ip, req.ips];
    expect(await ask(read, { requestContext, headers: forged })).toEqual(["undefined", []]);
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

      const response = await awsLambdaAdapter(app)(
        { httpMethod: "GET", path: "/users", headers: forged, requestContext: apiGateway },
        makeContext(),
      );

      expect([response.statusCode, response.body]).toEqual([200, "from the service"]);
      expect(received).toMatchObject({
        "x-forwarded-for": "203.0.113.7",
        "x-forwarded-proto": "https",
      });
    });
  });
});

describe("awsLambdaAdapter: header names as the caller wrote them", () => {
  // API Gateway's REST API hands the names on unchanged.
  const headers = {
    Host: "api.example.com",
    Authorization: "Bearer token",
    Cookie: "session=1",
    "X-Request-ID": "42",
  };

  async function ask(
    read: (req: Request) => unknown,
    event: Partial<LambdaEvent> = {},
  ): Promise<unknown> {
    const app = micro({ showBanner: false, studio: { enabled: false } });
    app.post("/", (req) => ({ value: read(req as Request) ?? null }));
    const response = await awsLambdaAdapter(app)(
      { httpMethod: "POST", path: "/", headers, ...event },
      makeContext(),
    );
    expect(response.statusCode).toBe(200);
    return JSON.parse(response.body).value;
  }

  it.each(["authorization", "Authorization", "AUTHORIZATION"])(
    "finds req.get(%j)",
    async (name) => {
      expect(await ask((req) => req.get(name))).toBe("Bearer token");
    },
  );

  it("has every name in lower case in req.headers", async () => {
    expect(await ask((req) => req.headers)).toEqual({
      host: "api.example.com",
      authorization: "Bearer token",
      cookie: "session=1",
      "x-request-id": "42",
      "x-lambda-request-id": "req-1",
      "x-lambda-function": "fn",
    });
  });

  it("knows req.hostname", async () => {
    expect(await ask((req) => req.hostname)).toBe("api.example.com");
  });

  it("keeps the caller's spelling readable, and out of a copy", async () => {
    const read = (req: Request): unknown => [
      req.headers.Authorization,
      "Authorization" in req.headers,
      "Authorization" in { ...req.headers },
    ];
    expect(await ask(read)).toEqual(["Bearer token", true, false]);
  });

  it("has one value for both spellings, also after a middleware changed it", async () => {
    const read = (req: Request): unknown => {
      req.headers.authorization = "lower";
      const first = req.headers.Authorization;
      req.headers.Authorization = "upper";
      const second = req.headers.authorization;
      delete req.headers.authorization;
      return [first, second, req.headers.Authorization ?? "gone"];
    };
    expect(await ask(read)).toEqual(["lower", "upper", "gone"]);
  });

  it("treats a name in two spellings as Node treats a repeated header", async () => {
    const twice = {
      Authorization: "first",
      authorization: "second",
      Cookie: "a=1",
      cookie: "b=2",
      "X-Forwarded-For": "198.51.100.1",
      "x-forwarded-for": "203.0.113.7",
    };
    const received = (await ask((req) => req.headers, { headers: twice })) as IncomingHttpHeaders;

    // What Node itself makes of the same lines.
    const inNode = await new Promise<IncomingHttpHeaders>((resolve, reject) => {
      const server = createServer((req, res) => {
        res.end();
        resolve(req.headers);
      }).listen(0, "127.0.0.1", () => {
        const { port } = server.address() as AddressInfo;
        const socket = connect(port, "127.0.0.1", () => {
          const lines = Object.entries(twice).map(([name, value]) => `${name}: ${value}\r\n`);
          socket.end(`GET / HTTP/1.1\r\nHost: a\r\nConnection: close\r\n${lines.join("")}\r\n`);
        });
        socket.on("error", reject).on("close", () => server.close());
        socket.resume();
      });
    });
    const { authorization, cookie, "x-forwarded-for": forwarded } = inNode;
    expect([authorization, cookie, forwarded]).toEqual([
      "first",
      "a=1; b=2",
      "198.51.100.1, 203.0.113.7",
    ]);
    expect(received).toMatchObject({ authorization, cookie, "x-forwarded-for": forwarded });
  });

  it("does not take the name of an object's own method for a header", async () => {
    const names = { Constructor: "a", constructor: "b", hasOwnProperty: "c" };
    const read = (req: Request): unknown => [
      req.headers["constructor"],
      typeof req.headers.hasOwnProperty,
      req.headers["hasownproperty"],
    ];
    expect(await ask(read, { headers: names })).toEqual(["a, b", "function", "c"]);
  });

  it("accepts an event whose headers are null", async () => {
    const event = { headers: null } as unknown as Partial<LambdaEvent>;
    expect(await ask((req) => req.get("host"), event)).toBeNull();
  });

  it.each(["content-type", "Content-Type", "CONTENT-TYPE"])("parses JSON by %s", async (name) => {
    const event = { headers: { [name]: "application/json" }, body: '{"a":1}' };
    expect(await ask((req) => req.body, event)).toEqual({ a: 1 });
  });

  it("lets ServiceProxy pass each header on, once", async () => {
    let received: Array<string> = [];
    const service = createServer((req, res) => {
      received = req.rawHeaders;
      res.end("ok");
    });
    await new Promise<void>((resolve) => service.listen(0, "127.0.0.1", resolve));
    const { port } = service.address() as AddressInfo;
    const app = micro({ showBanner: false, studio: { enabled: false } });
    app.getApp().get("/", createProxy({ target: `http://127.0.0.1:${port}` }).handler());

    const response = await awsLambdaAdapter(app)(
      { httpMethod: "GET", path: "/", headers },
      makeContext(),
    );
    service.closeAllConnections();
    service.close();

    expect(response.statusCode).toBe(200);
    const values = (name: string): Array<string> =>
      received.filter((_, at) => at % 2 === 1 && received[at - 1].toLowerCase() === name);
    expect(values("authorization")).toEqual(["Bearer token"]);
    expect(values("x-request-id")).toEqual(["42"]);
    expect(values("x-forwarded-host")).toEqual(["api.example.com"]);
  });
});

describe("awsLambdaAdapter: a body parser inside a router", () => {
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

    const answer = awsLambdaAdapter(app)(
      { httpMethod: "POST", path: "/in/echo", headers, body },
      makeContext(),
    ).then((response) => response.body);

    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error("The request got no answer")), 1000);
    });
    return Promise.race([answer, late]).finally(() => clearTimeout(timer));
  }

  describe.each([
    ["content-length", "7"],
    ["Content-Length", "7"],
    ["transfer-encoding", "chunked"],
    ["Transfer-Encoding", "chunked"],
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
