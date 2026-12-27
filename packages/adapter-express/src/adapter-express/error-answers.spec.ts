// What a client receives from the framework's own error answers when
// exception filters are on, when a request is refused, and when a value
// does not pass its schema.
//
// Real applications are started and sent requests over HTTP.

import "reflect-metadata";
import {
  AppContainer,
  AppError,
  Catch,
  createTestApp,
  CreateModule,
  EXCEPTION_FILTER_METADATA_KEY,
  injectable,
  Logger,
  RequireAuth,
  RequireRoles,
  UseFilters,
  UseGuards,
  type ErrorConstructor,
  type ExceptionContext,
  type IExceptionFilter,
  type TestAppResult,
} from "@expressots/core";
import { Transform } from "class-transformer";
import { IsEmail, IsEnum, IsInt, IsString, MaxLength, MinLength } from "class-validator";
import type { Request, Response } from "express";
import * as yup from "yup";
import { z } from "zod";
import { z as z3 } from "zod/v3";
import { AppExpress } from "./application-express";
import { controller, Get, Post, response } from "./express-utils/decorators";
import type { AuthProvider } from "./express-utils/interfaces";
import { setupAuthorizationForExpress } from "./express-utils/setup-authorization";
import { validatedBody } from "./express-utils/validation-decorators";

type Handle = (error: Error, context: ExceptionContext) => void | Promise<void>;

const TYPES = "https://doc.expresso-ts.com/docs/errors/";
const SECRET = "hunter2-in-the-text";

/** Who was asked about an error, in order. */
let asked: Array<string> = [];
/** What the filters do when asked; by default they send nothing. */
let handle: Record<string, Handle> = {};

function ask(name: string, error: Error, context: ExceptionContext): void | Promise<void> {
  asked.push(name);
  return handle[name]?.(error, context);
}

class RouteError extends Error {}
class OtherError extends Error {}

@Catch(RouteError)
class MethodFilter implements IExceptionFilter {
  catch(error: Error, context: ExceptionContext): void | Promise<void> {
    return ask("method", error, context);
  }
}

/** On the method and on the controller, as well as found globally. */
@Catch(RouteError)
class SharedFilter implements IExceptionFilter {
  catch(error: Error, context: ExceptionContext): void | Promise<void> {
    return ask("shared", error, context);
  }
}

@Catch(RouteError)
class ControllerFilter implements IExceptionFilter {
  catch(error: Error, context: ExceptionContext): void | Promise<void> {
    return ask("controller", error, context);
  }
}

@UseFilters(ControllerFilter, SharedFilter)
@controller("/filtered")
class FilteredController {
  @Get("/") @UseFilters(MethodFilter, SharedFilter) get(): never {
    throw new RouteError("refused");
  }
  @Post("/") @UseFilters(MethodFilter) post(): never {
    throw new RouteError("refused");
  }
}

@controller("/")
class ThrowingController {
  @Get("/text") text(): never {
    throw SECRET;
  }
  @Get("/text-later") async textLater(): Promise<never> {
    throw SECRET;
  }
  @Get("/number") number(): never {
    throw 42;
  }
  @Get("/plain-object") plainObject(): never {
    throw { reason: SECRET };
  }
  @Get("/bare-object") bareObject(): never {
    throw Object.assign(Object.create(null) as object, { message: SECRET, toString: () => "bare" });
  }
  @Get("/unexpected") unexpected(): never {
    throw new Error(SECRET);
  }
  @Get("/upstream") upstream(): never {
    // An HTTP client's error carries the status of somebody else's answer.
    throw Object.assign(new Error(SECRET), { status: 404 });
  }
  @Get("/started") started(@response() res: Response): never {
    res.write("half");
    throw new TypeError("too late");
  }
}

@controller("/refusals")
class RefusingController {
  @Get("/private") @UseGuards(RequireAuth()) private(): void {}
  @Get("/admin") @RequireRoles("admin") admin(): void {}
  @Get("/thrown") thrown(): never {
    throw AppError.unauthorized();
  }
  @Get("/conflict") conflict(): never {
    throw new AppError("Already there", 409);
  }
  @Get("/own") own(@response() res: Response): never {
    res.setHeader("WWW-Authenticate", 'Basic realm="staff"');
    res.setHeader("Cache-Control", "private, max-age=5");
    throw AppError.unauthorized();
  }
}

enum Plan {
  Free = "free",
}

class ClassUser {
  @IsString() @MinLength(60) short!: string;
  @IsString() @MaxLength(3) long!: string;
  @IsEmail() email!: string;
  @IsInt() age!: number;
  @IsEnum(Plan) plan!: Plan;
}

class ClassJson {
  @Transform(({ value }) => JSON.parse(value as string) as unknown)
  data!: unknown;
  @IsString() name!: string;
}

const parsed = (text: string): unknown => JSON.parse(text) as unknown;

/** A field of the body for each rule, and what the body breaks them with. */
const schemas = {
  class: ClassUser,
  zod: z.object({
    short: z.string().min(60),
    long: z.string().max(3),
    email: z.string().email(),
    age: z.number(),
    plan: z.enum(["free"]),
  }),
  zod3: z3.object({
    short: z3.string().min(60),
    long: z3.string().max(3),
    email: z3.string().email(),
    age: z3.number(),
    plan: z3.enum(["free"]),
  }),
  yup: yup.object({
    short: yup.string().min(60),
    long: yup.string().max(3),
    email: yup.string().email(),
    age: yup.number(),
    plan: yup.string().oneOf(["free"]),
  }),
};

@controller("/values")
class ValuesController {
  @Post("/class") viaClass(@validatedBody(ClassUser) dto: unknown): unknown {
    return dto;
  }
  @Post("/zod") zod(@validatedBody(schemas.zod) dto: unknown): unknown {
    return dto;
  }
  @Post("/zod3") zod3(@validatedBody(schemas.zod3) dto: unknown): unknown {
    return dto;
  }
  @Post("/yup") yup(@validatedBody(schemas.yup) dto: unknown): unknown {
    return dto;
  }
  @Post("/yup-tuple") tuple(
    @validatedBody(yup.object({ data: yup.tuple([yup.string(), yup.string()]).strict() }))
    dto: unknown,
  ): unknown {
    return dto;
  }
  @Post("/yup-own") own(
    @validatedBody(yup.object({ data: yup.number().typeError("Send a number") })) dto: unknown,
  ): unknown {
    return dto;
  }
  @Post("/zod-parse") zodParse(
    @validatedBody(z.object({ data: z.string().transform(parsed) })) dto: unknown,
  ): unknown {
    return dto;
  }
  @Post("/yup-parse") yupParse(
    @validatedBody(
      yup.object({ data: yup.mixed().transform((_value, text: string) => parsed(text)) }),
    )
    dto: unknown,
  ): unknown {
    return dto;
  }
  @Post("/class-parse") classParse(@validatedBody(ClassJson) dto: unknown): unknown {
    return dto;
  }
  @Post("/zod-throws") zodThrows(
    @validatedBody(
      z.object({
        data: z.string().transform(() => {
          throw new Error("The list is closed");
        }),
      }),
    )
    dto: unknown,
  ): unknown {
    return dto;
  }
  @Post("/zod-library") zodLibrary(
    @validatedBody(
      z.object({
        data: z.string().refine(async () => {
          throw Object.assign(new Error("list_7 is closed"), { code: "L1" });
        }),
      }),
    )
    dto: unknown,
  ): unknown {
    return dto;
  }
  @Post("/smart") smart(@validatedBody(z.looseObject({})) dto: unknown): unknown {
    return dto;
  }
}

/** Signs in nobody, or whoever `x-user` names, without any role. */
@injectable()
class HeaderAuthProvider implements AuthProvider {
  async getUser(req: Request) {
    const signedIn = Boolean(req.headers["x-user"]);
    return {
      details: null,
      isAuthenticated: async () => signedIn,
      isInRole: async () => false,
      isResourceOwner: async () => false,
    };
  }
}

const running: Array<TestAppResult> = [];

interface Options {
  /** What `setErrorHandler()` is given, or nothing for no call. */
  errors?: { enableExceptionFilters?: boolean; problemJson?: boolean };
  validation?: Parameters<AppExpress["Middleware"]["addValidation"]>[0];
}

const filtersOn = { enableExceptionFilters: true };
const problems = { enableExceptionFilters: true, problemJson: true };

async function start({ errors, validation }: Options = {}): Promise<string> {
  class AnswersApp extends AppExpress {
    private readonly modules = this.configContainer([
      CreateModule([ThrowingController, FilteredController, RefusingController, ValuesController]),
    ]) as AppContainer;
    globalConfiguration(): void {}
    async configureServices(): Promise<void> {
      const container = this.modules.Container;
      setupAuthorizationForExpress(container, {}, this.Middleware, HeaderAuthProvider);
      this.Middleware.parse();
      if (validation) this.Middleware.addValidation(validation);
      if (errors) this.Middleware.setErrorHandler(errors);
    }
    async postServerInitialization(): Promise<void> {}
    async serverShutdown(): Promise<void> {}
  }
  const testApp = await createTestApp(AnswersApp, { autoCleanup: false });
  running.push(testApp);
  return testApp.baseUrl as string;
}

const json = (body: string): RequestInit => ({
  method: "POST",
  headers: { "content-type": "application/json" },
  body,
});

async function send(baseUrl: string, path: string, init?: RequestInit) {
  const answer = await fetch(`${baseUrl}${path}`, { signal: AbortSignal.timeout(3000), ...init });
  const text = await answer.text();
  let body: Record<string, unknown> = {};
  try {
    body = JSON.parse(text) as Record<string, unknown>;
  } catch {
    // Not JSON: the caller looks at `text`.
  }
  const type = (answer.headers.get("content-type") ?? "").split(";")[0];
  return { status: answer.status, type, headers: answer.headers, text, body };
}

const key = EXCEPTION_FILTER_METADATA_KEY.exceptionFilter;
const declared = Reflect.getMetadata(key, Reflect) as Array<unknown>;

/** Declares a filter for the whole application, as a file of it would. */
function globalFilter(name: string, errors: Array<ErrorConstructor> = []): void {
  class AppFilter implements IExceptionFilter {
    catch(error: Error, context: ExceptionContext): void | Promise<void> {
      return ask(name, error, context);
    }
  }
  Catch(...errors)(AppFilter);
}

const environment = process.env.NODE_ENV;

beforeEach(() => {
  asked = [];
  handle = {};
  Reflect.defineMetadata(key, declared, Reflect);
  for (const level of ["info", "warn", "error"] as const) {
    jest.spyOn(Logger.prototype, level).mockImplementation(() => undefined);
  }
  jest.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(async () => {
  process.env.NODE_ENV = environment;
  await Promise.all(running.splice(0).map((testApp) => testApp.cleanup()));
  jest.restoreAllMocks();
});

describe.each([
  ["exception filters", filtersOn],
  ["exception filters and problem documents", problems],
])("a thrown value that is not an Error, with %s", (_name, errors) => {
  const paths = ["/text", "/text-later", "/number", "/plain-object", "/bare-object"];

  it.each(paths)("is the 500 of any unexpected error: %s", async (path) => {
    const baseUrl = await start({ errors });
    process.env.NODE_ENV = "production";

    const expected = await send(baseUrl, "/unexpected");
    const answer = await send(baseUrl, path);

    expect(answer).toMatchObject({ status: 500, type: "application/problem+json" });
    expect({ ...answer.body, timestamp: "", instance: "" }).toEqual({
      ...expected.body,
      timestamp: "",
      instance: "",
    });
    expect(answer.text).not.toContain(SECRET);
  });

  it("is told outside production, as an Error's message is", async () => {
    const baseUrl = await start({ errors });
    expect((await send(baseUrl, "/text")).body).toMatchObject({ status: 500, title: SECRET });
  });

  it("still reaches the application's filter as it was thrown", async () => {
    globalFilter("app");
    let seen: unknown;
    handle.app = (error, context) => {
      seen = error;
      context.response.status(418).json({ answeredBy: "app" });
    };
    const baseUrl = await start({ errors });

    expect((await send(baseUrl, "/text")).status).toBe(418);
    expect(seen).toBe(SECRET);
  });
});

describe("a filter that sends nothing", () => {
  it.each([
    ["GET", ["method", "shared", "controller", "app"]],
    ["POST", ["method", "controller", "shared", "app"]],
  ])("is asked once per error, in the documented order (%s)", async (method, order) => {
    globalFilter("app", [RouteError]);
    const baseUrl = await start({ errors: filtersOn });

    expect((await send(baseUrl, "/filtered", { method })).status).toBe(500);
    expect(asked).toEqual(order);
    await send(baseUrl, "/filtered", { method });
    expect(asked).toEqual([...order, ...order]);
  });
});

describe("context.next() in a filter", () => {
  const later = () => new Promise((resolve) => setTimeout(resolve, 5));
  const ways: Array<[string, Handle]> = [
    ["next(error)", (error, context) => context.next(error)],
    [
      "next(error) after a wait",
      async (error, context) => {
        await later();
        context.next(error);
        await later();
      },
    ],
    ["next()", (_error, context) => context.next()],
  ];

  it.each(ways)("asks the next filter, with %s", async (_way, pass) => {
    globalFilter("app");
    handle = {
      method: pass,
      shared: pass,
      controller: pass,
      app: async (error, context) => {
        await later();
        context.response.status(418).json({ answeredBy: "app", message: error.message });
      },
    };
    const baseUrl = await start({ errors: filtersOn });

    const answer = await send(baseUrl, "/filtered", json("{}"));
    expect(answer.status).toBe(418);
    expect(answer.body).toEqual({ answeredBy: "app", message: "refused" });
    expect(asked).toEqual(["method", "controller", "shared", "app"]);
  });

  it.each(ways)(
    "leaves the answer to the framework after the last one, with %s",
    async (_w, pass) => {
      globalFilter("app");
      handle.app = pass;
      const baseUrl = await start({ errors: filtersOn });

      expect(await send(baseUrl, "/unexpected")).toMatchObject({
        status: 500,
        type: "application/problem+json",
      });
      expect((await send(baseUrl, "/refusals/conflict")).status).toBe(409);
    },
  );

  it("hands another error to the filters that name it, and asks none twice", async () => {
    globalFilter("app");
    globalFilter("other", [OtherError]);
    handle.method = (_error, context) => context.next(new OtherError("translated"));
    handle.other = (error, context) => context.next(error);
    const baseUrl = await start({ errors: filtersOn });

    expect((await send(baseUrl, "/filtered")).body).toMatchObject({ title: "translated" });
    expect(asked).toEqual(["method", "other", "app"]);
  });

  it("does not cut off an answer the filter has sent", async () => {
    globalFilter("app");
    handle.app = (error, context) => {
      context.response.status(418).json({ answeredBy: "app" });
      context.next(error);
    };
    const baseUrl = await start({ errors: filtersOn });

    expect((await send(baseUrl, "/unexpected")).body).toEqual({ answeredBy: "app" });
  });

  it("still ends the connection when half an answer is out", async () => {
    globalFilter("app");
    handle.app = (error, context) => context.next(error);
    const baseUrl = await start({ errors: filtersOn });

    const failure = await send(baseUrl, "/started").catch((error: Error) => error);
    // Cut off at once, and not left open until the timeout.
    expect((failure as Error).name).toBe("TypeError");
  });
});

describe("a body that is not JSON, with exception filters and problem documents", () => {
  it("is a 400 in the form problemJson gives it without filters", async () => {
    const expected = await send(
      await start({ errors: { problemJson: true } }),
      "/values/zod",
      json('{"a":'),
    );
    const answer = await send(await start({ errors: problems }), "/values/zod", json('{"a":'));

    expect(answer.type).toBe("application/problem+json");
    expect(answer.body).toEqual(expected.body);
    expect(answer.body).toMatchObject({
      type: `${TYPES}bad-request`,
      title: "Bad Request",
      status: 400,
      instance: "/values/zod",
    });
    expect(typeof answer.body.detail).toBe("string");
  });

  it("is offered to the application's filter first", async () => {
    globalFilter("app");
    const baseUrl = await start({ errors: problems });
    expect((await send(baseUrl, "/values/zod", json("{"))).status).toBe(400);
    expect(asked).toEqual(["app"]);
  });

  it("leaves an error from a handler a 500, whatever status it carries", async () => {
    const baseUrl = await start({ errors: problems });
    process.env.NODE_ENV = "production";
    const answer = await send(baseUrl, "/upstream");
    expect(answer.status).toBe(500);
    expect(answer.text).not.toContain(SECRET);
  });

  it("stays a 500 without problemJson, as in 4.6.0", async () => {
    const baseUrl = await start({ errors: filtersOn });
    expect((await send(baseUrl, "/values/zod", json("{"))).status).toBe(500);
  });
});

describe.each<[string, Options, string]>([
  ["no error handler", {}, "test"],
  ["no error handler, in production", {}, "production"],
  ["setErrorHandler()", { errors: {} }, "production"],
  ["problemJson", { errors: { problemJson: true } }, "production"],
  ["exception filters", { errors: filtersOn }, "production"],
  ["exception filters and problemJson", { errors: problems }, "production"],
])("a refusal, with %s", (_name, options, env) => {
  const headersOf = ({ headers }: { headers: Headers }) => [
    headers.get("www-authenticate"),
    headers.get("cache-control"),
  ];

  it("names the scheme on a 401 and is not stored, on a 403 either", async () => {
    const baseUrl = await start(options);
    process.env.NODE_ENV = env;
    const signedIn = { headers: { "x-user": "ada" } };

    for (const [path, init, status, headers] of [
      ["/refusals/private", undefined, 401, ["Bearer", "no-store"]],
      ["/refusals/thrown", undefined, 401, ["Bearer", "no-store"]],
      ["/refusals/admin", signedIn, 403, [null, "no-store"]],
      ["/refusals/conflict", undefined, 409, [null, null]],
    ] as const) {
      const answer = await send(baseUrl, path, init);
      expect([path, answer.status, headersOf(answer)]).toEqual([path, status, headers]);
    }
  });

  it("keeps the headers the application has set", async () => {
    const baseUrl = await start(options);
    process.env.NODE_ENV = env;
    const answer = await send(baseUrl, "/refusals/own");
    expect(answer.status).toBe(401);
    expect(headersOf(answer)).toEqual(['Basic realm="staff"', "private, max-age=5"]);
  });
});

describe("the answer to a value that did not pass", () => {
  const secrets = {
    short: "s3cret-short",
    long: "s3cret-long",
    email: "s3cret-email",
    age: "s3cret-age",
    plan: "s3cret-plan",
  };
  const formats: Array<[string, Options]> = [
    ["the default format", {}],
    ["problemJson", { errors: { problemJson: true } }],
    ["addValidation()", { validation: {} }],
    ["the rfc7807 format", { validation: { errorFormat: "rfc7807" } }],
    ["the simple format", { validation: { errorFormat: "simple" } }],
  ];

  describe.each(formats)("in %s", (_name, options) => {
    it.each(Object.keys(schemas))("does not hold the value: %s", async (library) => {
      const baseUrl = await start(options);
      const answer = await send(baseUrl, `/values/${library}`, json(JSON.stringify(secrets)));

      expect(answer.status).toBe(400);
      expect(answer.text).not.toContain("s3cret");
      expect(answer.body.errors).toHaveLength(5);
    });
  });

  it.each(Object.keys(schemas))(
    "names the field, the rule and the message: %s",
    async (library) => {
      const baseUrl = await start();
      const { body } = await send(baseUrl, `/values/${library}`, json(JSON.stringify(secrets)));
      const errors = body.errors as Array<Record<string, unknown>>;

      expect(errors.map((error) => error.field).sort()).toEqual(Object.keys(secrets).sort());
      for (const error of errors) {
        expect(error).not.toHaveProperty("received");
        expect(error.code).toEqual(expect.any(String));
        expect(error.message).toMatch(/\w+ \w+/);
      }
    },
  );

  it("keeps what yup says before the value", async () => {
    const baseUrl = await start();
    const { body } = await send(baseUrl, "/values/yup", json(JSON.stringify(secrets)));
    expect(body.errors).toContainEqual({
      field: "age",
      message: "age must be a `number` type",
      code: "typeError",
    });
  });

  it("keeps what zod 3 says before the value", async () => {
    const baseUrl = await start();
    const { body } = await send(baseUrl, "/values/zod3", json(JSON.stringify(secrets)));
    expect(body.errors).toContainEqual({
      field: "plan",
      message: "Invalid enum value. Expected 'free'",
      code: "invalid_enum_value",
    });
  });

  it.each(["yup-tuple", "zod-parse", "yup-parse", "class-parse"])(
    "does not hold the value: %s",
    async (path) => {
      const baseUrl = await start();
      const data = path === "yup-tuple" ? ["s3cret"] : "s3cret";
      const answer = await send(baseUrl, `/values/${path}`, json(JSON.stringify({ data })));
      expect(answer.status).toBe(400);
      expect(answer.text).not.toMatch(/s3cr/);
      expect(answer.body.errors).toHaveLength(1);
    },
  );

  it.each([
    ["yup-own", "Send a number"],
    ["zod-throws", "The list is closed"],
  ])("keeps a message the application wrote: %s", async (path, message) => {
    const baseUrl = await start();
    const { body } = await send(baseUrl, `/values/${path}`, json('{"data":"s3cret"}'));
    expect(body.errors).toEqual([expect.objectContaining({ message })]);
  });

  it.each([
    ["production", "Validation failed unexpectedly"],
    ["development", "list_7 is closed"],
  ])("says in %s of a library's error: %s", async (env, message) => {
    const baseUrl = await start();
    const before = process.env.NODE_ENV;
    const logged = jest.spyOn(Logger.prototype, "error").mockImplementation(() => undefined);
    try {
      process.env.NODE_ENV = env;
      const { status, body } = await send(baseUrl, "/values/zod-library", json('{"data":"a"}'));
      expect(status).toBe(400);
      expect(body.errors).toEqual([expect.objectContaining({ message, code: "validation_error" })]);
      expect(logged).toHaveBeenCalledTimes(env === "production" ? 1 : 0);
    } finally {
      process.env.NODE_ENV = before;
      logged.mockRestore();
    }
  });

  it("does not hold a value refused for the name of its field", async () => {
    const baseUrl = await start({ validation: { smartDetection: true } });
    const values = { password: "s3cret", email: "s3cret", website: "s3cret", age: "s3cret" };
    const answer = await send(baseUrl, "/values/smart", json(JSON.stringify(values)));
    expect(answer.status).toBe(400);
    expect(answer.body.errors).toHaveLength(4);
    expect(answer.text).not.toContain("s3cret");
  });
});
