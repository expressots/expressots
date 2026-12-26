// A guard that refuses keeps the handler from running, whatever the
// interceptors around it do: several of them, one that calls next.handle()
// twice, and one that has given up waiting and answered 408 already.

import "reflect-metadata";
import {
  createTestApp,
  CreateModule,
  injectable,
  TimeoutInterceptor,
  UseGuards,
  UseInterceptors,
  type CallHandler,
  type ExecutionContext,
  type IGuard,
  type IInterceptor,
  type TestAppResult,
} from "@expressots/core";
import * as http from "node:http";
import { AppExpress } from "./application-express";
import { controller, Get } from "./express-utils/decorators";
import type { AuthProvider } from "./express-utils/interfaces";
import { setupAuthorizationForExpress } from "./express-utils/setup-authorization";

const later = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
let steps: Array<string> = [];

const passing = (name: string, priority: number): IInterceptor => ({
  priority,
  async intercept(_context: ExecutionContext, next: CallHandler) {
    steps.push(name);
    const value = await next.handle();
    steps.push(`${name} ends`);
    return value;
  },
});
/** `together`: the second call does not wait for the first one. */
const twice = (together: boolean): IInterceptor => ({
  async intercept(_context: ExecutionContext, next: CallHandler) {
    const first = next.handle();
    if (!together) await first;
    await Promise.all([first, next.handle()]);
    return undefined;
  },
});

/** Refuses after a while, longer than the interceptor of `/late` waits. */
const refuse = {
  canActivate: async () => {
    await later(120);
    steps.push("guard");
    return false;
  },
} as unknown as IGuard;

@UseGuards(refuse)
@controller("/")
class Refused {
  @UseInterceptors(passing("inner", 20), passing("outer", 10), passing("innermost", 30))
  @Get("/several")
  several() {
    steps.push("handler");
    return {};
  }
  @UseInterceptors(twice(false))
  @Get("/twice")
  twice() {
    steps.push("handler");
    return {};
  }
  @UseInterceptors(twice(true))
  @Get("/twice-together")
  twiceTogether() {
    steps.push("handler");
    return {};
  }
  @UseInterceptors(new TimeoutInterceptor({ timeout: 30 }))
  @Get("/late")
  late() {
    steps.push("handler");
    return {};
  }
}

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

const appOf = (setUp: (app: AppExpress) => void) =>
  class App extends AppExpress {
    private readonly modules = this.configContainer([CreateModule([Refused])], {
      controllers: "listed",
    });
    async configureServices(): Promise<void> {
      setupAuthorizationForExpress(this.modules.Container, {}, this.Middleware, NoUser);
      setUp(this);
    }
  };

describe.each([
  ["the framework's own answer", () => undefined],
  ["setErrorHandler()", (app: AppExpress) => app["Middleware"].setErrorHandler()],
  [
    "setErrorHandler({ problemJson })",
    (app: AppExpress) => app["Middleware"].setErrorHandler({ problemJson: true }),
  ],
])("a guard that refuses, with %s", (_name, setUp) => {
  let app: TestAppResult;
  const agent = new http.Agent({ keepAlive: true, maxSockets: 1 });
  beforeAll(async () => {
    app = await createTestApp(appOf(setUp) as never, { autoCleanup: false });
  });
  afterAll(async () => {
    agent.destroy();
    await app?.cleanup();
  });
  beforeEach(() => (steps = []));

  const get = (path: string): Promise<{ status?: number; port?: number }> =>
    new Promise((resolve, reject) => {
      const request = http.get(app.baseUrl + path, { agent }, (response) => {
        const port = request.socket?.localPort;
        response.resume().on("end", () => resolve({ status: response.statusCode, port }));
      });
      request.on("error", reject);
    });

  it("keeps several interceptors from reaching the handler", async () => {
    expect((await get("/several")).status).toBe(403);
    await later(50);
    expect(steps.slice(0, 4)).toEqual(["outer", "inner", "innermost", "guard"]);
    expect(steps).not.toContain("handler");
  });

  it.each(["/twice", "/twice-together"])(
    "asks again when next.handle() is called twice: %s",
    async (path) => {
      expect((await get(path)).status).toBe(403);
      await later(300);
      expect(steps).toEqual(["guard", "guard"]);
    },
  );

  it("does not run the handler after a 408, and leaves the connection open", async () => {
    const first = await get("/late");
    expect(first.status).toBe(408);
    await later(250);
    expect(steps).toEqual(["guard"]);
    expect(await get("/late")).toEqual({ status: 408, port: first.port });
    await later(250);
  });
});
