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
  multiInject,
  named,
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
import * as fs from "node:fs";
import * as net from "node:net";
import * as path from "node:path";
import * as ts from "typescript";
import {
  compileApplication,
  defaultInstalled,
  packageRoot,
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

  it("the number in @Interceptor() counts", async () => {
    expect((await ask(app, "/open/number")).ran).toEqual(["First", "Second"]);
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

  it("builtIn.timeout has no limit of its own, and a timeout on the route has", async () => {
    const app = await start({ builtIn: { timeout: true } });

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
  ["a slow call is logged", { slowThreshold: -1 }, 1],
  ["a fast call is not logged", { slowThreshold: 60_000 }, 0],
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

  const builtIn = { performance: true, logging: true, timeout: true };
  const hooks: Array<Hook> = ["configureServices", "postServerInitialization"];

  describe.each<[string, InterceptorSystemOptions]>([
    ["builtIn", { builtIn }],
    ["builtIn, without autoDiscover", { builtIn, autoDiscover: false }],
    ["customInterceptors", { customInterceptors: [LoggingInterceptor, PerformanceInterceptor] }],
  ])("named in %s", (_option, options) => {
    const named = [...paths].filter(([type]) => options.builtIn || type !== TimeoutInterceptor);
    const cases = named.flatMap(([type, path]) =>
      hooks.flatMap((hook) =>
        (["bind", "rebind"] as const).map((how) => [how, hook, path, type] as const),
      ),
    );

    it.each(cases)("%s() in %s replaces that of %s", async (how, hook, path, type) => {
      const app = await startWith(
        {
          [hook]: (container: AppContainer["Container"]) =>
            container[how]<unknown>(type as never).toConstantValue(new Mine()),
        },
        options,
      );

      expect(await ask(app, path)).toEqual({ status: 200, ran: ["Mine"] });
      expect(await ask(app, path)).toEqual({ status: 200, ran: ["Mine"] });
      expect(logged.warn.mock.calls.flat().join("\n")).not.toMatch(/EXP\d/);
    });

    it.each(named)("%p runs on after unbind()", async (type, path) => {
      const app = await startWith(
        { postServerInitialization: (container) => container.unbind(type as never) },
        options,
      );

      expect(await ask(app, path)).toEqual({ status: 200, ran: [] });
      expect(logged.error).not.toHaveBeenCalled();
    });
  });

  it("keeps the number in @Interceptor(), as the class it replaces", async () => {
    const app = await startWith(
      {
        postServerInitialization: (container) =>
          container.rebind<unknown>(First).toConstantValue(new Mine()),
      },
      { customInterceptors: [First, Second] },
    );

    expect((await ask(app, "/open/number")).ran).toEqual(["Mine", "Second"]);
  });

  it("has no effect after the first request", async () => {
    const app = await start({ builtIn });
    await ask(app, "/open/logging");
    app.container.rebind<unknown>(LoggingInterceptor).toConstantValue(new Mine());

    expect(await ask(app, "/open/logging")).toEqual({ status: 200, ran: [] });
  });

  it("the start says that a second binding of its own is not used", async () => {
    const app = await startWith(
      {
        postServerInitialization: (container) => {
          container.rebind<unknown>(LoggingInterceptor).toConstantValue(new Mine());
          container.bind<unknown>(LoggingInterceptor).toConstantValue(new Replaced());
        },
      },
      { builtIn },
    );
    const warned = logged.warn.mock.calls.flat().join("\n");

    expect(warned).toContain("The later binding of LoggingInterceptor is not used: GET /");
    expect(warned).toContain("container.rebind(LoggingInterceptor)");
    expect(warned).toContain("Code: EXP1013");
    expect(await ask(app, "/open/logging")).toEqual({ status: 200, ran: [] });
  });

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

  describe("PerformanceInterceptorService of its own", () => {
    const callsIn = (service: PerformanceInterceptorService) =>
      Object.values(service.getMetrics()).map(({ callCount }) => callCount);
    const askTwice = async (app: TestAppResult) => {
      for (let i = 0; i < 2; i++) expect((await ask(app, "/open/performance")).status).toBe(200);
      await later(20);
    };

    describe.each<[string, InterceptorSystemOptions]>([
      ["builtIn.performance", { builtIn: { performance: true } }],
      ["builtIn.performance, no autoDiscover", { builtIn, autoDiscover: false }],
      ["customInterceptors", { customInterceptors: [PerformanceInterceptor] }],
      ["the setup alone", {}],
    ])("with %s", (_name, options) => {
      it.each(hooks.flatMap((hook) => [["bind", hook] as const, ["rebind", hook] as const]))(
        "%s() in %s has what was recorded",
        async (how, hook) => {
          const own = new PerformanceInterceptorService();
          const app = await startWith(
            {
              [hook]: (container: AppContainer["Container"]) =>
                container[how](PerformanceInterceptorService).toConstantValue(own),
            },
            options,
          );
          await askTwice(app);

          expect(callsIn(own)).toEqual([2]);
          expect(app.container.get(PerformanceInterceptorService)).toBe(own);
          expect(logged.warn).not.toHaveBeenCalled();
        },
      );
    });

    const performance = { builtIn: { performance: true } };

    it("counts for the interceptor alone when its condition says so", async () => {
      const own = new PerformanceInterceptorService();
      const app = await startWith(
        {
          postServerInitialization: (container) =>
            container
              .bind(PerformanceInterceptorService)
              .toConstantValue(own)
              .whenInjectedInto(PerformanceInterceptor),
        },
        performance,
      );
      await askTwice(app);

      expect(callsIn(own)).toEqual([2]);
      expect(callsIn(app.container.get(PerformanceInterceptorService))).toEqual([]);
    });

    it("is not used by an interceptor that the application created", async () => {
      const [chosen, bound] = [
        new PerformanceInterceptorService(),
        new PerformanceInterceptorService(),
      ];
      class App extends application() {
        override async configureServices() {
          const { Container } = this.modules;
          Container.bind(PerformanceInterceptor).toConstantValue(
            new PerformanceInterceptor(new Logger(), chosen),
          );
          await super.configureServices();
          setupInterceptorsForExpress(Container);
          Container.rebind(PerformanceInterceptorService).toConstantValue(bound);
        }
      }
      app = await createTestApp(App, { autoCleanup: false });
      await askTwice(app);

      expect([callsIn(chosen), callsIn(bound)]).toEqual([[2], []]);
    });

    it.each<[string, InterceptorSystemOptions]>([
      ["the setup alone", {}],
      ["builtIn.performance", performance],
    ])("with %s, a subclass keeps the one it was created with", async (_name, options) => {
      let created = 0;
      @Interceptor({ priority: 1 })
      @injectable()
      class Measured extends PerformanceInterceptor {
        constructor(
          @inject(Logger) logger: Logger,
          @inject(PerformanceInterceptorService) readonly kept: PerformanceInterceptorService,
        ) {
          super(logger, kept);
          created++;
        }
      }
      @controller("/measured")
      class MeasuredController {
        @UseInterceptors(Measured) @Get("/") get() {
          return "ok";
        }
      }
      const own = new PerformanceInterceptorService();
      class App extends AppExpress {
        readonly modules: AppContainer = this.configContainer(
          [CreateModule([MeasuredController])],
          { controllers: "listed" },
        );
        async configureServices() {
          this.modules.Container.bind(Measured).toSelf().inSingletonScope();
          setupInterceptorsForExpress(this.modules.Container, options);
        }
        async postServerInitialization() {
          this.modules.Container.rebind(PerformanceInterceptorService).toConstantValue(own);
        }
      }
      app = await createTestApp(App, { autoCleanup: false });
      for (let i = 0; i < 3; i++) expect((await ask(app, "/measured")).status).toBe(200);
      await later(20);

      expect(callsIn(app.container.get(Measured).kept)).toEqual([3]);
      expect(callsIn(own)).toEqual([]);
      expect(created).toBe(1);
    });

    it("two that match leave the interceptor the one from the start, and it is said", async () => {
      let first!: PerformanceInterceptorService;
      const app = await startWith(
        {
          postServerInitialization: (container) => {
            first = container.get(PerformanceInterceptorService);
            for (let i = 0; i < 2; i++)
              container
                .bind(PerformanceInterceptorService)
                .toConstantValue(new PerformanceInterceptorService());
          },
        },
        performance,
      );
      await askTwice(app);

      expect(callsIn(first)).toEqual([2]);
      expect(logged.warn.mock.calls.flat().join("\n")).toContain(
        "The later binding of PerformanceInterceptorService cannot be used",
      );
    });
  });
});

describe("a binding of the application's own that has a condition", () => {
  type Bound = ReturnType<ReturnType<AppContainer["Container"]["bind"]>["toConstantValue"]>;
  class Mine extends Recorded {}
  class Elsewhere {}
  const conditions: Record<string, (bound: Bound) => unknown> = {
    'whenTargetNamed("admin")': (bound) => bound.whenTargetNamed("admin"),
    'whenTargetTagged("for", "admin")': (bound) => bound.whenTargetTagged("for", "admin"),
    "whenInjectedInto(Elsewhere)": (bound) => bound.whenInjectedInto(Elsewhere),
    "whenParentNamed()": (bound) => bound.whenParentNamed("admin"),
    "whenAnyAncestorIs(Elsewhere)": (bound) => bound.whenAnyAncestorIs(Elsewhere),
    "when() that is false": (bound) => bound.when(() => false),
  };

  /** The route runs `type`, and the controller asks the container for it. */
  const startWith = async (
    type: new (...args: Array<never>) => object,
    hook: "configureServices" | "postServerInitialization",
    bind: (container: AppContainer["Container"]) => void,
    decorate: (target: object, key: undefined, index: number) => void = () => undefined,
  ) => {
    @controller("/")
    class HomeController {
      constructor(@decorate @inject(type) readonly injected: object) {}
      @UseInterceptors(type as never) @Get("/") home() {
        return { injected: this.injected.constructor.name };
      }
    }
    class App extends AppExpress {
      readonly modules: AppContainer = this.configContainer([CreateModule([HomeController])], {
        controllers: "listed",
      });
      async configureServices() {
        const { Container } = this.modules;
        Container.bind(Clock).toSelf();
        setupInterceptorsForExpress(Container, {
          builtIn: { logging: true },
          customInterceptors: [NeedsClock],
        });
        if (hook === "configureServices") bind(Container);
      }
      async postServerInitialization() {
        if (hook === "postServerInitialization") bind(this.modules.Container);
      }
    }
    return (app = await createTestApp(App, { autoCleanup: false }));
  };
  const askHome = async (app: TestAppResult) => {
    ran = [];
    const answer = await fetch(`${app.baseUrl}/`);
    return { status: answer.status, ran, ...((await answer.json()) as object) };
  };
  const mine = (type: unknown) => (container: AppContainer["Container"]) =>
    container.bind<object>(type as never).toConstantValue(new Mine()) as Bound;

  describe.each([
    ["builtIn", LoggingInterceptor, []],
    ["customInterceptors", NeedsClock, ["NeedsClock"]],
  ] as const)("beside one in %s", (_option, type, ranByDefault) => {
    describe.each(["configureServices", "postServerInitialization"] as const)("in %s", (hook) => {
      it.each(Object.entries(conditions))("%s leaves the others as they are", async (_, when) => {
        const app = await startWith(type, hook, (container) => void when(mine(type)(container)));

        const expected = { status: 200, ran: ranByDefault, injected: type.name };
        expect(await askHome(app)).toEqual(expected);
        expect(await askHome(app)).toEqual(expected);
        expect(logged.warn.mock.calls.flat().join("\n")).not.toMatch(/EXP\d|later binding/);
      });

      it("whenTargetNamed() is what a controller with that name gets", async () => {
        const app = await startWith(
          type,
          hook,
          (container) => void mine(type)(container).whenTargetNamed("admin"),
          named("admin") as never,
        );

        expect(await askHome(app)).toEqual({ status: 200, ran: ranByDefault, injected: "Mine" });
      });

      it("whenTargetIsDefault() counts for the route", async () => {
        const app = await startWith(
          type,
          hook,
          (container) => void mine(type)(container).whenTargetIsDefault(),
        );

        expect(await askHome(app)).toEqual({ status: 200, ran: ["Mine"], injected: "Mine" });
      });
    });

    it("a list has both, as without a condition", async () => {
      const app = await startWith(type, "postServerInitialization", () => undefined);
      mine(type)(app.container);

      @injectable()
      class HasAll {
        constructor(@multiInject(type as never) readonly all: Array<object>) {}
      }
      app.container.bind(HasAll).toSelf();
      const { all } = app.container.get(HasAll);
      expect(all.map((one) => one.constructor.name)).toEqual([type.name, "Mine"]);
    });
  });

  it("a when() that throws for a route leaves it the one from the start", async () => {
    const app = await startWith(
      LoggingInterceptor,
      "postServerInitialization",
      (container) =>
        void mine(LoggingInterceptor)(container).when(
          (request) => request.parentRequest!.serviceIdentifier === Elsewhere,
        ),
    );

    expect(await askHome(app)).toEqual({ status: 200, ran: [], injected: "LoggingInterceptor" });
  });

  it("two that match a route leave it the one from the start", async () => {
    @controller("/")
    class HomeController {
      @UseInterceptors(LoggingInterceptor) @Get("/") home() {
        return "ok";
      }
    }
    class App extends AppExpress {
      readonly modules: AppContainer = this.configContainer([CreateModule([HomeController])], {
        controllers: "listed",
      });
      async configureServices() {
        setupInterceptorsForExpress(this.modules.Container, { builtIn: { logging: true } });
      }
      async postServerInitialization() {
        mine(LoggingInterceptor)(this.modules.Container).when(() => true);
        mine(LoggingInterceptor)(this.modules.Container).whenTargetIsDefault();
      }
    }
    app = await createTestApp(App, { autoCleanup: false });

    expect(await ask(app, "/")).toEqual({ status: 200, ran: [] });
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

  it("not with a second Logger, as no interceptor could run", async () => {
    await expect(
      startWith(Early, (container) => {
        container.bind(Logger).toConstantValue(new Logger());
      }),
    ).rejects.toMatchObject({
      code: "EXP1013",
      message: expect.stringContaining(
        "The interceptors of GET / (HomeController.home) cannot run",
      ),
      details: { fix: expect.stringContaining("container.rebind(Logger)") },
    });
  });

  it("not when a route names no interceptor", async () => {
    await expect(startWith(undefined as never)).rejects.toMatchObject({
      code: "EXP4017",
      details: { fix: expect.any(String) },
    });
  });

  it("with the fix from that error, and the interceptor runs", async () => {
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

describe("the check for EXP4017", () => {
  /** An application whose route runs `interceptor`. `bind` runs in the last hook. */
  const appWith = (
    interceptor: new (...args: Array<never>) => Recorded,
    bind: (container: AppContainer["Container"]) => void = () => undefined,
  ) => {
    @controller("/")
    class HomeController {
      @UseInterceptors(interceptor) @Get("/") home() {
        return "ok";
      }
    }
    return class App extends AppExpress {
      readonly modules: AppContainer = this.configContainer([CreateModule([HomeController])], {
        controllers: "listed",
      });
      async configureServices() {
        setupInterceptorsForExpress(this.modules.Container);
      }
      async postServerInitialization() {
        await later(20);
        bind(this.modules.Container);
      }
    };
  };
  const warned = () => logged.warn.mock.calls.flat().join("\n");
  const starts = {
    "listen()": async (App: ReturnType<typeof appWith>) => {
      app = await createTestApp(App, { autoCleanup: false });
    },
    "getRequestListener()": async (App: ReturnType<typeof appWith>) => {
      const listener = await new App().getRequestListener();
      // What serve() stops the application with.
      const stop = Symbol.for("expressots.micro.stop");
      expect((listener as unknown as Record<symbol, unknown>)[stop]).toEqual(expect.any(Function));
      expect(Object.keys(Object.getOwnPropertyDescriptors(listener))).toContain("listen");
    },
  };

  describe.each(Object.entries(starts))("with %s", (name, begin) => {
    const isListen = name === "listen()";

    it("does not name a class bound in postServerInitialization()", async () => {
      // Each class is named once in a process, so each start has its own.
      const BoundLate = { [`Late${isListen}`]: class extends NeedsClock {} }[`Late${isListen}`];
      injectable()(BoundLate);
      await begin(appWith(BoundLate, (container) => void container.bind(BoundLate).toSelf()));

      expect(warned()).not.toMatch(/EXP\d/);
      if (isListen) expect(await ask(app!, "/")).toEqual({ status: 200, ran: [BoundLate.name] });
    });

    it("names a class that is bound nowhere, before the first request", async () => {
      const Missing = { [`Missing${isListen}`]: class extends NeedsClock {} }[`Missing${isListen}`];
      injectable()(Missing);
      await begin(appWith(Missing));

      expect(warned()).toContain(`${Missing.name} gets undefined for Clock on GET /`);
      expect(warned()).toContain("Code: EXP4017");
      expect(warned()).not.toContain("A check does not run");
    });
  });

  describe("when postServerInitialization() does not end", () => {
    const LIMIT = 10_000;
    /**
     * Holds the limit of the check, so that no test waits for it or races it:
     * `limits` are those that were set, and `expire()` lets the ones pass that
     * nothing has cleared. It says how many.
     */
    const holdLimit = () => {
      const { setTimeout: set, clearTimeout: clear } = globalThis;
      const limits: Array<NodeJS.Timeout> = [];
      const due = new Map<unknown, () => void>();
      jest.spyOn(globalThis, "setTimeout").mockImplementation(((
        run: (...given: Array<unknown>) => void,
        ms?: number,
        ...given: Array<unknown>
      ) => {
        if (ms !== LIMIT) return set(run, ms, ...given);
        const limit = set(() => undefined, LIMIT);
        limits.push(limit);
        due.set(limit, () => run(...given));
        return limit;
      }) as never);
      jest.spyOn(globalThis, "clearTimeout").mockImplementation((timer) => {
        due.delete(timer);
        clear(timer);
      });
      const expire = (): number => {
        const passed = [...due.values()];
        due.clear();
        for (const run of passed) run();
        return passed.length;
      };
      return { limits, expire };
    };
    const hanging = (name: string) => {
      const Missing = { [name]: class extends NeedsClock {} }[name];
      injectable()(Missing);
      let end!: () => void;
      const ends = new Promise<void>((resolve) => (end = resolve));
      let begun!: () => void;
      const begins = new Promise<void>((resolve) => (begun = resolve));
      class App extends appWith(Missing) {
        override async postServerInitialization() {
          begun();
          await ends;
        }
      }
      return { App, end, begins };
    };
    const findings = () => warned().match(/gets undefined for Clock/g) ?? [];
    const isWaiting = () => process.listenerCount("beforeExit");

    it.each(["listen()", "getRequestListener()"])("%s names it, once", async (how) => {
      const { limits, expire } = holdLimit();
      const { App, end, begins } = hanging(`Hanging${how.length}`);
      const app = new App();
      const waiting = isWaiting();
      const started = how === "listen()" ? app.listen(0) : app.getRequestListener();
      try {
        await begins;
        expect(limits.map((limit) => limit.hasRef())).toEqual([false]);
        expect(findings()).toHaveLength(0);
        expect(expire()).toBe(1);
        expect(findings()).toHaveLength(1);
        expect(warned()).toContain("The start has not ended yet");
        // The check is over, since a class is named once in any case. What still
        // waits is the start itself while no port is open.
        expect(isWaiting()).toBe(waiting + (how === "listen()" ? 0 : 1));
      } finally {
        end();
        await started;
        await app.stop();
      }
      expect(findings()).toHaveLength(1);
    });

    const hows = ["listen()", "getRequestListener()"] as const;
    const begin = (app: AppExpress, how: (typeof hows)[number]): Promise<unknown> =>
      how === "listen()" ? app.listen(0) : app.getRequestListener();

    it.each(hows)("%s says nothing once stopped, also when the hook ends then", async (how) => {
      const { limits, expire } = holdLimit();
      const { App, begins, end } = hanging(`Stopped${how.length}`);
      const app = new App();
      const waiting = isWaiting();
      const started = begin(app, how);
      await begins;
      expect(limits).toHaveLength(1);
      // The check, and the start itself while no port is open.
      expect(isWaiting()).toBe(waiting + (how === "listen()" ? 1 : 2));
      await app.stop();
      expect(isWaiting()).toBe(waiting);
      expect(expire()).toBe(0);
      end();
      await started;

      expect(findings()).toHaveLength(0);
    });

    it("says nothing when it was stopped before the hook began", async () => {
      const { expire } = holdLimit();
      const { App, begins, end } = hanging("StoppedBefore");
      let stopped!: Promise<void>;
      const app = new (class extends App {
        override async configureServices() {
          await super.configureServices();
          stopped = this.stop();
        }
      })();
      const started = app.getRequestListener();
      await begins;
      expect(expire()).toBe(0);
      end();
      await Promise.all([started, stopped]);

      expect(findings()).toHaveLength(0);
    });

    it("says nothing once the server was closed without stop()", async () => {
      const { limits, expire } = holdLimit();
      const { App, begins, end } = hanging("Closed");
      const app = new App();
      const started = app.listen(0);
      await begins;
      expect(limits).toHaveLength(1);
      const server = await app.getHttpServer();
      await new Promise((resolve) => server.close(resolve));
      expect(expire()).toBe(0);
      end();
      await started;
      await app.stop();

      expect(findings()).toHaveLength(0);
    });

    it.each(hows)("%s says nothing after a hook that fails", async (how) => {
      const { limits, expire } = holdLimit();
      const Missing = { [`Failed${how.length}`]: class extends NeedsClock {} }[
        `Failed${how.length}`
      ];
      injectable()(Missing);
      const waiting = isWaiting();
      const app = new (appWith(Missing, () => {
        throw new Error("no database");
      }))();
      await expect(begin(app, how)).rejects.toThrow("no database");
      expect(limits).toHaveLength(1);
      expect(isWaiting()).toBe(waiting);
      expect(expire()).toBe(0);
      await app.stop();

      expect(findings()).toHaveLength(0);
    });
  });

  it("says nothing, and runs no hook, when the port is taken before listen() opens it", async () => {
    @injectable()
    class PortTaken extends NeedsClock {}
    const hook = jest.fn();
    const app = new (appWith(PortTaken, hook))();
    const other = net.createServer();
    const internals = app as unknown as { ensurePortAvailable(port: number): Promise<boolean> };
    const probe = internals.ensurePortAvailable.bind(app);
    jest.spyOn(internals, "ensurePortAvailable").mockImplementation(async (port) => {
      const isFree = await probe(port);
      await new Promise<void>((resolve) => other.listen(port, resolve));
      return isFree;
    });
    const signals = process.listenerCount("SIGTERM");
    try {
      const free = net.createServer();
      await new Promise<void>((resolve) => free.listen(0, resolve));
      const { port } = free.address() as net.AddressInfo;
      await new Promise((resolve) => free.close(resolve));

      await expect(app.listen(port)).rejects.toThrow(`Port ${port} is in use`);
      await later(100);

      expect(hook).not.toHaveBeenCalled();
      expect(warned()).not.toMatch(/EXP4017/);
      expect(process.listenerCount("SIGTERM")).toBe(signals);
      // What the start had made ready can still be stopped.
      await app.stop();
    } finally {
      await new Promise((resolve) => other.close(resolve));
    }
  });

  describe("when the process ends at once after getRequestListener()", () => {
    const run = (hook: string, then = "") =>
      runApplication({
        files: {
          "main.cjs": compileApplication(
            `
import { AppExpress, controller, Get, setupInterceptorsForExpress } from "@expressots/adapter-express";
import { CreateModule, inject, injectable, UseInterceptors } from "@expressots/core";
@injectable()
class Clock {}
@injectable()
class NeedsClock {
  constructor(@inject(Clock) readonly clock: Clock) {}
  async intercept(_context, next) { return next.handle(); }
}
@controller("/")
class HomeController {
  @UseInterceptors(NeedsClock) @Get("/") home() { return "ok"; }
}
class App extends AppExpress {
  modules = this.configContainer([CreateModule([HomeController])]);
  async configureServices() { setupInterceptorsForExpress(this.modules.Container); }
  async postServerInitialization() { ${hook} }
}
new App().getRequestListener()${then};`,
            ts.ModuleKind.CommonJS,
          ),
        },
        command: ["main.cjs"],
        env: { NODE_PATH: "", NO_COLOR: "1", NODE_ENV: "production" },
      });
    const finding = "NeedsClock gets undefined for Clock on GET /";
    const count = ({ stdout, stderr }: ApplicationResult) =>
      (stdout + stderr).split(finding).length - 1;

    it.each([
      ["the start has ended", "", ".then(() => process.exit(0))", false],
      ["nothing is left to do and the hook still waits", "await new Promise(() => {});", "", true],
    ])(
      "names a true finding, once, when %s",
      (_when, hook, then, isStarting) => {
        const result = run(hook, then);

        expect(result.status).toBe(isStarting ? 1 : 0);
        expect(count(result)).toBe(1);
        expect((result.stdout + result.stderr).includes("The start has not ended yet")).toBe(
          isStarting,
        );
      },
      90_000,
    );

    it.each([
      [
        "its hook binds the class, and it ends",
        "this.modules.Container.bind(Clock).toSelf(); this.modules.Container.bind(NeedsClock).toSelf();",
        "",
      ],
      [
        "process.exit() interrupts the hook, which might still bind",
        "setTimeout(() => process.exit(0), 20); await new Promise(() => {});",
        "",
      ],
      ["the start fails", 'throw new Error("no database");', ".catch(() => undefined)"],
    ])(
      "says nothing when %s",
      (_when, hook, then) => {
        const result = run(hook, then);

        expect(result.status).toBe(0);
        expect(count(result)).toBe(0);
      },
      90_000,
    );
  });
});

describe("the examples in the comments of PerformanceInterceptor", () => {
  const text = fs.readFileSync(
    path.join(packageRoot, "../compat/src/interceptor/interceptors/performance.interceptor.ts"),
    "utf-8",
  );
  const examples = [...text.matchAll(/```typescript\n([^]*?)```/g)]
    .map(([, code]) => code.replace(/^ \* ?/gm, ""))
    .filter((code) => code.includes("PerformanceInterceptorService"));
  const [users] = examples[0].split(/^(?=@controller\("\/admin"\))/m);

  const run = (code: string) =>
    runApplication({
      files: {
        "main.cjs": compileApplication(
          `
import { AppExpress, controller, Get, param, setupInterceptorsForExpress } from "@expressots/adapter-express";
import { createTestApp, CreateModule, PerformanceInterceptor, PerformanceInterceptorService, UseInterceptors } from "@expressots/core";
${code}
createTestApp(App, { shutdown: true, autoCleanup: false }).then(async (app) => {
  await fetch(app.baseUrl + "/users/7");
  await fetch(app.baseUrl + "/users/8");
  const answer = await fetch(app.baseUrl + "/admin/metrics");
  require("node:fs").writeFileSync("results.json", await answer.text());
  await app.cleanup();
  process.exit(0);
});`,
          ts.ModuleKind.CommonJS,
        ),
      },
      command: ["main.cjs"],
      env: { NODE_PATH: "", NO_COLOR: "1" },
    });

  it("give the controller what the interceptor recorded", () => {
    expect(run(examples[0]).results).toMatchObject({ "GET /users/:id": { callCount: 2 } });
  }, 90_000);

  it("give the application what the interceptor recorded", () => {
    expect(examples).toHaveLength(2);
    expect(run(users + examples[1]).stdout).toMatch(/callCount: 2/);
  }, 90_000);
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
  @UseInterceptors(LoggingInterceptor, First) @Get("/number") number() { return "ok"; }
  @UseInterceptors(LoggingInterceptor, First) @Get("/again") again() { return "ok"; }
  @UseInterceptors(NeedsClock) @Get("/needs") needs() { return "ok"; }
  @UseInterceptors(Refused) @Get("/refused") refused() { return "ok"; }
}

class App extends AppExpress {
  private readonly container = this.configContainer([CreateModule([HomeController])]);
  globalConfiguration() {}
  async configureServices() {
    setupInterceptorsForExpress(this.container.Container, FIXED
      ? { customInterceptors: [NeedsClock] }
      : { builtIn: { timeout: true } });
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
    "NeedsClock gets undefined for Clock on GET /needs (HomeController.needs).",
    "Refused gets undefined for Clock on GET /refused (HomeController.refused).",
  ];
  const codes = ["EXP4017", "EXP1002"];

  it.each([
    ["development, warnings off", { NODE_ENV: "development", EXPRESSOTS_DEV_WARNINGS: "off" }],
    ["production", { NODE_ENV: "production" }],
  ])(
    "names each class once, in %s",
    (_name, env) => {
      const result = run(env);
      const output = result.stdout + result.stderr;

      expect(result.results).toEqual([200, 200, 200, 200, 500, 500]);
      expect(output.match(/Code: EXP\d+/g)).toEqual(codes.map((code) => `Code: ${code}`));
      for (const summary of summaries) expect(output).toContain(summary);
    },
    90_000,
  );

  it("gives them to expressots check", () => {
    const { collected } = run({ EXPRESSOTS_CHECK: "1", EXPRESSOTS_CHECK_RESULT: "check.json" });
    const { warnings } = collected["check.json"] as {
      warnings: Array<{ code: string; summary: string; why: string }>;
    };

    expect(warnings.map(({ summary }) => summary)).toEqual(summaries);
    expect(warnings.map(({ code }) => code)).toEqual(codes);
    for (const warning of warnings) {
      expect(warning).toMatchObject({ why: expect.any(String), fix: expect.any(String) });
    }
    // What a check cannot know, it says.
    const noted = warnings.filter((warning) => /postServerInitialization/.test(warning.why));
    expect(noted.map(({ summary }) => summary)).toEqual(summaries);
  }, 90_000);

  it("is silent once each fix is made, and the route answers", () => {
    const result = run({ NODE_ENV: "production", APP_FIXED: "1" });

    expect(result.results).toEqual([200, 200, 200, 200, 200, 200]);
    expect(result.stdout + result.stderr).not.toMatch(/EXP\d/);
  }, 90_000);
});
