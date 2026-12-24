// Over HTTP: a guard cache of the application's own is told once when each
// request ends, however it ends. And the guards of a controller and of its
// method both decide.

import "reflect-metadata";
import * as net from "node:net";
import {
  createTestApp,
  CreateModule,
  GuardResult,
  injectable,
  Logger,
  UseGuards,
  type GuardContext,
  type IGuard,
  type IGuardCache,
} from "@expressots/core";
import type { Request } from "express";
import { AppExpress } from "./application-express";
import { controller, Get } from "./express-utils/decorators";
import type { AuthProvider } from "./express-utils/interfaces";
import { setupAuthorizationForExpress } from "./express-utils/setup-authorization";

/** Keeps everything until it is told to clear. */
class OwnCache implements IGuardCache {
  readonly entries = new Map<string, Map<string, GuardResult>>();
  readonly scopes = new Set<string>();
  readonly cleared: Array<string> = [];

  get(scope: string, key: string): GuardResult | null {
    this.scopes.add(scope);
    return this.entries.get(scope)?.get(key) ?? null;
  }
  set(scope: string, key: string, result: GuardResult): void {
    this.scopes.add(scope);
    this.entries.set(scope, (this.entries.get(scope) ?? new Map()).set(key, result));
  }
  clearScope(scope: string): void {
    this.cleared.push(scope);
    this.entries.delete(scope);
  }
  clear(): void {
    this.entries.clear();
  }
}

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

/** The guards and handlers that ran. */
let ran: Array<string> = [];

/** Lets a request in unless its `x-refuse` header names the guard. */
const guard = (name: string): IGuard => ({
  cacheable: true,
  canActivate: async ({ request }: GuardContext) => {
    ran.push(name);
    return request.headers["x-refuse"] !== name;
  },
});

/** Ends what waits: a guard or a handler that is held until a test says so. */
let release: () => void = () => undefined;
let held: Promise<void>;
let arrived: () => void = () => undefined;
const hold = async (name: string): Promise<boolean> => {
  ran.push(name);
  arrived();
  await held;
  ran.push(`${name} ended`);
  return true;
};

@UseGuards(guard("controller"))
@controller("/guarded")
class GuardedController {
  @UseGuards(guard("method"))
  @Get("/")
  both() {
    ran.push("handler");
    return { ok: true };
  }

  @Get("/fails")
  fails() {
    throw new Error("handler failed");
  }

  @Get("/slow-handler")
  async slowHandler() {
    await hold("slow handler");
    return { ok: true };
  }

  @UseGuards({ cacheable: true, canActivate: () => hold("slow guard") } as IGuard)
  @Get("/slow-guard")
  slowGuard() {
    return { ok: true };
  }
}

let cache: OwnCache;

class GuardedApp extends AppExpress {
  private readonly modules = this.configContainer([CreateModule([GuardedController])]);
  globalConfiguration(): void {}
  async configureServices(): Promise<void> {
    const container = this.modules.Container;
    container.bind<IGuardCache>("IGuardCache").toConstantValue(cache);
    setupAuthorizationForExpress(container, {}, this.Middleware, NobodyAuthProvider);
  }
  async postServerInitialization(): Promise<void> {}
  async serverShutdown(): Promise<void> {}
}

let testApp: Awaited<ReturnType<typeof createTestApp>>;

beforeAll(async () => {
  for (const level of ["info", "warn", "error"] as const)
    jest.spyOn(Logger.prototype, level).mockImplementation(() => undefined);
  cache = new OwnCache();
  testApp = await createTestApp(GuardedApp, { autoCleanup: false });
});

afterAll(async () => {
  await testApp.cleanup();
  jest.restoreAllMocks();
});

beforeEach(() => {
  ran = [];
  cache.entries.clear();
  cache.scopes.clear();
  cache.cleared.length = 0;
  held = new Promise((resolve) => (release = resolve));
});

afterEach(() => release());

async function status(path = "", refuse?: string): Promise<number> {
  const response = await fetch(`${testApp.baseUrl}/guarded${path}`, {
    headers: refuse ? { "x-refuse": refuse } : {},
  });
  await response.text();
  return response.status;
}

/** Wait for what the server does after its caller has the answer, or left. */
async function until(condition: () => boolean): Promise<void> {
  const end = Date.now() + 2000;
  while (!condition() && Date.now() < end) await new Promise((next) => setTimeout(next, 5));
}

/** Each of `requests` scopes was cleared, once, and nothing is left. */
async function expectAllCleared(requests: number): Promise<void> {
  await until(() => cache.cleared.length >= requests);
  expect(cache.entries.size).toBe(0);
  expect(cache.scopes.size).toBe(requests);
  expect([...cache.cleared].sort()).toEqual([...cache.scopes].sort());
}

describe("a guard cache of the application's own is empty", () => {
  it("after 200 requests", async () => {
    for (let batch = 0; batch < 10; batch++) {
      const answers = await Promise.all(Array.from({ length: 20 }, () => status()));
      expect(new Set(answers)).toEqual(new Set([200]));
    }

    await expectAllCleared(200);
  });

  it("after refused requests", async () => {
    // The controller's guard let them in, so its answer was kept.
    for (let n = 0; n < 5; n++) expect(await status("", "method")).toBe(403);

    await expectAllCleared(5);
  });

  it("after a request whose handler fails", async () => {
    expect(await status("/fails")).toBe(500);

    await expectAllCleared(1);
  });

  it.each(["handler", "guard"])("after a caller left while a %s ran", async (part) => {
    const running = new Promise<void>((resolve) => (arrived = resolve));
    const caller = new AbortController();
    const answer = fetch(`${testApp.baseUrl}/guarded/slow-${part}`, { signal: caller.signal });
    const failed = expect(answer).rejects.toThrow();
    await running;
    expect(cache.entries.size).toBe(1);

    caller.abort();
    await failed;
    // Before the guard or the handler ends.
    await expectAllCleared(1);

    release();
    await until(() => ran.includes(`slow ${part} ended`));
    await new Promise(setImmediate);
    await expectAllCleared(1);
  });

  it("after a caller left with several requests waiting on one connection", async () => {
    const { hostname, port } = new URL(testApp.baseUrl);
    const socket = net.connect(Number(port), hostname);
    const get = (path: string) => `GET /guarded${path} HTTP/1.1\r\nHost: localhost\r\n\r\n`;
    socket.write(get("/slow-handler") + get("").repeat(3));
    await until(() => ran.filter((name) => name === "handler").length === 3);
    expect(cache.scopes.size).toBe(4);

    socket.destroy();

    await expectAllCleared(4);
  });
});

describe("a guard on the controller and one on its method", () => {
  it("both run before the handler", async () => {
    expect(await status()).toBe(200);
    expect(ran).toEqual(["controller", "method", "handler"]);
  });

  it.each([
    ["controller", ["controller"]],
    ["method", ["controller", "method"]],
  ])("the one on the %s can refuse", async (name, guards) => {
    expect(await status("", name)).toBe(403);
    expect(ran).toEqual(guards);
  });
});
