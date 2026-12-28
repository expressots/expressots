// `createApp(modules, { authenticate })`: what a class may give, what the
// answers say, and that nothing but a class is taken. A plain function, which
// 4.6.1 and 4.6.2 took, stops the start and is never called.
// Runs in both decorator modes.

import type { AddressInfo } from "node:net";
import { serve } from "@expressots/micro/node";
import ts from "typescript";
import {
  GET,
  controller,
  createApp,
  defineController,
  createModule,
  inject,
  provideSingleton,
  requireAuth,
  AppError,
  StatusCode,
  type Authenticator,
  type CreateAppOptions,
  type Identity,
  type ModuleRecord,
  type Principal,
} from "./index";

type Authenticate = Authenticator["authenticate"];
type Account = { name: string };
const ADA: Identity<Account> = { details: { name: "Ada" }, roles: ["admin"] };

@controller("/me")
class Me {
  @GET("/", { guards: [requireAuth<Account>()] })
  read({ principal }: { principal: Principal<Account> }): unknown {
    return { name: principal.details.name, admin: principal.isInRole("admin") };
  }
}

@controller("/open")
class Open {
  @GET("/")
  read(): string {
    return "open";
  }
}

const start = (authenticate: unknown, options: CreateAppOptions = {}) =>
  createApp([createModule([Me], { name: "Root" })], {
    ...options,
    authenticate: authenticate as new () => Authenticator,
  });
const ask = (app: ReturnType<typeof start>, key?: string, env?: unknown) =>
  app.handler(
    new Request("https://app.test/me", {
      headers: key ? { "x-key": key } : {},
    }),
    env,
  );
const byKey = (request: Request): Identity<Account> | undefined =>
  request.headers.get("x-key") === "ada" ? ADA : undefined;

/** A class whose authenticate() is this. */
const by = (authenticate: (request: Request, env: unknown) => unknown) =>
  class ByKey {
    authenticate = authenticate;
  };

/** What `start` throws. */
const refusal = (
  authenticate: unknown,
  root?: ModuleRecord,
): { code: string; message: string } => {
  try {
    if (root) createApp([root], { authenticate: authenticate as never });
    else start(authenticate);
  } catch (error) {
    return error as { code: string; message: string };
  }
  throw new Error("createApp() did not throw");
};

/** Runs TypeScript compiled to a target, with `scope` in reach. */
const compiled = (
  source: string,
  target: ts.ScriptTarget,
  scope: Record<string, unknown> = {},
  experimentalDecorators = false,
): unknown => {
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      target,
      module: ts.ModuleKind.None,
      experimentalDecorators,
    },
  });
  return new Function(...Object.keys(scope), `${outputText}\nreturn Auth;`)(
    ...Object.values(scope),
  );
};

describe("what authenticate() gives", () => {
  beforeEach(() => {
    jest.spyOn(console, "error").mockImplementation(() => undefined);
  });
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it.each([undefined, null, true, "ada", 1, Promise.resolve(true)])(
    "takes %p as no caller",
    async (result) => {
      const answer = await ask(start(by(() => result)), "ada");
      expect(answer.status).toBe(401);
    },
  );

  describe("a result without details, or an error", () => {
    const CODE = "EXP4016";
    let logged: Array<unknown>;
    beforeEach(() => {
      logged = [];
      jest.spyOn(console, "error").mockImplementation((...args) => {
        logged.push(...args);
      });
    });
    afterEach(() => jest.restoreAllMocks());

    class Account {
      name = "Ada";
    }
    const library = (value: unknown) => ({
      then: (done: (value: unknown) => void) => done(value),
    });
    it.each([
      ["{}", {}],
      ["roles alone", { roles: ["admin"] }],
      ["an array", []],
      ["a Response", new Response("no")],
      ["an object of the application's own", new Account()],
      ["a promise of one", Promise.resolve({ id: 1 })],
      ["details nobody awaited", { details: Promise.resolve({ id: 1 }) }],
      [
        "a promise of details nobody awaited",
        Promise.resolve({ details: Promise.resolve(undefined) }),
      ],
      ["another library's promise as details", { details: library({ id: 1 }) }],
      ["another library's promise of one", library({ id: 1 })],
      ["an AppError", new AppError("Suspended", 403)],
      [
        "an AppError with details",
        new AppError("Suspended", 403, { details: { name: "Ada" } }),
      ],
      ["an Error", new Error("Suspended")],
      ["a promise of an AppError", Promise.resolve(new AppError("Suspended"))],
      [
        "another library's promise of an AppError",
        library(new AppError("Suspended", 403)),
      ],
    ])("%s is refused with a 500 that logs EXP4016", async (_, result) => {
      const app = start(
        by(() => result),
        { environment: "production" },
      );
      const answer = await ask(app, "ada");
      expect(answer.status).toBe(500);
      expect(await answer.text()).not.toMatch(/details|byKey|Ada|Suspended/i);
      const line = JSON.parse(String(logged[0])) as {
        error: { name: string; message: string };
      };
      expect(logged).toHaveLength(1);
      expect(line.error.name).toBe("FrameworkError");
      expect(line.error.message).toBe(
        "ByKey gave no caller.\n" +
          "  Requested by: ByKey\n" +
          "  Why: it is an Error or has no details.\n" +
          "  Fix: Return { details, roles } or undefined.\n" +
          `  Code: ${CODE}`,
      );
    });

    it("logs nothing else when such details reject later", async () => {
      const app = start(
        by(() => {
          const details = Promise.reject(new Error("no such account"));
          details.catch(() => undefined);
          return { details };
        }),
      );
      expect((await ask(app, "ada")).status).toBe(500);
    });

    it("runs no guard after it, also not one that asks for no caller", async () => {
      const seen = jest.fn(() => true);
      const app = createApp([createModule([Me])], {
        authenticate: by(() => ({})) as new () => Authenticator,
        guards: [{ name: "open", check: seen }],
      });
      expect((await ask(app, "ada")).status).toBe(500);
      expect(seen).not.toHaveBeenCalled();
    });

    it("is a caller when details is there, whatever it holds", async () => {
      class Lazy {
        get details() {
          return undefined;
        }
      }
      @controller("/me")
      class Who {
        @GET("/", { guards: [requireAuth()] })
        read({ principal }: { principal: Principal }): unknown {
          return { given: principal.details ?? "nothing" };
        }
      }
      for (const result of [
        { details: undefined },
        { details: null },
        new Lazy(),
        Promise.resolve({ details: undefined }),
      ]) {
        const app = createApp([createModule([Who])], {
          authenticate: by(() => result) as new () => Authenticator,
        });
        const answer = await ask(app);
        expect(answer.status).toBe(200);
        expect(await answer.json()).toEqual({ given: "nothing" });
      }
      expect(logged).toEqual([]);
    });
  });

  it.each([
    [new AppError("Suspended", StatusCode.Forbidden), 403],
    [new Error("the user store is down"), 500],
  ])("answers %s, thrown or in a promise", async (error, status) => {
    const answers = await Promise.all(
      [
        () => {
          throw error;
        },
        () => Promise.reject(error),
      ].map(async (authenticate) => {
        const answer = await ask(
          start(by(authenticate), { environment: "production" }),
          "ada",
        );
        const { timestamp: _, ...body } = await answer.json();
        return { status: answer.status, body };
      }),
    );
    expect(answers[0].status).toBe(status);
    expect(answers[1]).toEqual(answers[0]);
  });

  it("gets the request and the env, once per request and only on guarded routes", async () => {
    const seen: Array<unknown> = [];
    const app = createApp<{ KEY: string }>([createModule([Me, Open])], {
      authenticate: by((request, env) => {
        seen.push([new URL(request.url).pathname, env]);
        return ADA;
      }) as new () => Authenticator,
    });
    expect(seen).toEqual([]);
    const get = (path: string) =>
      app.handler(new Request(`https://app.test${path}`), { KEY: "k" });
    await get("/open");
    expect(seen).toEqual([]);
    await get("/me");
    expect(seen).toEqual([["/me", { KEY: "k" }]]);
  });

  it("is named in describe(), as a provider of createApp()", () => {
    expect(start(by(byKey)).describe()).toMatchObject({
      authenticator: "ByKey",
      scheme: "Bearer",
      providers: expect.arrayContaining([
        {
          token: "ByKey",
          kind: "class",
          scope: "application",
          module: "createApp",
        },
      ]),
    });
  });

  it("is named in the warning about roles that are no array, which count as none", async () => {
    const warn = jest.spyOn(console, "warn").mockImplementation();
    const given = by(() => ({ details: ADA.details, roles: "admin" }));
    const app = start(given, { environment: "development" });
    const answer = await ask(app, "ada");
    expect(await answer.json()).toEqual({ name: "Ada", admin: false });
    expect(warn.mock.calls).toEqual([
      [
        "[expressots] ByKey gave roles that are no array.\n  Fix: return an array.",
      ],
    ]);
  });
});

describe("a 401 that is thrown", () => {
  const expired = () => new AppError("The session has expired.", 401);
  class Basic {
    scheme = 'Basic realm="app"';
    authenticate(): Identity<Account> {
      throw expired();
    }
  }
  const told = (response: Response) => [
    response.status,
    response.headers.get("www-authenticate"),
    response.headers.get("cache-control"),
    response.headers.get("content-type"),
  ];

  it.each([
    [
      "at once",
      by(() => {
        throw expired();
      }),
      "Bearer",
    ],
    ["in a promise", by(() => Promise.reject(expired())), "Bearer"],
    ["by a class with a scheme", Basic, 'Basic realm="app"'],
  ])(
    "by authenticate() %s has the headers of the others",
    async (_, authenticate, scheme) => {
      const answer = await ask(start(authenticate));
      expect(told(answer)).toEqual([
        401,
        scheme,
        "no-store",
        "application/problem+json",
      ]);
      expect(await answer.json()).toMatchObject({
        detail: "The session has expired.",
        instance: "/me",
      });
    },
  );

  it("by a guard has them too, a 403 only no-store, and another status neither", async () => {
    for (const [status, headers] of [
      [401, ["Bearer", "no-store"]],
      [403, [null, "no-store"]],
      [404, [null, null]],
    ] as const) {
      const app = start(
        by(() => ADA),
        {
          guards: [
            {
              name: "throws",
              check: () => {
                throw new AppError("No.", status);
              },
            },
          ],
        },
      );
      expect(told(await ask(app)).slice(0, 3)).toEqual([status, ...headers]);
    }
  });

  it("names no scheme in an application that authenticates nobody, and no cache keeps it", async () => {
    const Login = defineController("/me", {
      name: "Login",
      routes: (route) => ({
        read: route.GET("/", {}, () => {
          throw expired();
        }),
      }),
    });
    const answer = await ask(
      createApp(createModule([Login])) as ReturnType<typeof start>,
    );
    expect(told(answer).slice(0, 3)).toEqual([401, null, "no-store"]);
  });
});

describe("a 403 that is thrown", () => {
  const refuse = (): never => {
    throw new AppError("Not yours", 403);
  };
  @provideSingleton()
  class Orders {
    read(): string {
      return refuse();
    }
    async readLater(): Promise<string> {
      return refuse();
    }
  }
  @controller("/orders")
  class OrderRoutes {
    private readonly orders = inject(Orders);
    @GET("/handler")
    handler(): string {
      return refuse();
    }
    @GET("/service")
    service(): string {
      return this.orders.read();
    }
    @GET("/service-later")
    serviceLater(): Promise<string> {
      return this.orders.readLater();
    }
    @GET("/middleware", { middleware: [refuse] })
    middleware(): string {
      return "ok";
    }
    @GET("/middleware-later", { middleware: [async () => refuse()] })
    middlewareLater(): string {
      return "ok";
    }
    @GET("/guard", { guards: [{ name: "Owner", check: refuse }] })
    guard(): string {
      return "ok";
    }
    @GET("/guard-later", {
      guards: [{ name: "OwnerLater", check: async () => refuse() }],
    })
    guardLater(): string {
      return "ok";
    }
    @GET("/own")
    own(): Response {
      return new Response("Not yours", {
        status: 403,
        headers: { "cache-control": "private, max-age=5" },
      });
    }
  }
  const app = createApp(createModule([OrderRoutes, Orders]), {
    authenticate: by(() => ADA) as never,
  });
  const PLACES =
    "handler service service-later middleware middleware-later guard guard-later";

  it("is kept by no cache and names no scheme, wherever it is thrown", async () => {
    const server = await serve(app, {
      port: 0,
      hostname: "127.0.0.1",
      studio: false,
    });
    const { port } = server.address() as AddressInfo;
    try {
      for (const place of PLACES.split(" ")) {
        const path = `/orders/${place}`;
        for (const answer of [
          await app.handler(new Request(`https://app.test${path}`)),
          await fetch(`http://127.0.0.1:${port}${path}`),
        ]) {
          const { headers, status } = answer;
          expect([
            place,
            status,
            headers.get("cache-control"),
            headers.get("www-authenticate"),
          ]).toEqual([place, 403, "no-store", null]);
          expect((await answer.json()).detail).toBe("Not yours");
        }
      }
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it("leaves the Cache-Control of the application's own response", async () => {
    const answer = await app.handler(
      new Request("https://app.test/orders/own"),
    );
    expect(answer.status).toBe(403);
    expect(answer.headers.get("cache-control")).toBe("private, max-age=5");
  });
});

describe("what authenticate is", () => {
  const ES5 = ts.ScriptTarget.ES5;
  const METHOD = `class Auth {
    authenticate(request) { return byKey(request); }
  }`;
  const FIELD = `class Auth {
    authenticate = (request) => byKey(request);
  }`;
  const DEFAULT = `class Auth {
    constructor(key = "ada") { this.key = key; }
    authenticate(request) { return request.headers.get("x-key") === this.key ? byKey(request) : undefined; }
  }`;
  const EXTENDS = `class Base { authenticate(request) { return byKey(request); } }
  class Auth extends Base {}`;
  const EMPTY = "class Auth {}";
  const OTHER = "class Auth { check(request) { return byKey(request); } }";

  const works = async (given: unknown): Promise<void> => {
    const app = start(given);
    expect((await ask(app, "ada")).status).toBe(200);
    expect((await ask(app, "wrong")).status).toBe(401);
    expect((await ask(app)).status).toBe(401);
  };
  const stops = (given: unknown): void => {
    const { code, message } = refusal(given);
    expect(code).toBe("EXP1007");
    expect(message.split("\n")).toEqual([
      "createApp() has an authenticate that is no class.",
      "  Requested by: createApp()",
      "  Why: a guard asks who is calling.",
      "  Fix: Pass a @provideSingleton() class, not an instance, with authenticate(request).",
      "  Code: EXP1007",
    ]);
    // A route without guards makes no difference.
    expect(refusal(given, createModule([Open])).message).toBe(message);
  };

  it("creates one with and without a decorator, whatever has the method", async () => {
    @provideSingleton()
    class Marked {
      authenticate = byKey;
    }
    class Method {
      authenticate(request: Request) {
        return byKey(request);
      }
    }
    class Field {
      authenticate = byKey;
    }
    class Child extends Method {}
    for (const given of [
      Marked,
      Method,
      Field,
      Child,
      class {
        authenticate = byKey;
      },
    ])
      await works(given);
  });

  it.each([ts.ScriptTarget.ES2015, ts.ScriptTarget.ES2022])(
    "creates one compiled to target %i",
    async (target) => {
      for (const source of [METHOD, FIELD, DEFAULT, EXTENDS])
        await works(compiled(source, target, { byKey }));
    },
  );

  it("creates one compiled to an ES5 function, by the method on its prototype", async () => {
    for (const source of [METHOD, DEFAULT, EXTENDS])
      await works(compiled(source, ES5, { byKey }));
  });

  it.each([true, false])(
    "creates one compiled to an ES5 function by its decorator (legacy: %p)",
    async (legacy) => {
      for (const source of [METHOD, FIELD])
        await works(
          compiled(
            `@provideSingleton() ${source}`,
            ES5,
            { byKey, provideSingleton },
            legacy,
          ),
        );
    },
  );

  it("creates one a module lists or a test overrides", async () => {
    const Listed = compiled(FIELD, ES5, { byKey }) as new () => Authenticator;
    const app = createApp([createModule([Me, Listed])], {
      authenticate: Listed,
      overrides: [{ provide: Listed, useClass: Listed, scope: "application" }],
    });
    expect((await ask(app, "ada")).status).toBe(200);
  });

  it("stops the start for a class that nothing tells from a function", () => {
    // An ES5 class whose method is a field, with no decorator.
    stops(compiled(FIELD, ES5, { byKey }));
    class Auth {
      authenticate = byKey;
    }
    stops(Auth.bind(undefined));
  });

  it("stops the start for a class with no authenticate(), in every form", () => {
    for (const source of [EMPTY, OTHER]) {
      // Compiled to ES5 it is a function, and nothing says it is more.
      stops(compiled(source, ES5, { byKey }));
      const error = refusal(
        compiled(source, ts.ScriptTarget.ES2022, { byKey }),
      );
      expect(error).toMatchObject({
        code: "EXP4006",
        details: {
          requestedBy: "createApp()",
          why: "it has no authenticate().",
          fix: "Pass an object or a class with authenticate().",
        },
      });
    }
  });

  describe("a plain function, which 4.6.1 and 4.6.2 took", () => {
    let calls = 0;
    const called = (request?: Request) => {
      calls++;
      return request ? byKey(request) : ADA;
    };
    const forms: Array<[string, unknown]> = [
      ["an arrow function", (request: Request) => called(request)],
      ["an arrow function without parameters", () => called()],
      ["an async arrow function", async (request: Request) => called(request)],
      [
        "an arrow function with no name",
        (
          () => () =>
            called()
        )(),
      ],
      // The source of this one starts as a class does.
      [
        "an arrow function of classy",
        compiled(
          "var Auth = classy => called(classy)",
          ts.ScriptTarget.ES2022,
          { called },
        ),
      ],
      [
        "a function",
        function named(request: Request) {
          return called(request);
        },
      ],
      [
        "a function that `new` would take for a class",
        function named() {
          called();
          return { authenticate: byKey };
        },
      ],
      [
        "an async function",
        async function named(request: Request) {
          return called(request);
        },
      ],
      [
        "a generator",
        function* named(request: Request) {
          yield called(request);
        },
      ],
      [
        "a method",
        { authenticate: (request: Request) => called(request) }.authenticate,
      ],
      [
        "a shorthand method",
        {
          authenticate(request: Request) {
            return called(request);
          },
        }.authenticate,
      ],
      ["a bound function", called.bind(undefined)],
      ["a mock function", jest.fn(called)],
      [
        "an arrow function compiled to ES5",
        compiled("var Auth = (request) => called(request);", ES5, { called }),
      ],
    ];

    it.each(forms)("stops the start and is not called: %s", (_name, given) => {
      calls = 0;
      stops(given);
      expect(calls).toBe(0);
    });

    it("is not called where a test replaces it either", async () => {
      calls = 0;
      const old = (request: Request) => called(request);
      const app = start(old, {
        overrides: [{ provide: old as never, useValue: new (by(() => ADA))() }],
      });
      expect((await ask(app)).status).toBe(200);
      expect(calls).toBe(0);
    });
  });

  it("refuses an instance", () => {
    class Auth {
      authenticate = byKey;
    }
    expect(refusal(new Auth()).code).toBe("EXP1007");
  });
});
