// Step 2 of the v5 core: guards and the principal, interceptors and events.
// Runs in both decorator modes, as next.spec.ts does.

import { z } from "zod";
import { FrameworkError } from "../diagnostics/framework-error";
import {
  Controller,
  Delete,
  EventEmitter,
  Get,
  HttpError,
  Injectable,
  OnEvent,
  Post,
  RequireAuth,
  RequireRoles,
  allOf,
  anyOf,
  controller,
  createApp,
  defineRoles,
  inject,
  module,
  on,
  type Authenticator,
  type Guard,
  type GuardContext,
  type Identity,
  type InterceptContext,
  type Interceptor,
  type Principal,
} from "./index";

type Account = { id: number; name: string };
const accounts: Record<string, Identity<Account>> = {
  "token-ada": { details: { id: 1, name: "Ada" }, roles: ["admin"] },
  "token-bo": { details: { id: 2, name: "Bo" }, roles: ["editor"] },
};
let authentications = 0;

@Injectable()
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

@Controller("/users")
class Users {
  @Get("/health", { public: true })
  health(): { ok: boolean } {
    return { ok: true };
  }

  @Get("/me", { guards: [RequireAuth<Account>()] })
  me({ principal }: { principal: Principal<Account> }): {
    name: string;
    roles: ReadonlyArray<string>;
  } {
    return { name: principal.details.name, roles: principal.roles };
  }

  @Delete("/:id", { params: UserParams, guards: [Roles.require("admin")] })
  remove({ params }: { params: { id: number } }): { removed: number } {
    return { removed: params.id };
  }

  @Get("/either", {
    guards: [anyOf(RequireRoles("admin"), RequireRoles("editor"))],
  })
  either(): string {
    return "ok";
  }

  @Get("/both", {
    guards: [allOf(RequireRoles("admin"), RequireRoles("editor"))],
  })
  both(): string {
    return "ok";
  }

  @Get("/open")
  open({ principal }: { principal: Principal | undefined }): {
    anonymous: boolean;
  } {
    return { anonymous: principal === undefined };
  }
}

const appOf = (extra: Parameters<typeof createApp>[1] = {}) =>
  createApp(module({ name: "Root", controllers: [Users] }), {
    authenticate: TokenAuth,
    ...extra,
  });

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

  it("combines guards with anyOf and allOf", async () => {
    const app = appOf();
    expect((await call(app, "/users/either", as("token-bo"))).status).toBe(200);
    expect((await call(app, "/users/both", as("token-bo"))).status).toBe(403);
  });

  it("authenticates only on guarded routes, once per request", async () => {
    const app = appOf();
    await call(app, "/users/open", as("token-ada"));
    expect(authentications).toBe(0);
    await call(app, "/users/both", as("token-ada"));
    expect(authentications).toBe(1);
  });

  it("denies by default with the application's guards, and opens only what is public", async () => {
    const app = appOf({ guards: [RequireAuth()] });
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
      guards: ["RequireAuth", "RequireRoles(admin)"],
    });
  });

  it("runs a guard that comes twice once, as when a route repeats the application's RequireAuth", async () => {
    let checks = 0;
    const counted: Guard = { name: "Counted", check: () => (checks++, true) };
    @Controller("/twice", { guards: [counted] })
    class Twice {
      @Get("/", { guards: [RequireAuth<Account>(), counted] })
      get({ principal }: { principal: Principal<Account> }): string {
        return principal.details.name;
      }
    }
    const app = createApp(module({ name: "Root", controllers: [Twice] }), {
      authenticate: TokenAuth,
      guards: [RequireAuth()],
    });
    expect(app.describe().routes[0].guards).toEqual(["RequireAuth", "Counted"]);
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
    @Controller("/ordered", { guards: [mark("controller")] })
    class Ordered {
      @Get("/", { guards: [mark("route")] })
      get(): string {
        return "ok";
      }
    }
    const app = createApp(module({ name: "Root", controllers: [Ordered] }), {
      authenticate: TokenAuth,
      guards: [mark("application")],
    });
    await call(app, "/ordered");
    expect(order).toEqual(["application", "controller", "route"]);
  });

  it("creates a guard class with its dependencies, and lets a guard or authenticator answer with an HttpError", async () => {
    @Injectable()
    class Clock {
      readonly open = false;
    }
    @Injectable()
    class OfficeHours implements Guard {
      readonly name = "OfficeHours";
      private readonly clock = inject(Clock);
      check(context: GuardContext): boolean {
        if (!this.clock.open)
          throw new HttpError(423, "Closed outside office hours");
        return context.principal !== undefined;
      }
    }
    @Injectable()
    class Strict implements Authenticator {
      authenticate(request: Request): Identity | undefined {
        if (request.headers.get("authorization") === "Bearer expired")
          throw new HttpError(401, "The token has expired");
        return undefined;
      }
    }
    @Controller("/office")
    class Office {
      @Get("/", { guards: [OfficeHours] })
      get(): string {
        return "ok";
      }
    }
    const app = createApp(
      module({ name: "Root", controllers: [Office], providers: [Clock] }),
      { authenticate: TokenAuth },
    );
    expect((await call(app, "/office", as("token-ada"))).status).toBe(423);
    expect(app.describe().routes[0].guards).toEqual(["OfficeHours"]);

    const strict = createApp(
      module({ name: "Root", controllers: [Office], providers: [Clock] }),
      { authenticate: Strict },
    );
    const expired = await call(strict, "/office", as("expired"));
    expect(expired.status).toBe(401);
    expect((await expired.json()).detail).toBe("The token has expired");
  });

  it("stops the start when a route has guards and there is no authenticator (EXP1007)", () => {
    let error: unknown;
    try {
      createApp(module({ name: "Root", controllers: [Users] }));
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
    @Controller("/notes")
    class Notes {
      @Post("/")
      create(): string {
        return "made";
      }
      @Post("/ping", { public: true })
      ping(): string {
        return "pong";
      }
    }
    const warn = jest
      .spyOn(console, "warn")
      .mockImplementation(() => undefined);
    createApp(module({ name: "Root", controllers: [Notes] }), {
      authenticate: TokenAuth,
      environment: "development",
    });
    createApp(module({ name: "Root", controllers: [Notes] }), {
      authenticate: TokenAuth,
      environment: "production",
    });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain("POST /notes");
    expect(warn.mock.calls[0][0]).not.toContain("/notes/ping");
    warn.mockRestore();
  });

  it("gives the data style the same guards and typed principal", async () => {
    const Data = controller("/data", {
      name: "Data",
      routes: (route) => ({
        me: route.get(
          "/me",
          { guards: [RequireAuth<Account>()] },
          ({ principal }) => ({ id: principal.details.id }),
        ),
      }),
    });
    const app = createApp(module({ name: "Root", controllers: [Data] }), {
      authenticate: TokenAuth,
    });
    expect(await (await call(app, "/data/me", as("token-bo"))).json()).toEqual({
      id: 2,
    });
  });
});

describe("v5 interceptors", () => {
  it("run around the handler in order, see the route and the principal, and can change the result", async () => {
    const order: Array<string> = [];
    const wrap = (name: string): Interceptor => ({
      name,
      intercept: async (context: InterceptContext, next) => {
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
    @Controller("/wrapped", { interceptors: [wrap("controller")] })
    class Wrapped {
      @Get("/", {
        guards: [RequireAuth<Account>()],
        interceptors: [wrap("route")],
      })
      get(): { ok: boolean } {
        order.push("handler");
        return { ok: true };
      }
    }
    const app = createApp(module({ name: "Root", controllers: [Wrapped] }), {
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

  it("can catch what the handler throws", async () => {
    @Injectable()
    class Recover implements Interceptor {
      async intercept(
        context: InterceptContext,
        next: () => Promise<unknown>,
      ): Promise<unknown> {
        try {
          return await next();
        } catch {
          return { recovered: context.route.path };
        }
      }
    }
    @Controller("/fragile")
    class Fragile {
      @Get("/", { interceptors: [Recover] })
      get(): never {
        throw new Error("boom");
      }
    }
    const app = createApp(module({ name: "Root", controllers: [Fragile] }));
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
    @Injectable()
    class Audit {
      @OnEvent(UserCreated, { priority: 2 })
      record(event: UserCreated): void {
        seen.push(`audit ${event.id}`);
      }
    }
    @Injectable()
    class Mail {
      @OnEvent(UserCreated, { priority: 1 })
      async welcome(event: UserCreated): Promise<void> {
        await new Promise((resolve) => setTimeout(resolve, 5));
        seen.push(`mail ${event.id}`);
      }
      @OnEvent(UserCreated, { priority: 3 })
      broken(): void {
        throw new Error("smtp down");
      }
    }
    @Controller("/signup")
    class Signup {
      private readonly events = inject(EventEmitter);
      @Post("/", { public: true })
      async create(): Promise<{ seen: Array<string> }> {
        await this.events.emit(new UserCreated(9));
        return { seen: [...seen] };
      }
    }
    const errors = jest
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const app = createApp(
      module({ name: "Root", controllers: [Signup], providers: [Audit, Mail] }),
    );
    expect(
      await (await call(app, "/signup", { method: "POST" })).json(),
    ).toEqual({ seen: ["mail 9", "audit 9"] });
    expect(errors).toHaveBeenCalledTimes(1);
    errors.mockRestore();
    expect(app.describe().listeners).toEqual([
      { event: "UserCreated", listener: "Mail.welcome", priority: 1 },
      { event: "UserCreated", listener: "Audit.record", priority: 2 },
      { event: "UserCreated", listener: "Mail.broken", priority: 3 },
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
    @Controller("/later")
    class Later {
      private readonly events = inject(EventEmitter);
      @Post("/")
      async create(): Promise<string> {
        await this.events.emit(new UserCreated(1), { defer: true });
        return "answered";
      }
    }
    const kept: Array<Promise<unknown>> = [];
    const app = createApp(
      module({ name: "Root", controllers: [Later], listeners: [Slow] }),
    );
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

  it("stops the start when a listener's provider is request-scoped (EXP1008)", () => {
    @Injectable({ scope: "request" })
    class PerRequest {
      @OnEvent(UserCreated)
      handle(): void {}
    }
    let error: unknown;
    try {
      createApp(module({ name: "Root", providers: [PerRequest] }));
    } catch (thrown) {
      error = thrown;
    }
    expect((error as FrameworkError).code).toBe("EXP1008");
  });

  it("gives data-style listeners their dependencies", async () => {
    const seen: Array<number> = [];
    @Injectable()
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
    const app = createApp(
      module({ name: "Root", providers: [Store], listeners: [Listener] }),
    );
    await app.start();
    const emitter = (
      app as unknown as { describe: () => { listeners: unknown } }
    ).describe().listeners;
    expect(emitter).toEqual([
      { event: "UserCreated", listener: "store", priority: 0 },
    ]);
  });
});
