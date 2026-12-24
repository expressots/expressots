/**
 * A constructor parameter without a decorator, in a class whose base class has
 * `@unmanaged()` on its own parameters. Until 4.6.0 it was `undefined` and
 * nothing said so. It is injected when its type can be, and named when not:
 * an application that starts must go on starting in 4.x.
 */

import "reflect-metadata";
// Loading it gives the container its devWarning().
import "../../diagnostics/dev-warning";
import { Logger } from "../../provider/logger/logger.provider";
import {
  Container,
  decorate,
  inject,
  injectable,
  unmanaged,
} from "../inversify";

describe("a class that extends one with @unmanaged() parameters", () => {
  @injectable()
  class Clock {}
  @injectable()
  class Base {
    constructor(@unmanaged() public readonly size?: number) {}
  }

  const environment = { ...process.env };
  let warnings: Array<string>;

  beforeEach(() => {
    warnings = [];
    process.env.NODE_ENV = "development";
    delete process.env.EXPRESSOTS_DEV_WARNINGS;
    jest
      .spyOn(Logger.prototype, "warn")
      .mockImplementation((message: string) => void warnings.push(message));
  });

  afterEach(() => {
    jest.restoreAllMocks();
    process.env = { ...environment };
  });

  function get<T>(
    provider: new (...args: Array<never>) => T,
    skipBaseClassChecks = false,
  ): T {
    const container = new Container({ skipBaseClassChecks });
    container.bind(Clock).toSelf();
    container.bind(provider).toSelf();
    return container.get<T>(provider);
  }

  it.each([false, true])(
    "injects its own parameter by type (skipBaseClassChecks: %s)",
    (skip) => {
      @injectable()
      class Report extends Base {
        constructor(public readonly clock: Clock) {
          super(5);
        }
      }

      const report = get(Report, skip);

      expect(report.clock).toBeInstanceOf(Clock);
      expect(report.size).toBe(5);
    },
  );

  it("injects the parameters after the first one in their places", () => {
    @injectable()
    class Two {
      constructor(
        @unmanaged() public readonly size: number,
        @inject(Clock) public readonly baseClock: Clock,
      ) {}
    }
    @injectable()
    class Other {}
    @injectable()
    class Report extends Two {
      constructor(
        public readonly other: Other,
        clock: Clock,
      ) {
        super(5, clock);
      }
    }
    const container = new Container();
    [Clock, Other, Report].forEach((c) => container.bind(c).toSelf());

    const report = container.get(Report);

    expect(report.other).toBeInstanceOf(Other);
    expect(report.baseClock).toBeInstanceOf(Clock);
  });

  it("leaves a parameter without a usable type undefined, and names it once", () => {
    @injectable()
    class Report extends Base {
      constructor(public readonly limit: number) {
        super(5);
      }
    }

    expect(get(Report)).toMatchObject({ size: 5, limit: undefined });
    expect(get(Report)).toMatchObject({ size: 5, limit: undefined });

    expect(warnings).toEqual([
      [
        "Missing required @inject or @multiInject annotation in: argument 0 in class Report. It is undefined, and ExpressoTS 5.0 will refuse it.",
        "  Requested by: a direct container lookup",
        "  Why: the parameter has no decorator, and nothing provides its type, Number. The @unmanaged() in the constructor of Base counts for that constructor only.",
        "  Fix: add @inject(<Type or token>) to argument 0 of the Report constructor, or @unmanaged() if it has to stay undefined.",
        "  Code: EXP1002",
      ].join("\n"),
    ]);
  });

  it("does the same for classes that nothing provides", () => {
    class Plain {}
    @injectable()
    class Two {
      constructor(
        @unmanaged() public readonly one: number,
        @unmanaged() public readonly two: number,
      ) {}
    }
    @injectable()
    class Report extends Two {
      constructor(
        public readonly date: Date,
        public readonly plain: Plain,
      ) {
        super(1, 2);
      }
    }
    @injectable()
    class Page {
      constructor(@inject(Report) public readonly report: Report) {}
    }
    const container = new Container();
    container.bind(Report).toSelf();
    container.bind(Page).toSelf();

    const { report } = container.get(Page);

    expect(report.date).toBeUndefined();
    expect(report.plain).toBeUndefined();
    expect(warnings).toHaveLength(2);
    expect(warnings[0]).toContain(
      "Requested by: Page (constructor argument 0)",
    );
    expect(warnings[0]).toContain("nothing provides its type, Date.");
    // @unmanaged() before another parameter would let that take its place.
    expect(warnings[0]).toContain("of the Report constructor.\n");
    expect(warnings[1]).toContain("nothing provides its type, Plain.");
  });

  it("does the same in a build that emits no types, as tsx does", () => {
    class Report extends Base {
      constructor(public readonly clock: Clock) {
        super(5);
      }
    }
    // Without a decorator the compiler emits no types either.
    decorate(injectable(), Report);

    expect(get(Report).clock).toBeUndefined();
    expect(warnings[0]).toContain("its type does not say what to inject.");
  });

  it("names two classes that have the same name", () => {
    const classes = [1, 2].map(() => {
      @injectable()
      class Report extends Base {
        constructor(public readonly limit: number) {
          super(5);
        }
      }
      return Report;
    });

    classes.forEach((c) => get(c));

    expect(warnings).toHaveLength(2);
  });

  it("says nothing in production", () => {
    process.env.NODE_ENV = "production";
    @injectable()
    class Report extends Base {
      constructor(public readonly limit: number) {
        super(5);
      }
    }

    expect(get(Report).limit).toBeUndefined();
    expect(warnings).toEqual([]);
  });

  describe("when the type is bound and cannot be built", () => {
    @injectable()
    class Part {}

    function withPart(bind: (container: Container) => void): unknown {
      @injectable()
      class Report extends Base {
        constructor(public readonly part: Part) {
          super(5);
        }
      }
      const container = new Container();
      container.bind(Report).toSelf();
      bind(container);
      return container.get(Report).part;
    }

    const cases: Array<[string, (container: Container) => void, string]> = [
      [
        "it is bound twice",
        (c) => [1, 2].forEach(() => c.bind(Part).toSelf()),
        "Ambiguous match found for serviceIdentifier: Part.",
      ],
      [
        "building it throws",
        (c) =>
          c.bind(Part).toDynamicValue(() => {
            throw new Error("no host");
          }),
        "no host.",
      ],
      [
        "it is built asynchronously",
        (c) => c.bind(Part).toDynamicValue(() => Promise.reject(new Error())),
        "it is built asynchronously.",
      ],
    ];

    it.each(cases)("stays undefined because %s", (_, bind, reason) => {
      expect(withPart(bind)).toBeUndefined();
      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toContain(
        `the container cannot build its type, Part: ${reason}`,
      );
    });
  });

  it("does not end the process when an async singleton fails", async () => {
    const unhandled = jest.fn();
    process.on("unhandledRejection", unhandled);
    class Part {}
    @injectable()
    class Report extends Base {
      constructor(public readonly part: Part) {
        super(5);
      }
    }
    const container = new Container({ defaultScope: "Singleton" });
    container.bind(Report).toSelf();
    container
      .bind(Part)
      .toDynamicValue(() => Promise.reject(new Error("down")));

    expect(container.get(Report).part).toBeUndefined();
    await new Promise((resolve) => setTimeout(resolve, 20));

    process.off("unhandledRejection", unhandled);
    expect(unhandled).not.toHaveBeenCalled();
  });

  it.each(["Transient", "Singleton", "Request"] as const)(
    "stays undefined where it would close a cycle (%s)",
    (defaultScope) => {
      const OWNER = Symbol("owner");
      @injectable()
      class Part {
        constructor(@inject(OWNER) public readonly owner: unknown) {}
      }
      let built = 0;
      @injectable()
      class Owner extends Base {
        constructor(public readonly part: Part) {
          super(5);
          built++;
        }
      }
      const container = new Container({ defaultScope });
      container
        .bind<Owner>(OWNER)
        .to(Owner as new (...args: Array<unknown>) => Owner);
      container.bind(Part).toSelf();

      expect(container.get<Owner>(OWNER).part).toBeUndefined();
      expect(built).toBe(1);
      expect(container.get(Part).owner).toBeInstanceOf(Owner);
      expect(warnings[0]).toContain("Circular dependency found: ");
    },
  );

  it("stays undefined where a factory asks for the class itself", () => {
    class Part {}
    @injectable()
    class Owner extends Base {
      constructor(public readonly part: Part) {
        super(5);
      }
    }
    const container = new Container();
    container.bind(Owner).toSelf();
    container
      .bind(Part)
      .toDynamicValue(({ container: c }) => ({ owner: c.get(Owner) }));

    expect(container.get(Owner).part).toBeUndefined();
    expect(container.get(Part)).toHaveProperty("owner");
  });

  it("keeps an argument that is passed one place too far to the left", () => {
    const LIMIT = Symbol("limit");
    @injectable()
    class Two {
      constructor(
        @unmanaged() public readonly size: number,
        @inject(Clock) public readonly clock: Clock,
        @inject(LIMIT) public readonly limit: unknown,
      ) {}
    }
    @injectable()
    class Report extends Two {
      constructor(clock: Clock, limit: unknown) {
        super(5, clock, limit);
      }
    }
    const container = new Container();
    [Clock, Report].forEach((c) => container.bind(c).toSelf());
    container.bind(LIMIT).toConstantValue(9);

    const report = container.get(Report);

    expect(report.clock).toBeInstanceOf(Clock);
    expect(report.limit).toBe(9);
    expect(warnings).toEqual([]);
  });

  it("works after each fix it names", () => {
    @injectable()
    class Injecting extends Base {
      constructor(@inject(Clock) public readonly clock: unknown) {
        super(5);
      }
    }
    @injectable()
    class Leaving extends Base {
      constructor(@unmanaged() public readonly limit?: number) {
        super(5);
      }
    }

    expect(get(Injecting).clock).toBeInstanceOf(Clock);
    expect(get(Leaving).limit).toBeUndefined();
    expect(warnings).toEqual([]);
  });

  it("goes on using the constructor of the class it extends", () => {
    @injectable()
    class Same extends Base {}
    @injectable()
    class Again extends Same {}
    @injectable()
    class Empty extends Base {
      constructor() {
        super(5);
      }
    }
    @injectable()
    class WithDefault extends Base {
      constructor(public readonly limit = 7) {
        super(5);
      }
    }

    expect(get(Same).size).toBeUndefined();
    expect(get(Again).size).toBeUndefined();
    expect(get(Empty).size).toBe(5);
    expect(get(WithDefault).limit).toBe(7);
  });

  it("reads the constructor in the middle for a class without one", () => {
    @injectable()
    class Middle extends Base {
      constructor(public readonly clock: Clock) {
        super(5);
      }
    }
    @injectable()
    class Last extends Middle {}
    // It gives Middle its clock itself, so nothing is asked of the container.
    @injectable()
    class Filling extends Middle {
      constructor() {
        super(new Clock());
      }
    }

    expect(get(Last).clock).toBeInstanceOf(Clock);
    expect(get(Filling).clock).toBeInstanceOf(Clock);
  });

  it("still takes an @inject() of the class it extends", () => {
    const REPO = Symbol("repo");
    @injectable()
    class Service {
      constructor(@inject(REPO) public readonly repo: unknown) {}
    }
    @injectable()
    class Users extends Service {
      constructor(repo: unknown) {
        super(repo);
      }
    }
    const container = new Container();
    container.bind(REPO).toConstantValue("repo");
    container.bind(Users).toSelf();

    expect(container.get(Users).repo).toBe("repo");
  });
});
