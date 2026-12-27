/**
 * A constructor whose arguments would arrive in the wrong place, or not at
 * all: its class has an @unmanaged() before a parameter the container fills,
 * or extends a class with one and leaves its own parameters undecorated. 4.x
 * built it with those arguments; it is refused.
 */

import "reflect-metadata";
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

  function get<T>(
    provider: new (...args: Array<never>) => T,
    options: interfaces.ContainerOptions = {},
  ): T {
    const container = new Container(options);
    container.bind(Clock).toSelf();
    container.bind(provider).toSelf();
    return container.get<T>(provider);
  }

  /** What `run` is refused with. */
  function refusal(run: () => unknown): string {
    try {
      run();
    } catch (error) {
      expect(error).toMatchObject({ code: "EXP1002" });
      return (error as Error).message;
    }
    throw new Error("It was not refused.");
  }

  it.each([false, true])(
    "refuses a parameter that would be undefined, each time (skipBaseClassChecks: %s)",
    (skipBaseClassChecks) => {
      @injectable()
      class Report extends Base {
        constructor(public readonly limit: number) {
          super(5);
        }
      }

      for (let i = 0; i < 2; i++) {
        expect(refusal(() => get(Report, { skipBaseClassChecks }))).toBe(
          [
            "Missing required @inject or @multiInject annotation in: argument 0 in class Report. It would be undefined.",
            "  Requested by: a direct container lookup",
            "  Why: the parameter has no decorator, and nothing provides its type, Number. The @unmanaged() in the constructor of Base is meant for that constructor only.",
            "  Fix: add @inject(<Type or token>) to argument 0 of the Report constructor, or @unmanaged() if it has to stay undefined.",
            "  Code: EXP1002",
          ].join("\n"),
        );
      }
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

    const message = refusal(() => container.get(Report));
    expect(build).not.toHaveBeenCalled();
    expect(message).toContain(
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

    const message = refusal(() => get(Report, { autoBindInjectable: true }));
    expect(message).toContain("could provide its type, Mailer,");
  });

  it("names the first parameter, and who asked", () => {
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

    const message = refusal(() => container.get(Page));

    expect(message).toContain("Requested by: Page (constructor argument 0)");
    expect(message).toContain("nothing provides its type, Date.");
    // @unmanaged() before another parameter would let that take its place.
    expect(message).toContain("of the Report constructor.\n");
  });

  it("names it in a build that emits no types, as tsx does", () => {
    class Report extends Base {
      constructor(public readonly clock: Clock) {
        super(5);
      }
    }
    // Without a decorator the compiler emits no types either.
    decorate(injectable(), Report);

    const message = refusal(() => get(Report));
    expect(message).toContain("its type does not say what to inject.");
  });

  it("names the constructor in the middle for a class without one", () => {
    @injectable()
    class Middle extends Base {
      constructor(public readonly clock: Clock) {
        super(5);
      }
    }
    @injectable()
    class Last extends Middle {}

    const message = refusal(() => get(Last));
    expect(refusal(() => get(Middle))).toBe(message);
    expect(message).toContain("argument 0 in class Middle.");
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

    const message = refusal(() => get(Last));

    expect(message).toContain("argument 1 in class Middle.");
  });

  it("builds it after each fix it names", () => {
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
  });

  it("builds a class that has no such parameter", () => {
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

    expect(refusal(() => get(Report))).toBe(
      [
        "Missing required @inject or @multiInject annotation in: argument 0 in class Report. It would receive Clock, which is meant for argument 1, and argument 1 would be undefined.",
        "  Requested by: a direct container lookup",
        "  Why: the parameter has no decorator, and nothing provides its type, Date. The @unmanaged() in the constructor of Base is meant for that constructor only. The container reads it for this one too: it leaves a parameter out, and the arguments after it move to the left.",
        "  Fix: add @inject(<Type or token>) to argument 0 of the Report constructor.",
        "  Code: EXP1002",
      ].join("\n"),
    );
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

    const message = refusal(() => get(Report));
    expect(message).toContain("argument 0 in class Report. It would receive");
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

    const message = refusal(() => get(Report));
    expect(message).toContain(
      "argument 0 in class Report. It would receive Clock, which is meant for argument 1 of Two.",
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

    const message = refusal(() => get(Report));
    expect(message).toContain("argument 0 in class Report. It would receive");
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

    const message = refusal(() => get(Report));

    expect(message).toContain(
      "argument 1 in class Report. It would be undefined.",
    );
  });

  it("passes the arguments as 4.6.0 when each arrives where it belongs", () => {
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

  it("refuses an own @unmanaged() before a parameter the container fills", () => {
    @injectable()
    class Report {
      constructor(
        @unmanaged() public readonly limit: number,
        public readonly clock: Clock,
      ) {}
    }

    expect(refusal(() => get(Report))).toBe(
      [
        "The @unmanaged() on argument 0 of the Report constructor moves the arguments after it to the left: argument 0 would receive Clock, which is meant for argument 1.",
        "  Requested by: a direct container lookup",
        "  Why: the container leaves an @unmanaged() parameter out, and passes the others in their order.",
        "  Fix: move the @unmanaged() parameters of the Report constructor behind those the container fills, or let the container give the value with @inject(<token>).",
        "  Code: EXP1002",
      ].join("\n"),
    );
  });

  it("builds a class with its own @unmanaged() parameters at the end", () => {
    @injectable()
    class Report {
      constructor(
        public readonly clock: Clock,
        @unmanaged() public readonly limit = 3,
        @unmanaged() public readonly size?: number,
      ) {}
    }

    const report = get(Report);

    expect(report.clock).toBeInstanceOf(Clock);
    expect([report.limit, report.size]).toEqual([3, undefined]);
  });
});
