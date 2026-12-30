// A middleware of the application whose promise rejects, over HTTP, in every
// way a middleware can be given: the request is answered with 500, the handler
// does not run, and the next request is answered.

import "reflect-metadata";
import {
  createTestApp,
  CreateModule,
  ExpressoMiddleware,
  Logger,
  provide,
  type AppContainer,
  type TestAppResult,
} from "@expressots/core";
import type { NextFunction, Request, Response } from "express";
import { AppExpress } from "./application-express";
import { BaseMiddleware } from "./express-utils/base-middleware";
import { unless, when } from "./express-utils/conditional-middleware";
import { controller, Get, Post } from "./express-utils/decorators";
import { combine, sequence } from "./express-utils/middleware-composition";
import { validateBody } from "./express-utils/validate-body";
import { ValidationService } from "./express-utils/validation-service";

/** What the request asks the middleware to do, by its `?do=`. */
function act(request: Request, next: NextFunction): Promise<void> {
  if (request.query.do === "at-once") throw undefined;
  const later = async (): Promise<void> => {
    await new Promise((resolve) => setImmediate(resolve));
    if (request.query.do === "error") throw new Error("the store is down");
    if (request.query.do === "nothing") throw undefined;
    if (/^route/.test(String(request.query.do))) throw request.query.do;
    next();
  };
  const work = later();
  if (request.query.do !== "library") return work;
  // The promise of another library: `then` is all it has to have.
  const reject = (_: unknown, rejected: (error: Error) => void) =>
    void work.then(() => rejected(new Error("the library failed")));
  next = () => {};
  return { then: reject } as unknown as Promise<void>;
}

class Instance extends ExpressoMiddleware {
  use(request: Request, _response: Response, next: NextFunction): Promise<void> {
    return act(request, next);
  }
}

@provide(Bound)
class Bound extends Instance {}

class Base extends BaseMiddleware {
  handler(request: Request, _response: Response, next: NextFunction): Promise<void> {
    return act(request, next);
  }
}

const plain = (request: Request, _response: Response, next: NextFunction) => act(request, next);

const yes = () => true;
const no = () => false;
const thenable = (value: boolean) => () =>
  ({ then: (done: (value: boolean) => void) => done(value) }) as Promise<boolean>;

const ways: Record<string, unknown> = {
  instance: new Instance(),
  class: Instance,
  bound: Bound,
  function: plain,
  "base-middleware": "base",
  "when-instance": when(yes, new Instance()),
  "when-async-instance": when(async () => true, new Instance()),
  "when-library-instance": when(thenable(true), new Instance()),
  "when-class": when(yes, Instance),
  "when-base-middleware": when(yes, "base"),
  "unless-instance": unless(no, new Instance()),
  "unless-library-instance": unless(thenable(false), new Instance()),
  "combine-instance": combine(new Instance()),
  "sequence-instance": sequence(
    (_q: Request, _s: Response, next: NextFunction) => next(),
    new Instance(),
  ),
  "combine-base-middleware": combine("base"),
  "nested-instance": combine(when(yes, sequence(new Instance()))),
  "when-combine-instance": when(yes, combine(new Instance(), Instance)),
};

const handled = jest.fn(() => "handled");

class Routes {}
for (const [way, middleware] of Object.entries(ways)) {
  Object.defineProperty(Routes.prototype, way, { value: () => handled(), configurable: true });
  Get(`/${way}`, middleware)(Routes.prototype, way, undefined as never);
}
controller("/route")(Routes);

@controller("/controller", new Instance())
class OnController {
  @Get("/")
  get() {
    return handled();
  }
}

@controller("/path")
class OnPath {
  @Get("/use")
  use() {
    return handled();
  }
  @Get("/handler")
  handler() {
    return handled();
  }
}

@controller("/conditions")
class Conditions {
  @Get("/when", when(async () => Promise.reject(undefined), new Instance()))
  when() {
    return handled();
  }
  @Get("/unless", unless(async () => Promise.reject(undefined), new Instance()))
  unless() {
    return handled();
  }
}

@controller("/body")
class Body {
  @Post("/", validateBody({}))
  post() {
    return handled();
  }
}

@controller("/")
class Home {
  @Get("/")
  home() {
    return handled();
  }
  @Get("/alive", (_q: Request, _s: Response, next: NextFunction) => next())
  alive() {
    return "alive";
  }
}

class App extends AppExpress {
  readonly modules: AppContainer = this.configContainer(
    [CreateModule([Routes, OnController, OnPath, Conditions, Body, Home])],
    { controllers: "listed" },
  );
  globalConfiguration(): void {}
  async configureServices(): Promise<void> {
    this.modules.Container.bind("base").to(Base);
    this.Middleware.add({ path: "/path/use", middlewares: [new Instance()] });
    this.Middleware.add({ path: "/path/handler", middlewares: [new Base() as never] });
  }
}

/** The same with the instance for every request. */
class Everywhere extends App {
  override async configureServices(): Promise<void> {
    await super.configureServices();
    this.Middleware.add(new Instance());
  }
}

let app: TestAppResult;
const silent = ["error", "warn"] as const;

const call = async (path: string, init?: RequestInit) => {
  // Without an answer the call ends here, and the test says so.
  const signal = AbortSignal.timeout(2_000);
  const response = await fetch(new URL(path, app.baseUrl), { signal, ...init }).catch(
    (error: Error) => error.name,
  );
  return typeof response === "string" ? response : response.status;
};

const failures = ["error", "nothing", "library", "route", "router", "at-once"];
const unhandled = jest.fn();

describe.each([
  [
    "for one route or path",
    App,
    [
      ...Object.keys(ways).map((way) => `/route/${way}`),
      "/controller",
      "/path/use",
      "/path/handler",
    ],
  ],
  ["for the application", Everywhere, ["/"]],
])("a middleware %s whose promise rejects", (_, Application, paths) => {
  beforeAll(async () => {
    process.on("unhandledRejection", unhandled);
    for (const level of silent) jest.spyOn(Logger.prototype, level).mockImplementation(() => {});
    app = await createTestApp(Application, { autoCleanup: false });
  });
  afterAll(async () => {
    await app.cleanup();
    process.off("unhandledRejection", unhandled);
    jest.restoreAllMocks();
  });
  beforeEach(() => {
    handled.mockClear();
    unhandled.mockClear();
  });

  it.each(paths)("%s is answered with 500, and the next request too", async (path) => {
    for (const failure of failures) {
      // A function goes to Express as it is, and gets what Express does.
      if (path === "/route/function" && /^(route|at-once)/.test(failure)) continue;
      expect([failure, await call(`${path}?do=${failure}`)]).toEqual([failure, 500]);
      expect(await call("/alive")).toBe(200);
    }
    expect(handled).not.toHaveBeenCalled();
    expect(unhandled).not.toHaveBeenCalled();
    expect(await call(path)).toBe(200);
    expect(handled).toHaveBeenCalledTimes(1);
  });

  if (Application === App) {
    it.each(["/conditions/when", "/conditions/unless"])(
      "%s, whose condition rejects, is answered with 500",
      async (path) => {
        expect(await call(path)).toBe(500);
        expect(handled).not.toHaveBeenCalled();
      },
    );

    it("a validateBody() that rejects without an error does not let the body through", async () => {
      const headers = { "content-type": "application/json" };
      jest.spyOn(ValidationService.prototype, "validateForRoute").mockRejectedValueOnce(undefined);
      expect(await call("/body", { method: "POST", headers, body: "{}" })).toBe(500);
      expect(handled).not.toHaveBeenCalled();
    });
  }
});

it("goes on when a class's middleware returns a promise that has only `then`", async () => {
  class Library extends ExpressoMiddleware {
    use(_request: Request, _response: Response, next: NextFunction): Promise<void> {
      next();
      return { then: () => {} } as unknown as Promise<void>;
    }
  }
  @controller("/library")
  class LibraryController {
    @Get("/", Library)
    get() {
      return handled();
    }
  }
  class LibraryApp extends AppExpress {
    readonly modules = this.configContainer([CreateModule([LibraryController])], {
      controllers: "listed",
    });
    globalConfiguration(): void {}
  }
  const error = jest.spyOn(Logger.prototype, "error").mockImplementation(() => {});
  app = await createTestApp(LibraryApp, { autoCleanup: false });
  expect(await call("/library")).toBe(200);
  expect(error).not.toHaveBeenCalled();
  error.mockRestore();
  await app.cleanup();
});

describe("a middleware that fails after next()", () => {
  const failsLate = async (_request: Request, _response: Response, next: NextFunction) => {
    next();
    throw new Error("the audit is down");
  };
  class FailsLate extends ExpressoMiddleware {
    use(request: Request, response: Response, next: NextFunction): Promise<void> {
      return failsLate(request, response, next);
    }
  }
  const passes = async (_request: Request, _response: Response, next: NextFunction) => {
    try {
      throw new Error("known");
    } catch (error) {
      next(error);
      throw error;
    }
  };
  @controller("/late")
  class Late {
    @Get("/function", combine(failsLate))
    function() {
      return handled();
    }
    @Get("/instance", sequence(new FailsLate()))
    instance() {
      return handled();
    }
    @Get("/class", when(yes, FailsLate))
    class() {
      return handled();
    }
    @Get("/passes", combine(passes))
    passes() {
      return handled();
    }
    @Get("/route", combine((_q: Request, _s: Response, next: NextFunction) => next("route")))
    route() {
      return handled();
    }
  }
  class LateApp extends AppExpress {
    readonly modules = this.configContainer([CreateModule([Late])], { controllers: "listed" });
    globalConfiguration(): void {}
  }
  let logged: jest.SpyInstance;

  beforeAll(async () => {
    app = await createTestApp(LateApp, { autoCleanup: false });
  });
  afterAll(() => app.cleanup());
  beforeEach(() => {
    handled.mockClear();
    logged = jest.spyOn(Logger.prototype, "error").mockImplementation(() => {});
  });
  afterEach(() => logged.mockRestore());

  it.each(["function", "instance", "class"])("%s: is answered, and logged once", async (way) => {
    expect(await call(`/late/${way}`)).toBe(200);
    expect(handled).toHaveBeenCalledTimes(1);
    expect(logged.mock.calls).toEqual([
      [
        "A middleware failed after the request had gone on",
        "adapter-express",
        expect.objectContaining({ message: "the audit is down" }),
      ],
    ]);
  });

  it("an error that was given to next() too is reported once", async () => {
    expect(await call("/late/passes")).toBe(500);
    expect(logged).toHaveBeenCalledTimes(1);
  });

  it('next("route") leaves the route, without a line in the log', async () => {
    expect(await call("/late/route")).toBe(404);
    expect(handled).not.toHaveBeenCalled();
    expect(logged).not.toHaveBeenCalled();
  });
});
