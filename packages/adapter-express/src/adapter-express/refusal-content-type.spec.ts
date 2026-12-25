// What the framework answers itself is JSON and says so, whatever type a
// middleware had set before. Asked over HTTP.

import "reflect-metadata";
import {
  CreateLazyModule,
  createTestApp,
  CreateModule,
  LazyModuleLoader,
  Logger,
  ValidateDTO,
  type TestAppResult,
} from "@expressots/core";
import { IsEmail } from "class-validator";
import express, { type RequestHandler } from "express";
import { createServer, type RequestListener, type Server } from "node:http";
import type { AddressInfo } from "node:net";

// multer is no dependency of the adapter. This stand-in refuses every file.
jest.mock("./express-utils/resolver-multer", () => {
  class MulterError extends Error {}
  const multer = () => ({
    single: (): RequestHandler => (req, _res, next) => {
      req.resume().once("end", () => next(new MulterError("File too large")));
    },
  });
  return { packageResolver: () => Object.assign(multer, { MulterError }) };
});

import { AppExpress } from "./application-express";
import { controller, FileUpload, Get, Post } from "./express-utils/decorators";
import { createLazyModuleMiddleware } from "./express-utils/lazy-module-middleware";
import { validatedBody } from "./express-utils/validation-decorators";
import { createProxy } from "./micro-api/gateway/service-proxy";
import { micro } from "./micro-api/micro";
import { vercelAdapter } from "./micro-api/serverless/vercel.adapter";

const JSON_TYPE = "application/json; charset=utf-8";

const types: Array<[string, string | Array<string>]> = [
  ["text/html", "text/html"],
  ["a list", ["text/html", "text/plain"]],
  ["an empty type", ""],
];

const setType =
  (type: string | Array<string>): RequestHandler =>
  (_req, res, next) => {
    res.setHeader("Content-Type", type);
    next();
  };

const running: Array<Server> = [];
async function listen(listener: RequestListener): Promise<string> {
  const server = createServer(listener);
  running.push(server);
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

/** Send a request, check that the answer is JSON, and give status and body. */
async function ask(url: string, init?: RequestInit) {
  const answer = await fetch(url, init);
  const text = await answer.text();
  expect(answer.headers.get("content-type")).toBe(JSON_TYPE);
  return { status: answer.status, body: JSON.parse(text) as Record<string, unknown> };
}

beforeEach(() => {
  for (const level of ["info", "warn", "error"] as const) {
    jest.spyOn(Logger.prototype, level).mockImplementation(() => undefined);
  }
  jest.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());
afterAll(() =>
  Promise.all(
    running.map((server) => {
      server.closeAllConnections();
      return new Promise((done) => server.close(done));
    }),
  ),
);

class CreateUser {
  @IsEmail() email!: string;
}

@controller("/")
class RefusingController {
  @Get("/users") users() {
    return [{ id: 1 }];
  }
  @Post("/users", ValidateDTO(CreateUser)) create() {}
  @Post("/validated") validated(@validatedBody(CreateUser) _user: CreateUser) {}
  @Post("/upload") @FileUpload({ fieldName: "avatar" }) upload() {}
}

const invalid: RequestInit = {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: '{"email":"no"}',
};

describe.each(types)("an application whose middleware sets %s", (_name, type) => {
  let app: TestAppResult;

  beforeAll(async () => {
    class RefusingApp extends AppExpress {
      private readonly modules = this.configContainer([CreateModule([RefusingController])]);
      globalConfiguration(): void {
        void this.modules;
      }
      async configureServices(): Promise<void> {
        const middleware = this.Middleware as unknown as { addMiddleware(m: unknown): void };
        middleware.addMiddleware(setType(type));
        this.Middleware.parse();
        this.Middleware.addValidation({});
        this.Middleware.addContentNegotiation({ strictMode: true });
        this.Middleware.addHealthCheck();
      }
      async postServerInitialization(): Promise<void> {}
      async serverShutdown(): Promise<void> {}
    }
    app = await createTestApp(RefusingApp, { autoCleanup: false });
  });
  afterAll(() => app.cleanup());

  it("answers a format nobody writes with JSON", async () => {
    expect(await ask(`${app.baseUrl}/users`, { headers: { accept: "image/png" } })).toEqual({
      status: 406,
      body: {
        error: "Not Acceptable",
        message: "The requested content type is not supported",
      },
    });
  });

  it("answers a body that ValidateDTO refuses with JSON", async () => {
    expect(await ask(`${app.baseUrl}/users`, invalid)).toMatchObject({
      status: 400,
      body: { errorCode: 400, errorMessage: "Bad Request" },
    });
  });

  it("answers a validated parameter that is refused with JSON", async () => {
    const { status, body } = await ask(`${app.baseUrl}/validated`, invalid);
    expect(status).toBe(400);
    expect(body).toHaveProperty("errors");
  });

  it("answers a failed upload with JSON", async () => {
    expect(await ask(`${app.baseUrl}/upload`, { method: "POST", body: "bytes" })).toEqual({
      status: 400,
      body: { error: "File too large" },
    });
  });

  it("answers the health check with JSON", async () => {
    expect(await ask(`${app.baseUrl}/health/middleware`)).toMatchObject({
      status: 200,
      body: { status: "healthy" },
    });
  });
});

describe.each(types)("after a middleware that sets %s", (_name, type) => {
  it("micro() answers a route that does not exist with JSON", async () => {
    const app = micro({ showBanner: false, studio: { enabled: false } });
    app.use(setType(type));
    const url = await listen(app.getApp());

    expect(await ask(`${url}/missing`)).toMatchObject({
      status: 404,
      body: { title: "Route Not Found" },
    });
  });

  it("the proxy answers a service it cannot reach with JSON", async () => {
    // A server that takes the request and never answers it.
    const silent = await listen(() => undefined);
    const app = express();
    app.use(setType(type));
    app.use("/gone", createProxy({ target: "http://127.0.0.1:1" }).handler());
    app.use("/slow", createProxy({ target: silent, timeout: 50 }).handler());
    app.use(
      "/open",
      createProxy({
        target: "http://127.0.0.1:1",
        circuitBreaker: { failureThreshold: 1 },
      }).handler(),
    );
    const url = await listen(app);

    expect(await ask(`${url}/gone`)).toMatchObject({ status: 502, body: { error: "Bad gateway" } });
    expect(await ask(`${url}/slow`)).toEqual({ status: 504, body: { error: "Gateway timeout" } });
    expect((await ask(`${url}/open`)).status).toBe(502);
    expect(await ask(`${url}/open`)).toEqual({
      status: 503,
      body: { error: "Service temporarily unavailable" },
    });
  });

  it("a lazy module that does not load is answered with JSON", async () => {
    const loader = new LazyModuleLoader();
    const lazy = CreateLazyModule([], { name: "AdminModule" });
    jest.spyOn(lazy, "load").mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 200));
      throw new Error("not found");
    });
    loader.register(lazy);
    const app = express();
    app.use(setType(type));
    app.use(
      createLazyModuleMiddleware({
        routes: [{ prefix: "/admin", moduleName: "AdminModule", loaded: false }],
        loader,
      }),
    );
    const url = await listen(app);

    // The second request waits for the load that the first one started.
    const answers = await Promise.all([ask(`${url}/admin`), ask(`${url}/admin`)]);
    expect(answers.map(({ status, body }) => [status, body.error]).sort()).toEqual([
      [500, "Module Load Failed"],
      [503, "Service Unavailable"],
    ]);
  });

  it("vercelAdapter() answers an error nobody handled with JSON", async () => {
    const app = express();
    app.use(setType(type));
    app.get("/", () => {
      throw new Error("kaboom");
    });
    const handler = vercelAdapter(app);
    const url = await listen((req, res) => void handler(req as never, res as never));

    expect(await ask(url)).toEqual({ status: 500, body: { error: "Internal Server Error" } });
  });
});

it("the proxy answers a service that stops halfway with JSON", async () => {
  const service = await listen((_req, res) => {
    res.writeHead(200, { "content-type": "text/html", "content-length": "100" });
    res.write("<p>half", () => res.destroy());
  });
  const app = express();
  app.use(createProxy({ target: service }).handler());

  expect(await ask(await listen(app))).toEqual({
    status: 502,
    body: {
      error: "Bad gateway",
      message: "The request could not be passed on to the service.",
    },
  });
});
