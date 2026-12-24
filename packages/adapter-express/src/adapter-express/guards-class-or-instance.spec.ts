// Over HTTP: what @Guard() says about priority and caching counts for a guard
// passed as a class. One passed as an instance needs the properties. A guard on
// the controller and one on the method both decide, whatever way they are given.

import "reflect-metadata";
import {
  createTestApp,
  CreateModule,
  Guard,
  injectable,
  Logger,
  UseGuards,
  type GuardContext,
  type IGuard,
} from "@expressots/core";
import type { Request } from "express";
import { AppExpress } from "./application-express";
import { controller, Get } from "./express-utils/decorators";
import type { AuthProvider } from "./express-utils/interfaces";
import { setupAuthorizationForExpress } from "./express-utils/setup-authorization";

@injectable()
class NobodyAuthProvider implements AuthProvider {
  async getUser(_req: Request) {
    return {
      details: null,
      isAuthenticated: async () => false,
      isInRole: async () => false,
      isResourceOwner: async () => false,
    };
  }
}

/** The guards and handlers that ran, in their order. */
let ran: Array<string> = [];

/** Lets a request in unless its `x-refuse` header names the guard. */
const decide = async (name: string, { request }: GuardContext): Promise<boolean> => {
  ran.push(name);
  return request.headers["x-refuse"] !== name;
};

@Guard()
class PlainGuard implements IGuard {
  canActivate(context: GuardContext) {
    return decide("plain", context);
  }
}

@Guard({ priority: 1 })
class FirstGuard implements IGuard {
  priority?: number;
  canActivate(context: GuardContext) {
    return decide("first", context);
  }
}

@Guard({ cacheable: true })
class CachedGuard implements IGuard {
  cacheable?: boolean;
  canActivate(context: GuardContext) {
    return decide("cached", context);
  }
}

const handler = () => {
  ran.push("handler");
  return { ok: true };
};

@UseGuards(PlainGuard)
@controller("/priority")
class PriorityController {
  @UseGuards(FirstGuard)
  @Get("/class")
  asClass() {
    return handler();
  }

  @UseGuards(new FirstGuard())
  @Get("/instance")
  asInstance() {
    return handler();
  }

  @UseGuards(Object.assign(new FirstGuard(), { priority: 1 }))
  @Get("/property")
  withProperty() {
    return handler();
  }
}

@UseGuards(CachedGuard)
@controller("/cached-class")
class CachedClassController {
  @UseGuards(CachedGuard)
  @Get("/")
  twice() {
    return handler();
  }
}

const instance = new CachedGuard();

@UseGuards(instance)
@controller("/cached-instance")
class CachedInstanceController {
  @UseGuards(instance)
  @Get("/")
  twice() {
    return handler();
  }
}

const withProperty = Object.assign(new CachedGuard(), { cacheable: true });

@UseGuards(withProperty)
@controller("/cached-property")
class CachedPropertyController {
  @UseGuards(withProperty)
  @Get("/")
  twice() {
    return handler();
  }
}

class GuardedApp extends AppExpress {
  private readonly modules = this.configContainer([
    CreateModule([
      PriorityController,
      CachedClassController,
      CachedInstanceController,
      CachedPropertyController,
    ]),
  ]);
  globalConfiguration(): void {}
  async configureServices(): Promise<void> {
    setupAuthorizationForExpress(this.modules.Container, {}, this.Middleware, NobodyAuthProvider);
  }
  async postServerInitialization(): Promise<void> {}
  async serverShutdown(): Promise<void> {}
}

let testApp: Awaited<ReturnType<typeof createTestApp>>;

beforeAll(async () => {
  for (const level of ["info", "warn", "error"] as const)
    jest.spyOn(Logger.prototype, level).mockImplementation(() => undefined);
  testApp = await createTestApp(GuardedApp, { autoCleanup: false });
});

afterAll(async () => {
  await testApp.cleanup();
  jest.restoreAllMocks();
});

beforeEach(() => {
  ran = [];
});

async function status(path: string, refuse?: string): Promise<number> {
  const response = await fetch(`${testApp.baseUrl}${path}`, {
    headers: refuse ? { "x-refuse": refuse } : {},
  });
  await response.text();
  return response.status;
}

describe("a guard on the controller and one on the method", () => {
  // The controller has PlainGuard, the method FirstGuard.
  it.each([
    ["/priority/class", ["first", "plain"]],
    ["/priority/instance", ["plain", "first"]],
    ["/priority/property", ["first", "plain"]],
  ])("run by priority, and each can refuse: %s", async (path, order) => {
    expect(await status(path)).toBe(200);
    expect(ran).toEqual([...order, "handler"]);

    ran = [];
    expect(await status(path, order[0])).toBe(403);
    expect(ran).toEqual([order[0]]);

    ran = [];
    expect(await status(path, order[1])).toBe(403);
    expect(ran).toEqual(order);
  });
});

describe("the same cacheable guard on the controller and on the method", () => {
  it.each([
    ["once when it is a class", "/cached-class", ["cached"]],
    ["twice when it is an instance", "/cached-instance", ["cached", "cached"]],
    ["once when the instance has the property", "/cached-property", ["cached"]],
  ])("is asked %s", async (_, path, asked) => {
    expect(await status(path)).toBe(200);
    expect(ran).toEqual([...asked, "handler"]);

    ran = [];
    expect(await status(path, "cached")).toBe(403);
    expect(ran).toEqual(["cached"]);
  });
});
