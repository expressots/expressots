// Four refusals follow setErrorHandler({ problemJson: true }): a failed upload,
// the 429 of the rate limit, the 406 of content negotiation and ValidateDTO.
// Without the option each answer is what it was in 4.6.0, to the byte.

import "reflect-metadata";
import {
  createTestApp,
  CreateModule,
  Logger,
  setProblemJson,
  ValidateDTO,
  type TestAppResult,
} from "@expressots/core";
import { Type } from "class-transformer";
import { IsEmail, IsNotEmpty, MinLength, ValidateNested } from "class-validator";
import express, { type Application, type Request, type RequestHandler } from "express";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";

// multer is no dependency of the adapter. This stand-in reads the request, and
// then refuses the file with multer's own text or hands it to the storage.
jest.mock("./express-utils/resolver-multer", () => {
  class MulterError extends Error {}
  const multer = (options: { storage?: any }) => ({
    single: (): RequestHandler => (req, _res, next) => {
      req.resume().once("end", () => {
        if (options.storage) options.storage._handleFile(req, { fieldname: "avatar" }, next);
        else next(new MulterError("File too large"));
      });
    },
  });
  return { packageResolver: () => Object.assign(multer, { MulterError }) };
});

import { AppExpress } from "./application-express";
import { Accept } from "./express-utils/content-negotiation-decorators";
import { controller, FileUpload, Get, Post } from "./express-utils/decorators";
import { validatedBody } from "./express-utils/validation-decorators";
import { createMicroAPI } from "./micro-api/application-express-micro";
import { micro } from "./micro-api/micro";

const SECRET = "connect ECONNREFUSED 10.0.0.7:9000";
const AVATAR = { fieldName: "avatar" };

class Address {
  @IsNotEmpty() city!: string;
}
class CreateUser {
  @IsEmail() email!: string;
  @IsNotEmpty() @MinLength(3) name!: string;
  @ValidateNested() @Type(() => Address) address!: Address;
}

@controller("/")
class RefusalsController {
  @Get("/plain") plain() {
    return "ok";
  }
  @Get("/users") users() {
    return [{ id: 1 }];
  }
  @Get("/report") @Accept("text/csv", "application/pdf") report() {
    return [{ id: 1 }];
  }
  @Post("/large") @FileUpload(AVATAR) large() {}
  @Post("/broken-storage")
  @FileUpload(AVATAR, {
    storage: {
      _handleFile: (_req, _file, done) => done(new Error(SECRET)),
      _removeFile() {},
    },
  })
  brokenStorage() {}
  @Post("/users", ValidateDTO(CreateUser)) create() {
    return { created: true };
  }
  @Post("/validated") validated(@validatedBody(CreateUser) user: CreateUser) {
    return { created: user.name };
  }
}

interface Options {
  problemJson?: boolean;
  /** `setErrorHandler()` is called before the preset, and not after it. */
  first?: boolean;
  /** The options of the rate limit. */
  rateLimit?: object;
}

const running: Array<TestAppResult> = [];

/** Start an application that has everything the four answers come from. */
async function start({ problemJson, first, rateLimit }: Options = {}): Promise<TestAppResult> {
  class App extends AppExpress {
    private readonly modules = this.configContainer([CreateModule([RefusalsController])]);
    globalConfiguration(): void {
      void this.modules;
    }
    async configureServices(): Promise<void> {
      if (first) this.Middleware.setErrorHandler({ problemJson });
      this.Middleware.applyPreset("api", {
        compress: false,
        logger: false,
        security: { headers: false, cors: false, rateLimit: rateLimit ?? false },
      });
      this.Middleware.addContentNegotiation({ strictMode: true });
      if (!first) this.Middleware.setErrorHandler({ problemJson });
    }
    async postServerInitialization(): Promise<void> {}
    async serverShutdown(): Promise<void> {}
  }
  const testApp = await createTestApp(App, { autoCleanup: false });
  running.push(testApp);
  return testApp;
}

/** The whole answer. A header that tells the time has a fixed value when it is a number. */
async function send(app: { baseUrl: string }, path: string, init?: RequestInit) {
  const response = await fetch(`${app.baseUrl}${path}`, init);
  const headers = Object.fromEntries(response.headers);
  for (const name of ["date", "connection", "keep-alive"]) delete headers[name];
  for (const name of ["retry-after", "x-ratelimit-reset"]) {
    if (/^\d+$/.test(headers[name])) headers[name] = "seconds";
  }
  return { status: response.status, headers, body: await response.text() };
}

/** The parts of an answer that must be a problem document. */
async function problem(app: { baseUrl: string }, path: string, init?: RequestInit) {
  const { status, headers, body } = await send(app, path, init);
  expect(headers["content-type"]).toBe("application/problem+json; charset=utf-8");
  const document = JSON.parse(body) as Record<string, unknown>;
  expect(document.status).toBe(status);
  return document;
}

const json = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});
const upload: RequestInit = { method: "POST", body: "bytes" };
const asImage: RequestInit = { headers: { accept: "image/png" } };
const invalid = json({ email: "no", name: "", address: {} });
/** One request. Those that ask for something else than `/plain` are not counted. */
const one = { windowMs: 60_000, max: 1, skip: (req: Request) => req.path !== "/plain" };

const BAD_REQUEST = "https://doc.expresso-ts.com/docs/errors/bad-request";
const VALIDATION = "https://doc.expresso-ts.com/docs/errors/validation-failed";
const FORMAT_REFUSED = "The requested content type is not supported";
const LIMITED = "Too many requests, please try again later.";
const limitHeaders = {
  "retry-after": "seconds",
  "x-powered-by": "Express",
  "x-ratelimit-limit": "1",
  "x-ratelimit-remaining": "0",
  "x-ratelimit-reset": "seconds",
};

/** Three of the four. The other is a second request for `/plain`, with `rateLimit: one`. */
const refusals: Array<[string, string, RequestInit]> = [
  ["a failed upload", "/large", upload],
  ["a format nobody writes", "/users", asImage],
  ["a body ValidateDTO refuses", "/users", invalid],
];

const folder = process.cwd();
let logged: jest.SpyInstance;

beforeAll(() => {
  // The rate limit's package is looked for in the application's folder.
  process.chdir(join(__dirname, "../../../core"));
});
afterAll(() => process.chdir(folder));
beforeEach(() => {
  jest.spyOn(Logger.prototype, "info").mockImplementation(() => undefined);
  jest.spyOn(Logger.prototype, "warn").mockImplementation(() => undefined);
  logged = jest.spyOn(Logger.prototype, "error").mockImplementation(() => undefined);
});
afterEach(async () => {
  await Promise.all(running.splice(0).map((testApp) => testApp.cleanup()));
  jest.restoreAllMocks();
});

describe("without problemJson, as in 4.6.0", () => {
  it.each<[string, string, RequestInit, number, string, string]>([
    [
      "a failed upload",
      "/large",
      upload,
      400,
      'W/"1a-ByufXsZW+8Xoj3b7BICmrGJ2Ukw"',
      '{"error":"File too large"}',
    ],
    [
      "an upload whose storage failed",
      "/broken-storage",
      upload,
      400,
      'W/"2e-C63mkC9ei9CMbvHW+pbYSUnQs2M"',
      '{"error":"The upload could not be processed."}',
    ],
    [
      "a format nobody writes",
      "/users",
      asImage,
      406,
      'W/"52-OTymDP7tpxFuw1og+MLzp80PD3k"',
      '{"error":"Not Acceptable","message":"The requested content type is not supported"}',
    ],
    [
      "a body ValidateDTO refuses",
      "/users",
      invalid,
      400,
      'W/"e1-Je4SX3Ve0ShC/0BaqURK2VNHh18"',
      '{"errorCode":400,"errorMessage":"Bad Request","DTO":[{"property":"email","messages":["email must be an email"]},{"property":"name","messages":["name must be longer than or equal to 3 characters","name should not be empty"]}]}',
    ],
  ])("answers %s with the same bytes", async (_name, path, init, status, etag, body) => {
    expect(await send(await start(), path, init)).toEqual({
      status,
      headers: {
        "content-length": String(body.length),
        "content-type": "application/json; charset=utf-8",
        etag,
        "x-powered-by": "Express",
      },
      body,
    });
  });

  it("answers a request over the rate limit with the same bytes", async () => {
    const app = await start({ rateLimit: one });
    expect((await send(app, "/plain")).status).toBe(200);
    expect(await send(app, "/plain")).toEqual({
      status: 429,
      headers: {
        ...limitHeaders,
        "content-length": "42",
        "content-type": "text/html; charset=utf-8",
        etag: 'W/"2a-UpTsLJ74nYuiLgNgEwlQMxGqwrE"',
      },
      body: LIMITED,
    });
  });
});

describe.each([
  ["before", true],
  ["after", false],
])("with problemJson asked for %s the preset", (_name, first) => {
  const ask = (rateLimit?: object) => start({ problemJson: true, first, rateLimit });

  it("answers a failed upload with a document that says what multer said", async () => {
    expect(await problem(await ask(), "/large?token=t0ken", upload)).toEqual({
      type: BAD_REQUEST,
      title: "Bad Request",
      status: 400,
      detail: "File too large",
      instance: "/large",
      error: "File too large",
    });
    expect(logged).not.toHaveBeenCalled();
  });

  it("keeps the cause of a storage failure for the log", async () => {
    expect(await problem(await ask(), "/broken-storage", upload)).toEqual({
      type: BAD_REQUEST,
      title: "Bad Request",
      status: 400,
      detail: "The upload could not be processed.",
      instance: "/broken-storage",
      error: "The upload could not be processed.",
    });
    expect(logged).toHaveBeenCalledTimes(1);
    expect(logged.mock.calls[0][2].message).toBe(SECRET);
  });

  it("answers a request over the rate limit with a document and the same headers", async () => {
    const app = await ask(one);
    expect((await send(app, "/plain")).status).toBe(200);
    const { status, headers, body } = await send(app, "/plain?token=t0ken");
    expect(status).toBe(429);
    expect(headers).toMatchObject({
      ...limitHeaders,
      "content-type": "application/problem+json; charset=utf-8",
    });
    expect(JSON.parse(body)).toEqual({
      type: "about:blank",
      title: "Too Many Requests",
      status: 429,
      detail: LIMITED,
      instance: "/plain",
    });
  });

  it("names the formats a route offers in a 406", async () => {
    const app = await ask();
    const refused = {
      type: "about:blank",
      title: "Not Acceptable",
      status: 406,
      detail: FORMAT_REFUSED,
      error: "Not Acceptable",
      message: FORMAT_REFUSED,
    };
    expect(await problem(app, "/users", asImage)).toEqual({
      ...refused,
      instance: "/users",
      availableTypes: expect.arrayContaining(["application/json", "text/csv", "text/plain"]),
    });
    // The route names application/pdf too, and no formatter writes it.
    expect(await problem(app, "/report", asImage)).toEqual({
      ...refused,
      instance: "/report",
      availableTypes: ["text/csv"],
    });
  });

  it("answers ValidateDTO as a validated parameter is answered", async () => {
    const app = await ask();
    const document = await problem(app, "/users", invalid);
    expect(document).toEqual({
      ...(await problem(app, "/validated", invalid)),
      instance: "/users",
      errorMessage: "Bad Request",
      DTO: expect.any(Array),
    });
    expect(document).toMatchObject({
      type: VALIDATION,
      title: "Validation Failed",
      errorCode: "EXP3003",
      errors: [
        { field: "email", message: "email must be an email", code: "isEmail" },
        { field: "name" },
        { field: "address.city" },
      ],
    });
  });
});

describe("with problemJson", () => {
  it.each<[string, string, RequestInit]>([
    ...refusals,
    ["an upload whose storage failed", "/broken-storage", upload],
    ["a list ValidateDTO refuses", "/users", json([{}])],
  ])("keeps every old member of the answer to %s", async (_name, path, init) => {
    const { body } = await send(await start(), path, init);
    const { errorCode, ...old } = JSON.parse(body) as Record<string, unknown>;
    const document = await problem(await start({ problemJson: true }), path, init);

    expect(Object.keys(old)).not.toHaveLength(0);
    for (const [member, value] of Object.entries(old)) {
      expect([member, document[member]]).toEqual([member, value]);
    }
    // The one name that means something else now.
    expect(document.errorCode).toBe(errorCode === undefined ? undefined : "EXP3003");
  });

  it("answers ValidateDTO with 400 for a body that is a list", async () => {
    const app = await start({ problemJson: true });
    expect(await problem(app, "/users", json([{}]))).toMatchObject({
      status: 400,
      errors: [{ field: "", message: "an unknown value was passed to the validate function" }],
    });
  });

  it.each<[string, object, number, string]>([
    ["message", { message: "Slow down" }, 429, "Slow down"],
    [
      "handler",
      { handler: (_req: Request, res: express.Response) => res.status(420).send("Calm") },
      420,
      "Calm",
    ],
  ])("leaves the answer to a %s the application gave", async (_name, option, status, body) => {
    const app = await start({ problemJson: true, rateLimit: { ...one, ...option } });
    await send(app, "/plain");
    expect(await send(app, "/plain")).toMatchObject({ status, body });
  });

  it("keeps a status the rate limit was given", async () => {
    const app = await start({ problemJson: true, rateLimit: { ...one, statusCode: 503 } });
    await send(app, "/plain");
    expect(await problem(app, "/plain")).toMatchObject({ status: 503, detail: LIMITED });
  });

  it("answers what is not refused as before", async () => {
    const [without, asked] = [await start(), await start({ problemJson: true })];
    for (const [path, init] of [
      ["/plain", {}],
      ["/users", {}],
      ["/users", json({ email: "ada@example.com", name: "Ada", address: { city: "London" } })],
    ] as Array<[string, RequestInit]>) {
      const answer = await send(asked, path, init);
      expect(answer).toEqual(await send(without, path, init));
      expect(answer.status).toBeLessThan(300);
    }
  });
});

describe("two applications in one process", () => {
  it("each answers in the shape it asked for, whichever started last", async () => {
    const apps = [
      [await start({ rateLimit: one }), false],
      [await start({ rateLimit: one, problemJson: true }), true],
      [await start({ rateLimit: one }), false],
    ] as const;
    for (const [app] of apps) await send(app, "/plain");

    for (const [name, path, init] of [...refusals, ["the limit", "/plain", {}] as const]) {
      const shapes = await Promise.all(
        apps.map(async ([app]) => {
          const { headers } = await send(app, path, init);
          return headers["content-type"].startsWith("application/problem+json");
        }),
      );
      expect([name, shapes]).toEqual([name, apps.map(([, asked]) => asked)]);
    }
  });

  it("one that is mounted in the other keeps its own", async () => {
    const served = (await start()).app.getHttpServer() as Server;
    const mounted = served.listeners("request")[0] as Application;
    const parent = express();
    setProblemJson(parent, true);
    parent.use("/v1", mounted);
    const server = createServer(parent).listen(0);
    try {
      const { port } = server.address() as AddressInfo;
      for (const [, path, init] of refusals) {
        const { headers } = await send({ baseUrl: `http://127.0.0.1:${port}/v1` }, path, init);
        expect(headers["content-type"]).toBe("application/json; charset=utf-8");
      }
    } finally {
      await new Promise((done) => server.close(done));
    }
  });
});

describe("ValidateDTO in an application without controllers", () => {
  const created = (_req: Request, res: express.Response) => void res.json({ created: true });
  const servers: Array<Server> = [];
  afterEach(async () => {
    await Promise.all(servers.splice(0).map((s) => new Promise((done) => s.close(done))));
  });

  const kinds: Array<[string, (problemJson?: boolean) => Promise<Server>]> = [
    [
      "micro()",
      async (problemJson) => {
        const app = micro({ showBanner: false }).post("/users", ValidateDTO(CreateUser), created);
        if (problemJson) app.setErrorHandler({ problemJson });
        await app.listen(0);
        return app.getHttpServer()!;
      },
    ],
    [
      "createMicroAPI()",
      async (problemJson) => {
        const api = createMicroAPI();
        const app = api.build();
        app.Middleware.parse();
        app.Route.post("/users", created, ValidateDTO(CreateUser));
        if (problemJson) app.Middleware.setErrorHandler({ problemJson });
        await app.listen(0);
        return api.getHttpServer();
      },
    ],
  ];

  it.each(kinds)("follows the setting of %s", async (_name, serve) => {
    const ask = async (problemJson?: boolean) => {
      const server = await serve(problemJson);
      servers.push(server);
      const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      return send({ baseUrl }, "/users", invalid);
    };
    // An application class answers with the same bytes, asked for or not.
    for (const problemJson of [false, true]) {
      expect(await ask(problemJson)).toEqual(
        await send(await start({ problemJson }), "/users", invalid),
      );
    }
  });

  it("stops when micro() is given a handler of the application", async () => {
    const app = micro({ showBanner: false }).post("/users", ValidateDTO(CreateUser), created);
    app.setErrorHandler({ problemJson: true });
    app.setErrorHandler((_error, _req, res) => void res.status(500).end());
    await app.listen(0);
    servers.push(app.getHttpServer()!);
    const { port } = app.getHttpServer()!.address() as AddressInfo;
    const { headers } = await send({ baseUrl: `http://127.0.0.1:${port}` }, "/users", invalid);
    expect(headers["content-type"]).toBe("application/json; charset=utf-8");
  });
});
