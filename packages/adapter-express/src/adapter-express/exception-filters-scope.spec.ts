// Which errors a filter named in `@UseFilters` answers, over HTTP.
//
// `@Catch(PaymentError)` says what a filter is for. Put on a route, the
// filter used to answer every error of that route, a guard's refusal
// included. These requests pin down what it answers now, and that
// everything it does not name gets the answer the same route gives
// without the filter.

import "reflect-metadata";
import {
  AppError,
  BaseExceptionFilter,
  Catch,
  createTestApp,
  CreateModule,
  injectable,
  Logger,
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

class PaymentError extends Error {}
class CardDeclined extends PaymentError {}
class CardExpired extends CardDeclined {}
class StockError extends Error {}

function answer(name: string, context: ExceptionContext): void {
  context.response.status(418).json({ answeredBy: name });
}

@Catch(PaymentError)
class PaymentFilter implements IExceptionFilter {
  catch(_error: Error, context: ExceptionContext): void {
    answer("payment", context);
  }
}

@Catch(CardDeclined, StockError)
class DeclinedFilter implements IExceptionFilter {
  catch(_error: Error, context: ExceptionContext): void {
    answer("declined", context);
  }
}

@Catch(AppError)
class RefusalFilter implements IExceptionFilter {
  catch(_error: Error, context: ExceptionContext): void {
    answer("app-error", context);
  }
}

@Catch()
class EverythingFilter implements IExceptionFilter {
  catch(_error: Error, context: ExceptionContext): void {
    answer("everything", context);
  }
}

/** Has no `@Catch()`: it catches whatever its route throws. */
class UndeclaredFilter implements IExceptionFilter {
  catch(_error: Error, context: ExceptionContext): void {
    answer("undeclared", context);
  }
}

/** Has no `@Catch()` of its own, and extends a filter that has one. */
class InheritingFilter extends PaymentFilter {
  catch(_error: Error, context: ExceptionContext): void {
    answer("inheriting", context);
  }
}

/** Fits, and leaves the answer to the next filter. */
@Catch(CardDeclined)
class SilentFilter extends BaseExceptionFilter {
  static seen = 0;
  catch(): void {
    SilentFilter.seen++;
  }
}

class CreateUserDto {
  @IsString()
  @MinLength(5)
  nickname!: string;
}

/** Throws the error the path names. */
function fail(kind: string): never {
  switch (kind) {
    case "payment":
      throw new PaymentError("no funds");
    case "declined":
      throw new CardDeclined("declined");
    case "expired":
      throw new CardExpired("expired");
    case "stock":
      throw new StockError("sold out");
    case "app":
      throw new AppError("User 42 not found", 404);
    default:
      throw new TypeError("unexpected");
  }
}

@controller("/plain")
class PlainController {
  @Get("/private") @UseGuards(RequireAuth()) private(): never {
    return fail("payment");
  }
  @Get("/admin") @RequireRoles("admin") admin(): never {
    return fail("payment");
  }
  @Get("/type") type(): never {
    return fail("type");
  }
  @Get("/app") app(): never {
    return fail("app");
  }
  @Get("/payment") payment(): never {
    return fail("payment");
  }
  @Post("/users") create(@validatedBody(CreateUserDto) dto: CreateUserDto): CreateUserDto {
    return dto;
  }
}

@controller("/method")
class MethodController {
  @Get("/private") @UseGuards(RequireAuth()) @UseFilters(PaymentFilter) private(): never {
    return fail("payment");
  }
  @Get("/admin") @RequireRoles("admin") @UseFilters(PaymentFilter) admin(): never {
    return fail("payment");
  }
  @Get("/type") @UseFilters(PaymentFilter) type(): never {
    return fail("type");
  }
  @Get("/app") @UseFilters(PaymentFilter) app(): never {
    return fail("app");
  }
  @Get("/payment") @UseFilters(PaymentFilter) payment(): never {
    return fail("payment");
  }
  @Get("/expired") @UseFilters(PaymentFilter) expired(): never {
    return fail("expired");
  }
  @Post("/users") @UseFilters(PaymentFilter) create(
    @validatedBody(CreateUserDto) dto: CreateUserDto,
  ): CreateUserDto {
    return dto;
  }
}

@controller("/whole")
@UseFilters(PaymentFilter)
class WholeController {
  @Get("/private") @UseGuards(RequireAuth()) private(): never {
    return fail("payment");
  }
  @Get("/admin") @RequireRoles("admin") admin(): never {
    return fail("payment");
  }
  @Get("/type") type(): never {
    return fail("type");
  }
  @Get("/app") app(): never {
    return fail("app");
  }
  @Get("/payment") payment(): never {
    return fail("payment");
  }
  @Get("/expired") expired(): never {
    return fail("expired");
  }
  @Post("/users") create(@validatedBody(CreateUserDto) dto: CreateUserDto): CreateUserDto {
    return dto;
  }
}

@controller("/catches")
class CatchesController {
  @Get("/everything") @UseGuards(RequireAuth()) @UseFilters(EverythingFilter) everything(): void {}
  @Get("/undeclared") @UseGuards(RequireAuth()) @UseFilters(UndeclaredFilter) undeclared(): void {}
  @Get("/refusal") @UseGuards(RequireAuth()) @UseFilters(RefusalFilter) refusal(): void {}
  @Get("/inheriting") @UseGuards(RequireAuth()) @UseFilters(InheritingFilter) inheriting(): void {}
  @Get("/second-type") @UseFilters(DeclinedFilter) secondType(): never {
    return fail("stock");
  }
}

@controller("/order")
@UseFilters(DeclinedFilter)
class OrderController {
  // The method's filter goes first, though the controller's fits better.
  @Get("/method-first") @UseFilters(PaymentFilter) methodFirst(): never {
    return fail("expired");
  }
  // Within one place the closest type goes first, whatever the order written.
  @Get("/closest") @UseFilters(EverythingFilter, PaymentFilter, SilentFilter) closest(): never {
    return fail("expired");
  }
  // The method's filter does not name it, the controller's does.
  @Get("/controller-next") @UseFilters(PaymentFilter) controllerNext(): never {
    return fail("stock");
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

function start(problemJson: boolean): Promise<TestAppResult> {
  class FiltersApp extends AppExpress {
    private readonly modules = this.configContainer([
      CreateModule([
        PlainController,
        MethodController,
        WholeController,
        CatchesController,
        OrderController,
      ]),
    ]);
    globalConfiguration(): void {}
    async configureServices(): Promise<void> {
      setupAuthorizationForExpress(this.modules.Container, {}, this.Middleware, HeaderAuthProvider);
      this.Middleware.parse();
      this.Middleware.setErrorHandler({ enableExceptionFilters: true, problemJson });
    }
    async postServerInitialization(): Promise<void> {}
    async serverShutdown(): Promise<void> {}
  }
  return createTestApp(FiltersApp, { autoCleanup: false });
}

beforeAll(() => {
  for (const level of ["info", "warn", "error"] as const) {
    jest.spyOn(Logger.prototype, level).mockImplementation(() => undefined);
  }
});

afterAll(() => {
  jest.restoreAllMocks();
});

describe.each([
  ["setErrorHandler({ enableExceptionFilters: true })", false],
  ["the same with problemJson: true", true],
])("a filter named in @UseFilters, with %s", (_name, problemJson) => {
  let testApp: TestAppResult;

  beforeAll(async () => {
    testApp = await start(problemJson);
  });

  afterAll(async () => {
    await testApp.cleanup();
  });

  /** The whole answer, less what differs between two equal requests. */
  async function send(path: string, init?: RequestInit) {
    const response = await fetch(`${testApp.baseUrl}${path}`, init);
    const headers = Object.fromEntries(response.headers);
    for (const name of ["date", "etag", "content-length", "x-request-id"]) delete headers[name];
    const body = (await response.json()) as Record<string, unknown>;
    for (const name of ["instance", "timestamp", "stack"]) delete body[name];
    return { status: response.status, headers, body };
  }

  const answeredBy = async (path: string): Promise<unknown> => (await send(path)).body.answeredBy;

  const user = { headers: { "x-user": "ada" } };
  const invalid = {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: '{"nickname":"ab"}',
  };

  describe.each([
    ["on a method", "/method"],
    ["on a controller", "/whole"],
  ])("%s", (_place, at) => {
    it.each<[string, number, string, RequestInit | undefined]>([
      ["a guard refuses an anonymous caller", 401, "/private", undefined],
      ["a guard refuses a caller without the role", 403, "/admin", user],
      ["the handler throws an AppError", 404, "/app", undefined],
      ["the handler throws an unexpected error", 500, "/type", undefined],
      ["the body fails validation", 400, "/users", invalid],
    ])("leaves it to the framework when %s", async (_case, status, path, init) => {
      const without = await send(`/plain${path}`, init);
      const withFilter = await send(`${at}${path}`, init);

      expect(without.status).toBe(status);
      expect(withFilter).toEqual(without);
    });

    it("answers the error its @Catch() names", async () => {
      expect(await answeredBy(`${at}/payment`)).toBe("payment");
    });

    it("answers a subclass of it", async () => {
      expect(await answeredBy(`${at}/expired`)).toBe("payment");
    });
  });

  describe("what it names", () => {
    it("is everything with @Catch(), a refusal included", async () => {
      expect(await answeredBy("/catches/everything")).toBe("everything");
    });

    it("is everything for a class with no @Catch() at all", async () => {
      expect(await answeredBy("/catches/undeclared")).toBe("undeclared");
    });

    it("includes a guard's refusal with @Catch(AppError)", async () => {
      expect(await answeredBy("/catches/refusal")).toBe("app-error");
    });

    it("is what the parent's @Catch() names for a class that extends a filter", async () => {
      expect((await send("/catches/inheriting")).status).toBe(401);
    });

    it("is each of several types", async () => {
      expect(await answeredBy("/catches/second-type")).toBe("declined");
    });
  });

  describe("when several filters fit", () => {
    it("asks the method's before the controller's", async () => {
      expect(await answeredBy("/order/method-first")).toBe("payment");
    });

    it("asks the closest type first within one place, and goes on when it does not answer", async () => {
      SilentFilter.seen = 0;
      expect(await answeredBy("/order/closest")).toBe("payment");
      expect(SilentFilter.seen).toBe(1);
    });

    it("goes on to the controller's when none of the method's fits", async () => {
      expect(await answeredBy("/order/controller-next")).toBe("declined");
    });
  });

  it("answers its own error on a route that does not name it", async () => {
    // `@Catch(...)` registers the class for the whole application.
    expect(await answeredBy("/plain/payment")).toBe("payment");
  });

  it("does not make @Catch() on one route answer the errors of another", async () => {
    const other = await send("/plain/type");

    expect(other.status).toBe(500);
    expect(other.body.answeredBy).toBeUndefined();
  });

  it("answers a refusal with the refusal's status and media type", async () => {
    const refusal = await send("/method/private");

    expect(refusal.status).toBe(401);
    expect(refusal.headers["content-type"]).toMatch(/^application\/problem\+json/);
  });
});
