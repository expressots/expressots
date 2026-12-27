import "reflect-metadata";
// See test/support/own-channels.ts.
jest.mock("node:diagnostics_channel", () =>
  jest.requireActual("../../test/support/own-channels"),
);

import { Container, inject, injectable, optional } from "../di/inversify";
import { FrameworkError } from "@expressots/core-v5/diagnostics";
import { resetDevWarnings } from "../diagnostics/dev-warning";
import { Logger } from "../provider/logger/logger.provider";
import { whenInterceptor } from "./conditional-interceptor";
import { pipeInterceptors } from "./interceptor-composition";
import { InterceptorExecutor } from "./interceptor-executor";
import { Interceptor } from "./interceptor-decorators";
import { InterceptorRegistry } from "./interceptor-registry";
import {
  refuseInterceptors,
  refuseSkippedInterceptors,
  warnOfInterceptors,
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

/** The names of the interceptors in the order in which they run. */
async function order(...interceptors: Array<unknown>): Promise<Array<string>> {
  const ran: Array<string> = [];
  const note = (one: unknown): unknown => {
    const run = jest
      .spyOn((one as typeof Base).prototype ?? one, "intercept")
      .mockImplementation(function (this: object, _context, next) {
        ran.push(this.constructor.name);
        return (next as CallHandler).handle();
      });
    return run;
  };
  for (const one of interceptors) note(one);
  await new InterceptorExecutor(
    container.get(InterceptorRegistry),
    container.get(Logger),
  ).execute(interceptors, {} as ExecutionContext, async () => undefined);
  return ran;
}

describe("the number in @Interceptor()", () => {
  it("counts for a class the container does not have", async () => {
    expect(await order(Plain, Second, First)).toEqual([
      "First",
      "Second",
      "Plain",
    ]);
  });

  it("counts for a class the application binds later", async () => {
    container.get(InterceptorRegistry).initialize();
    container.bind(First).toSelf();
    expect(await order(Plain, First)).toEqual(["First", "Plain"]);
  });

  it("counts for an instance, also a frozen one", async () => {
    expect(await order(new Plain(), new First())).toEqual(["First", "Plain"]);
    const frozen = Object.freeze(new Plain());
    expect(container.get(InterceptorRegistry).get(frozen)).toBe(frozen);
  });

  it("gives way to a priority the instance has itself", async () => {
    expect(await order(WithField, Second)).toEqual(["Second", "WithField"]);
  });
});

@Interceptor({ priority: 1 })
class WithField extends Base {
  priority = 3;
}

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

  expect(warnings(Wants, LoggingInterceptor, First)).toEqual([]);
  expect(get).not.toHaveBeenCalled();
  expect(container.isBound(Service)).toBe(false);
  expect(registry.getAll()).toEqual([]);
});

it("is silent about a built-in outside the container, and does not create it", () => {
  expect(warnings(LoggingInterceptor, PerformanceInterceptor)).toEqual([]);
  expect(container.get(InterceptorRegistry).getAll()).toEqual([]);
});

const refusalOf = (run: () => unknown): FrameworkError => {
  try {
    run();
  } catch (error) {
    return error as FrameworkError;
  }
  throw new Error("nothing was refused");
};

describe("interceptors that cannot run refuse the start", () => {
  it("with what the container said and a fix the application can make", () => {
    container.bind(Logger).toConstantValue(new Logger());
    container.rebind(InterceptorRegistry).toSelf();
    const error = refusalOf(() => container.get(InterceptorRegistry));
    const refusal = refusalOf(() => refuseSkippedInterceptors(error, "GET /"));
    expect(refusal.message).toContain("The interceptors of GET / cannot run");
    expect(refusal.code).toBe("EXP1013");
    expect(refusal.details.requestedBy).toBe("GET /");
    expect(refusal.details.why).toContain(
      "Ambiguous match found for serviceIdentifier: Logger",
    );
    expect(refusal.details.fix).toContain("container.rebind(Logger) replaces");
  });

  it("for any other error too", () => {
    const refusal = refusalOf(() =>
      refuseSkippedInterceptors(new Error("no log file"), "GET /"),
    );
    expect(refusal.code).toBe("EXP4017");
    expect(refusal.details.why).toContain("no log file");
  });

  it.each([
    ["undefined", undefined],
    ["an object of Object", {}],
    ["a string", "First"],
    ["the function arrow", { arrow: () => undefined }.arrow],
  ])("when a route names %s", (name, member) => {
    const refusal = refusalOf(() =>
      refuseInterceptors(new Map([["GET /", [First, member]]])),
    );
    expect(refusal.code).toBe("EXP4017");
    expect(refusal.message).toContain(
      `GET / names ${name} as an interceptor, and that cannot run.`,
    );
    expect(refusal.details).toMatchObject({
      requestedBy: "GET /",
      why: expect.any(String),
      fix: expect.any(String),
    });
  });

  it("not for a class, an instance, a group or a condition", () => {
    const routes = new Map([
      [
        "GET /",
        [
          First,
          new Second(),
          whenInterceptor(() => true, First),
          pipeInterceptors(First, Second),
        ],
      ],
    ]);
    expect(() => refuseInterceptors(routes)).not.toThrow();
  });
});
