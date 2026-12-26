// What an interceptor can and cannot do on a route, over HTTP. The comments on
// `CallHandler` and `IInterceptor` in core say the same: a change that fails
// here changes what applications see, and those texts with it.

import "reflect-metadata";
import {
  AppContainer,
  AppError,
  createTestApp,
  CreateModule,
  injectable,
  PerformanceInterceptor,
  PerformanceInterceptorService,
  TimeoutInterceptor,
  UseGuards,
  UseInterceptors,
  type CallHandler,
  type ExecutionContext,
  type IGuard,
  type IInterceptor,
  type TestAppResult,
} from "@expressots/core";
import { AppExpress } from "./application-express";
import { controller, Get } from "./express-utils/decorators";
import type { AuthProvider } from "./express-utils/interfaces";
import { setupAuthorizationForExpress } from "./express-utils/setup-authorization";
import { setupInterceptorsForExpress } from "./express-utils/setup-interceptors";

const HANDLER_MS = 150;
const later = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** What happened during the request, in order. */
let steps: Array<string> = [];

const watch: IInterceptor = {
  async intercept(context: ExecutionContext, next: CallHandler) {
    const response = context.getResponse();
    steps.push("interceptor");
    response.setHeader("x-before", "1");
    try {
      const value = await next.handle();
      steps.push(`handle() gave ${value}, answer ${response.headersSent ? "sent" : "not sent"}`);
    } catch (error) {
      steps.push("caught");
      throw error;
    }
    if (!response.headersSent) response.setHeader("x-after", "1");
    return { from: "interceptor" };
  },
};

let isAllowed = true;
const guard = {
  canActivate: async () => {
    await later(10);
    steps.push("guard");
    return isAllowed;
  },
} as unknown as IGuard;

@injectable()
class Routes {
  @UseInterceptors(watch)
  @Get("/value")
  value() {
    steps.push("handler");
    return { from: "handler" };
  }

  @UseInterceptors(watch)
  @Get("/error")
  async error() {
    await later(1);
    steps.push("handler");
    throw new AppError("Taken", 409);
  }

  @UseInterceptors(new TimeoutInterceptor({ timeout: 40 }))
  @Get("/timeout")
  async timeout() {
    await later(HANDLER_MS);
    return { from: "handler" };
  }

  @UseInterceptors(PerformanceInterceptor)
  @Get("/performance")
  async performance() {
    steps.push("handler");
    await later(HANDLER_MS);
    return { from: "handler" };
  }
}

@controller("/open")
class OpenController extends Routes {}

@UseGuards(guard)
@controller("/guarded")
class GuardedController extends Routes {}

@injectable()
class NoUser implements AuthProvider {
  async getUser() {
    return {
      details: null,
      isAuthenticated: async () => false,
      isInRole: async () => false,
      isResourceOwner: async () => false,
    };
  }
}

let measured: PerformanceInterceptorService;

class App extends AppExpress {
  private readonly modules: AppContainer = this.configContainer(
    [CreateModule([OpenController, GuardedController])],
    { controllers: "listed" },
  );

  async configureServices(): Promise<void> {
    const container = this.modules.Container;
    setupAuthorizationForExpress(container, {}, this.Middleware, NoUser);
    setupInterceptorsForExpress(container, { builtIn: { performance: true } });
    measured = container.get(PerformanceInterceptorService);
  }
}

let app: TestAppResult;

beforeAll(async () => {
  app = await createTestApp(App, { autoCleanup: false });
});
afterAll(() => app?.cleanup());
beforeEach(() => {
  steps = [];
});

const get = async (path: string) => {
  const response = await fetch(app.baseUrl + path);
  return { status: response.status, headers: response.headers, body: await response.json() };
};

describe("a route without a guard", () => {
  it("sends the handler's value, before next.handle() is done", async () => {
    const { status, headers, body } = await get("/open/value");
    expect({ status, body }).toEqual({ status: 200, body: { from: "handler" } });
    expect(steps).toEqual(["interceptor", "handler", "handle() gave undefined, answer sent"]);
    expect(headers.get("x-before")).toBe("1");
    expect(headers.get("x-after")).toBeNull();
  });

  it("does not give the interceptor the handler's error", async () => {
    expect((await get("/open/error")).status).toBe(409);
    expect(steps).toEqual(["interceptor", "handler", "handle() gave undefined, answer sent"]);
  });

  it("is under the built-in timeout and performance interceptors", async () => {
    expect((await get("/open/timeout")).status).toBe(408);
    await get("/open/performance");
    // Timers can fire a little early by Date.now().
    expect(measured.getEndpointMetrics("GET /open/performance")?.lastTime).toBeGreaterThanOrEqual(
      HANDLER_MS - 10,
    );
  });
});

describe("a route with a guard", () => {
  it("sends the handler's value, before next.handle() is done", async () => {
    const { status, headers, body } = await get("/guarded/value");
    expect({ status, body }).toEqual({ status: 200, body: { from: "handler" } });
    expect(steps).toEqual([
      "interceptor",
      "guard",
      "handler",
      "handle() gave undefined, answer sent",
    ]);
    expect(headers.get("x-before")).toBe("1");
    expect(headers.get("x-after")).toBeNull();
  });

  it("does not give the interceptor the handler's error", async () => {
    expect((await get("/guarded/error")).status).toBe(409);
    expect(steps).toEqual([
      "interceptor",
      "guard",
      "handler",
      "handle() gave undefined, answer sent",
    ]);
  });

  it("never runs the handler of a request that the guard refuses", async () => {
    isAllowed = false;
    try {
      expect((await get("/guarded/value")).status).toBe(403);
    } finally {
      isAllowed = true;
    }
    await new Promise((resolve) => setTimeout(resolve, HANDLER_MS));
    expect(steps).toEqual(["interceptor", "guard", "handle() gave undefined, answer sent"]);
  });

  it("is under the built-in timeout and performance interceptors", async () => {
    expect((await get("/guarded/timeout")).status).toBe(408);
    await get("/guarded/performance");
    expect(
      measured.getEndpointMetrics("GET /guarded/performance")?.lastTime,
    ).toBeGreaterThanOrEqual(HANDLER_MS - 10);
  });
});
