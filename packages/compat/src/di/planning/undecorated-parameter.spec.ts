/**
 * A constructor parameter without a decorator, in a class whose base class has
 * `@unmanaged()` on its own parameters. It is `undefined`, as it was in 4.6.0:
 * an application can rely on it. Development names it, and 5.0 will refuse it.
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
  interfaces,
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
    options: interfaces.ContainerOptions = {},
  ): T {
    const container = new Container(options);
    container.bind(Clock).toSelf();
    container.bind(provider).toSelf();
    return container.get<T>(provider);
  }

  it.each([false, true])(
    "names a parameter that is undefined, once (skipBaseClassChecks: %s)",
    (skipBaseClassChecks) => {
      @injectable()
      class Report extends Base {
        constructor(public readonly limit: number) {
          super(5);
        }
      }

      for (let i = 0; i < 2; i++) {
        const report = get(Report, { skipBaseClassChecks });
        expect(report.size).toBe(5);
        expect(report.limit).toBeUndefined();
      }

      expect(warnings).toEqual([
        [
          "Missing required @inject or @multiInject annotation in: argument 0 in class Report. It is undefined, and ExpressoTS 5.0 will refuse it.",
          "  Requested by: a direct container lookup",
          "  Why: the parameter has no decorator, and nothing provides its type, Number. The @unmanaged() in the constructor of Base is meant for that constructor only.",
          "  Fix: add @inject(<Type or token>) to argument 0 of the Report constructor, or @unmanaged() if it has to stay undefined.",
          "  Code: EXP1002",
        ].join("\n"),
      ]);
    },
  );

  it("does not build a type that is bound, and says that it could", () => {
    const build = jest.fn();
    @injectable()
    class Mailer {
      constructor() {
        build();
      }
    }
    @injectable()
    class Report extends Base {
      constructor(public readonly mailer: Mailer) {
        super(5);
      }
    }
    const container = new Container();
    container.bind(Mailer).toSelf();
    container.bind(Report).toSelf();

    expect(container.get(Report).mailer).toBeUndefined();
    expect(build).not.toHaveBeenCalled();
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain(
      "Why: the parameter has no decorator. The container could provide its type, Mailer, and does not without @inject(). The",
    );
  });

  it("says the same of a class that autoBindInjectable would bind", () => {
    @injectable()
    class Mailer {}
    @injectable()
    class Report extends Base {
      constructor(public readonly mailer: Mailer) {
        super(5);
      }
    }

    expect(get(Report, { autoBindInjectable: true }).mailer).toBeUndefined();
    expect(warnings[0]).toContain("could provide its type, Mailer,");
  });

  it("names each parameter, and who asked", () => {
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

  it("names it in a build that emits no types, as tsx does", () => {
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

  it("names the constructor in the middle for a class without one, once", () => {
    @injectable()
    class Middle extends Base {
      constructor(public readonly clock: Clock) {
        super(5);
      }
    }
    @injectable()
    class Last extends Middle {}

    expect(get(Last).clock).toBeUndefined();
    expect(get(Middle).clock).toBeUndefined();
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("argument 0 in class Middle.");
  });

  it("names a parameter after one that the base class injects by type", () => {
    @injectable()
    class First {
      constructor(
        public readonly clock: Clock,
        @unmanaged() public readonly size: number,
      ) {}
    }
    @injectable()
    class Middle extends First {
      constructor(
        clock: Clock,
        public readonly limit: number,
      ) {
        super(clock, 5);
      }
    }
    @injectable()
    class Last extends Middle {}

    const last = get(Last);

    expect(last.clock).toBeInstanceOf(Clock);
    expect(last.limit).toBeUndefined();
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("argument 1 in class Middle.");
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

  it("says nothing after each fix it names", () => {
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

  it("says nothing of a class that has no such parameter", () => {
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
    expect(warnings).toEqual([]);
  });

  it("names a parameter that gets the argument of the next one", () => {
    @injectable()
    class Report extends Base {
      constructor(
        public readonly date: Date,
        public readonly clock: Clock,
      ) {
        super(5);
      }
    }

    const report = get(Report);

    // The arguments of 4.6.0.
    expect(report.date).toBeInstanceOf(Clock);
    expect(report.clock).toBeUndefined();
    expect(warnings).toEqual([
      [
        "Missing required @inject or @multiInject annotation in: argument 0 in class Report. It receives Clock, which is meant for argument 1, argument 1 is undefined, and ExpressoTS 5.0 will refuse it.",
        "  Requested by: a direct container lookup",
        "  Why: the parameter has no decorator, and nothing provides its type, Date. The @unmanaged() in the constructor of Base is meant for that constructor only. The container reads it for this one too: it leaves a parameter out, and the arguments after it move to the left.",
        "  Fix: add @inject(<Type or token>) to argument 0 of the Report constructor.",
        "  Code: EXP1002",
      ].join("\n"),
    ]);
  });

  it("is right that the fix of that parameter corrects the next one", () => {
    const TODAY = Symbol("today");
    @injectable()
    class Report extends Base {
      constructor(
        @inject(TODAY) public readonly date: Date,
        public readonly clock: Clock,
      ) {
        super(5);
      }
    }
    const container = new Container();
    [Clock, Report].forEach((c) => container.bind(c).toSelf());
    container.bind(TODAY).toConstantValue(new Date(0));

    const report = container.get(Report);

    expect(report.date).toEqual(new Date(0));
    expect(report.clock).toBeInstanceOf(Clock);
    expect(warnings).toEqual([]);
  });

  it("names it when its type is an interface", () => {
    @injectable()
    class Report extends Base {
      constructor(
        public readonly source: { read(): string },
        public readonly clock: Clock,
      ) {
        super(5);
      }
    }

    expect(get(Report).source).toBeInstanceOf(Clock);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("argument 0 in class Report. It receives");
  });

  it("names it when the base class injects what arrives", () => {
    @injectable()
    class Two {
      constructor(
        @unmanaged() public readonly size: number,
        @inject(Clock) public readonly clock: Clock,
      ) {}
    }
    @injectable()
    class Report extends Two {
      constructor(public readonly date: Date) {
        super(5, new Clock());
      }
    }

    expect(get(Report).date).toBeInstanceOf(Clock);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain(
      "argument 0 in class Report. It receives Clock, which is meant for argument 1 of Two, and ExpressoTS 5.0 will refuse it.",
    );
  });

  it("names one with a default value that gets the argument of another", () => {
    @injectable()
    class Two {
      constructor(
        @unmanaged() public readonly size: number,
        @inject(Clock) public readonly clock: Clock,
      ) {}
    }
    @injectable()
    class Report extends Two {
      constructor(public readonly date: Date = new Date(0)) {
        super(5, new Clock());
      }
    }

    expect(get(Report).date).toBeInstanceOf(Clock);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("argument 0 in class Report. It receives");
  });

  it("names the undefined one when the argument before it arrives right", () => {
    @injectable()
    class Two {
      constructor(
        @unmanaged() public readonly size: number,
        @inject(Clock) public readonly clock: Clock,
      ) {}
    }
    @injectable()
    class Report extends Two {
      constructor(
        clock: Clock,
        public readonly limit: number,
      ) {
        super(5, clock);
      }
    }

    const report = get(Report);

    expect(report.clock).toBeInstanceOf(Clock);
    expect(report.limit).toBeUndefined();
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain(
      "argument 1 in class Report. It is undefined,",
    );
  });

  it("passes the arguments of 4.6.0, one place too far to the left", () => {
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
    expect(warnings).toEqual([]);
  });
});
