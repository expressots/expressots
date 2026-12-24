// What the options of the v4 interceptors do, over HTTP, and what the start
// says about those without an effect (EXP4017).

import "reflect-metadata";
import {
  AppContainer,
  combineInterceptors,
  createTestApp,
  CreateModule,
  inject,
  injectable,
  Interceptor,
  LazyServiceIdentifier,
  Logger,
  LoggingInterceptor,
  PerformanceInterceptor,
  PerformanceInterceptorService,
  pipeInterceptors,
  TimeoutInterceptor,
  UseGuards,
  UseInterceptors,
  type CallHandler,
  type ExecutionContext,
  type IGuard,
  type TestAppResult,
} from "@expressots/core";
import * as ts from "typescript";
import {
  compileApplication,
  defaultInstalled,
  runApplication,
  type ApplicationResult,
} from "../../test/support/run-application";
import { AppExpress } from "./application-express";
import { controller, Get } from "./express-utils/decorators";
import type { AuthProvider } from "./express-utils/interfaces";
import { setupAuthorizationForExpress } from "./express-utils/setup-authorization";
import {
  setupInterceptorsForExpress,
  type InterceptorSystemOptions,
} from "./express-utils/setup-interceptors";

const HANDLER_MS = 100;
const later = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** The interceptors that ran, in order. */
let ran: Array<string> = [];

@injectable()
class Recorded {
  async intercept(_context: ExecutionContext, next: CallHandler) {
    ran.push(this.constructor.name);
    return next.handle();
  }
}

@Interceptor({ priority: 1 })
@injectable()
class First extends Recorded {}

@Interceptor({ priority: 2 })
@injectable()
class Second extends Recorded {}

@injectable()
class Early extends Recorded {
  readonly priority = 10;
}

@injectable()
class Late extends Recorded {
  readonly priority = 20;
}

@injectable()
class Clock {
  now() {
    return 1;
  }
}

@injectable()
class NeedsClock extends Recorded {
  constructor(@inject(Clock) private readonly clock: Clock) {
    super();
  }
  override async intercept(context: ExecutionContext, next: CallHandler) {
    this.clock.now();
    return super.intercept(context, next);
  }
}

@injectable()
class Routes {
  @UseInterceptors(LoggingInterceptor) @Get("/logging") logging() {
    return { ok: true };
  }
  @UseInterceptors(PerformanceInterceptor) @Get("/performance") performance() {
    return { ok: true };
  }
  @UseInterceptors(TimeoutInterceptor) @Get("/timeout") async timeout() {
    await later(HANDLER_MS);
    return { ok: true };
  }
  @UseInterceptors(new TimeoutInterceptor({ timeout: 20 })) @Get("/limited") async limited() {
    await later(HANDLER_MS);
    return { ok: true };
  }
  @UseInterceptors(NeedsClock) @Get("/needs") needs() {
    return { ok: true };
  }
  @UseInterceptors(Second, First) @Get("/number") number() {
    return { ok: true };
  }
  @UseInterceptors(pipeInterceptors(Late, Early)) @Get("/pipe") pipe() {
    return { ok: true };
  }
  @UseInterceptors(combineInterceptors(Late, Early)) @Get("/combine") combine() {
    return { ok: true };
  }
}

@controller("/open")
class OpenController extends Routes {}

@UseGuards({ canActivate: async () => true } as unknown as IGuard)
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

const application = (options?: InterceptorSystemOptions) =>
  class App extends AppExpress {
    readonly modules: AppContainer = this.configContainer(
      [CreateModule([OpenController, GuardedController])],
      { controllers: "listed" },
    );
    async configureServices() {
      setupAuthorizationForExpress(this.modules.Container, {}, this.Middleware, NoUser);
      if (options) setupInterceptorsForExpress(this.modules.Container, options);
    }
  };

let app: TestAppResult | undefined;

const start = async (options?: InterceptorSystemOptions) =>
  (app = await createTestApp(application(options), { autoCleanup: false }));

/** The status of a route, and the interceptors that ran for it. */
async function ask(app: TestAppResult, path: string) {
  ran = [];
  const { status } = await fetch(`${app.baseUrl}${path}`);
  return { status, ran };
}

let logged: Record<"warn" | "error", jest.SpyInstance>;

beforeEach(() => {
  logged = {
    warn: jest.spyOn(Logger.prototype, "warn").mockImplementation(),
    error: jest.spyOn(Logger.prototype, "error").mockImplementation(),
  };
});

afterEach(async () => {
  await app?.cleanup();
  app = undefined;
  jest.restoreAllMocks();
});

describe("without setupInterceptorsForExpress()", () => {
  let app: TestAppResult;

  beforeEach(async () => {
    app = await start();
  });

  it.each(["/open/logging", "/guarded/logging", "/open/performance", "/guarded/performance"])(
    "%s answers, and logs no error",
    async (path) => {
      expect((await ask(app, path)).status).toBe(200);
      await later(20);
      expect(logged.error).not.toHaveBeenCalled();
    },
  );

  it("an interceptor without what it asks for still fails", async () => {
    expect((await ask(app, "/open/needs")).status).toBe(500);
  });

  it("the number in @Interceptor() still has no effect", async () => {
    expect((await ask(app, "/open/number")).ran).toEqual(["Second", "First"]);
  });

  it.each(["/open/pipe", "/open/combine"])("%s runs by priority, not as written", async (path) => {
    expect((await ask(app, path)).ran).toEqual(["Early", "Late"]);
  });
});

describe("with setupInterceptorsForExpress()", () => {
  it("customInterceptors creates a class with what it asks for, and reads its number", async () => {
    const app = await start({ customInterceptors: [First, Second, NeedsClock] });

    expect(await ask(app, "/open/needs")).toEqual({ status: 200, ran: ["NeedsClock"] });
    expect((await ask(app, "/open/number")).ran).toEqual(["First", "Second"]);
  });

  it("defaultTimeout limits no route, and a timeout on the route does", async () => {
    const app = await start({ builtIn: { timeout: { defaultTimeout: 20 } } });

    expect((await ask(app, "/open/timeout")).status).toBe(200);
    expect((await ask(app, "/open/limited")).status).toBe(408);
    await later(HANDLER_MS);
  });

  it("builtIn.timeout does not log that the class could not be resolved", async () => {
    const app = await start({ builtIn: { timeout: true } });

    expect(logged.warn.mock.calls.flat().join("\n")).not.toContain("Failed to resolve");
  });
});

it.each([
  ["logSlowCalls: false still logs a slow call", { slowThreshold: -1, logSlowCalls: false }, 1],
  ["logAllCalls: true does not log a fast call", { slowThreshold: 60_000, logAllCalls: true }, 0],
])("%s", async (_name, options, times) => {
  const lines = ["debug", "info"].map((level) =>
    jest.spyOn(Logger.prototype, level as "info").mockImplementation(),
  );
  const app = await start({ builtIn: { performance: true } });
  app.container.get(PerformanceInterceptorService).configure(options);
  for (const spy of [...lines, logged.warn]) spy.mockClear();

  expect((await ask(app, "/open/performance")).status).toBe(200);
  await later(20);
  const calls = [...lines, logged.warn].flatMap((spy) => spy.mock.calls);
  expect(calls.filter(([text]) => /slow|performance/i.test(String(text)))).toHaveLength(times);
});

describe("an interceptor of the application's own, in place of a built-in", () => {
  type Hook = "configureServices" | "postServerInitialization";
  type Changes = Partial<Record<Hook, (container: AppContainer["Container"]) => void>>;

  const builtIns = [LoggingInterceptor, PerformanceInterceptor, TimeoutInterceptor];
  const paths = new Map<unknown, string>([
    [LoggingInterceptor, "/open/logging"],
    [PerformanceInterceptor, "/open/performance"],
    [TimeoutInterceptor, "/open/timeout"],
  ]);
  class Mine extends Recorded {}
  class Replaced extends Recorded {}

  const startWith = async (changes: Changes, options?: InterceptorSystemOptions) => {
    class App extends application(options) {
      override async configureServices() {
        await super.configureServices();
        changes.configureServices?.(this.modules.Container);
      }
      async postServerInitialization() {
        changes.postServerInitialization?.(this.modules.Container);
      }
    }
    return (app = await createTestApp(App, { autoCleanup: false }));
  };

  describe.each([
    ["without setupInterceptorsForExpress()", undefined],
    ["with setupInterceptorsForExpress()", {}],
  ])("%s", (_setup, options) => {
    describe.each(builtIns.map((type) => [type.name, type] as const))("%s", (_name, type) => {
      const bindMine = (container: AppContainer["Container"]) =>
        container.bind<unknown>(type).toConstantValue(new Mine());

      it.each<[string, Changes]>([
        ["bind() in postServerInitialization()", { postServerInitialization: bindMine }],
        ["bind() in configureServices()", { configureServices: bindMine }],
        [
          "rebind() of its own binding",
          {
            configureServices: (container) =>
              container.bind<unknown>(type).toConstantValue(new Replaced()),
            postServerInitialization: (container) =>
              container.rebind<unknown>(type).toConstantValue(new Mine()),
          },
        ],
      ])("runs after %s", async (_how, changes) => {
        const app = await startWith(changes, options);

        expect(await ask(app, paths.get(type)!)).toEqual({ status: 200, ran: ["Mine"] });
        await later(20);
        expect(logged.error).not.toHaveBeenCalled();
      });
    });

    it("the container has no built-in that the application did not ask for", async () => {
      const app = await start(options);
      for (const path of paths.values()) expect((await ask(app, path)).status).toBe(200);

      expect(builtIns.filter((type) => app.container.isBound(type))).toEqual([]);
      // The setup has always bound this one.
      expect(app.container.isBound(PerformanceInterceptorService)).toBe(options !== undefined);
      expect(logged.warn.mock.calls.flat().join("\n")).not.toMatch(/EXP4017/);
    });
  });

  it.each<Hook>(["configureServices", "postServerInitialization"])(
    "rebind() in %s replaces the one of builtIn.timeout",
    async (hook) => {
      const app = await startWith(
        {
          [hook]: (container: AppContainer["Container"]) =>
            container.rebind<unknown>(TimeoutInterceptor).toConstantValue(new Mine()),
        },
        { builtIn: { timeout: true } },
      );

      expect(await ask(app, "/open/timeout")).toEqual({ status: 200, ran: ["Mine"] });
    },
  );

  it.each<[string, InterceptorSystemOptions]>([
    ["builtIn.performance", { builtIn: { performance: true } }],
    ["the setup alone", {}],
  ])("with %s, PerformanceInterceptorService has what was recorded", async (_name, options) => {
    const app = await start(options);
    expect((await ask(app, "/open/performance")).status).toBe(200);
    await later(20);

    const metrics = app.container.get(PerformanceInterceptorService).getMetrics();
    expect(Object.values(metrics).map(({ callCount }) => callCount)).toEqual([1]);
  });
});

describe("a start goes on", () => {
  const startWith = async (
    interceptor: new (...args: Array<never>) => Recorded,
    configure: (container: AppContainer["Container"]) => void = () => undefined,
  ) => {
    @controller("/")
    class HomeController {
      @UseInterceptors(interceptor) @Get("/") home() {
        return "ok";
      }
    }
    class App extends AppExpress {
      readonly modules: AppContainer = this.configContainer([CreateModule([HomeController])], {
        controllers: "listed",
      });
      async configureServices() {
        configure(this.modules.Container);
      }
    }
    return (app = await createTestApp(App, { autoCleanup: false }));
  };
  const warned = () => logged.warn.mock.calls.map(([text]) => String(text)).join("\n");

  it("with a second Logger, and says that no interceptor runs and why", async () => {
    const app = await startWith(Early, (container) => {
      container.bind(Logger).toConstantValue(new Logger());
    });

    expect(await ask(app, "/")).toEqual({ status: 200, ran: [] });
    expect(warned()).toContain(
      "The application runs without its interceptors, such as those of GET / (HomeController.home).",
    );
    expect(warned()).toContain("Ambiguous match found for serviceIdentifier: Logger");
    expect(warned().match(/Code: EXP\d+/g)).toEqual(["Code: EXP1013"]);
  });

  it("with the fix from that warning, and the interceptor runs", async () => {
    const app = await startWith(Early, (container) => {
      container.rebind(Logger).toConstantValue(new Logger());
    });

    expect(await ask(app, "/")).toEqual({ status: 200, ran: ["Early"] });
    expect(warned()).not.toMatch(/EXP\d/);
  });

  it("when the check itself throws", async () => {
    const asked = jest.fn(() => {
      throw new Error("not loaded yet");
    });
    @injectable()
    class Throws extends Recorded {
      constructor(@inject(new LazyServiceIdentifier<Clock>(asked)) readonly clock: Clock) {
        super();
      }
    }
    const app = await startWith(Throws);

    expect(asked).toHaveBeenCalled();
    expect(await ask(app, "/")).toEqual({ status: 200, ran: ["Throws"] });
  });
});

describe("the start", () => {
  const source = `
import { AppExpress, controller, Get, setupInterceptorsForExpress } from "@expressots/adapter-express";
import { bootstrap, CreateModule, inject, injectable, Interceptor, LoggingInterceptor, provide, UseInterceptors } from "@expressots/core";

const FIXED = process.env.APP_FIXED === "1";

@injectable()
class Recorded {
  async intercept(_context, next) { return next.handle(); }
}
@Interceptor({ priority: 1 })
class First extends Recorded {}
class FirstFixed extends First { priority = 1; }

@provide(Clock)
class Clock { now() { return 1; } }

@injectable()
class NeedsClock extends Recorded {
  constructor(@inject(Clock) private readonly clock: Clock) { super(); }
  async intercept(context, next) { this.clock.now(); return super.intercept(context, next); }
}

// The container has it and cannot create it: its base class has no @injectable().
class Undecorated {}
@provide(Refused)
class Refused extends (FIXED ? Recorded : Undecorated) {
  constructor(@inject(Clock) private readonly clock: Clock) { super(); }
  async intercept(_context, next) { this.clock.now(); return next.handle(); }
}

@controller("/")
class HomeController {
  @UseInterceptors(LoggingInterceptor) @Get("/") home() { return "ok"; }
  @UseInterceptors(LoggingInterceptor, FIXED ? FirstFixed : First) @Get("/number") number() { return "ok"; }
  @UseInterceptors(LoggingInterceptor, FIXED ? FirstFixed : First) @Get("/again") again() { return "ok"; }
  @UseInterceptors(NeedsClock) @Get("/needs") needs() { return "ok"; }
  @UseInterceptors(Refused) @Get("/refused") refused() { return "ok"; }
}

class App extends AppExpress {
  private readonly container = this.configContainer([CreateModule([HomeController])]);
  globalConfiguration() {}
  async configureServices() {
    setupInterceptorsForExpress(this.container.Container, FIXED
      ? { customInterceptors: [NeedsClock] }
      : { builtIn: { timeout: { defaultTimeout: 5000 } } });
  }
  async postServerInitialization() {}
  async serverShutdown() {}
}

bootstrap(App).then(async (server) => {
  const { port } = (await server.getHttpServer()).address() as { port: number };
  const statuses = [];
  for (const path of ["", "", "number", "again", "needs", "refused"])
    statuses.push((await fetch("http://127.0.0.1:" + port + "/" + path)).status);
  require("node:fs").writeFileSync("results.json", JSON.stringify(statuses));
  process.exit(0);
});
`;
  const files = { "main.cjs": compileApplication(source, ts.ModuleKind.CommonJS) };

  const run = (env: Record<string, string>): ApplicationResult =>
    runApplication({
      files,
      command: ["main.cjs"],
      installed: defaultInstalled,
      collect: ["check.json"],
      env: { PORT: "0", NO_COLOR: "1", NODE_PATH: "", ...env },
    });

  const summaries = [
    "defaultTimeout: 5000 in setupInterceptorsForExpress() has no effect: no route gets this limit.",
    "The priority 1 in @Interceptor() of First is not read, so it runs with 100 on GET /number (HomeController.number).",
    "NeedsClock gets undefined for Clock on GET /needs (HomeController.needs).",
    "Refused gets undefined for Clock on GET /refused (HomeController.refused).",
  ];
  const codes = ["EXP4017", "EXP4017", "EXP4017", "EXP1002"];

  it.each([
    ["development, warnings off", { NODE_ENV: "development", EXPRESSOTS_DEV_WARNINGS: "off" }],
    ["production", { NODE_ENV: "production" }],
  ])("names each class once, in %s", (_name, env) => {
    const result = run(env);
    const output = result.stdout + result.stderr;

    expect(result.results).toEqual([200, 200, 200, 200, 500, 500]);
    expect(output.match(/Code: EXP\d+/g)).toEqual(codes.map((code) => `Code: ${code}`));
    for (const summary of summaries) expect(output).toContain(summary);
  });

  it("gives them to expressots check", () => {
    const { collected } = run({ EXPRESSOTS_CHECK: "1", EXPRESSOTS_CHECK_RESULT: "check.json" });
    const { warnings } = collected["check.json"] as {
      warnings: Array<{ code: string; summary: string }>;
    };

    expect(warnings.map(({ summary }) => summary)).toEqual(summaries);
    expect(warnings.map(({ code }) => code)).toEqual(codes);
    for (const warning of warnings) {
      expect(warning).toMatchObject({ why: expect.any(String), fix: expect.any(String) });
    }
  });

  it("is silent once each fix is made, and the route answers", () => {
    const result = run({ NODE_ENV: "production", APP_FIXED: "1" });

    expect(result.results).toEqual([200, 200, 200, 200, 200, 200]);
    expect(result.stdout + result.stderr).not.toMatch(/EXP\d/);
  });
});
