// What the container says when it cannot build something.
//
// These are the two wiring mistakes people and coding agents make most:
// asking for a dependency nothing provides, and leaving a constructor
// parameter without a type the container can read. The message has to say
// who asked and what to change.

import "reflect-metadata";
import { FrameworkError } from "../../diagnostics/framework-error";
import {
  Container,
  decorate,
  inject,
  injectable,
  named,
  unmanaged,
} from "../inversify";

/** Run `action` and return what it threw. */
function thrownBy(action: () => unknown): FrameworkError {
  try {
    action();
  } catch (error) {
    return error as FrameworkError;
  }
  throw new Error("expected the action to throw");
}

describe("a dependency nothing provides", () => {
  @injectable()
  class Mailer {}

  @injectable()
  class UserService {
    constructor(@inject(Mailer) public readonly mailer: Mailer) {}
  }

  @injectable()
  class UserController {
    constructor(@inject(UserService) public readonly users: UserService) {}
  }

  it("keeps the original first line", () => {
    const container = new Container();
    container.bind(UserService).toSelf();

    const error = thrownBy(() => container.get(UserService));

    expect(error.message.split("\n")[0]).toBe(
      "No matching bindings found for serviceIdentifier: Mailer",
    );
  });

  it("says which class asked for it, and where", () => {
    const container = new Container();
    container.bind(UserService).toSelf();

    const error = thrownBy(() => container.get(UserService));

    expect(error.message).toContain(
      "Requested by: UserService (constructor argument 0)",
    );
  });

  it("says how to fix it and carries the code", () => {
    const container = new Container();
    container.bind(UserService).toSelf();

    const error = thrownBy(() => container.get(UserService));

    expect(error).toBeInstanceOf(FrameworkError);
    expect(error.code).toBe("EXP1001");
    expect(error.message).toContain("Fix: add @provide(Mailer)");
    expect(error.message).toContain("Code: EXP1001");
  });

  it("shows the dependency chain when it is longer than one step", () => {
    const container = new Container();
    container.bind(UserController).toSelf();
    container.bind(UserService).toSelf();

    const error = thrownBy(() => container.get(UserController));

    expect(error.message).toContain(
      "Dependency chain: UserController --> UserService --> Mailer",
    );
    expect(error.message).toContain(
      "Requested by: UserService (constructor argument 0)",
    );
  });

  it("lists a class once when it takes two resolution steps", () => {
    // A controller is looked up by a shared token and then built as
    // itself, which puts the same class in the chain twice in a row.
    const CONTROLLER = Symbol.for("Controller");
    const container = new Container();
    container.bind(UserService).toSelf();
    container.bind(UserController).toSelf();
    container.bind(CONTROLLER).to(UserController as never);

    const error = thrownBy(() => container.get(CONTROLLER));

    expect(error.message).toContain(
      "Dependency chain: UserController --> UserService --> Mailer",
    );
  });

  it("leaves the chain out when the requester line already says it", () => {
    const container = new Container();
    container.bind(UserService).toSelf();

    const error = thrownBy(() => container.get(UserService));

    expect(error.message).not.toContain("Dependency chain:");
  });

  it("names a property injection site", () => {
    @injectable()
    class ReportService {
      @inject(Mailer) public mailer!: Mailer;
    }
    const container = new Container();
    container.bind(ReportService).toSelf();

    const error = thrownBy(() => container.get(ReportService));

    expect(error.message).toContain(
      'Requested by: ReportService (property "mailer")',
    );
  });

  it("describes a direct lookup when no class asked", () => {
    const container = new Container();

    const error = thrownBy(() => container.get(Mailer));

    expect(error.message).toContain("Requested by: a direct container lookup");
    expect(error.code).toBe("EXP1001");
  });

  it("words the fix for a token that is not a class", () => {
    const TOKEN = Symbol.for("PaymentGateway");
    @injectable()
    class Checkout {
      constructor(@inject(TOKEN) public readonly gateway: unknown) {}
    }
    const container = new Container();
    container.bind(Checkout).toSelf();

    const error = thrownBy(() => container.get(Checkout));

    expect(error.message).toContain(
      "No matching bindings found for serviceIdentifier: Symbol(PaymentGateway)",
    );
    expect(error.message).toContain(
      "Fix: put @provide(Symbol(PaymentGateway)) on the class that implements it",
    );
  });
});

describe("a constructor parameter the container cannot type", () => {
  @injectable()
  class Clock {}

  it("explains a build that emitted no decorator metadata", () => {
    // Declared without decorators, so the compiler emits no parameter
    // types for it: the same situation as a build under tsx or esbuild.
    class Scheduler {
      constructor(public readonly clock: Clock) {}
    }
    decorate(injectable(), Scheduler);
    const container = new Container();
    container.bind(Clock).toSelf();
    container.bind(Scheduler).toSelf();

    const error = thrownBy(() => container.get(Scheduler));

    expect(error.message.split("\n")[0]).toBe(
      "Missing required @inject or @multiInject annotation in: argument 0 in class Scheduler.",
    );
    expect(error.code).toBe("EXP1002");
    expect(error.message).toContain("does not emit decorator metadata");
    expect(error.message).toContain(
      "Fix: add @inject(<Type or token>) to argument 0 of the Scheduler constructor.",
    );
  });

  it("explains a type that has no runtime value", () => {
    interface Notifier {
      notify(): void;
    }
    @injectable()
    class Alerts {
      constructor(public readonly notifier: Notifier) {}
    }
    const container = new Container();
    container.bind(Alerts).toSelf();

    const error = thrownBy(() => container.get(Alerts));

    expect(error.code).toBe("EXP1002");
    expect(error.message).toContain("has no runtime value to look up");
    expect(error.message).not.toContain("does not emit decorator metadata");
  });
});

describe("a provider that extends a class without a decorator", () => {
  // What a library's build leaves of its class: a short name.
  const { r: LRUCache } = {
    r: class r {
      constructor(public readonly options: { max: number }) {}
    },
  };

  @injectable()
  class CacheStore extends LRUCache {
    constructor() {
      super({ max: 5 });
    }
  }

  function get(provider: new (...args: Array<never>) => unknown): unknown {
    const container = new Container();
    container.bind(provider).toSelf();
    return container.get(provider);
  }

  it("names the provider first and the class it extends second", () => {
    const error = thrownBy(() => get(CacheStore));

    expect(error).toBeInstanceOf(FrameworkError);
    expect(error.code).toBe("EXP1002");
    expect(error.message.split("\n")[0]).toBe(
      "CacheStore extends r, which the container cannot read. " +
        "Missing required @injectable annotation in: r.",
    );
  });

  it("says who asked, why, and the fix for both origins of the class", () => {
    @injectable()
    class Reports {
      constructor(@inject(CacheStore) public readonly cache: CacheStore) {}
    }
    const container = new Container();
    container.bind(CacheStore).toSelf();
    container.bind(Reports).toSelf();

    const { details } = thrownBy(() => container.get(Reports));

    expect(details.requestedBy).toBe("Reports (constructor argument 0)");
    expect(details.why).toContain('the class after "extends" in CacheStore');
    expect(details.fix).toBe(
      "if r is your own class, add @injectable() to it and @unmanaged() to each constructor parameter that super() fills. " +
        "If it comes from a library, hold it in a field of CacheStore (private readonly inner = new r(...)) instead of extending it.",
    );
  });

  it("names who asked for one of many", () => {
    const STORE = Symbol.for("Store");
    @injectable()
    class Stores {
      constructor(@inject(STORE) public readonly store: unknown) {}
    }
    const container = new Container();
    container.bind(STORE).to(CacheStore);
    container.bind(Stores).toSelf();

    expect(thrownBy(() => container.get(Stores)).details.requestedBy).toBe(
      "Stores (constructor argument 0)",
    );
    expect(thrownBy(() => container.getAll(STORE)).details.requestedBy).toBe(
      "a direct container lookup",
    );
  });

  it("points at the class in the middle that has the extends", () => {
    class Plain {}
    @injectable()
    class Middle extends Plain {}
    @injectable()
    class Last extends Middle {}

    const error = thrownBy(() => get(Last));

    expect(error.message).toContain("Last extends Plain, which");
    expect(error.details.why).toContain('after "extends" in Middle');
    expect(error.details.fix).toContain("in a field of Middle");
    // No constructor parameters, so nothing to mark.
    expect(error.details.fix).not.toContain("@unmanaged()");
  });

  it("does not print the source of a class without a name", () => {
    @injectable()
    class Derived extends class {
      public secret = 1;
    } {}

    const error = thrownBy(() => get(Derived));

    expect(error.message).toContain("Derived extends <anonymous>, which");
    expect(error.message).not.toContain("secret");
  });

  it("works after each fix it names", () => {
    @injectable()
    class Base {
      constructor(@unmanaged() public readonly size: number) {}
    }
    @injectable()
    class Extending extends Base {
      constructor() {
        super(5);
      }
    }
    @injectable()
    class Holding {
      public readonly inner = new LRUCache({ max: 5 });
    }

    expect((get(Extending) as Extending).size).toBe(5);
    expect((get(Holding) as Holding).inner.options.max).toBe(5);
  });

  it("still accepts what it accepted before", () => {
    @injectable()
    class Decorated {}
    class Between extends Decorated {}
    @injectable()
    class Last extends Between {}

    expect(get(Last)).toBeInstanceOf(Last);
    // Neither has a decorator of its own, and inherits one.
    expect(get(Between)).toBeInstanceOf(Between);

    const container = new Container({ skipBaseClassChecks: true });
    container.bind(CacheStore).toSelf();
    expect(container.get(CacheStore).options.max).toBe(5);
  });
});

describe("a bound class without a decorator", () => {
  it("names the class and the decorator to add", () => {
    class Clock {}
    const container = new Container();
    container.bind(Clock).toSelf();

    const error = thrownBy(() => container.get(Clock));

    expect(error.message.split("\n")[0]).toBe(
      "Missing required @injectable annotation in: Clock.",
    );
    expect(error.code).toBe("EXP1002");
    expect(error.details.requestedBy).toBe("a direct container lookup");
    expect(error.details.why).toContain("Clock is bound");
    expect(error.details.fix).toBe("add @injectable() to the Clock class.");
  });
});

describe("a property that does not say what to inject", () => {
  it("names the property and the class that declares it", () => {
    @injectable()
    class Base {
      @named("utc") public clock!: unknown;
    }
    @injectable()
    class Middle extends Base {}
    @injectable()
    class Reports extends Middle {}
    const container = new Container();
    container.bind(Reports).toSelf();

    const error = thrownBy(() => container.get(Reports));

    expect(error.message.split("\n")[0]).toBe(
      "Missing required @injectable annotation in: for property clock in class Reports.",
    );
    expect(error.code).toBe("EXP1002");
    expect(error.details.requestedBy).toBe("a direct container lookup");
    expect(error.details.fix).toBe(
      "add @inject(<Type or token>) to property clock of the Base class.",
    );
  });

  it("names a symbol property, and a base class next to decorated ones", () => {
    const CLOCK = Symbol("clock");
    @injectable()
    class Clock {}
    @injectable()
    class Base {
      @named("utc") public [CLOCK]!: unknown;
    }
    @injectable()
    class Reports extends Base {
      @inject(Clock) public other!: Clock;
    }
    const container = new Container();
    container.bind(Clock).toSelf();
    container.bind(Reports).toSelf();

    expect(thrownBy(() => container.get(Reports)).details.fix).toBe(
      "add @inject(<Type or token>) to property Symbol(clock) of the Base class.",
    );
  });
});
