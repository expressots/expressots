// How an application built with micro() answers a failed request, and how
// a route written as a function validates its body.
//
// Every case starts a real micro application on a port of its own and
// reads what comes back over HTTP: status, content type and body.

import "reflect-metadata";
import { AppError, Logger } from "@expressots/core";
import { IsString, MinLength } from "class-validator";
import type { AddressInfo } from "node:net";
import * as yup from "yup";
import { z } from "zod";
import { validateBody } from "../express-utils/validate-body";
import { createMicroAPI } from "./application-express-micro";
import { micro, type MicroApp } from "./micro";

const PROBLEM = "application/problem+json";
const TYPE = "https://doc.expresso-ts.com/docs/errors/";

interface Answer {
  status: number;
  headers: Headers;
  contentType: string;
  text: string;
  body: Record<string, unknown>;
}

const running: Array<MicroApp> = [];

/** Start an application and return a function that sends it requests. */
async function serve(
  build: (app: MicroApp) => void,
): Promise<(method: string, path: string, body?: unknown, raw?: string) => Promise<Answer>> {
  const app = micro({ showBanner: false });
  build(app);
  await app.listen(0);
  running.push(app);
  const { port } = app.getHttpServer()!.address() as AddressInfo;

  return async (method, path, body, raw) => {
    const response = await fetch(`http://127.0.0.1:${port}${path}`, {
      method,
      headers:
        body !== undefined || raw !== undefined ? { "content-type": "application/json" } : {},
      body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined),
    });
    const text = await response.text();
    let parsed: Record<string, unknown> = {};
    try {
      parsed = JSON.parse(text) as Record<string, unknown>;
    } catch {
      // Not JSON: the test reads `text`.
    }
    return {
      status: response.status,
      headers: response.headers,
      contentType: (response.headers.get("content-type") ?? "").split(";")[0],
      text,
      body: parsed,
    };
  };
}

/** Send one request with NODE_ENV set to production. */
async function inProduction<T>(send: () => Promise<T>): Promise<T> {
  const before = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  try {
    return await send();
  } finally {
    process.env.NODE_ENV = before;
  }
}

afterAll(async () => {
  await Promise.all(
    running.map(
      (app) => new Promise<void>((resolve) => app.getHttpServer()?.close(() => resolve())),
    ),
  );
});

function failingRoutes(app: MicroApp): void {
  app.get("/unexpected", () => {
    throw new Error("database password is hunter2");
  });
  app.get("/upstream", () => {
    throw Object.assign(new Error("GET http://billing.internal answered 404"), { status: 404 });
  });
  app.get("/private", () => {
    throw AppError.unauthorized();
  });
  app.get("/users/:id", (req) => {
    throw AppError.notFound("User", String(req.params.id));
  });
  app.post("/echo", (req) => req.body as object);
}

describe("micro() with setErrorHandler({ problemJson: true })", () => {
  let send: Awaited<ReturnType<typeof serve>>;

  beforeAll(async () => {
    send = await serve((app) => {
      failingRoutes(app);
      app.setErrorHandler({ problemJson: true });
    });
  });

  it("answers an unexpected error with a 500 problem document and its message", async () => {
    const answer = await send("GET", "/unexpected?debug=1");

    expect(answer.status).toBe(500);
    expect(answer.contentType).toBe(PROBLEM);
    expect(answer.body).toEqual({
      type: `${TYPE}internal-server-error`,
      title: "Internal Server Error",
      status: 500,
      detail: "database password is hunter2",
      instance: "/unexpected",
      errorCode: "EXP2002",
    });
  });

  it("sends the headers of a refusal with a 401", async () => {
    const answer = await send("GET", "/private");

    expect(answer.status).toBe(401);
    expect(answer.headers.get("www-authenticate")).toBe("Bearer");
    expect(answer.headers.get("cache-control")).toBe("no-store");
  });

  it("keeps an unexpected error's message out of the response in production", async () => {
    const answer = await inProduction(() => send("GET", "/unexpected"));

    expect(answer.status).toBe(500);
    expect(answer.contentType).toBe(PROBLEM);
    expect(answer.body.detail).toBe("An unexpected error occurred.");
    expect(answer.text).not.toContain("hunter2");
  });

  it("logs a 4xx whose text it withholds in production", async () => {
    const logged = jest.spyOn(Logger.prototype, "error").mockImplementation(() => undefined);
    try {
      const shown = await send("GET", "/upstream");
      expect(shown.body.detail).toBe("GET http://billing.internal answered 404");
      expect(logged).not.toHaveBeenCalled();

      const answer = await inProduction(() => send("GET", "/upstream?token=1"));
      expect(answer.status).toBe(404);
      expect(answer.text).not.toContain("billing");
      expect(logged.mock.calls).toEqual([
        [
          "Unhandled error in GET /upstream",
          "micro",
          expect.objectContaining({ message: "GET http://billing.internal answered 404" }),
        ],
      ]);

      logged.mockClear();
      await inProduction(() => send("GET", "/users/42"));
      expect(logged).not.toHaveBeenCalled();
    } finally {
      logged.mockRestore();
    }
  });

  it("answers an AppError with its own status, type and message, in production too", async () => {
    const expected = {
      type: `${TYPE}not-found`,
      title: "Not Found",
      status: 404,
      detail: "User with id 42 not found",
      instance: "/users/42",
      details: { resource: "User", id: "42" },
    };

    const answer = await send("GET", "/users/42");
    expect(answer.status).toBe(404);
    expect(answer.contentType).toBe(PROBLEM);
    expect(answer.body).toEqual(expected);

    const production = await inProduction(() => send("GET", "/users/42"));
    expect(production.body).toEqual(expected);
  });

  it("answers a malformed JSON body with 400, not 500", async () => {
    const answer = await send("POST", "/echo", undefined, '{"name": ');

    expect(answer.status).toBe(400);
    expect(answer.contentType).toBe(PROBLEM);
    expect(answer.body.type).toBe(`${TYPE}bad-request`);
  });

  it("answers a route that does not exist with a 404 problem document", async () => {
    const answer = await send("GET", "/nowhere");

    expect(answer.status).toBe(404);
    expect(answer.contentType).toBe(PROBLEM);
    expect(answer.body).toMatchObject({
      type: `${TYPE}not-found`,
      status: 404,
      instance: "/nowhere",
      errorCode: "EXP2003",
    });
  });
});

describe("micro() with a handler of the application's own", () => {
  it("leaves the answer to that handler", async () => {
    const send = await serve((app) => {
      failingRoutes(app);
      app.setErrorHandler((err: Error, _req, res) => {
        res.status(418).json({ mine: err.message });
      });
    });

    const answer = await send("GET", "/unexpected");

    expect(answer.status).toBe(418);
    expect(answer.contentType).toBe("application/json");
    expect(answer.body).toEqual({ mine: "database password is hunter2" });
  });

  it("uses whichever was set last", async () => {
    const send = await serve((app) => {
      failingRoutes(app);
      app.setErrorHandler({ problemJson: true });
      app.setErrorHandler((_err, _req, res) => {
        res.status(418).json({ mine: true });
      });
    });

    expect((await send("GET", "/unexpected")).status).toBe(418);
  });
});

describe("micro() with an object that sets no error handler", () => {
  let warned: jest.SpyInstance;
  beforeEach(() => {
    warned = jest.spyOn(Logger.prototype, "warn").mockImplementation(() => {});
  });
  afterEach(() => warned.mockRestore());

  it.each([
    ["{}", {}],
    ["{ errorHandler }, which AppExpress takes", { errorHandler: () => undefined }],
  ])("says so with the fix, and answers as without the call: %s", async (_name, options) => {
    const send = await serve((app) => {
      failingRoutes(app);
      app.setErrorHandler(options as { problemJson?: boolean });
    });
    expect(warned).toHaveBeenCalledWith(
      expect.stringMatching(/sets nothing.*setErrorHandler\(\{ problemJson: true \}\)/),
      "micro",
    );
    expect((await send("GET", "/unexpected")).body).toMatchObject({ errorCode: "EXP2002" });
  });

  it("nothing is said of a handler, or of problemJson on or off", () => {
    micro({ showBanner: false })
      .setErrorHandler(() => undefined)
      .setErrorHandler({ problemJson: true })
      .setErrorHandler({ problemJson: false });
    expect(warned).not.toHaveBeenCalled();
  });
});

describe("micro() with no error handler", () => {
  let send: Awaited<ReturnType<typeof serve>>;

  beforeAll(async () => {
    send = await serve(failingRoutes);
  });

  it("answers with a problem document outside production, stack included", async () => {
    const answer = await send("GET", "/unexpected");

    expect(answer.status).toBe(500);
    expect(answer.contentType).toBe(PROBLEM);
    expect(answer.body).toMatchObject({
      type: `${TYPE}internal-server-error`,
      status: 500,
      detail: "database password is hunter2",
      errorCode: "EXP2002",
    });
    expect(Array.isArray(answer.body.stack)).toBe(true);
  });

  it("answers a problem document in production, without the message", async () => {
    const production = await serve((app) => {
      failingRoutes(app);
      app.getApp().set("env", "production");
    });

    const answer = await production("GET", "/unexpected");

    expect(answer.status).toBe(500);
    expect(answer.contentType).toBe("application/problem+json");
    expect(answer.body).toMatchObject({ status: 500, title: "Internal Server Error" });
    expect(answer.body).not.toHaveProperty("stack");
    expect(answer.text).not.toContain("hunter2");
  });

  it("answers a missing route as JSON with the code, as it did without it", async () => {
    const answer = await send("GET", "/nowhere");

    expect(answer.status).toBe(404);
    expect(answer.contentType).toBe("application/json");
    expect(answer.body).toMatchObject({ type: `${TYPE}not-found`, errorCode: "EXP2003" });
  });
});

describe.each<[string, (app: MicroApp) => void]>([
  ["no error handler", () => undefined],
  ["problemJson", (app) => void app.setErrorHandler({ problemJson: true })],
])("micro(), whatever a route throws and whenever, with %s", (_name, configure) => {
  let send: Awaited<ReturnType<typeof serve>>;

  beforeAll(async () => {
    send = await serve((app) => {
      failingRoutes(app);
      app.get("/undefined", () => {
        throw undefined;
      });
      app.get("/route", async () => {
        throw "route";
      });
      app.get("/passed-on", (_req, _res, next) => next("route"));
      app.get("/passed-on", () => ({ from: "the next route" }));
      app.get("/half", (_req, res) => {
        res.write("half");
        throw new Error("too late");
      });
      configure(app);
    });
  });

  it.each(["/undefined", "/route"])(
    "answers 500 to what Express takes for go on: %s",
    async (p) => {
      expect((await send("GET", p)).body).toMatchObject({
        status: 500,
        detail: expect.stringMatching(/ was thrown\. Throw an Error/),
        errorCode: "EXP2002",
      });
    },
  );

  it("goes on to the next route when a handler calls next with route", async () => {
    expect((await send("GET", "/passed-on")).body).toEqual({ from: "the next route" });
  });

  it("ends an answer that fails halfway", async () => {
    await expect(send("GET", "/half")).rejects.toThrow("terminated");
  });

  it("answers 400 to a path it cannot decode, and to broken JSON, without quoting them", async () => {
    const path = await send("GET", "/users/%zz");
    expect(path.status).toBe(400);
    expect(path.body.detail).toMatch(/^The path could not be decoded\./);

    const json = await send("POST", "/echo", undefined, "s3cret");
    expect(json.status).toBe(400);
    expect(json.body.detail).toMatch(/^The request body could not be parsed\./);
    expect(json.text).not.toContain("s3cret");
  });
});

describe("a refused request is one warning in the log", () => {
  /** An application built with createMicroAPI(), and its port. */
  const microAPI = async (problemJson: boolean): Promise<number> => {
    const api = createMicroAPI();
    const app = api.build();
    app.Middleware.parse();
    if (problemJson) app.Middleware.setErrorHandler({ problemJson });
    app.Route.post("/echo", () => "answer");
    await app.listen(0);
    running.push(api as unknown as MicroApp);
    return (api.getHttpServer().address() as AddressInfo).port;
  };
  const microApp = async (problemJson: boolean): Promise<number> => {
    await serve((app) => {
      failingRoutes(app);
      if (problemJson) app.setErrorHandler({ problemJson });
    });
    return (running.at(-1)!.getHttpServer()!.address() as AddressInfo).port;
  };

  it.each([
    ["createMicroAPI()", "no error handler", microAPI, false],
    ["createMicroAPI()", "problemJson", microAPI, true],
    ["micro()", "no error handler", microApp, false],
    ["micro()", "problemJson", microApp, true],
  ])("%s with %s", async (_name, _handler, start, problemJson) => {
    const spies = (["info", "warn", "error"] as const).map((level) =>
      jest.spyOn(Logger.prototype, level).mockImplementation(() => undefined),
    );
    try {
      const port = await start(problemJson);
      await inProduction(async () => {
        const answer = await fetch(`http://127.0.0.1:${port}/echo?key=s3cret`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: "s3cret",
        });
        expect(answer.status).toBe(400);
        expect(await answer.text()).not.toContain("s3cret");
      });
      const [, warned, failed] = spies;
      expect(warned.mock.calls.map(([text]) => text)).toEqual([
        "Refused POST /echo with 400: entity.parse.failed",
      ]);
      expect(failed).not.toHaveBeenCalled();
    } finally {
      spies.forEach((spy) => spy.mockRestore());
    }
  });
});

describe("validateBody() in front of a route", () => {
  const ZodUser = z.object({ name: z.string().min(2), age: z.number().int().optional() });
  const YupUser = yup.object({ name: yup.string().min(2).required() });

  class ClassUser {
    @IsString()
    @MinLength(2)
    name!: string;
  }

  let send: Awaited<ReturnType<typeof serve>>;
  let handled = 0;

  beforeAll(async () => {
    send = await serve((app) => {
      const echo = (req: { body: unknown }): unknown => {
        handled += 1;
        return { received: req.body };
      };
      app.post("/zod", validateBody(ZodUser), echo);
      app.post("/yup", validateBody(YupUser), echo);
      app.post("/class", validateBody(ClassUser), echo);
      // A schema from a library the framework has no adapter for.
      app.post("/unknown", validateBody({ validateSync: () => true }), echo);
      app.setErrorHandler({ problemJson: true });
    });
  });

  beforeEach(() => {
    handled = 0;
  });

  it.each(["/zod", "/yup", "/class"])("%s: serves a body that passes", async (path) => {
    const answer = await send("POST", path, { name: "Ada" });

    expect(answer.status).toBe(200);
    expect(answer.body).toEqual({ received: { name: "Ada" } });
    expect(handled).toBe(1);
  });

  it.each(["/zod", "/yup", "/class"])(
    "%s: refuses a body that does not, and names the field",
    async (path) => {
      const answer = await send("POST", path, { name: "A" });

      expect(answer.status).toBe(400);
      expect(answer.contentType).toBe(PROBLEM);
      expect(answer.body).toMatchObject({
        type: `${TYPE}validation-failed`,
        title: "Validation Failed",
        status: 400,
        instance: path,
        errorCode: "EXP3003",
      });
      const errors = answer.body.errors as Array<{ field: string }>;
      expect(errors.map((error) => error.field)).toEqual(["name"]);
      expect(handled).toBe(0);
    },
  );

  it("hands the handler what the schema made of the body", async () => {
    // zod drops the member the schema does not name.
    const answer = await send("POST", "/zod", { name: "Ada", age: 36, admin: true });

    expect(answer.body).toEqual({ received: { name: "Ada", age: 36 } });
  });

  it("refuses a body that is missing altogether", async () => {
    const answer = await send("POST", "/zod");

    expect(answer.status).toBe(400);
    expect(answer.body.errorCode).toBe("EXP3003");
    expect(handled).toBe(0);
  });

  it("refuses the request when nothing can apply the schema", async () => {
    const answer = await send("POST", "/unknown", { name: "Ada" });

    expect(answer.status).toBe(500);
    expect(answer.body.errorCode).toBe("EXP3004");
    expect(handled).toBe(0);
  });
});
