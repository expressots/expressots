import "reflect-metadata";
// See test/support/own-channels.ts.
jest.mock("node:diagnostics_channel", () =>
  jest.requireActual("../../test/support/own-channels"),
);

import { Container, inject, injectable, optional } from "../di/inversify";
import { resetDevWarnings } from "../diagnostics/dev-warning";
import { Logger } from "../provider/logger/logger.provider";
import { whenInterceptor } from "./conditional-interceptor";
import { pipeInterceptors } from "./interceptor-composition";
import { Interceptor } from "./interceptor-decorators";
import { InterceptorRegistry } from "./interceptor-registry";
import {
  warnOfInterceptors,
  warnOfSkippedInterceptors,
} from "./interceptor-warnings";
import type { CallHandler, ExecutionContext } from "./interceptor.interface";
import { LoggingInterceptor } from "./interceptors/logging.interceptor";
import {
  PerformanceInterceptor,
  PerformanceInterceptorService,
} from "./interceptors/performance.interceptor";
import { TimeoutInterceptor } from "./interceptors/timeout.interceptor";

@injectable()
class Base {
  async intercept(_context: ExecutionContext, next: CallHandler) {
    return next.handle();
  }
}

@Interceptor({ priority: 1 })
@injectable()
class First extends Base {}

@Interceptor({ priority: 2 })
@injectable()
class Second extends Base {}

class Plain extends Base {}

@injectable()
class Service {}

let container: Container;
let warn: jest.SpyInstance;

beforeEach(() => {
  resetDevWarnings();
  warn = jest.spyOn(Logger.prototype, "warn").mockImplementation();
  container = new Container();
  container.bind(Container).toConstantValue(container);
  container.bind(Logger).toSelf().inSingletonScope();
  container.bind(InterceptorRegistry).toSelf().inSingletonScope();
  // As the adapter does with the first route that has an interceptor.
  container.get(InterceptorRegistry);
});

afterEach(() => jest.restoreAllMocks());

/** The first line of each warning about a route with these interceptors. */
function warnings(...interceptors: Array<unknown>): Array<string> {
  warnOfInterceptors(container, new Map([["GET /", interceptors]]));
  return warn.mock.calls.map(([text]) => String(text).split("\n")[0]);
}

const notRead = (priority: number, name: string) =>
  `The priority ${priority} in @Interceptor() of ${name} is not read, so it runs with 100 on GET /.`;

describe("a priority that is not read", () => {
  it("is named with the field that always counts", () => {
    expect(warnings(Second, First)).toEqual([
      notRead(2, "Second"),
      notRead(1, "First"),
    ]);
    const text = String(warn.mock.calls[1][0]);
    expect(text).toContain("Fix: write priority = 1; as a field of First");
    expect(text).toContain("Code: EXP4017");
  });

  it("is named once for each class", () => {
    warnings(Second, First);
    expect(warnings(Second, First, Plain)).toHaveLength(2);
  });

  it.each([
    ["when", () => [Plain, whenInterceptor(() => true, First)]],
    ["pipe", () => [pipeInterceptors(Plain, First)]],
    ["an instance", () => [Plain, new First()]],
    ["a built-in", () => [LoggingInterceptor, First]],
  ])("is found in %s", (_name, interceptors) => {
    expect(warnings(...interceptors())).toEqual([notRead(1, "First")]);
  });

  it("is found where the container has the class and nothing reads it", () => {
    container.bind(First).toSelf();
    expect(warnings(Plain, First)).toEqual([notRead(1, "First")]);
  });

  it.each([
    ["the interceptor is alone", () => [First]],
    ["the order is the same", () => [First, Second, Plain]],
    ["it is the default", () => [Plain, Default]],
    ["the class has a field", () => [Plain, WithField]],
    ["a parent has a field", () => [Plain, Child]],
    ["the other's priority is only in its source", () => [First, Last]],
    [
      "conditions decide about both",
      () => [sometimes(Plain), sometimes(First)],
    ],
  ])("is not named when %s", (_name, interceptors) => {
    expect(warnings(...interceptors())).toEqual([]);
  });

  it("is compared with the priority of an instance that exists", () => {
    container.bind(Last).toConstantValue(new Last());
    expect(warnings(First, Last)).toEqual([]);

    const early = Object.assign(new Last(), { priority: 50 });
    container.rebind(Last).toConstantValue(early);
    expect(warnings(Last, First)).toEqual([notRead(1, "First")]);
  });

  it("is not named when the container has something else for the class", () => {
    container.bind(First).to(WithField);
    container.bind(Second).toDynamicValue(() => new WithField());
    expect(warnings(Plain, First, Second)).toEqual([]);
  });

  it("is not named when container.onActivation() may set it", () => {
    container.bind(First).toSelf();
    container.onActivation(First, (_context, first) =>
      Object.assign(first, { priority: 1 }),
    );
    expect(warnings(Plain, First)).toEqual([]);
  });

  it("is not named when a parent's onActivation() may set the other's", () => {
    const parent = new Container();
    parent.onActivation(Plain, (_context, plain) =>
      Object.assign(plain, { priority: 0 }),
    );
    container.parent = parent;
    container.bind(Plain).toSelf();
    expect(warnings(Plain, First)).toEqual([]);
  });

  it("is not named when the container fills a property of that name", () => {
    container.bind("priority").toConstantValue(1);
    container.bind(Injected).toSelf();
    expect(warnings(Plain, Injected)).toEqual([]);
  });

  it("is read again for a class the application binds later", () => {
    container.bind(First).toSelf().inSingletonScope();
    container.get(InterceptorRegistry).initialize();
    container.rebind(First).toSelf().inSingletonScope();
    expect(warnings(Plain, First)).toEqual([]);
  });

  it("is not named when the registry has read it", () => {
    container.bind(First).toSelf().inSingletonScope();
    container.get(InterceptorRegistry).initialize();
    expect(warnings(Plain, First)).toEqual([]);
  });
});

const sometimes = (type: typeof Base) => whenInterceptor(() => true, type);

// As TypeScript compiles a property with @inject(): not part of the source.
@Interceptor({ priority: 1 })
@injectable()
class Injected extends Base {}
inject("priority")(Injected.prototype, "priority");

class Last extends Base {
  priority = 200;
}

@Interceptor()
class Default extends Base {}

@Interceptor({ priority: 1 })
class WithField extends Base {
  priority = 3;
}

@Interceptor({ priority: 1 })
class Child extends WithField {}

describe("what a class outside the container asks for", () => {
  @injectable()
  class Needs extends Base {
    constructor(
      @inject(Service) readonly service: Service,
      @inject("Clock") readonly clock: unknown,
    ) {
      super();
    }
  }

  class NeedsField {
    @inject(Service) readonly service!: Service;
    intercept = Base.prototype.intercept;
  }

  it("is named with customInterceptors for an @injectable() class", () => {
    expect(warnings(Needs)).toEqual([
      "Needs gets undefined for Service and Clock on GET /.",
    ]);
    expect(String(warn.mock.calls[0][0])).toContain(
      "Fix: pass customInterceptors: [Needs] to setupInterceptorsForExpress()",
    );
  });

  it("is named with @optional() for a class as the type, which ends it", () => {
    @injectable()
    class Asks extends Base {
      constructor(readonly service?: Service) {
        super();
      }
    }
    @injectable()
    class MayAsk extends Base {
      constructor(@optional() readonly service?: Service) {
        super();
      }
    }
    expect(warnings(MayAsk)).toEqual([]);
    expect(warnings(Asks)).toEqual([
      "Asks gets undefined for Service on GET /.",
    ]);
    expect(String(warn.mock.calls[0][0])).toContain(
      "Where undefined is meant, add @optional() instead.",
    );
  });

  it("is named with @provide() for another class, also for a property", () => {
    expect(warnings(NeedsField)).toEqual([
      "NeedsField gets undefined for Service on GET /.",
    ]);
    expect(String(warn.mock.calls[0][0])).toContain(
      "Fix: add @provide(NeedsField) to the class.",
    );
  });

  it("is found in the constructor a class inherits", () => {
    @injectable()
    class Inherits extends Needs {}
    expect(warnings(Inherits)).toHaveLength(1);
  });

  it("is said instead of the priority: the fix has that read too", () => {
    @Interceptor({ priority: 1 })
    @injectable()
    class Both extends Needs {}
    expect(warnings(Plain, Both)).toEqual([
      "Both gets undefined for Service and Clock on GET /.",
    ]);
  });

  it("is named with the container's own error when it cannot create the class", () => {
    container.bind(Needs).toSelf();
    container.bind(Service).toSelf();
    expect(warnings(Needs)).toEqual([
      "Needs gets undefined for Service and Clock on GET /.",
    ]);
    const text = String(warn.mock.calls[0][0]);
    expect(text).toContain("serviceIdentifier: Clock");
    expect(text).toContain("add @optional() instead.");
    expect(text).toContain("Code: EXP1001");
  });

  it("says while the start goes on that a later binding may end it", () => {
    warnOfInterceptors(container, new Map([["GET /", [Needs]]]), true);
    expect(String(warn.mock.calls[0][0])).toContain(
      "The start has not ended yet: if postServerInitialization() still binds it, ignore this.",
    );
  });

  it("is not named when the container can create the class, or it needs nothing", () => {
    @injectable()
    class MayHave extends Base {
      constructor(
        @optional() @inject(Service) readonly service?: Service,
        readonly limit: number = 3,
      ) {
        super();
      }
    }
    container.bind(Needs).toSelf();
    container.bind(Service).toSelf();
    container.bind("Clock").toConstantValue({});
    expect(warnings(Needs, MayHave, TimeoutInterceptor)).toEqual([]);
  });
});

describe("a binding that is not used", () => {
  it("is named when two match a class without @Interceptor()", () => {
    container.bind(Plain).toConstantValue(new Plain());
    container.bind(Plain).toConstantValue(new Plain());
    expect(warnings(Plain)).toEqual([
      "The binding of Plain is not used: GET / runs new Plain().",
    ]);
    const text = String(warn.mock.calls[0][0]);
    expect(text).toContain("container.rebind(Plain)");
    expect(text).toContain("Code: EXP1013");
  });

  it("is not named when it is for a name", () => {
    container.bind(Plain).toConstantValue(new Plain()).whenTargetNamed("a");
    container.bind(Plain).toConstantValue(new Plain()).whenTargetNamed("b");
    expect(warnings(Plain)).toEqual([]);
  });

  it("has the fix for what the class asks for when that is bound twice", () => {
    @injectable()
    class Asks extends Base {
      constructor(@optional() @inject("Clock") readonly clock?: unknown) {
        super();
      }
    }
    container.bind(Asks).toSelf();
    container.bind("Clock").toConstantValue(1);
    container.bind("Clock").toConstantValue(2);
    expect(warnings(Asks)).toHaveLength(1);
    expect(String(warn.mock.calls[0][0])).not.toContain("rebind(Asks)");
  });
});

it("accepts what a route can hold, without creating the application's classes", () => {
  let created = 0;
  class Counted extends Base {
    constructor() {
      super();
      created++;
    }
  }
  class FromNull extends (null as unknown as typeof Base) {}
  const odd = [
    undefined,
    null,
    () => 1,
    {},
    Object.create(null),
    { intercept: async () => 1 },
    FromNull,
    LoggingInterceptor,
  ];
  expect(warnings(Counted, ...odd)).toEqual([]);
  expect(created).toBe(0);
});

it("creates and binds nothing, also with autoBindInjectable", () => {
  @injectable()
  class Wants extends Base {
    constructor(@inject(Service) readonly service: Service) {
      super();
    }
  }
  container.options.autoBindInjectable = true;
  container.bind(Wants).toSelf().inSingletonScope();
  const registry = container.get(InterceptorRegistry);
  const get = jest.spyOn(Container.prototype, "get");

  expect(warnings(Wants, LoggingInterceptor, First)).toHaveLength(1);
  expect(get).not.toHaveBeenCalled();
  expect(container.isBound(Service)).toBe(false);
  expect(registry.getAll()).toEqual([]);
});

it("is silent about a built-in outside the container, and does not create it", () => {
  expect(warnings(LoggingInterceptor, PerformanceInterceptor)).toEqual([]);
  expect(container.get(InterceptorRegistry).getAll()).toEqual([]);
});

it("knows the priority of each built-in without an instance", () => {
  const logger = new Logger();
  const service = new PerformanceInterceptorService();
  for (const instance of [
    new PerformanceInterceptor(logger, service),
    new TimeoutInterceptor(),
    new LoggingInterceptor(logger),
  ]) {
    const { priority } = instance;
    @Interceptor({ priority: priority - 1 })
    class Before extends Base {}
    @Interceptor({ priority: priority + 1 })
    class After extends Base {}
    const type = instance.constructor;

    resetDevWarnings();
    warn.mockClear();
    expect(warnings(type, After)).toEqual([]);
    expect(warnings(type, Before)).toEqual([notRead(priority - 1, "Before")]);
  }
});

describe("interceptors that the container cannot run", () => {
  it("are named with what it said and a fix the application can make", () => {
    container.bind(Logger).toConstantValue(new Logger());
    container.rebind(InterceptorRegistry).toSelf();
    let error: unknown;
    try {
      container.get(InterceptorRegistry);
    } catch (thrown) {
      error = thrown;
    }
    warnOfSkippedInterceptors(error, "GET /");
    const text = String(warn.mock.calls[0][0]);
    expect(text).toMatch(
      /^The application runs without its interceptors, such as those of GET \/\.\n/,
    );
    expect(text).toContain(
      "Ambiguous match found for serviceIdentifier: Logger",
    );
    expect(text).toContain(
      "Fix: bind Logger once: container.rebind(Logger) replaces",
    );
    expect(text).toContain("Code: EXP1013");
  });

  it("are named for any other error too", () => {
    warnOfSkippedInterceptors(new Error("no log file"), "GET /");
    const text = String(warn.mock.calls[0][0]);
    expect(text).toContain("no log file");
    expect(text).toContain("Code: EXP4017");
  });
});
