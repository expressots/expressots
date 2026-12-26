// Step 2 of the v5 core: guards and the principal, interceptors and events.
// Runs in both decorator modes, as next.spec.ts does.

import { z } from "zod";
import { FrameworkError } from "../diagnostics/framework-error";
import {
  AppError,
  DELETE,
  EventEmitter,
  GET,
  POST,
  anyGuards,
  combineGuards,
  controller,
  createApp,
  createModule,
  defineController,
  defineRoles,
  inject,
  on,
  onEvent,
  provide,
  provideSingleton,
  requireAuth,
  requireRoles,
  type Authenticator,
  type EventHandler,
  type Guard,
  type GuardContext,
  type Identity,
  type Interceptor,
  type InterceptorContext,
  type Principal,
} from "./index";

type Account = { id: number; name: string };
const accounts: Record<string, Identity<Account>> = {
  "token-ada": { details: { id: 1, name: "Ada" }, roles: ["admin"] },
  "token-bo": { details: { id: 2, name: "Bo" }, roles: ["editor"] },
};
let authentications = 0;

@provideSingleton()
class TokenAuth implements Authenticator<Account> {
  authenticate(request: Request): Identity<Account> | undefined {
    authentications++;
    const header = request.headers.get("authorization") ?? "";
    return accounts[header.replace(/^Bearer /, "")];
  }
}

const as = (token?: string): RequestInit =>
  token ? { headers: { authorization: `Bearer ${token}` } } : {};
const call = (
  app: { handler: (r: Request) => Promise<Response> },
  path: string,
  init?: RequestInit,
) => app.handler(new Request(`https://app.test${path}`, init));

const UserParams = z.object({ id: z.coerce.number() });
const Roles = defineRoles(["admin", "editor"] as const);

@controller("/users")
class Users {
  @GET("/health", { public: true })
  health(): { ok: boolean } {
    return { ok: true };
  }

  @GET("/me", { guards: [requireAuth<Account>()] })
  me({ principal }: { principal: Principal<Account> }): {
    name: string;
    roles: ReadonlyArray<string>;
  } {
    return { name: principal.details.name, roles: principal.roles };
  }

  @DELETE("/:id", { params: UserParams, guards: [Roles.require("admin")] })
  remove({ params }: { params: { id: number } }): { removed: number } {
    return { removed: params.id };
  }

  @GET("/either", {
    guards: [anyGuards(requireRoles("admin"), requireRoles("editor"))],
  })
  either(): string {
    return "ok";
  }

  @GET("/both", {
    guards: [combineGuards(requireRoles("admin"), requireRoles("editor"))],
  })
  both(): string {
    return "ok";
  }

  @GET("/open")
  open({ principal }: { principal: Principal | undefined }): {
    anonymous: boolean;
  } {
    return { anonymous: principal === undefined };
  }
}

const appOf = (extra: Parameters<typeof createApp>[1] = {}) =>
  createApp(createModule([Users], { name: "Root" }), {
    authenticate: TokenAuth,
    ...extra,
  });

/** Finds no caller. */
class Nobody {
  authenticate(): undefined {}
}

describe("v5 guards and the principal", () => {
  beforeEach(() => {
    authentications = 0;
  });

  it("lets an authenticated caller through, with the principal as plain data", async () => {
    const response = await call(appOf(), "/users/me", as("token-ada"));
    expect(await response.json()).toEqual({ name: "Ada", roles: ["admin"] });
  });

  it("answers 401 with WWW-Authenticate and no-store when there is no caller", async () => {
    const response = await call(appOf(), "/users/me");
    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toBe("Bearer");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toMatchObject({
      title: "Unauthorized",
      status: 401,
      errorCode: "EXP2005",
      type: "https://doc.expresso-ts.com/docs/errors/unauthorized",
    });
  });

  it("answers 403 to a caller without the role, and never names a role", async () => {
    for (const environment of ["production", "development"]) {
      const response = await call(appOf({ environment }), "/users/7", {
        method: "DELETE",
        ...as("token-bo"),
      });
      expect(response.status).toBe(403);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(response.headers.get("www-authenticate")).toBeNull();
      const text = await response.text();
      expect(JSON.parse(text)).toMatchObject({
        title: "Forbidden",
        errorCode: "EXP2006",
      });
      expect(text).not.toMatch(/admin|editor/);
    }
    const allowed = await call(appOf(), "/users/7", {
      method: "DELETE",
      ...as("token-ada"),
    });
    expect(await allowed.json()).toEqual({ removed: 7 });
  });

  it("runs guards before the schemas, so a refused caller learns nothing about them", async () => {
    const response = await call(appOf(), "/users/not-a-number", {
      method: "DELETE",
    });
    expect(response.status).toBe(401);
  });

  it.each([[null], [false]])(
    "takes %s from an authenticator written in JavaScript as no caller",
    async (nobody) => {
      class Loose implements Authenticator {
        authenticate(): undefined {
          return nobody as unknown as undefined;
        }
      }
      const app = createApp(createModule([Users], { name: "Root" }), {
        authenticate: Loose,
      });
      expect((await call(app, "/users/me")).status).toBe(401);
    },
  );

  it("combines guards with anyGuards and combineGuards", async () => {
    const app = appOf();
    expect((await call(app, "/users/either", as("token-bo"))).status).toBe(200);
    expect((await call(app, "/users/both", as("token-bo"))).status).toBe(403);
  });

  // Two guards of one factory: the same name, a different check.
  const branch = (country: string): Guard => ({
    name: "branch",
    check: ({ request }) => request.headers.get("x-branch") === country,
  });
  const headers = (country: string): RequestInit => ({
    headers: { authorization: "Bearer token-ada", "x-branch": country },
  });
  const shapes: Array<[string, (guard: Guard) => Guard, string]> = [
    ["a guard of your own", (guard) => guard, "branch"],
    ["anyGuards()", (guard) => anyGuards(guard), "anyGuards(branch)"],
    [
      "combineGuards()",
      (guard) => combineGuards(guard),
      "combineGuards(branch)",
    ],
  ];
  const levels = ["application", "controller", "route"] as const;
  const pairs = levels.flatMap((first, at) =>
    levels.slice(at).map((second) => [first, second] as const),
  );
  it.each(
    shapes.flatMap(([title, wrap, name]) =>
      pairs.map(([first, second]) => ({ title, wrap, name, first, second })),
    ),
  )(
    "runs and lists both guards of one name: $title, on the $first and the $second",
    async ({ wrap, name, first, second }) => {
      for (const [one, two] of [
        ["pt", "es"],
        ["es", "pt"],
      ]) {
        const on = (level: string): Array<Guard> => [
          ...(first === level ? [wrap(branch(one))] : []),
          ...(second === level ? [wrap(branch(two))] : []),
        ];
        const app = createApp(
          createModule([
            defineController("/branches", {
              guards: on("controller"),
              routes: (route) => ({
                get: route.GET("/", { guards: on("route") }, () => "ok"),
              }),
            }),
          ]),
          { authenticate: TokenAuth, guards: on("application") },
        );
        expect(app.describe().routes[0].guards).toEqual([name, name]);
        for (const country of ["pt", "es"])
          expect((await call(app, "/branches", headers(country))).status).toBe(
            403,
          );
      }
    },
  );

  it("tells a role whose name has a comma from two roles", async () => {
    const app = createApp(
      createModule([
        defineController("/roles", {
          routes: (route) => ({
            get: route.GET(
              "/",
              { guards: [requireRoles("admin", "editor")] },
              () => "ok",
            ),
          }),
        }),
      ]),
      {
        authenticate: TokenAuth,
        guards: [requireRoles("admin, editor")],
      },
    );
    expect((await call(app, "/roles", as("token-ada"))).status).toBe(403);
    expect(app.describe().routes[0].guards).toHaveLength(2);
  });

  it("runs requireAuth() once when the application, a controller and a route list it", () => {
    const app = createApp(
      createModule([
        defineController("/me", {
          guards: [requireAuth<Account>()],
          routes: (route) => ({
            get: route.GET(
              "/",
              { guards: [requireAuth<Account>()] },
              () => "ok",
            ),
          }),
        }),
      ]),
      { authenticate: TokenAuth, guards: [requireAuth()] },
    );
    expect(app.describe().routes[0].guards).toEqual(["requireAuth"]);
  });

  it("authenticates only on guarded routes, once per request", async () => {
    const app = appOf();
    await call(app, "/users/open", as("token-ada"));
    expect(authentications).toBe(0);
    await call(app, "/users/both", as("token-ada"));
    expect(authentications).toBe(1);
  });

  it("denies by default with the application's guards, and opens only what is public", async () => {
    const app = appOf({ guards: [requireAuth()] });
    expect((await call(app, "/users/open")).status).toBe(401);
    expect(
      await (await call(app, "/users/open", as("token-bo"))).json(),
    ).toEqual({ anonymous: false });
    expect((await call(app, "/users/health")).status).toBe(200);
    const routes = app.describe().routes;
    expect(routes.find((route) => route.handler === "health")).toMatchObject({
      public: true,
      guards: [],
    });
    expect(routes.find((route) => route.handler === "remove")).toMatchObject({
      public: false,
      guards: ["requireAuth", "requireRoles(admin)"],
    });
  });

  it.each(["false", "true", 1, {}])(
    "opens a route only for public: true, not for %j, and describes what runs",
    async (value) => {
      const open = value as true;
      @controller("/")
      class Notes {
        @GET("/list", { public: open })
        list(): string {
          return "in";
        }
        @POST("/add", { public: open })
        add(): string {
          return "in";
        }
      }
      const guarded = createApp(createModule([Notes]), {
        authenticate: Nobody,
        guards: [requireAuth()],
      });
      expect((await call(guarded, "/list")).status).toBe(401);
      expect(guarded.describe().routes[0]).toMatchObject({
        guards: ["requireAuth"],
        public: false,
      });

      const warn = jest.spyOn(console, "warn").mockImplementation();
      createApp(createModule([Notes]), { authenticate: Nobody });
      expect(warn.mock.calls.join()).toContain("no guard protects them");
      warn.mockRestore();
    },
  );

  it.each([
    ["combineGuards()", combineGuards()],
    ["anyGuards()", anyGuards()],
  ])("refuses everybody with %s, which has no guards", async (name, guard) => {
    @controller("/")
    class Notes {
      @GET("/list", { guards: [guard] })
      list(): string {
        return "in";
      }
    }
    const app = createApp(createModule([Notes]), {
      authenticate: class {
        authenticate = () => ({ details: { id: 1 } });
      },
    });
    expect((await call(app, "/list")).status).toBe(403);
    expect(app.describe().routes[0].guards).toEqual([name]);
  });

  it("runs a guard that comes twice once, as when a route repeats the application's requireAuth", async () => {
    let checks = 0;
    const counted: Guard = { name: "Counted", check: () => (checks++, true) };
    @controller("/twice", { guards: [counted] })
    class Twice {
      @GET("/", { guards: [requireAuth<Account>(), counted] })
      get({ principal }: { principal: Principal<Account> }): string {
        return principal.details.name;
      }
    }
    const app = createApp(createModule([Twice], { name: "Root" }), {
      authenticate: TokenAuth,
      guards: [requireAuth()],
    });
    expect(app.describe().routes[0].guards).toEqual(["requireAuth", "Counted"]);
    expect(await (await call(app, "/twice", as("token-ada"))).text()).toBe(
      "Ada",
    );
    expect(checks).toBe(1);
  });

  it("runs the controller's guards after the application's and before the route's", async () => {
    const order: Array<string> = [];
    const mark = (name: string): Guard => ({
      name,
      check: () => (order.push(name), true),
    });
    @controller("/ordered", { guards: [mark("controller")] })
    class Ordered {
      @GET("/", { guards: [mark("route")] })
      get(): string {
        return "ok";
      }
    }
    const app = createApp(createModule([Ordered], { name: "Root" }), {
      authenticate: TokenAuth,
      guards: [mark("application")],
    });
    await call(app, "/ordered");
    expect(order).toEqual(["application", "controller", "route"]);
  });

  it("creates a guard class with its dependencies, and lets a guard or authenticator answer with an AppError", async () => {
    @provideSingleton()
    class Clock {
      readonly open = false;
    }
    @provideSingleton()
    class OfficeHours implements Guard {
      readonly name = "OfficeHours";
      private readonly clock = inject(Clock);
      check(context: GuardContext): boolean {
        if (!this.clock.open)
          throw new AppError("Closed outside office hours", 423);
        return context.principal !== undefined;
      }
    }
    @provideSingleton()
    class Strict implements Authenticator {
      authenticate(request: Request): Identity | undefined {
        if (request.headers.get("authorization") === "Bearer expired")
          throw new AppError("The token has expired", 401);
        return undefined;
      }
    }
    @controller("/office")
    class Office {
      @GET("/", { guards: [OfficeHours] })
      get(): string {
        return "ok";
      }
    }
    const app = createApp(createModule([Office, Clock], { name: "Root" }), {
      authenticate: TokenAuth,
    });
    expect((await call(app, "/office", as("token-ada"))).status).toBe(423);
    expect(app.describe().routes[0].guards).toEqual(["OfficeHours"]);

    const strict = createApp(createModule([Office, Clock], { name: "Root" }), {
      authenticate: Strict,
    });
    const expired = await call(strict, "/office", as("expired"));
    expect(expired.status).toBe(401);
    expect((await expired.json()).detail).toBe("The token has expired");
  });

  it("refuses an authenticator or guard that @provide() makes per request (EXP1003)", () => {
    @provide()
    class PerRequestAuth implements Authenticator {
      authenticate(): undefined {
        return undefined;
      }
    }
    let error: unknown;
    try {
      createApp(createModule([Users], { name: "Root" }), {
        authenticate: PerRequestAuth,
      });
    } catch (thrown) {
      error = thrown;
    }
    expect((error as FrameworkError).code).toBe("EXP1003");
    expect((error as Error).message.split("\n")[0]).toBe(
      "createApp() keeps one PerRequestAuth for the application, but @provide() makes it per request.",
    );
  });

  it("stops the start when a route has guards and there is no authenticator (EXP1007)", () => {
    let error: unknown;
    try {
      createApp(createModule([Users], { name: "Root" }));
    } catch (thrown) {
      error = thrown;
    }
    expect(error).toBeInstanceOf(FrameworkError);
    expect((error as FrameworkError).code).toBe("EXP1007");
    expect((error as Error).message.split("\n")[0]).toBe(
      "GET /users/me has guards, but createApp() was given no authenticate.",
    );
  });

  it("warns in development about a write route nobody guards, not about a public one", () => {
    @controller("/notes")
    class Notes {
      @POST("/")
      create(): string {
        return "made";
      }
      @POST("/ping", { public: true })
      ping(): string {
        return "pong";
      }
    }
    const warn = jest
      .spyOn(console, "warn")
      .mockImplementation(() => undefined);
    createApp(createModule([Notes], { name: "Root" }), {
      authenticate: TokenAuth,
      environment: "development",
    });
    createApp(createModule([Notes], { name: "Root" }), {
      authenticate: TokenAuth,
      environment: "production",
    });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain("POST /notes");
    expect(warn.mock.calls[0][0]).not.toContain("/notes/ping");
    warn.mockRestore();
  });

  it("gives the data style the same guards and typed principal", async () => {
    const Data = defineController("/data", {
      name: "Data",
      routes: (route) => ({
        me: route.GET(
          "/me",
          { guards: [requireAuth<Account>()] },
          ({ principal }) => ({ id: principal.details.id }),
        ),
      }),
    });
    const app = createApp(createModule([Data], { name: "Root" }), {
      authenticate: TokenAuth,
    });
    expect(await (await call(app, "/data/me", as("token-bo"))).json()).toEqual({
      id: 2,
    });
  });
});

describe("a guard's verdict", () => {
  // As a check typed `any` gives it: the compiler refuses these otherwise.
  const giving = (verdict: () => unknown): Guard => ({
    name: "giving",
    check: verdict as Guard["check"],
  });
  /** A promise of another library or realm: not an instance of this `Promise`. */
  const thenable = (value: unknown): unknown => ({
    then: (resolve: (value: unknown) => void) => resolve(value),
  });
  const places: Array<[string, (guard: Guard) => ReadonlyArray<Guard>]> = [
    ["alone", (guard) => [guard]],
    ["first in a list", (guard) => [guard, requireAuth()]],
    ["last in a list", (guard) => [requireAuth(), guard]],
    ["in combineGuards()", (guard) => [combineGuards(requireAuth(), guard)]],
    ["in anyGuards()", (guard) => [anyGuards(requireRoles("nobody"), guard)]],
  ];
  const statusOf = async (
    guards: ReadonlyArray<Guard>,
    token?: string,
  ): Promise<number> => {
    let ran = false;
    const Things = defineController("/things", {
      name: "Things",
      routes: (route) => ({
        list: route.GET("/", { guards }, () => {
          ran = true;
          return "ok";
        }),
      }),
    });
    const app = createApp(createModule([Things], { name: "Root" }), {
      authenticate: TokenAuth,
    });
    const { status } = await call(app, "/things", as(token));
    expect(ran).toBe(status === 200);
    return status;
  };

  describe.each(places)("%s", (_place, listOf) => {
    it.each<[string, () => unknown]>([
      ["false", () => false],
      ["a promise of false", async () => false],
      ["undefined", () => undefined],
      ["{ allowed: false }", () => ({ allowed: false })],
      ["{ allowed: true }", () => ({ allowed: true })],
      ["1", () => 1],
      ['"yes"', () => "yes"],
      ["a promise of an object", async () => ({ allowed: false })],
      ["a promise of 1", async () => 1],
      ["a thenable of false", () => thenable(false)],
      ["a thenable of an object", () => thenable({ allowed: false })],
    ])("refuses %s", async (_name, verdict) => {
      const guards = listOf(giving(verdict));
      expect(await statusOf(guards, "token-ada")).toBe(403);
      expect(await statusOf(guards)).toBe(401);
    });

    it.each<[string, () => unknown]>([
      ["true", () => true],
      ["a promise of true", async () => true],
      ["a thenable of true", () => thenable(true)],
    ])("lets %s through", async (_name, verdict) => {
      expect(await statusOf(listOf(giving(verdict)), "token-ada")).toBe(200);
    });
  });

  it("refuses an object from the application's guards, and leaves a public route open", async () => {
    const app = appOf({ guards: [giving(() => ({ allowed: false }))] });
    expect((await call(app, "/users/open", as("token-ada"))).status).toBe(403);
    expect((await call(app, "/users/health")).status).toBe(200);
  });
});

describe("v5 interceptors", () => {
  it("run around the handler in order, see the route and the principal, and can change the result", async () => {
    const order: Array<string> = [];
    const wrap = (name: string): Interceptor => ({
      name,
      intercept: async (context: InterceptorContext, next) => {
        order.push(
          `${name} before ${context.route.controller}.${context.route.handler}`,
        );
        const result = await next();
        order.push(`${name} after`);
        return name === "route"
          ? { ...(result as object), by: context.principal?.details }
          : result;
      },
    });
    @controller("/wrapped", { interceptors: [wrap("controller")] })
    class Wrapped {
      @GET("/", {
        guards: [requireAuth<Account>()],
        interceptors: [wrap("route")],
      })
      get(): { ok: boolean } {
        order.push("handler");
        return { ok: true };
      }
    }
    const app = createApp(createModule([Wrapped], { name: "Root" }), {
      authenticate: TokenAuth,
      interceptors: [wrap("application")],
    });
    expect(await (await call(app, "/wrapped", as("token-ada"))).json()).toEqual(
      {
        ok: true,
        by: { id: 1, name: "Ada" },
      },
    );
    expect(order).toEqual([
      "application before Wrapped.get",
      "controller before Wrapped.get",
      "route before Wrapped.get",
      "handler",
      "route after",
      "controller after",
      "application after",
    ]);
    order.length = 0;
    expect((await call(app, "/wrapped")).status).toBe(401);
    expect(order).toEqual([]);
    expect(app.describe().routes[0].interceptors).toEqual([
      "application",
      "controller",
      "route",
    ]);
  });

  it("has a name in describe() when its class has none", () => {
    const [route] = createApp(
      createModule(
        [
          defineController("/", {
            name: "Unnamed",
            routes: (route) => ({ get: route.GET("/", {}, () => "ok") }),
          }),
        ],
        { name: "Root" },
      ),
      {
        authenticate: TokenAuth,
        guards: [
          (() =>
            class {
              check = () => true;
            })() as never,
        ],
        interceptors: [{ intercept: (_context, next) => next() }],
      },
    ).describe().routes;
    expect(route.guards).toEqual(["(anonymous)"]);
    expect(route.interceptors).toEqual(["(anonymous)"]);
  });

  it("can catch what the handler throws", async () => {
    @provideSingleton()
    class Recover implements Interceptor {
      async intercept(
        context: InterceptorContext,
        next: () => Promise<unknown>,
      ): Promise<unknown> {
        try {
          return await next();
        } catch {
          return { recovered: context.route.path };
        }
      }
    }
    @controller("/fragile")
    class Fragile {
      @GET("/", { interceptors: [Recover] })
      get(): never {
        throw new Error("boom");
      }
    }
    const app = createApp(createModule([Fragile], { name: "Root" }));
    expect(await (await call(app, "/fragile")).json()).toEqual({
      recovered: "/fragile",
    });
  });
});

class UserCreated {
  constructor(readonly id: number) {}
}

describe("v5 events", () => {
  it("runs listeners in priority order, keeps going past a failing one, and awaits them", async () => {
    const seen: Array<string> = [];
    @onEvent(UserCreated, { priority: 2 })
    class Audit implements EventHandler<UserCreated> {
      handle(event: UserCreated): void {
        seen.push(`audit ${event.id}`);
      }
    }
    @onEvent(UserCreated, { priority: 1 })
    class Mail implements EventHandler<UserCreated> {
      async handle(event: UserCreated): Promise<void> {
        await new Promise((resolve) => setTimeout(resolve, 5));
        seen.push(`mail ${event.id}`);
      }
    }
    @onEvent(UserCreated, { priority: 3 })
    class Broken implements EventHandler<UserCreated> {
      handle(): void {
        throw new Error("smtp down");
      }
    }
    @controller("/signup")
    class Signup {
      private readonly events = inject(EventEmitter);
      @POST("/", { public: true })
      async create(): Promise<{ seen: Array<string> }> {
        await this.events.emit(new UserCreated(9));
        return { seen: [...seen] };
      }
    }
    const errors = jest
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const app = createApp(
      createModule([Signup, Audit, Mail, Broken], { name: "Root" }),
    );
    expect(
      await (await call(app, "/signup", { method: "POST" })).json(),
    ).toEqual({ seen: ["mail 9", "audit 9"] });
    expect(errors).toHaveBeenCalledTimes(1);
    errors.mockRestore();
    expect(app.describe().listeners).toEqual([
      { event: "UserCreated", listener: "Mail", priority: 1 },
      { event: "UserCreated", listener: "Audit", priority: 2 },
      { event: "UserCreated", listener: "Broken", priority: 3 },
    ]);
  });

  it("with defer, answers before the listeners finish, and hands them to waitUntil", async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    let done = false;
    const Slow = on(UserCreated, { name: "slow" }, async () => {
      await gate;
      done = true;
    });
    @controller("/later")
    class Later {
      private readonly events = inject(EventEmitter);
      @POST("/")
      async create(): Promise<string> {
        await this.events.emit(new UserCreated(1), { defer: true });
        return "answered";
      }
    }
    const kept: Array<Promise<unknown>> = [];
    const app = createApp(createModule([Later, Slow], { name: "Root" }));
    const response = await app.handler(
      new Request("https://app.test/later", { method: "POST" }),
      undefined,
      {
        waitUntil: (promise) => kept.push(promise),
      },
    );
    expect(await response.text()).toBe("answered");
    expect(done).toBe(false);
    expect(kept).toHaveLength(1);
    release();
    await Promise.all(kept);
    expect(done).toBe(true);
  });

  /** Listeners of UserCreated that end when told to, a route that defers one, and what was handed over. */
  const deferring = (
    during: (events: EventEmitter, id: number) => unknown = () => undefined,
  ) => {
    const ends = new Map<number, () => void>();
    const ended: Array<number> = [];
    const kept: Array<Promise<unknown>> = [];
    let events!: EventEmitter;
    const Slow = on(
      UserCreated,
      { name: "slow", deps: { events: EventEmitter } },
      async ({ id }, deps) => {
        await new Promise<void>((resolve) => ends.set(id, resolve));
        await during(deps.events, id);
        ended.push(id);
      },
    );
    const app = createApp([
      createModule(
        [
          Slow,
          defineController("/later", {
            deps: { events: EventEmitter },
            routes: (route) => ({
              emits: route.POST("/:id", {}, async ({ params }, deps) => {
                events = deps.events;
                const id = Number(params.id);
                await events.emit(new UserCreated(id), { defer: true });
                await held.get(id);
                if (id === 13) throw new AppError("no", 409);
                return "answered";
              }),
              other: route.GET("/", {}, () => "nothing emitted"),
            }),
          }),
        ],
        { name: "Root" },
      ),
    ]);
    const held = new Map<number, Promise<void>>();
    const send = (path: string, method = "POST") =>
      app.handler(
        new Request(`https://app.test/later${path}`, { method }),
        undefined,
        { waitUntil: (promise) => void kept.push(promise) },
      );
    const settled = async (promise: Promise<unknown>): Promise<boolean> => {
      let is = false;
      void promise.then(() => (is = true));
      await new Promise((resolve) => setImmediate(resolve));
      return is;
    };
    const emit = (id: number) =>
      events.emit(new UserCreated(id), { defer: true });
    return { app, send, ends, ended, kept, held, settled, emit };
  };

  it("hands a deferred listener over with its own request, not with those after it", async () => {
    const { send, ends, kept, settled } = deferring();
    await send("/1");
    await send("/", "GET");
    expect(kept).toHaveLength(1);
    await send("/2");
    expect(kept).toHaveLength(2);
    ends.get(2)!();
    expect(await settled(kept[1])).toBe(true);
    expect(await settled(kept[0])).toBe(false);
    ends.get(1)!();
    expect(await settled(kept[0])).toBe(true);
  });

  it("hands a deferred listener over with its own request when another one answers first", async () => {
    const { send, ends, kept, held, settled } = deferring();
    let answer!: () => void;
    held.set(1, new Promise((resolve) => (answer = resolve)));
    const first = send("/1");
    await new Promise((resolve) => setImmediate(resolve));
    await send("/", "GET");
    const before = kept.length;
    answer();
    await first;
    expect(kept).toHaveLength(before + 1);
    expect(await settled(kept[before])).toBe(false);
    ends.get(1)!();
    expect(await settled(kept[before])).toBe(true);
  });

  it("hands a deferred listener over when the handler throws after it", async () => {
    const { send, ends, kept, settled } = deferring();
    expect((await send("/13")).status).toBe(409);
    expect(kept).toHaveLength(1);
    expect(await settled(kept[0])).toBe(false);
    ends.get(13)!();
    expect(await settled(kept[0])).toBe(true);
  });

  it("waits for what a deferred listener defers in turn", async () => {
    const { send, ends, ended, kept, settled } = deferring((events, id) =>
      id < 3
        ? events.emit(new UserCreated(id + 1), { defer: true })
        : undefined,
    );
    await send("/1");
    for (const id of [1, 2, 3]) {
      expect(await settled(kept[0])).toBe(false);
      ends.get(id)!();
    }
    expect(await settled(kept[0])).toBe(true);
    expect(ended).toEqual([1, 2, 3]);
  });

  it("hands a listener deferred after an answer over with the next request, once", async () => {
    const { send, ends, kept, settled, emit } = deferring();
    await send("/1");
    ends.get(1)!();
    await Promise.all(kept);
    await emit(2);
    await send("/", "GET");
    await send("/", "GET");
    expect(kept).toHaveLength(2);
    expect(await settled(kept[1])).toBe(false);
    ends.get(2)!();
    await kept[1];
  });

  it("stops after a listener deferred outside a request", async () => {
    const { app, send, ends, ended, kept, settled, emit } = deferring();
    await app.start();
    await send("/1");
    ends.get(1)!();
    await Promise.all(kept);
    await emit(2);
    const stopped = app.stop();
    expect(await settled(stopped)).toBe(false);
    ends.get(2)!();
    await stopped;
    expect(ended).toEqual([1, 2]);
  });

  it("stops without waiting again for a listener that was handed over", async () => {
    const { app, send, ended, kept } = deferring();
    await app.start();
    await send("/1");
    expect(kept).toHaveLength(1);
    await app.stop();
    expect(ended).toEqual([]);
  });

  it("logs a deferred listener that fails, and what was handed over does not reject", async () => {
    const errors = jest.spyOn(console, "error").mockImplementation();
    const { send, ends, kept } = deferring(() => {
      throw new Error("mail server is away");
    });
    await send("/1");
    ends.get(1)!();
    await expect(Promise.all(kept)).resolves.toBeDefined();
    expect(errors).toHaveBeenCalledTimes(1);
    errors.mockRestore();
  });

  it("makes an event handler once per application, and stops the start when @provide() makes it per request (EXP1008)", () => {
    @provide()
    @onEvent(UserCreated)
    class Below implements EventHandler<UserCreated> {
      handle(): void {}
    }
    @onEvent(UserCreated)
    @provide()
    class Above implements EventHandler<UserCreated> {
      handle(): void {}
    }
    for (const handler of [Below, Above]) {
      let error: unknown;
      try {
        createApp(createModule([handler], { name: "Root" }));
      } catch (thrown) {
        error = thrown;
      }
      expect((error as FrameworkError).code).toBe("EXP1008");
      expect((error as Error).message.split("\n")[0]).toBe(
        `${handler.name} handles events (@onEvent) but is created per request.`,
      );
    }
    @onEvent(UserCreated)
    class Alone implements EventHandler<UserCreated> {
      handle(): void {}
    }
    const app = createApp(createModule([Alone], { name: "Root" }));
    expect(app.describe().providers).toContainEqual({
      token: "Alone",
      kind: "class",
      scope: "application",
      module: "Root",
    });
  });

  it("gives data-style listeners their dependencies", async () => {
    const seen: Array<number> = [];
    @provideSingleton()
    class Store {
      add(id: number): void {
        seen.push(id);
      }
    }
    const Listener = on(
      UserCreated,
      { name: "store", deps: { store: Store } },
      (event, { store }) => store.add(event.id),
    );
    const app = createApp(createModule([Store, Listener], { name: "Root" }));
    await app.start();
    const emitter = (
      app as unknown as { describe: () => { listeners: unknown } }
    ).describe().listeners;
    expect(emitter).toEqual([
      { event: "UserCreated", listener: "store", priority: 0 },
    ]);
  });
});

describe("roles that are no array", () => {
  const saved = process.env.EXPRESSOTS_DEV_WARNINGS;
  let warnings: jest.SpyInstance;
  beforeEach(() => {
    delete process.env.EXPRESSOTS_DEV_WARNINGS;
    warnings = jest.spyOn(console, "warn").mockImplementation(() => undefined);
  });
  afterEach(() => {
    warnings.mockRestore();
    if (saved === undefined) delete process.env.EXPRESSOTS_DEV_WARNINGS;
    else process.env.EXPRESSOTS_DEV_WARNINGS = saved;
  });

  /** An application whose every caller has these roles. */
  const appWith = (roles: unknown, environment = "development") => {
    class Loose implements Authenticator {
      authenticate(): Identity {
        return { details: {}, roles: roles as Array<string> };
      }
    }
    const controller = defineController("/", {
      routes: (route) => ({
        admin: route.GET(
          "/admin",
          { guards: [requireRoles("admin")] },
          () => "in",
        ),
        roles: route.GET(
          "/roles",
          { guards: [requireAuth()] },
          ({ principal }) => ({
            roles: principal.roles,
            part: principal.isInRole("min"),
            whole: principal.isInRole("admin"),
          }),
        ),
      }),
    });
    return createApp(createModule([controller], { name: "Root" }), {
      authenticate: Loose,
      environment,
    });
  };

  it.each([
    ["a string", "superadmin"],
    ["the very name", "admin"],
    ["a Set", new Set(["admin"])],
    ["an object", { admin: true }],
  ])("count as none: %s", async (_, roles) => {
    const app = appWith(roles);
    expect((await call(app, "/admin")).status).toBe(403);
    expect(await (await call(app, "/roles")).json()).toEqual({
      roles: [],
      part: false,
      whole: false,
    });
  });

  it("are told of once, with the authenticator and the fix", async () => {
    const app = appWith("admin");
    await call(app, "/roles");
    await call(app, "/roles");
    expect(warnings.mock.calls).toEqual([
      [
        "[expressots] Loose gave roles that are no array.\n  Fix: return an array.",
      ],
    ]);
  });

  it("are not told of in production, nor with EXPRESSOTS_DEV_WARNINGS=off", async () => {
    await call(appWith("admin", "production"), "/roles");
    process.env.EXPRESSOTS_DEV_WARNINGS = "off";
    await call(appWith("admin"), "/roles");
    expect(warnings).not.toHaveBeenCalled();
  });

  it("an array, or no roles at all, is no mistake", async () => {
    expect((await call(appWith(["admin"]), "/admin")).status).toBe(200);
    expect((await call(appWith(undefined), "/admin")).status).toBe(403);
    expect(warnings).not.toHaveBeenCalled();
  });
});
