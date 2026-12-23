// When an application's own global filter is asked, over HTTP.
//
// `@Catch()` and `@Catch(AppError)` say "this filter answers these errors",
// and the framework has filters for the same ones. The application's are
// asked first. A filter that does not answer leaves the error to the
// framework, which then answers as if the filter were not there.

import "reflect-metadata";
import {
  AppContainer,
  AppError,
  BaseExceptionFilter,
  Catch,
  createTestApp,
  CreateModule,
  EXCEPTION_FILTER_METADATA_KEY,
  ExceptionFilterRegistry,
  injectable,
  Logger,
  NotFoundError,
  provide,
  RequireAuth,
  RequireRoles,
  UseFilters,
  UseGuards,
  type ExceptionContext,
  type IExceptionFilter,
  type TestAppResult,
} from "@expressots/core";
import { IsString, MinLength } from "class-validator";
import type { Request } from "express";
import { AppExpress } from "./application-express";
import { controller, Get, Post } from "./express-utils/decorators";
import type { AuthProvider } from "./express-utils/interfaces";
import { setupAuthorizationForExpress } from "./express-utils/setup-authorization";
import { validatedBody } from "./express-utils/validation-decorators";

type FilterClass = new () => IExceptionFilter;
type Errors = Parameters<typeof Catch>;

class PaymentError extends Error {}
class UserMissing extends NotFoundError {}

class CreateUserDto {
  @IsString()
  @MinLength(5)
  nickname!: string;
}

/** Named by a route in `@UseFilters`. Declared once, for every application here. */
class RouteFilter implements IExceptionFilter {
  catch(_error: Error, context: ExceptionContext): void {
    answer("route", context);
  }
}

@controller("/")
class ErrorsController {
  @Get("/unexpected") unexpected(): never {
    throw new TypeError("unexpected");
  }
  @Get("/app-error") appError(): never {
    throw new AppError("Already there", 409);
  }
  @Get("/not-found") notFound(): never {
    throw new UserMissing("User", "42");
  }
  @Get("/payment") payment(): never {
    throw new PaymentError("no funds");
  }
  @Get("/private") @UseGuards(RequireAuth()) private(): void {}
  @Get("/admin") @RequireRoles("admin") admin(): void {}
  @Get("/route") @UseFilters(RouteFilter) route(): never {
    throw new AppError("Already there", 409);
  }
  @Post("/users") create(@validatedBody(CreateUserDto) dto: CreateUserDto): CreateUserDto {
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

const key = EXCEPTION_FILTER_METADATA_KEY.exceptionFilter;
/** What the framework declares: `@Catch()` adds to this list. */
const frameworkFilters = Reflect.getMetadata(key, Reflect) as Array<unknown>;
const running: Array<TestAppResult> = [];

function answer(name: string, context: ExceptionContext): void {
  context.response.status(418).json({ answeredBy: name });
}

/** Declares a filter as a file of the application would. */
function filter(
  errors: Errors,
  handle: (error: Error, context: ExceptionContext) => void | Promise<void>,
): FilterClass {
  class AppFilter implements IExceptionFilter {
    catch(error: Error, context: ExceptionContext): void | Promise<void> {
      return handle(error, context);
    }
  }
  Catch(...errors)(AppFilter);
  return AppFilter;
}

interface Options {
  problemJson?: boolean;
  /** Runs before `setErrorHandler()`. */
  configure?: (container: AppContainer["Container"]) => void;
}

async function start({ problemJson, configure }: Options = {}): Promise<TestAppResult> {
  class FiltersApp extends AppExpress {
    private readonly modules = this.configContainer([CreateModule([ErrorsController])]);
    globalConfiguration(): void {}
    async configureServices(): Promise<void> {
      const container = this.modules.Container;
      setupAuthorizationForExpress(container, {}, this.Middleware, HeaderAuthProvider);
      this.Middleware.parse();
      configure?.(container);
      this.Middleware.setErrorHandler({ enableExceptionFilters: true, problemJson });
    }
    async postServerInitialization(): Promise<void> {}
    async serverShutdown(): Promise<void> {}
  }
  const testApp = await createTestApp(FiltersApp, { autoCleanup: false });
  running.push(testApp);
  return testApp;
}

const user = { headers: { "x-user": "ada" } };
const invalid = {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: '{"nickname":"ab"}',
};

/** Every way a request can fail here: status without a filter, path, request. */
const failures: Array<[string, number, string, RequestInit | undefined]> = [
  ["an unexpected error", 500, "/unexpected", undefined],
  ["an AppError", 409, "/app-error", undefined],
  ["a subclass of NotFoundError", 404, "/not-found", undefined],
  ["a guard's 401", 401, "/private", undefined],
  ["a guard's 403", 403, "/admin", user],
];

/** The whole answer, less what differs between two equal requests. */
async function send(testApp: TestAppResult, path: string, init?: RequestInit) {
  const response = await fetch(`${testApp.baseUrl}${path}`, init);
  const headers = Object.fromEntries(response.headers);
  delete headers.date;
  delete headers.etag;
  delete headers.connection;
  delete headers["keep-alive"];
  const body = (await response.text()).replace(/"timestamp":"[^"]+"/, '"timestamp":""');
  return { status: response.status, headers, body };
}

const answeredBy = async (testApp: TestAppResult, path: string, init?: RequestInit) =>
  (JSON.parse((await send(testApp, path, init)).body) as { answeredBy?: string }).answeredBy;

let logged: jest.SpyInstance;

beforeEach(() => {
  Reflect.defineMetadata(key, frameworkFilters, Reflect);
  jest.spyOn(Logger.prototype, "info").mockImplementation(() => undefined);
  jest.spyOn(Logger.prototype, "warn").mockImplementation(() => undefined);
  logged = jest.spyOn(Logger.prototype, "error").mockImplementation(() => undefined);
});

afterEach(async () => {
  await Promise.all(running.splice(0).map((testApp) => testApp.cleanup()));
  jest.restoreAllMocks();
});

describe.each([
  ["setErrorHandler({ enableExceptionFilters: true })", false],
  ["the same with problemJson: true", true],
])("an application's global filter, with %s", (_name, problemJson) => {
  it("is asked for every error when it is @Catch(), a refusal included", async () => {
    filter([], (_error, context) => answer("app", context));
    const testApp = await start({ problemJson });

    for (const [, , path, init] of failures) {
      expect([path, await answeredBy(testApp, path, init)]).toEqual([path, "app"]);
    }
  });

  it.each(failures)(
    "leaves %s (%i) to the framework when it does not answer",
    async (_case, status, path, init) => {
      const without = await send(await start({ problemJson }), path, init);

      const seen: Array<Error> = [];
      const pass: Array<Parameters<typeof filter>[1]> = [
        (error) => void seen.push(error),
        async (error) => void seen.push(error),
        (error, context) => {
          seen.push(error);
          context.next(error);
        },
        (error) => {
          seen.push(error);
          throw new Error("the filter broke");
        },
        async (error) => {
          seen.push(error);
          throw new Error("the filter broke");
        },
      ];
      jest.spyOn(console, "error").mockImplementation(() => undefined);
      for (const handle of pass) {
        Reflect.defineMetadata(key, frameworkFilters, Reflect);
        filter([], handle);
        expect(await send(await start({ problemJson }), path, init)).toEqual(without);
      }

      expect(without.status).toBe(status);
      expect(seen).toHaveLength(pass.length);
    },
  );

  it("is not asked for an unknown path or a failed validation, which are no errors", async () => {
    const without = await start({ problemJson });
    const seen: Array<Error> = [];
    filter([], (error) => void seen.push(error));
    const withFilter = await start({ problemJson });

    for (const [status, path, init] of [
      [404, "/nowhere", undefined],
      [400, "/users", invalid],
    ] as const) {
      const expected = await send(without, path, init);
      expect(expected.status).toBe(status);
      expect(await send(withFilter, path, init)).toEqual(expected);
    }
    expect(seen).toEqual([]);
  });
});

describe("which of an application's filters is asked", () => {
  it("is the one that names the framework's class, and only for that class", async () => {
    filter([NotFoundError], (_error, context) => answer("not-found", context));
    const testApp = await start();

    expect(await answeredBy(testApp, "/not-found")).toBe("not-found");
    expect((await send(testApp, "/app-error")).status).toBe(409);
    expect((await send(testApp, "/unexpected")).status).toBe(500);
  });

  it("is the closest type first, then the next when that one does not answer", async () => {
    const seen: Array<string> = [];
    filter([], (_error, context) => (seen.push("all"), answer("all", context)));
    filter([AppError], () => void seen.push("app-error"));
    filter([NotFoundError], () => void seen.push("not-found"));

    expect(await answeredBy(await start(), "/not-found")).toBe("all");
    expect(seen).toEqual(["not-found", "app-error", "all"]);
  });

  it("is each filter once, also when it names a class and its parent", async () => {
    let asked = 0;
    filter([NotFoundError, AppError], () => void asked++);

    expect((await send(await start(), "/not-found")).status).toBe(404);
    expect(asked).toBe(1);
  });

  it("comes after the filters of the route", async () => {
    filter([], (_error, context) => answer("app", context));
    const testApp = await start();

    expect(await answeredBy(testApp, "/route")).toBe("route");
  });

  it("logs a filter that throws, by name", async () => {
    filter([], () => {
      throw new Error("the filter broke");
    });
    await send(await start(), "/app-error");

    expect(logged).toHaveBeenCalledWith(
      expect.stringMatching(/AppFilter threw an error: .*the filter broke/),
      "exception-handler",
    );
  });
});

describe("a filter that a route names in @UseFilters", () => {
  // `@Catch()` declares it for the whole application as well. It was never
  // asked on other routes for errors the framework has a filter for, and
  // it must not take them over.
  it("does not take over the errors of other routes", async () => {
    Catch(PaymentError, AppError, Error)(RouteFilter);
    const testApp = await start();

    expect(await answeredBy(testApp, "/route")).toBe("route");
    for (const [, status, path, init] of failures) {
      expect((await send(testApp, path, init)).status).toBe(status);
    }
  });

  it("answers elsewhere an error of the application's own, as before", async () => {
    Catch(PaymentError)(RouteFilter);

    expect(await answeredBy(await start(), "/payment")).toBe("route");
  });
});

describe("a filter is found", () => {
  it("in the container, with what it injects", async () => {
    @provide(Tracker)
    class Tracker {
      readonly name = "tracker";
    }
    @provide(TrackingFilter)
    @Catch()
    class TrackingFilter extends BaseExceptionFilter {
      constructor(private readonly tracker: Tracker) {
        super();
      }
      catch(_error: Error, context: ExceptionContext): void {
        this.sendErrorResponse(context, 418, { answeredBy: this.tracker.name });
      }
    }

    expect(await answeredBy(await start(), "/app-error")).toBe("tracker");
  });

  it("in a registry the application fills and binds", async () => {
    const testApp = await start({
      configure: (container) => {
        const registry = new ExceptionFilterRegistry(container, new Logger());
        registry.initialize();
        registry.registerFilter([Error], new RouteFilter());
        container.bind(ExceptionFilterRegistry).toConstantValue(registry);
      },
    });

    expect(await answeredBy(testApp, "/app-error")).toBe("route");
  });

  it("by every application of the process, each with an instance of its own", async () => {
    const instances = new Set<unknown>();
    class SharedFilter implements IExceptionFilter {
      catch(_error: Error, context: ExceptionContext): void {
        instances.add(this);
        answer("shared", context);
      }
    }
    Catch()(SharedFilter);
    const [first, second] = [await start(), await start({ problemJson: true })];

    expect(await answeredBy(first, "/app-error")).toBe("shared");
    expect(await answeredBy(second, "/app-error")).toBe("shared");
    expect(instances.size).toBe(2);
  });

  it("only from the filters loaded before the application starts", async () => {
    const first = await start();
    filter([], (_error, context) => answer("app", context));
    const second = await start();

    expect((await send(first, "/app-error")).status).toBe(409);
    expect(await answeredBy(second, "/app-error")).toBe("app");
  });
});
