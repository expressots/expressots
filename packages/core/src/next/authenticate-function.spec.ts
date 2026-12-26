// `createApp(modules, { authenticate })` with a plain function: it answers as
// a class with the same method does, and a class is never called as one.
// Runs in both decorator modes.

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
    authenticate: authenticate as Authenticate,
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

/** What `start` throws. */
const refusal = (authenticate: unknown): { code: string; message: string } => {
  try {
    start(authenticate);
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

describe("authenticate as a plain function", () => {
  beforeEach(() => {
    jest.spyOn(console, "error").mockImplementation(() => undefined);
  });
  afterEach(() => {
    jest.restoreAllMocks();
  });

  const holder = {
    method: byKey,
    shorthand(request: Request) {
      return byKey(request);
    },
    async later(request: Request) {
      return byKey(request);
    },
  };
  class Keys {
    static one(request: Request) {
      return byKey(request);
    }
    readonly key = "ada";
    readonly field = (request: Request) =>
      request.headers.get("x-key") === this.key ? ADA : undefined;
  }
  const forms: Array<[string, Authenticate]> = [
    ["an arrow function", (request) => byKey(request)],
    ["an async arrow function", async (request) => byKey(request)],
    [
      "a function declaration",
      function named(request) {
        return byKey(request);
      },
    ],
    [
      "an async function",
      async function named(request) {
        return byKey(request);
      },
    ],
    ["a method", holder.shorthand],
    ["an async method", holder.later],
    ["a static method", Keys.one],
    ["an arrow function in a field, with this", new Keys().field],
    [
      "a function with a then that is no Promise",
      (request) =>
        ({
          then: (give: (found: unknown) => void) => give(byKey(request)),
        }) as Promise<undefined>,
    ],
    [
      "an arrow function compiled to ES5",
      compiled("var Auth = (request) => byKey(request);", ts.ScriptTarget.ES5, {
        byKey,
      }) as Authenticate,
    ],
  ];

  it.each(forms)("takes %s", async (_name, authenticate) => {
    const app = start(authenticate);
    const right = await ask(app, "ada");
    expect(right.status).toBe(200);
    expect(await right.json()).toEqual({ name: "Ada", admin: true });
    for (const key of [undefined, "wrong"]) {
      const refused = await ask(app, key);
      expect(refused.status).toBe(401);
      expect(refused.headers.get("www-authenticate")).toBe("Bearer");
      expect(refused.headers.get("cache-control")).toBe("no-store");
      expect(await refused.json()).toMatchObject({ errorCode: "EXP2005" });
    }
  });

  it.each([undefined, null, true, "ada", 1, Promise.resolve(true)])(
    "takes %p as no caller, as from a class",
    async (result) => {
      class Loose {
        authenticate(): unknown {
          return result;
        }
      }
      for (const authenticate of [() => result, Loose])
        expect((await ask(start(authenticate), "ada")).status).toBe(401);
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
      class ByKey {
        authenticate(): unknown {
          return result;
        }
      }
      const byKey = () => result;
      for (const authenticate of [byKey, ByKey]) {
        logged.length = 0;
        const app = start(authenticate, { environment: "production" });
        const answer = await ask(app, "ada");
        expect(answer.status).toBe(500);
        expect(await answer.text()).not.toMatch(/details|byKey|Ada|Suspended/i);
        const line = JSON.parse(String(logged[0])) as {
          error: { name: string; message: string };
        };
        expect(logged).toHaveLength(1);
        expect(line.error.name).toBe("FrameworkError");
        expect(line.error.message).toBe(
          `${authenticate.name} gave an Error or no details.\n` +
            "  Why: that is no caller.\n" +
            "  Fix: Return { details, roles }, or undefined for no caller.\n" +
            `  Code: ${CODE}`,
        );
      }
    });

    it("logs nothing else when such details reject later", async () => {
      const app = start(() => {
        const details = Promise.reject(new Error("no such account"));
        details.catch(() => undefined);
        return { details };
      });
      expect((await ask(app, "ada")).status).toBe(500);
    });

    it("runs no guard after it, also not one that asks for no caller", async () => {
      const seen = jest.fn(() => true);
      const app = createApp([createModule([Me])], {
        authenticate: (() => ({})) as unknown as Authenticate,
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
          authenticate: (() => result) as unknown as Authenticate,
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
  ])("answers %s as it does from a class", async (error, status) => {
    class Failing {
      authenticate(): undefined {
        throw error;
      }
    }
    const answers = await Promise.all(
      [
        () => {
          throw error;
        },
        () => Promise.reject(error),
        Failing,
      ].map(async (authenticate) => {
        const answer = await ask(
          start(authenticate, { environment: "production" }),
          "ada",
        );
        const { timestamp: _, ...body } = await answer.json();
        return { status: answer.status, body };
      }),
    );
    expect(answers[0].status).toBe(status);
    expect(answers[1]).toEqual(answers[0]);
    expect(answers[2]).toEqual(answers[0]);
  });

  it("gets the request and the env, once per request and only on guarded routes", async () => {
    const seen: Array<unknown> = [];
    const app = createApp<{ KEY: string }>([createModule([Me, Open])], {
      authenticate: (request, env) => {
        seen.push([new URL(request.url).pathname, env]);
        return ADA;
      },
    });
    expect(seen).toEqual([]);
    const get = (path: string) =>
      app.handler(new Request(`https://app.test${path}`), { KEY: "k" });
    await get("/open");
    expect(seen).toEqual([]);
    await get("/me");
    expect(seen).toEqual([["/me", { KEY: "k" }]]);
  });

  it("stays named in describe()", () => {
    const authenticate: Authenticate = (request) => byKey(request);
    const byApiKey = authenticate;
    expect(start(byApiKey).describe().authenticator).toBe("authenticate");
    expect(start(byKey).describe()).toMatchObject({
      authenticator: "byKey",
      providers: expect.arrayContaining([
        {
          token: "byKey",
          kind: "value",
          scope: "application",
          module: "createApp",
        },
      ]),
    });
    const nameless = (
      () => (request: Request) =>
        byKey(request)
    )();
    expect(nameless.name).toBe("");
    expect(start(nameless).describe()).toMatchObject({
      authenticator: "authenticate",
      scheme: "Bearer",
    });
  });

  it("is named in the warning about roles that are no array, which count as none", async () => {
    const warn = jest.spyOn(console, "warn").mockImplementation();
    const nameless = (() => () => ({ details: ADA.details, roles: "admin" }))();
    const app = start(nameless, { environment: "development" });
    const answer = await ask(app, "ada");
    expect(await answer.json()).toEqual({ name: "Ada", admin: false });
    expect(warn.mock.calls).toEqual([
      [
        "[expressots] authenticate gave roles that are no array.\n  Fix: return an array.",
      ],
    ]);
  });

  it("keeps overrides, and is itself replaced by one", async () => {
    const nobody = { authenticate: () => undefined };
    const app = start(byKey, {
      overrides: [{ provide: byKey as never, useValue: nobody }],
    });
    expect((await ask(app, "ada")).status).toBe(401);
  });

  it("answers 500 when it calls inject(), with the text the JSDoc names", async () => {
    @provideSingleton()
    class UserRepository {}
    const app = start(() => ({ details: inject(UserRepository) }), {
      environment: "development",
    });
    const answer = await ask(app, "ada");
    expect(answer.status).toBe(500);
    expect(await answer.text()).toContain(
      "inject(UserRepository) was called outside the application.",
    );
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
      () => {
        throw expired();
      },
      "Bearer",
    ],
    ["in a promise", () => Promise.reject(expired()), "Bearer"],
    ["by a class with a scheme", Basic, 'Basic realm="app"'],
  ])(
    "by authenticate %s has the headers of the others",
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

  it("by a guard has them too, and another status has not", async () => {
    for (const [status, headers] of [
      [401, ["Bearer", "no-store"]],
      [403, [null, null]],
    ] as const) {
      const app = start(() => ADA, {
        guards: [
          {
            name: "throws",
            check: () => {
              throw new AppError("No.", status);
            },
          },
        ],
      });
      expect(told(await ask(app)).slice(0, 3)).toEqual([status, ...headers]);
    }
  });

  it("names no scheme in an application that authenticates nobody", async () => {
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
    expect(told(answer).slice(0, 3)).toEqual([401, null, null]);
  });
});

describe("authenticate given a class", () => {
  const ES5 = ts.ScriptTarget.ES5;
  // Each marks a call without `new`: the function path would make one.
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
    expect(message).toContain(
      "GET /me has guards, but createApp() has no authenticate it can use.",
    );
    expect(message).toContain(
      "Fix: Pass authenticate: (request) => ..., or a @provideSingleton() class with authenticate(request).",
    );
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

  it("stops the start, naming the fix, where a constructor could be a function", () => {
    // An ES5 class whose method is a field, with no decorator.
    stops(compiled(FIELD, ES5, { byKey }));
    stops(
      compiled(
        `class Auth {
          constructor(key = "ada") { this.authenticate = (request) => byKey(request); }
        }`,
        ES5,
        { byKey },
      ),
    );
    // As Babel writes one.
    stops(
      new Function(
        "byKey",
        `function check(self, Class) { if (!(self instanceof Class)) throw new TypeError("no new"); }
         return function Auth(key) { check(this, Auth); this.authenticate = byKey; };`,
      )(byKey),
    );
    // One that returns its methods: called, that object would be a caller.
    stops(function Auth() {
      return { authenticate: byKey };
    });
    stops(function Auth() {});
  });

  it("stops the start for a class with no authenticate(), in every form", () => {
    for (const source of [EMPTY, OTHER])
      for (const target of [ES5, ts.ScriptTarget.ES2022])
        stops(compiled(source, target, { byKey }));
  });

  it("stops the start for a bound class, a generator and a mock function", () => {
    class Auth {
      authenticate = byKey;
    }
    stops(Auth.bind(undefined));
    // Its result is an object, which would pass for a caller.
    stops(function* (request: Request) {
      yield byKey(request);
    });
    stops(async function* (request: Request) {
      yield byKey(request);
    });
    stops(
      {
        async *auth(request: Request) {
          yield byKey(request);
        },
      }.auth,
    );
    stops(jest.fn());
  });

  it("runs nothing it is given to find out", () => {
    let ran = 0;
    stops(function () {
      ran++;
    });
    start((_request: Request) => {
      ran++;
    });
    start(function (_request: Request) {
      ran++;
    });
    expect(ran).toBe(0);
  });

  it("refuses an instance", () => {
    class Auth {
      authenticate = byKey;
    }
    expect(refusal(new Auth()).code).toBe("EXP1001");
  });
});
