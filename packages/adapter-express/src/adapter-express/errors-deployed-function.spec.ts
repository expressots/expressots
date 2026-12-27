// How a function deployed without NODE_ENV answers an error when the
// application registered no error handler. The framework takes AWS Lambda for
// production there (`isProductionEnvironment()`), whichever way the function
// is served: by the Lambda adapter, or by a server of its own.
//
// Real applications are started, with the environment a function has, and are
// sent requests over HTTP or as Lambda events.

import "reflect-metadata";
import { createServer, type RequestListener, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { AppError, CreateModule, Logger } from "@expressots/core";
import express, { type NextFunction, type Request, type Response } from "express";
import { AppExpress } from "./application-express";
import { controller, Get } from "./express-utils/decorators";
import { createMicroAPI } from "./micro-api/application-express-micro";
import { micro, type MicroApp } from "./micro-api/micro";
import { awsLambdaAdapter, type LambdaContext } from "./micro-api/serverless/aws-lambda.adapter";

const PROBLEM = "application/problem+json";
const MESSAGE = "ledger table is locked";

const UNEXPECTED = {
  type: "https://doc.expresso-ts.com/docs/errors/internal-server-error",
  title: "Internal Server Error",
  status: 500,
  detail: "An unexpected error occurred.",
  instance: "/unexpected",
  errorCode: "EXP2002",
};
const CONFLICT = {
  type: "https://doc.expresso-ts.com/docs/errors/conflict",
  title: "Conflict",
  status: 409,
  detail: "The order is closed",
  instance: "/planned",
};

const unexpected = (): never => {
  throw new Error(MESSAGE);
};
const planned = (): never => {
  throw new AppError("The order is closed", 409);
};

@controller("/")
class FailingController {
  @Get("/unexpected") unexpected(): never {
    return unexpected();
  }
  @Get("/planned") planned(): never {
    return planned();
  }
}

class App extends AppExpress {
  constructor() {
    super();
    this.configContainer([CreateModule([FailingController])]);
  }
  globalConfiguration(): void {}
  async configureServices(): Promise<void> {}
  async postServerInitialization(): Promise<void> {}
  async serverShutdown(): Promise<void> {}
}

function failingMicro(): MicroApp {
  return micro({ showBanner: false }).get("/unexpected", unexpected).get("/planned", planned);
}

type Configure = (app: ReturnType<ReturnType<typeof createMicroAPI>["build"]>) => void;

/** Start an application of createMicroAPI(), which has no other way to be served. */
async function serveMicroAPI(configure: Configure = () => undefined): Promise<Server> {
  const app = createMicroAPI().build();
  app.Route.get("/unexpected", unexpected);
  app.Route.get("/planned", planned);
  configure(app);
  await app.listen(0);
  const server = (app as unknown as { getHttpServer(): Server }).getHttpServer();
  servers.push(server);
  return server;
}

const servers: Array<Server> = [];

/** A server of the function's own. */
async function serve(listener: RequestListener): Promise<Server> {
  const server = createServer(listener);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  servers.push(server);
  return server;
}

async function send(server: Server, path: string) {
  const { port } = server.address() as AddressInfo;
  const response = await fetch(`http://127.0.0.1:${port}${path}`);
  const text = await response.text();
  return {
    status: response.status,
    type: (response.headers.get("content-type") ?? "").split(";")[0],
    text,
    json: (): unknown => JSON.parse(text),
  };
}

/** Set the environment a process has, and give back what restores it. */
function setEnvironment(values: Record<string, string | undefined>): () => void {
  const before = Object.keys(values).map((name) => [name, process.env[name]] as const);
  const apply = (entries: Iterable<readonly [string, string | undefined]>): void => {
    for (const [name, value] of entries) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  };
  apply(Object.entries(values));
  return () => apply(before);
}

let restore: () => void;
let logged: jest.SpyInstance;

beforeEach(() => {
  restore = setEnvironment({ NODE_ENV: undefined, AWS_LAMBDA_FUNCTION_NAME: "orders" });
  logged = jest.spyOn(Logger.prototype, "error").mockImplementation(() => undefined);
  jest.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(async () => {
  restore();
  jest.restoreAllMocks();
  await Promise.all(
    servers.splice(0).map((server) => new Promise((resolve) => server.close(resolve))),
  );
});

describe("a function deployed without NODE_ENV, served by a server of its own", () => {
  const kinds: Array<[string, () => Promise<Server>]> = [
    [
      "micro(), listen()",
      async () => {
        const app = failingMicro();
        await app.listen(0);
        const server = app.getHttpServer()!;
        servers.push(server);
        return server;
      },
    ],
    ["micro(), getApp()", () => serve(failingMicro().getApp())],
    ["createMicroAPI(), listen()", () => serveMicroAPI()],
    ["AppExpress", async () => serve(await new App().getRequestListener())],
  ];

  it.each(kinds)("%s answers an unexpected error, and logs it", async (_name, start) => {
    const answer = await send(await start(), "/unexpected");

    expect(answer.status).toBe(500);
    expect(answer.type).toBe(PROBLEM);
    expect(answer.json()).toEqual(UNEXPECTED);
    expect(logged).toHaveBeenCalledTimes(1);
    expect(logged).toHaveBeenCalledWith(
      "Unhandled error in GET /unexpected",
      expect.any(String),
      expect.objectContaining({ message: MESSAGE }),
    );
  });

  it.each(kinds)("%s answers an AppError with its status and message", async (_name, start) => {
    const answer = await send(await start(), "/planned");

    expect(answer.status).toBe(409);
    expect(answer.type).toBe(PROBLEM);
    expect(answer.json()).toEqual(CONFLICT);
    expect(logged).not.toHaveBeenCalled();
  });

  it("answers the same where NODE_ENV is production and the application's setting is not", async () => {
    process.env.NODE_ENV = "production";
    const app = failingMicro();
    app.getApp().set("env", "development");

    expect((await send(await serve(app.getApp()), "/unexpected")).json()).toEqual(UNEXPECTED);
  });
});

describe("a function deployed without NODE_ENV, behind the Lambda adapter", () => {
  it.each<[string, () => Promise<Parameters<typeof awsLambdaAdapter>[0]>]>([
    ["micro()", async () => failingMicro()],
    ["AppExpress", async () => (await new App().getRequestListener()) as express.Application],
  ])("%s is answered by the adapter, as it was", async (_name, start) => {
    const handler = awsLambdaAdapter(await start());

    const answer = await handler({ httpMethod: "GET", path: "/unexpected" }, {
      awsRequestId: "1",
      functionName: "orders",
    } as LambdaContext);

    expect(answer.statusCode).toBe(500);
    expect(JSON.parse(answer.body)).toEqual({ error: "Internal Server Error" });
  });
});

describe("an error handler of the application's own, in a function without NODE_ENV", () => {
  const own = (error: Error, _req: Request, res: Response, _next: NextFunction): void => {
    res.status(418).json({ mine: error.message });
  };

  it("answers, in the application", async () => {
    const answer = await send(
      await serve(failingMicro().setErrorHandler(own).getApp()),
      "/unexpected",
    );

    expect(answer.status).toBe(418);
    expect(answer.json()).toEqual({ mine: MESSAGE });
  });

  it("answers, in an application this one is mounted in", async () => {
    const outer = express();
    outer.use(failingMicro().getApp());
    outer.use(own);

    const answer = await send(await serve(outer), "/unexpected");

    expect(answer.status).toBe(418);
    expect(answer.json()).toEqual({ mine: MESSAGE });
  });
});

describe("outside a deployed function, without NODE_ENV", () => {
  it("is development: the answer has the message and the stack", async () => {
    delete process.env.AWS_LAMBDA_FUNCTION_NAME;

    const answer = await send(await serve(failingMicro().getApp()), "/unexpected");

    expect(answer.json()).toMatchObject({ detail: MESSAGE, stack: expect.any(Array) });
  });
});

describe("createMicroAPI(), listen(), with NODE_ENV or outside a deployed function", () => {
  it("answers a problem document with NODE_ENV=production, without the message", async () => {
    process.env.NODE_ENV = "production";
    const server = await serveMicroAPI();

    const answer = await send(server, "/unexpected");
    expect(answer.status).toBe(500);
    expect(answer.type).toBe(PROBLEM);
    expect(answer.text).not.toContain(MESSAGE);
    expect(answer.json()).not.toHaveProperty("stack");

    const refused = await send(server, "/planned");
    expect(refused.status).toBe(409);
    expect(refused.type).toBe(PROBLEM);
  });

  it.each([undefined, "development"])(
    "answers with the message and the stack in development: NODE_ENV=%s",
    async (environment) => {
      delete process.env.AWS_LAMBDA_FUNCTION_NAME;
      if (environment) process.env.NODE_ENV = environment;

      const answer = await send(await serveMicroAPI(), "/unexpected");

      expect(answer.status).toBe(500);
      expect(answer.type).toBe(PROBLEM);
      expect(answer.json()).toMatchObject({ detail: MESSAGE, stack: expect.any(Array) });
    },
  );

  it("leaves the answer to an error handler of the application's own", async () => {
    const answer = await send(
      await serveMicroAPI((app) =>
        app.Middleware.setErrorHandler({
          errorHandler: (error: Error, _req: Request, res: Response, _next: NextFunction) => {
            res.status(418).json({ mine: error.message });
          },
        }),
      ),
      "/unexpected",
    );

    expect(answer.status).toBe(418);
    expect(answer.json()).toEqual({ mine: MESSAGE });
  });
});
