// What the container says when it cannot build something.
//
// These are the two wiring mistakes people and coding agents make most:
// asking for a dependency nothing provides, and leaving a constructor
// parameter without a type the container can read. The message has to say
// who asked and what to change.

import "reflect-metadata";
import { FrameworkError } from "../../diagnostics/framework-error";
import { Container, decorate, inject, injectable } from "../inversify";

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
