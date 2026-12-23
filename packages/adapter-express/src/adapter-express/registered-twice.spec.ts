// A class that two decorators register: `@provide(X) @controller("/x")`.
//
// `@controller()` already registers the class. The second decorator used to
// stop the application with a message about a decorator nobody wrote.

import "reflect-metadata";
import {
  FrameworkError,
  injectable,
  provide,
  provideInScope,
  Provider,
  provideSingleton,
  provideTransient,
} from "@expressots/core";
import * as ts from "typescript";
import { compileApplication, runApplication } from "../../test/support/run-application";
import { controller } from "./express-utils/decorators";

type Decorator = (target: any) => unknown;

/** Decorates a class, the last decorator given first, as TypeScript does. */
function failure(...decorators: Array<(target: any) => Decorator>): FrameworkError {
  class Users {}
  try {
    for (const decorator of decorators.reverse()) decorator(Users)(Users);
  } catch (error) {
    expect(error).toBeInstanceOf(FrameworkError);
    return error as FrameworkError;
  }
  throw new Error("nothing was thrown");
}

const asController = (): Decorator => controller("/users") as Decorator;
const TOKEN = Symbol("Users");
const LASTS = " What must last between requests goes in a class of its own with @provideSingleton.";

describe("a class registered by two decorators (EXP4009)", () => {
  it.each<[string, (target: any) => Decorator, string]>([
    ["@provide(Users)", (target) => provide(target), ""],
    ["@provideSingleton(Users)", (target) => provideSingleton(target), LASTS],
    ["@provideTransient(Symbol(Users))", () => provideTransient(TOKEN), ""],
    ['@provideInScope("users")', () => provideInScope("users", "tenant"), ""],
    ["@Provider()", () => Provider() as Decorator, ""],
  ])("says to remove %s from a controller, in either order", (written, decorator, more) => {
    const fix = `remove ${written}: @controller() registers it.${more}`;

    for (const error of [failure(decorator, asController), failure(asController, decorator)]) {
      expect(error.code).toBe("EXP4009");
      expect(error.message).toMatch(/^Users is registered twice, by @/);
      expect(error.message).toContain(written);
      expect(error.details).toMatchObject({ requestedBy: "Users", fix });
    }
  });

  it.each<[string, (target: any) => Decorator]>([
    ["@provide", (target) => provide(target)],
    ["@provideSingleton", (target) => provideSingleton(target)],
    ["@provideTransient", (target) => provideTransient(target)],
  ])("says to keep one of @provide and %s", (_name, decorator) => {
    const error = failure(decorator, (target) => provide(target));

    expect(error.code).toBe("EXP4009");
    expect(error.details.fix).toMatch(/^keep the one with the scope you want/);
  });

  it("says to remove an @injectable() that a decorator makes needless", () => {
    expect(failure(asController, injectable as () => Decorator).details.fix).toBe(
      "remove @injectable(): @controller() registers the class.",
    );
  });

  it("names two @controller() on one class", () => {
    expect(failure(asController, asController).details.fix).toBe(
      "keep one of them, with one path.",
    );
  });

  it("lets a subclass be registered beside its parent", () => {
    class Parent {}
    class Child extends Parent {}
    provide(Parent)(Parent);

    expect(() => (asController() as Decorator)(Child)).not.toThrow();
  });
});

describe("a check run of an application with such a class", () => {
  it("reports the code and the fix, though the file never finished loading", () => {
    const source = `
import { AppExpress, controller, Get } from "@expressots/adapter-express";
import { bootstrap, provide } from "@expressots/core";

@provide(UserController)
@controller("/users")
class UserController {
  @Get("/") list() { return []; }
}

class App extends AppExpress {}
bootstrap(App);
`;
    const run = runApplication({
      files: { "main.cjs": compileApplication(source, ts.ModuleKind.CommonJS) },
      command: ["main.cjs"],
      env: { EXPRESSOTS_CHECK: "1", EXPRESSOTS_CHECK_RESULT: "results.json" },
    });

    expect(run.status).toBe(1);
    expect(run.stderr).toContain("Code: EXP4009");
    expect(run.results).toMatchObject({
      ok: false,
      error: {
        code: "EXP4009",
        requestedBy: "UserController",
        fix: "remove @provide(UserController): @controller() registers it.",
      },
    });
  }, 90_000);
});
