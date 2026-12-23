// A misspelled option stops the start. The compiler refuses most of them
// too (types.spec.ts), so the names here are put in behind its back: what
// `npm run dev`, `expressots check` and JavaScript let through.

import { FrameworkError } from "../diagnostics/framework-error";
import {
  DELETE,
  GET,
  controller,
  createApp,
  createModule,
  defineController,
  defineRoles,
  type App,
  type Authenticator,
  type CreateAppOptions,
  type Identity,
  type ModuleRecord,
} from "./index";
import { checkNames } from "./option-names";

const Roles = defineRoles(["admin"] as const);

class HeaderAuth implements Authenticator {
  authenticate(request: Request): Identity | undefined {
    return request.headers.has("authorization") ? { details: {} } : undefined;
  }
}

/** Options as they reach the framework when nothing has checked their types. */
const untyped = (options: Record<string, unknown>): object => options;

/** The error `run` throws. */
function refusal(run: () => unknown): FrameworkError {
  try {
    run();
  } catch (error) {
    if (error instanceof FrameworkError) return error;
    throw error;
  }
  throw new Error("nothing was refused");
}

const start = (root: ModuleRecord, options: CreateAppOptions = {}): App =>
  createApp(root, { prefix: "/api", authenticate: HeaderAuth, ...options });

describe("an unknown option stops the start (EXP4006)", () => {
  it("on a decorated route, before the route could be open to everyone", () => {
    @controller("/invoice")
    class Invoices {
      @DELETE("/:id", untyped({ guard: [Roles.require("admin")] }))
      remove(): void {}
    }
    const error = refusal(() => start(createModule([Invoices])));
    expect(error.code).toBe("EXP4006");
    expect(error.message).toBe(
      'DELETE /api/invoice/:id (Invoices.remove) has no option "guard".\n' +
        "  Requested by: DELETE /api/invoice/:id (Invoices.remove)\n" +
        "  Fix: Did you mean guards? The options are body, params, query, headers, status, middleware, maxBodySize, guards, interceptors, public.\n" +
        "  Code: EXP4006",
    );
  });

  it("on a route written as data", () => {
    const Data = defineController("/data", {
      name: "Data",
      routes: (route) => ({
        list: route.GET("/", untyped({ maxBody: 1 }), () => []),
      }),
    });
    const error = refusal(() => start(createModule([Data])));
    expect(error.message).toContain(
      'GET /api/data (Data.list) has no option "maxBody".',
    );
    expect(error.details.fix).toContain("Did you mean maxBodySize?");
  });

  it("on @controller()", () => {
    @controller("/", untyped({ guard: [Roles.require("admin")] }))
    class Open {
      @GET("/")
      get(): void {}
    }
    const error = refusal(() => start(createModule([Open])));
    expect(error).toMatchObject({
      code: "EXP4006",
      details: {
        requestedBy: "@controller() on Open",
        fix: "Did you mean guards? The options are scope, guards, interceptors.",
      },
    });
  });

  it("on defineController() itself", () => {
    const Open = defineController("/", {
      name: "Open",
      ...untyped({ guard: [Roles.require("admin")] }),
      routes: (route) => ({ get: route.GET("/", {}, () => null) }),
    });
    const error = refusal(() => start(createModule([Open])));
    expect(error.message).toContain('Open has no option "guard".');
    expect(error.details.fix).toContain("Did you mean guards?");
  });

  it("on createApp(), before anything is made", () => {
    let made = 0;
    class Counted {
      readonly at = ++made;
    }
    const root = createModule([
      { provide: Counted, useClass: Counted, scope: "application" },
    ]);
    const error = refusal(() =>
      start(root, untyped({ authenticator: HeaderAuth })),
    );
    expect(error.message).toContain(
      'createApp() has no option "authenticator".',
    );
    expect(error.details.fix).toContain("Did you mean authenticate?");
    expect(made).toBe(0);
  });

  it("whatever its value, and shows no value", () => {
    const root = createModule([]);
    expect(refusal(() => start(root, untyped({ guard: undefined }))).code).toBe(
      "EXP4006",
    );
    expect(
      refusal(() => start(root, untyped({ secret: "hunter2" }))).message,
    ).not.toContain("hunter2");
  });

  it("also for a name every object inherits", () => {
    expect(
      refusal(() => start(createModule([]), untyped({ toString: 1 }))).code,
    ).toBe("EXP4006");
  });
});

describe("known options", () => {
  it("are all accepted, in the four places, in a const and spread in", async () => {
    const shared = { guards: [Roles.require("admin")], interceptors: [] };
    const all = {
      ...shared,
      status: 200,
      maxBodySize: 10,
      middleware: [],
      public: false,
      body: undefined,
      params: undefined,
      query: undefined,
      headers: undefined,
    };
    class Clock {
      readonly now = 1;
    }
    @controller("/a", { ...shared, scope: "request" })
    class A {
      @GET("/", all)
      get(): void {}
    }
    const B = defineController("/b", {
      ...shared,
      name: "B",
      scope: "application",
      deps: { clock: Clock },
      routes: (route) => ({ get: route.GET("/", all, () => null) }),
    });
    const app = start(
      createModule([
        A,
        B,
        { provide: Clock, useClass: Clock, scope: "application" },
      ]),
      {
        ...shared,
        environment: "test",
        maxBodySize: 100,
        middleware: [],
        overrides: [],
      },
    );
    expect(app.routes()).toHaveLength(2);
    const response = await app.handler(new Request("https://app.test/api/a"));
    expect(response.status).toBe(401);
  });
});

describe("the nearest name", () => {
  const known = [
    "body",
    "params",
    "status",
    "middleware",
    "maxBodySize",
    "guards",
    "interceptors",
    "public",
  ] as const;
  type Known = { [K in (typeof known)[number]]?: unknown };
  const fixFor = (name: string): string | undefined =>
    refusal(() => checkNames<Known, keyof Known>({ [name]: 1 }, known, "x"))
      .details.fix;

  it.each([
    ["guard", "guards"],
    ["gaurds", "guards"],
    ["gards", "guards"],
    ["param", "params"],
    ["publik", "public"],
    ["interceptor", "interceptors"],
    ["middlewares", "middleware"],
    ["maxBody", "maxBodySize"],
    ["statusCode", "status"],
  ])("for %s is %s", (name, near) => {
    expect(fixFor(name)).toMatch(new RegExp(`^Did you mean ${near}\\? The`));
  });

  it.each([["id"], ["port"], ["path"], ["roles"], ["cors"], [""]])(
    "is not guessed for %j: the fix lists the names",
    (name) => {
      expect(fixFor(name)).toBe(`The options are ${known.join(", ")}.`);
    },
  );
});

// A new option that is not in its list does not compile, nor does a name
// the options do not have.
export const listsAreWhole = (): void => {
  interface Options {
    one?: number;
    two?: number;
  }
  const options: Options = {};
  checkNames(options, ["one", "two"] as const, "x");
  // @ts-expect-error `two` is missing
  checkNames(options, ["one"] as const, "x");
  // @ts-expect-error `three` is no option
  checkNames(options, ["one", "two", "three"] as const, "x");
};
