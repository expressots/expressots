// The numbers of `PerformanceInterceptor` stand per route, over HTTP: under
// the method and the route's pattern, whatever address was called.

import "reflect-metadata";
import { Agent, request } from "node:http";
import {
  AppContainer,
  createTestApp,
  CreateModule,
  PerformanceInterceptor,
  PerformanceInterceptorService,
  UseInterceptors,
  type TestAppResult,
} from "@expressots/core";
import { AppExpress } from "./application-express";
import { All, controller, Get, Version } from "./express-utils/decorators";
import { setupInterceptorsForExpress } from "./express-utils/setup-interceptors";

@UseInterceptors(PerformanceInterceptor)
@controller("/users")
class UsersController {
  @Get("/")
  list() {
    return [];
  }

  @Get("/:id")
  one() {
    return {};
  }

  @Get("/:id/files/*path")
  file() {
    return {};
  }

  @All("/:id/any")
  any() {
    return {};
  }
}

@UseInterceptors(PerformanceInterceptor)
@Version("v1")
@controller("/orders")
class OrdersController {
  @Get("/")
  list() {
    return [];
  }
}

/** An application with these routes, below `prefix` when there is one. */
const appWith = (prefix?: string) =>
  class extends AppExpress {
    private readonly modules: AppContainer = this.configContainer(
      [CreateModule([UsersController, OrdersController])],
      { controllers: "listed" },
    );

    globalConfiguration(): void {
      if (prefix) this.setGlobalRoutePrefix(prefix);
    }

    async configureServices(): Promise<void> {
      const container = this.modules.Container;
      setupInterceptorsForExpress(container, { builtIn: { performance: true } });
      measured = container.get(PerformanceInterceptorService);
    }
  };

let measured: PerformanceInterceptorService;
let app: TestAppResult;
let agent: Agent;

/** The path goes out as it is written, which `fetch` does not promise. */
const call = (method: string, path: string) =>
  new Promise<number | undefined>((resolve, reject) => {
    const { hostname, port } = new URL(app.baseUrl);
    request({ hostname, port, method, path, agent }, (response) => {
      response.resume().once("end", () => resolve(response.statusCode));
    })
      .once("error", reject)
      .end();
  });

const callCounts = () =>
  Object.fromEntries(
    Object.entries(measured.getMetrics()).map(([key, { callCount }]) => [key, callCount]),
  );

describe.each([
  ["without a prefix", undefined],
  ["below a global prefix", "/api"],
])("the metrics of a route %s", (_, prefix) => {
  const base = prefix ?? "";

  // An application for each test: requests that a failed test leaves under way
  // count in its own metrics, not in those of the next test.
  beforeEach(async () => {
    agent = new Agent({ keepAlive: true });
    app = await createTestApp(appWith(prefix), { autoCleanup: false });
  });
  afterEach(async () => {
    agent.destroy();
    await app?.cleanup();
  });

  it("stand in one entry for 50 addresses", async () => {
    const statuses = await Promise.all(
      Array.from({ length: 50 }, (_, id) => call("GET", `${base}/users/${id}`)),
    );
    expect(new Set(statuses)).toEqual(new Set([200]));
    expect(callCounts()).toEqual({ "GET /users/:id": 50 });
  });

  it("stand in an entry of their own", async () => {
    await call("GET", `${base}/users`);
    await call("GET", `${base}/users/1`);
    expect(callCounts()).toEqual({ "GET /users": 1, "GET /users/:id": 1 });
  });

  it("have the route's path as key, however the address is written", async () => {
    for (const path of ["/users", "/users/", "/USERS", "/Users/?page=2"]) {
      expect(await call("GET", base + path)).toBe(200);
    }
    for (const path of ["/v1/orders", "/V1/Orders/"]) {
      expect(await call("GET", base + path)).toBe(200);
    }
    if (prefix) await call("GET", `${prefix.toUpperCase()}/users`);
    expect(callCounts()).toEqual({ "GET /users": prefix ? 5 : 4, "GET /v1/orders": 2 });
  });

  it("have the pattern of a wildcard as key", async () => {
    await call("GET", `${base}/users/1/files/a.txt`);
    await call("GET", `${base}/users/2/files/b/c.txt`);
    expect(callCounts()).toEqual({ "GET /users/:id/files/*path": 2 });
  });

  it("stand per method, for HEAD and for @All()", async () => {
    for (const id of [1, 2]) {
      await call("HEAD", `${base}/users/${id}`);
      await call("GET", `${base}/users/${id}/any`);
      await call("PUT", `${base}/users/${id}/any`);
    }
    expect(callCounts()).toEqual({
      "HEAD /users/:id": 2,
      "GET /users/:id/any": 2,
      "PUT /users/:id/any": 2,
    });
  });
});
