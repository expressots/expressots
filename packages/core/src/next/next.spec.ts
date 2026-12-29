// The v5 core, written once with decorators and run twice: by core's Jest
// config (legacy decorators, as core compiles) and by
// jest.next-standard.config.ts (standard decorators, the taught mode).

import type { AddressInfo } from "node:net";
import { serve } from "@expressots/micro/node";
import { z } from "zod";
import { FrameworkError } from "../diagnostics/framework-error";
import {
  AppError,
  GET,
  POST,
  controller,
  createApp,
  createModule,
  defineController,
  inject,
  on,
  onEvent,
  provide,
  provideSingleton,
  StatusCode,
  token,
  type App,
  type Input,
  type ModuleEntry,
} from "./index";
import { moduleNameOf } from "./registry";
import { StatusCode as V4StatusCode } from "../../../compat/src/error/status-code";

const API_KEY = token<string>("API_KEY");
const UserParams = z.object({ id: z.coerce.number().int().positive() });
const CreateUser = z.strictObject({
  name: z.string().min(1),
  email: z.email(),
});
type User = { id: number; name: string; email: string };

@provideSingleton()
class AuditLog {
  readonly entries: Array<string> = [];
  record(entry: string): void {
    this.entries.push(entry);
  }
}

@provideSingleton()
class UserService {
  private readonly audit = inject(AuditLog);
  private readonly key = inject(API_KEY);
  private readonly users = new Map<number, User>([
    [1, { id: 1, name: "Ada", email: "ada@x.test" }],
  ]);
  find(id: number): User | undefined {
    return this.users.get(id);
  }
  create(input: { name: string; email: string }): User {
    const user = { id: this.users.size + 1, ...input };
    this.users.set(user.id, user);
    this.audit.record(`created ${user.id} with ${this.key.length}-char key`);
    return user;
  }
}

@controller("/users")
class UserController {
  private readonly users = inject(UserService);

  @GET("/:id", { params: UserParams })
  get({ params }: { params: { id: number } }): User {
    const user = this.users.find(params.id);
    if (!user) throw new AppError(`No user has id ${params.id}`, 404);
    return user;
  }

  @POST("/", { body: CreateUser, status: 201 })
  create({ body }: { body: { name: string; email: string } }): User {
    return this.users.create(body);
  }
}

const AppModule = createModule(
  [
    UserController,
    UserService,
    AuditLog,
    { provide: API_KEY, useValue: "SECRET-KEY" },
  ],
  { name: "AppModule" },
);

const DataUsers = defineController("/users", {
  name: "UserController",
  deps: { users: UserService },
  routes: (route) => ({
    get: route.GET("/:id", { params: UserParams }, ({ params }, { users }) => {
      const user = users.find(params.id);
      if (!user) throw new AppError(`No user has id ${params.id}`, 404);
      return user;
    }),
    create: route.POST(
      "/",
      { body: CreateUser, status: 201 },
      ({ body }, { users }) => users.create(body),
    ),
  }),
});

const dataModule = () =>
  createModule(
    [
      DataUsers,
      UserService,
      AuditLog,
      { provide: API_KEY, useValue: "SECRET-KEY" },
    ],
    { name: "AppModule" },
  );

const call = (
  app: { handler: (r: Request) => Promise<Response> },
  path: string,
  init?: RequestInit,
) => app.handler(new Request(`https://app.test${path}`, init));
const post = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

async function answers(app: ReturnType<typeof createApp>) {
  const out: Array<[number, unknown]> = [];
  for (const [path, init] of [
    ["/api/users/1", undefined],
    ["/api/users/9", undefined],
    ["/api/users/abc", undefined],
    ["/api/users", post({ name: "Bo", email: "bo@x.test" })],
    ["/api/users", post({ name: "", email: "nope", role: "admin" })],
    ["/api/nowhere", undefined],
  ] as Array<[string, RequestInit | undefined]>) {
    const response = await call(app, path, init);
    const body = await response.json();
    delete (body as { timestamp?: string }).timestamp;
    out.push([response.status, body]);
  }
  return out;
}

describe("the v5 core: two styles, one application", () => {
  it("gives the same answers, routes and graph written with decorators or as data", async () => {
    const decorated = createApp(AppModule, {
      prefix: "/api",
      environment: "production",
    });
    const data = createApp(dataModule(), {
      prefix: "/api",
      environment: "production",
    });
    expect(await answers(decorated)).toEqual(await answers(data));

    const shape = (app: ReturnType<typeof createApp>) => {
      const { routes, providers, edges, modules } = app.describe();
      return {
        routes: routes.map(({ source, ...rest }) => (void source, rest)),
        providers,
        edges,
        modules: modules.map(({ source, ...rest }) => (void source, rest)),
      };
    };
    expect(shape(decorated)).toEqual(shape(data));
    expect(decorated.routes()).toEqual(data.routes());
  });

  it("answers with the route's status, and checks every part against its schema", async () => {
    const app = createApp(AppModule, { prefix: "/api" });
    const created = await call(
      app,
      "/api/users",
      post({ name: "Bo", email: "bo@x.test" }),
    );
    expect(created.status).toBe(201);
    expect(await created.json()).toEqual({
      id: 2,
      name: "Bo",
      email: "bo@x.test",
    });

    const refused = await call(
      app,
      "/api/users",
      post({ name: "", email: "nope", role: "admin" }),
    );
    expect(refused.status).toBe(400);
    expect(refused.headers.get("content-type")).toBe(
      "application/problem+json",
    );
    const problem = await refused.json();
    expect(problem).toMatchObject({
      type: "https://doc.expresso-ts.com/docs/errors/validation-failed",
      title: "Validation Failed",
      status: 400,
      instance: "/api/users",
      errorCode: "EXP3003",
    });
    expect(problem.errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          in: "body",
          field: "role",
          code: "unrecognized_keys",
        }),
        expect.objectContaining({ in: "body", field: "name" }),
        expect.objectContaining({ in: "body", field: "email" }),
      ]),
    );
    expect(JSON.stringify(problem)).not.toContain("nope");

    const badId = await (await call(app, "/api/users/abc")).json();
    expect(badId.errors).toEqual([
      expect.objectContaining({ in: "params", field: "id" }),
    ]);
  });
});

describe("the v5 container", () => {
  const code = (fn: () => unknown): string | undefined => {
    try {
      fn();
    } catch (error) {
      if (error instanceof FrameworkError)
        return `${error.code}: ${error.message.split("\n")[0]}`;
      throw error;
    }
    return undefined;
  };

  it("stops the start when nothing provides a dependency (EXP1001)", () => {
    const root = createModule([UserService, AuditLog], { name: "Root" });
    expect(code(() => createApp(root))).toBe(
      "EXP1001: UserService needs API_KEY.",
    );
  });

  it("stops the start when a singleton injects a request-scoped provider (EXP1003)", () => {
    @provide()
    class RequestContext {}
    @provideSingleton()
    class Tracker {
      readonly context = inject(RequestContext);
    }
    const root = createModule([Tracker, RequestContext], { name: "Root" });
    expect(code(() => createApp(root))).toBe(
      "EXP1003: Tracker injects RequestContext, which is created per request.",
    );
  });

  describe("the fix EXP1003 prints starts the application", () => {
    const fixOf = (make: () => unknown): string | undefined => {
      try {
        make();
      } catch (error) {
        const { code, details } = error as FrameworkError;
        expect(code).toBe("EXP1003");
        return details.fix;
      }
      return undefined;
    };
    const fixFor = (name: string): string =>
      `Mark ${name}'s class with @provideSingleton(), or list it with scope: "application", or pass it as an argument.`;

    it("for a class: @provideSingleton(), or listed with a scope", () => {
      @provide()
      class Before {}
      @provideSingleton()
      class Holder {
        readonly dep = inject(Before);
      }
      expect(fixOf(() => createApp(createModule([Holder])))).toBe(
        fixFor("Before"),
      );

      @provideSingleton()
      class After {}
      @provideSingleton()
      class Fixed {
        readonly dep = inject(After);
      }
      createApp(createModule([Fixed]));
      const listed = {
        provide: Before,
        useClass: Before,
        scope: "application",
      } as const;
      createApp(createModule([Holder, listed]));
    });

    it("for a token: listed with a scope, or its class @provideSingleton()", () => {
      const NAME = token<object>("NAME");
      @provide()
      class PerRequest {}
      @provideSingleton()
      class Once {}
      @provideSingleton()
      class Holder {
        readonly dep = inject(NAME);
      }
      const start = (provider: ModuleEntry) => (): unknown =>
        createApp(createModule([Holder, provider]));
      const scope = "application";

      const factory = { provide: NAME, useFactory: () => ({}) };
      expect(fixOf(start(factory))).toBe(fixFor("NAME"));
      start({ ...factory, scope })();

      const byClass = { provide: NAME, useClass: PerRequest };
      expect(fixOf(start(byClass))).toBe(fixFor("NAME"));
      start({ ...byClass, scope })();
      start({ provide: NAME, useClass: Once })();
    });

    it("for a token bound by @provide(token)", () => {
      const BEFORE = token<object>("BEFORE");
      const AFTER = token<object>("AFTER");
      @provide(BEFORE)
      class PerRequest {}
      @provideSingleton(AFTER)
      class Once {}
      const start = (dependency: typeof BEFORE) => (): unknown => {
        @provideSingleton()
        class Holder {
          readonly dep = inject(dependency);
        }
        return createApp(createModule([Holder]));
      };
      expect(fixOf(start(BEFORE))).toBe(fixFor("BEFORE"));
      start(AFTER)();
      expect([PerRequest, Once]).toHaveLength(2);
    });
  });

  it("starts with what EXP1001 says of an abstract class", async () => {
    abstract class Clock {
      abstract now(): number;
    }
    class Fixed extends Clock {
      now(): number {
        return 7;
      }
    }
    @controller("/time")
    class Time {
      readonly clock = inject(Clock);
      @GET("/")
      get() {
        return { now: this.clock.now() };
      }
    }
    expect(() => createApp(createModule([Time]))).toThrow(
      "Mark a class that is not abstract with @provideSingleton(), or list { provide: Clock, useClass or useValue } in a module.",
    );
    for (const how of [{ useClass: Fixed }, { useValue: new Fixed() }]) {
      const app = createApp(createModule([Time, { provide: Clock, ...how }]));
      const response = await app.handler(new Request("http://localhost/time"));
      expect(await response.json()).toEqual({ now: 7 });
    }
  });

  it("starts with what EXP4006 says of a module in a module", async () => {
    @controller("/orders")
    class Orders {
      @GET("/")
      list() {
        return [1];
      }
    }
    const OrderModule = createModule([Orders], { name: "OrderModule" });
    expect(() =>
      createModule([OrderModule as never], { name: "ShopModule" }),
    ).toThrow(
      /ShopModule cannot take OrderModule[^]*it is no class, \{ provide \}, defineController\(\) or on\(\)\.[^]*List one\. Modules go in createApp\(\[\.\.\.\]\)\./,
    );
    const app = createApp([OrderModule]);
    const response = await app.handler(new Request("http://localhost/orders"));
    expect(await response.json()).toEqual([1]);
  });

  it("names a cycle (EXP1004)", () => {
    @provideSingleton()
    class First {
      readonly next: unknown = inject(Second);
    }
    @provideSingleton()
    class Second {
      readonly back: unknown = inject(First);
    }
    expect(
      code(() => createApp(createModule([First, Second], { name: "Root" }))),
    ).toBe("EXP1004: First needs Second, which needs First.");
  });

  it("names only the loop of a cycle that something outside it leads to", () => {
    @provideSingleton()
    class Entry {
      readonly next: unknown = inject(Left);
    }
    @provideSingleton()
    class Left {
      readonly next: unknown = inject(Right);
    }
    @provideSingleton()
    class Right {
      readonly back: unknown = inject(Left);
    }
    expect(code(() => createApp(createModule([Entry], { name: "Root" })))).toBe(
      "EXP1004: Left needs Right, which needs Left.",
    );
  });

  it("refuses inject() outside the application (EXP1005)", () => {
    expect(code(() => inject(AuditLog))).toBe(
      "EXP1005: inject(AuditLog) cannot work here.",
    );
  });

  it("refuses a token provided twice, and lets a test replace one (EXP1006)", () => {
    const other = createModule([AuditLog], { name: "Other" });
    const root = createModule([AuditLog], { name: "Root" });
    expect(code(() => createApp([other, root]))).toBe(
      "EXP1006: Root provides AuditLog again.",
    );

    const fake = { record: jest.fn() };
    const app = createApp(AppModule, {
      overrides: [{ provide: AuditLog, useValue: fake }],
    });
    return call(app, "/users", post({ name: "Bo", email: "bo@x.test" })).then(
      () =>
        expect(fake.record).toHaveBeenCalledWith("created 2 with 10-char key"),
    );
  });

  it("stops the start when two routes answer the same request (EXP1009)", () => {
    @controller("/orders")
    class Orders {
      @GET("/:id")
      find(): string {
        return "find";
      }
    }
    @controller("/orders")
    class OrdersAgain {
      @GET("/:orderId", { public: true })
      open(): string {
        return "open";
      }
    }
    expect(
      code(() =>
        createApp(createModule([Orders, OrdersAgain]), { prefix: "/api" }),
      ),
    ).toBe(
      "EXP1009: GET /api/orders/:orderId (OrdersAgain.open) can never answer a request.",
    );

    // The router does not tell letter case, so neither does this.
    @controller("/Orders")
    class OrdersInCapitals {
      @GET("/:ID")
      find(): string {
        return "find";
      }
    }
    expect(
      code(() => createApp(createModule([Orders, OrdersInCapitals]))),
    ).toBe(
      "EXP1009: GET /Orders/:ID (OrdersInCapitals.find) can never answer a request.",
    );

    // Nor whether a letter is written encoded.
    @controller("/caf\u00e9")
    class Cafe {
      @GET("/")
      find(): string {
        return "find";
      }
    }
    @controller("/caf%c3%a9")
    class CafeEncoded {
      @GET("/")
      find(): string {
        return "find";
      }
    }
    expect(code(() => createApp(createModule([Cafe, CafeEncoded])))).toBe(
      "EXP1009: GET /caf%c3%a9 (CafeEncoded.find) can never answer a request.",
    );
    // A capital outside ASCII is another path to the router.
    @controller("/CAF\u00c9")
    class CafeInCapitals {
      @GET("/")
      find(): string {
        return "find";
      }
    }
    expect(() => createApp(createModule([Cafe, CafeInCapitals]))).not.toThrow();

    // Another method on the same path is another route.
    @controller("/orders")
    class OrdersWrite {
      @POST("/:id")
      update(): string {
        return "update";
      }
    }
    expect(() => createApp(createModule([Orders, OrdersWrite]))).not.toThrow();
  });

  it("answers a path in plain letters, and describes it as it was written", async () => {
    @controller("/caf\u00e9")
    class Cafe {
      @GET("/:id")
      find({ params }: { params: Record<string, string> }): unknown {
        return params;
      }
    }
    const app = createApp(createModule([Cafe]), { prefix: "/gr\u00f6\u00dfe" });
    const answer = await app.handler(
      new Request("http://localhost/gr\u00f6\u00dfe/caf\u00e9/7"),
    );
    expect(await answer.json()).toEqual({ id: "7" });
    const path = "/gr\u00f6\u00dfe/caf\u00e9/:id";
    expect(app.routes()).toEqual([{ method: "GET", path }]);
    expect(app.describe().routes[0].path).toBe(path);
  });

  it("gives undefined for an optional dependency nothing provides", () => {
    @provideSingleton()
    class Mailer {
      readonly transport = inject(token<string>("SMTP"), { optional: true });
    }
    const app = createApp(createModule([Mailer], { name: "Root" }));
    expect(app.describe().providers).toEqual([
      { token: "Mailer", kind: "class", scope: "application", module: "Root" },
      // Every application has the emitter, so the map can show who emits.
      {
        token: "EventEmitter",
        kind: "value",
        scope: "application",
        module: "createApp",
      },
    ]);
  });

  it("keeps one instance per application, and makes a request-scoped one per request", async () => {
    let made = 0;
    @provide()
    class RequestContext {
      readonly id = ++made;
    }
    @controller("/who", { scope: "request" })
    class WhoController {
      private readonly context = inject(RequestContext);
      private readonly audit = inject(AuditLog);
      @GET("/")
      who(): { id: number; seen: number } {
        this.audit.record("seen");
        return { id: this.context.id, seen: this.audit.entries.length };
      }
    }
    const app = createApp(
      createModule([WhoController, RequestContext, AuditLog], { name: "Root" }),
    );
    const first = await (await call(app, "/who")).json();
    const second = await (await call(app, "/who")).json();
    // made = 1 on the trial request at start, then one per request.
    expect([first, second]).toEqual([
      { id: 2, seen: 1 },
      { id: 3, seen: 2 },
    ]);
    expect(app.describe().routes[0].scope).toBe("request");
  });
});

describe("the v5 application's life", () => {
  it("runs bootstrap() once, dependencies first, on the first request, and shutdown() in reverse", async () => {
    const steps: Array<string> = [];
    @provideSingleton()
    class Database {
      bootstrap() {
        steps.push("database up");
      }
      shutdown() {
        steps.push("database down");
      }
    }
    @provideSingleton()
    class Repository {
      readonly db = inject(Database);
      async bootstrap() {
        steps.push("repository ready");
      }
      shutdown() {
        steps.push("repository closed");
      }
    }
    @controller("/")
    class Health {
      readonly repo = inject(Repository);
      @GET("/")
      ok() {
        return { steps: [...steps] };
      }
    }
    // Listed in the "wrong" order: what is needed is still made first.
    const app = createApp(
      createModule([Health, Repository, Database], { name: "Root" }),
    );
    expect(steps).toEqual([]);
    expect(await (await call(app, "/")).json()).toEqual({
      steps: ["database up", "repository ready"],
    });
    await call(app, "/");
    await app.stop();
    expect(steps).toEqual([
      "database up",
      "repository ready",
      "repository closed",
      "database down",
    ]);
  });

  it("is started by serve() before it listens, and stopped when the server closes", async () => {
    const steps: Array<string> = [];
    @provideSingleton()
    class Database {
      async bootstrap() {
        await new Promise((resolve) => setTimeout(resolve, 10));
        steps.push("connected");
      }
      shutdown() {
        steps.push("disconnected");
      }
    }
    @controller("/")
    class Status {
      readonly db = inject(Database);
      @GET("/")
      status() {
        return { steps: [...steps] };
      }
    }
    const app = createApp(createModule([Status, Database], { name: "Root" }));
    const server = await serve(app, {
      port: 0,
      hostname: "127.0.0.1",
      studio: false,
    });
    expect(steps).toEqual(["connected"]);
    const { port } = server.address() as AddressInfo;
    expect(await (await fetch(`http://127.0.0.1:${port}/`)).json()).toEqual({
      steps: ["connected"],
    });
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await new Promise((resolve) => setImmediate(resolve));
    expect(steps).toEqual(["connected", "disconnected"]);
  });

  it("answers 503 with a problem document while bootstrap() has failed, and does not retry", async () => {
    let attempts = 0;
    @provideSingleton()
    class Database {
      bootstrap() {
        attempts++;
        throw new Error("connection refused at db.internal:5432");
      }
    }
    const errors = jest
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const app = createApp(createModule([Database], { name: "Root" }), {
      environment: "production",
    });
    const first = await call(app, "/");
    const second = await call(app, "/");
    errors.mockRestore();
    expect(first.status).toBe(503);
    expect(await first.json()).toMatchObject({
      title: "Service Unavailable",
      detail: "The application did not start. The error is in its log.",
      errorCode: "EXP4003",
    });
    expect(second.status).toBe(503);
    expect(attempts).toBe(1);
    await expect(app.start()).rejects.toThrow("connection refused");
  });
});

describe("stopping a v5 application", () => {
  const pause = (ms = 10): Promise<void> =>
    new Promise((resolve) => setTimeout(resolve, ms));

  /**
   * An application of three providers, `A` made first, that write down what
   * is called; `hooks` replaces a method of one, `undefined` leaves it out.
   */
  function trio(hooks: Record<string, (() => unknown) | undefined> = {}): {
    app: App;
    steps: Array<string>;
  } {
    const steps: Array<string> = [];
    const providers = ["A", "B", "C"].map((name) => {
      const value: Record<string, () => unknown> = {};
      for (const hook of ["bootstrap", "shutdown"]) {
        const key = `${name}.${hook}`;
        if (key in hooks && !hooks[key]) continue;
        value[hook] = () => {
          steps.push(key);
          return hooks[key]?.();
        };
      }
      return { provide: token<object>(name), useValue: value };
    });
    const app = createApp(createModule(providers, { name: "Root" }));
    return { app, steps };
  }

  it("stops only what finished its bootstrap(), when one fails", async () => {
    const { app, steps } = trio({
      "A.bootstrap": undefined,
      "B.bootstrap": () => Promise.reject(new Error("no database")),
    });
    await expect(app.start()).rejects.toThrow("no database");
    await app.stop();
    expect(steps).toEqual(["B.bootstrap", "A.shutdown"]);
  });

  it("goes on after a shutdown() that throws, then names each that failed, with the first cause", async () => {
    const first = new Error("the pool is busy");
    const { app, steps } = trio({
      "C.shutdown": () => Promise.reject(first),
      "A.shutdown": () => {
        throw new Error("later");
      },
    });
    await app.start();
    const error = await app.stop().catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe("shutdown() failed: C, A.");
    expect((error as Error).cause).toBe(first);
    expect(steps.slice(3)).toEqual(["C.shutdown", "B.shutdown", "A.shutdown"]);
  });

  it("runs each shutdown() once, however often it is called", async () => {
    const { app, steps } = trio({ "B.shutdown": () => pause() });
    await app.start();
    await Promise.all([app.stop(), app.stop()]);
    await app.stop();
    expect(steps.slice(3)).toEqual(["C.shutdown", "B.shutdown", "A.shutdown"]);

    const failing = trio({
      "A.shutdown": () => {
        throw new Error("no");
      },
    });
    await failing.app.start();
    await expect(failing.app.stop()).rejects.toThrow("failed: A.");
    await expect(failing.app.stop()).rejects.toThrow("failed: A.");
    expect(failing.steps).toHaveLength(6);
  });

  it("during the start, lets the running bootstrap() end, calls no other and stops what started", async () => {
    const { app, steps } = trio({
      "B.bootstrap": async () => {
        await pause();
        steps.push("B is up");
      },
    });
    const start = app.start();
    const ended = expect(start).rejects.toThrow("stop() was called");
    await pause(1);
    await app.stop();
    await ended;
    expect(steps).toEqual([
      "A.bootstrap",
      "B.bootstrap",
      "B is up",
      "B.shutdown",
      "A.shutdown",
    ]);
  });

  it("called by a bootstrap() that does not wait for it, stops that provider too", async () => {
    const made: { stopped?: Promise<void>; app?: App } = {};
    const { app, steps } = trio({
      "A.bootstrap": () => {
        made.stopped = made.app!.stop();
      },
    });
    made.app = app;
    await expect(app.start()).rejects.toThrow("stop() was called");
    await made.stopped;
    expect(steps).toEqual(["A.bootstrap", "A.shutdown"]);
  });

  it("before any start, calls nothing, and the application stays down", async () => {
    const { app, steps } = trio();
    await app.stop();
    await expect(app.start()).rejects.toThrow("stop() was called");
    const errors = jest
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    expect((await call(app, "/")).status).toBe(503);
    errors.mockRestore();
    expect(steps).toEqual([]);
  });

  it("goes on answering while it stops, as requests may still be in progress", async () => {
    const { app } = trio({ "A.shutdown": () => pause() });
    await app.start();
    const stopped = app.stop();
    expect((await call(app, "/none")).status).toBe(404);
    await stopped;
  });

  it("starts and stops an instance once that is listed under two tokens", async () => {
    const steps: Array<string> = [];
    const life = (name: string) => ({
      bootstrap: () => void steps.push(`${name} up`),
      shutdown: () => {
        steps.push(`${name} down`);
        throw new Error("busy");
      },
    });
    const pool = life("pool");
    const reads = token<object>("READS");
    const writes = token<object>("WRITES");
    @provideSingleton()
    class Mailer {
      private readonly own = life("mailer");
      bootstrap(): void {
        this.own.bootstrap();
      }
      shutdown(): void {
        this.own.shutdown();
      }
    }
    const app = createApp(
      createModule([
        // The same value twice, and a second name for a class.
        { provide: reads, useValue: pool },
        {
          provide: token<object>("MAIL"),
          useFactory: () => inject(Mailer),
          scope: "application",
        },
        { provide: writes, useValue: pool },
        Mailer,
        // Its equal is another instance.
        { provide: token<object>("OTHER"), useValue: life("other") },
      ]),
    );
    await app.start();
    expect(steps).toEqual(["pool up", "mailer up", "other up"]);
    // The name in the error is the token it was made for first.
    await expect(app.stop()).rejects.toThrow(
      "shutdown() failed: OTHER, Mailer, READS.",
    );
    expect(steps.slice(3)).toEqual(["other down", "mailer down", "pool down"]);
  });

  it("starts and stops a singleton that only a request-scoped controller injects", async () => {
    const steps: Array<string> = [];
    @provideSingleton()
    class Sessions {
      bootstrap(): void {
        steps.push("up");
      }
      shutdown(): void {
        steps.push("down");
      }
    }
    @provide()
    class PerRequest {
      readonly sessions = inject(Sessions);
    }
    @controller("/")
    class Health {
      readonly own = inject(PerRequest);
      @GET("/")
      ok() {
        return { steps: [...steps] };
      }
    }
    for (const listed of [[Health], [Health, PerRequest, Sessions]]) {
      steps.length = 0;
      const app = createApp(createModule(listed));
      expect(app.describe().routes[0].scope).toBe("request");
      await app.start();
      expect(await (await call(app, "/")).json()).toEqual({ steps: ["up"] });
      await app.stop();
      expect(steps).toEqual(["up", "down"]);
    }
  });

  it("neither starts nor stops a singleton that a request makes first", async () => {
    const steps: Array<string> = [];
    @provideSingleton()
    class Late {
      bootstrap(): void {
        steps.push("up");
      }
      shutdown(): void {
        steps.push("down");
      }
    }
    let made = 0;
    @provide()
    class PerRequest {
      // Not taken when createApp() makes one to check the wiring.
      readonly late = ++made > 1 ? inject(Late) : undefined;
    }
    @controller("/")
    class Health {
      readonly own = inject(PerRequest);
      @GET("/")
      ok() {
        return { late: this.own.late !== undefined };
      }
    }
    const app = createApp(createModule([Health]));
    await app.start();
    expect(await (await call(app, "/")).json()).toEqual({ late: true });
    await app.stop();
    expect(steps).toEqual([]);
    // Listed in a module, it is made at createApp(), whatever injects it.
    made = 0;
    const listed = createApp(createModule([Health, Late]));
    await listed.start();
    await listed.stop();
    expect(steps).toEqual(["up", "down"]);
  });

  it("leaves a value alone whose bootstrap or shutdown is no function", async () => {
    const app = createApp(
      createModule(
        [
          {
            provide: token<object>("CONFIG"),
            useValue: { bootstrap: { eager: true }, shutdown: 5 },
          },
          { provide: token<null>("NOTHING"), useValue: null },
        ],
        { name: "Root" },
      ),
    );
    await app.start();
    await app.stop();
  });
});

describe("the v5 data API", () => {
  it("describes the application's body limit, its authenticator and the scheme of a 401", () => {
    class Tokens {
      readonly scheme = 'Basic realm="api"';
      authenticate(): undefined {
        return undefined;
      }
    }
    const plain = createApp(AppModule).describe();
    expect(plain.maxBodySize).toBeUndefined();
    expect(plain.authenticator).toBeUndefined();
    expect(plain.scheme).toBe("Bearer");
    const set = createApp(AppModule, {
      maxBodySize: 0,
      authenticate: Tokens,
    }).describe();
    expect(set).toMatchObject({
      maxBodySize: 0,
      authenticator: "Tokens",
      scheme: 'Basic realm="api"',
    });
  });

  it("describes the application, with names and never a provider's value", () => {
    const app = createApp(AppModule, { prefix: "/api" });
    const description = app.describe();
    expect(description.version).toBe(1);
    expect(
      description.routes.map(
        ({
          method,
          path,
          controller: c,
          handler,
          status,
          validates,
          scope,
        }) => ({
          method,
          path,
          c,
          handler,
          status,
          validates,
          scope,
        }),
      ),
    ).toEqual([
      {
        method: "GET",
        path: "/api/users/:id",
        c: "UserController",
        handler: "get",
        status: 200,
        validates: ["params"],
        scope: "application",
      },
      {
        method: "POST",
        path: "/api/users",
        c: "UserController",
        handler: "create",
        status: 201,
        validates: ["body"],
        scope: "application",
      },
    ]);
    expect(description.edges).toEqual(
      expect.arrayContaining([
        { from: "UserController", to: "UserService" },
        { from: "UserService", to: "AuditLog" },
        { from: "UserService", to: "API_KEY" },
      ]),
    );
    expect(description.providers).toEqual(
      expect.arrayContaining([
        {
          token: "API_KEY",
          kind: "value",
          scope: "application",
          module: "AppModule",
        },
      ]),
    );
    expect(JSON.stringify(description)).not.toContain("SECRET-KEY");
    expect(description.routes[0].source?.file).toMatch(/next\.spec\.ts$/);
  });

  it("passes on what a handler returns as micro does", async () => {
    @controller("/kinds")
    class Kinds {
      @GET("/text")
      text(): string {
        return "<p>hi</p>";
      }
      @GET("/none")
      none(): void {}
      @GET("/own")
      own(): Response {
        return new Response("teapot", { status: 418 });
      }
      @GET("/env")
      env({ env }: Input): unknown {
        return { env };
      }
    }
    const app = createApp(createModule([Kinds], { name: "Root" }));
    expect(await (await call(app, "/kinds/text")).text()).toBe("<p>hi</p>");
    expect((await call(app, "/kinds/none")).status).toBe(204);
    expect((await call(app, "/kinds/own")).status).toBe(418);
    const response = await app.handler(
      new Request("https://app.test/kinds/env"),
      { BUCKET: "b" } as never,
    );
    expect(await response.json()).toEqual({ env: { BUCKET: "b" } });
  });

  it("sends a string as text, never as HTML", async () => {
    @controller("/echo")
    class Echo {
      @GET("/")
      get({ query }: { query: Record<string, unknown> }): string {
        return `hi ${query.name}`;
      }
    }
    const app = createApp(createModule([Echo]));
    const response = await call(app, "/echo?name=<script>alert(1)</script>");
    expect(response.headers.get("content-type")?.toLowerCase()).toBe(
      "text/plain; charset=utf-8",
    );
    expect(await response.text()).toBe("hi <script>alert(1)</script>");
  });

  it("gives everything a handler returns the route's status, but a Response", async () => {
    const values: Record<string, () => unknown> = {
      object: () => ({ a: 1 }),
      promise: async () => "later",
      null: () => null,
      text: () => "made",
      nothing: () => undefined,
      bytes: () => new Uint8Array([104, 105]),
      stream: () => new Response("flow").body,
      own: () => new Response("mine", { status: 418 }),
    };
    type Kind = { params: Record<string, string> };
    const get = ({ params }: Kind): unknown => values[params.kind]();
    @controller("/")
    class Kinds {
      @GET("/default/:kind")
      standard(input: Kind): unknown {
        return get(input);
      }
      @GET("/ok/:kind", { status: 200 })
      ok(input: Kind): unknown {
        return get(input);
      }
      @GET("/created/:kind", { status: 201 })
      created(input: Kind): unknown {
        return get(input);
      }
    }
    const app = createApp(createModule([Kinds]));
    const server = await serve(app, { port: 0, studio: false });
    const { port } = server.address() as AddressInfo;
    const bodies: Record<string, string> = {
      object: '{"a":1}',
      promise: "later",
      null: "null",
      text: "made",
      nothing: "",
      bytes: "hi",
      stream: "flow",
      own: "mine",
    };
    try {
      for (const [prefix, status, empty] of [
        ["default", 200, 204],
        ["ok", 200, 200],
        ["created", 201, 201],
      ] as const) {
        for (const kind of Object.keys(values)) {
          const path = `/${prefix}/${kind}`;
          const expected =
            kind === "own" ? 418 : kind === "nothing" ? empty : status;
          for (const response of [
            await call(app, path),
            await fetch(`http://127.0.0.1:${port}${path}`),
          ]) {
            expect([path, response.status, await response.text()]).toEqual([
              path,
              expected,
              bodies[kind],
            ]);
          }
        }
      }
      // An empty answer says so, instead of an empty chunked body.
      const made = await fetch(`http://127.0.0.1:${port}/created/nothing`);
      expect(made.headers.get("content-length")).toBe("0");
    } finally {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it.each([204, 205, 304])(
    "answers status %i with no body, whatever the handler returns",
    async (status) => {
      const values: Record<string, () => unknown> = {
        object: () => ({ deleted: true }),
        promise: () => Promise.resolve({ deleted: true }),
        boolean: () => true,
        null: () => null,
        text: () => "deleted",
        nothing: () => undefined,
      };
      @controller("/decorated")
      class Empty {
        @GET("/:kind", { status })
        get({ params }: { params: Record<string, string> }): unknown {
          return values[params.kind]();
        }
        @GET("/own/response", { status })
        own(): Response {
          return new Response("mine", { status: 202 });
        }
      }
      const Data = defineController("/data", {
        routes: (route) => ({
          get: route.GET("/:kind", { status }, ({ params }) =>
            values[params.kind](),
          ),
        }),
      });
      const wrapped = {
        name: "pass",
        intercept: (_: unknown, next: () => unknown) => next(),
      };
      const app = createApp(createModule([Empty, Data]));
      const intercepted = createApp(createModule([Empty, Data]), {
        interceptors: [wrapped as never],
      });
      // Also on a socket, where @expressots/micro/node answers without a Fetch Response.
      const server = await serve(app, { port: 0 });
      const { port } = server.address() as AddressInfo;
      try {
        for (const style of ["decorated", "data"]) {
          for (const kind of Object.keys(values)) {
            for (const response of [
              await call(app, `/${style}/${kind}`),
              await call(intercepted, `/${style}/${kind}`),
              await fetch(`http://127.0.0.1:${port}/${style}/${kind}`),
            ]) {
              expect([kind, response.status]).toEqual([kind, status]);
              expect(await response.text()).toBe("");
              expect(response.headers.get("content-type")).toBeNull();
            }
          }
        }
        // A Response is the handler's own answer.
        const own = await call(app, "/decorated/own/response");
        expect([own.status, await own.text()]).toEqual([202, "mine"]);
      } finally {
        await new Promise((resolve) => server.close(resolve));
      }
    },
  );
});

describe("the list of modules", () => {
  @controller("/health")
  class HealthController {
    @GET("/")
    check(): string {
      return "up";
    }
  }
  const Version = defineController("/version", {
    name: "VersionController",
    routes: (route) => ({ get: route.GET("/", {}, () => "v5") }),
  });
  const Health = createModule([HealthController], { name: "Health" });

  it("keeps its order, for routes and providers", () => {
    const app = createApp([Health, AppModule, createModule([Version])]);
    const { routes, providers } = app.describe();
    expect(routes.map((route) => route.path)).toEqual([
      "/health",
      "/users/:id",
      "/users",
      "/version",
    ]);
    expect(providers.map((provider) => provider.token)).toEqual([
      "UserService",
      "AuditLog",
      "API_KEY",
      "EventEmitter",
    ]);
  });

  it("refuses a route that an earlier one leaves nothing (EXP1009)", async () => {
    const Me = createModule([
      defineController("/users", {
        name: "MeController",
        routes: (route) => ({ me: route.GET("/me", {}, () => "me") }),
      }),
    ]);
    const first = createApp([Me, AppModule]);
    expect(await (await call(first, "/users/me")).text()).toBe("me");
    expect(() => createApp([AppModule, Me])).toThrow(
      /GET \/users\/me .*can never answer[^]*GET \/users\/:id[^]*List \/users\/me first/,
    );
  });

  it.each([
    [["/:id", "/me"], false],
    [["/me", "/:id"], true],
    [["/*rest", "/a/:b"], false],
    [["/:id", "/*rest"], true],
    [["/:id/*rest", "/*all"], true],
    [["/*rest", "/:id/*all"], false],
    [["/:name.json", "/:id"], true],
    [["/:id", "/:name.json"], false],
    [["/:a/b", "/a/:b"], true],
    // Several parameters, or a colon, in one segment: not every value fits.
    [["/::x", "/:id"], true],
    [["/:id", "/::x"], false],
    [["/:a:b", "/:id"], true],
    [["/:id", "/:a:b"], false],
    [["/:a-:b", "/:id"], true],
    [["/:a-:b", "/:x-to-:y"], false],
    [["/:x-to-:y", "/:a-:b"], true],
    // Text around a parameter.
    [["/v:n", "/:id"], true],
    [["/v:n", "/v1"], false],
    [["/v:n", "/v"], true],
    [["/:name.json", "/:file.min.json"], false],
    [["/:file.min.json", "/:name.json"], true],
    [["/file-:a.json", "/:name.json"], true],
    // Wildcards: one takes a segment or more, a parameter exactly one.
    [["/a/*rest", "/a"], true],
    [["/a/*rest", "/a/:b/c"], false],
    [["/:id", "/:id/*rest"], true],
    [["/:a/:b", "/:a/*rest"], true],
    // Letter case and encoding, as the router reads them.
    [["/Me", "/me"], false],
    [["/:id", "/ME"], false],
    [["/caf\u00e9", "/caf%C3%A9"], false],
    [["/:id", "/caf\u00e9"], false],
    // Longer and shorter ones.
    [["/:id", "/:id/orders"], true],
    [["/:id/orders", "/:id"], true],
    [["/:id/orders", "/7/orders"], false],
    [["/v1/:id", "/v2/:id"], true],
    [["/v1/:id", "/v2/me"], true],
    [["/v1/:id", "/v1/me"], false],
  ])("in the order %j can all answer: %s", (paths, all) => {
    const list = createModule([
      defineController("/", {
        name: "Paths",
        routes: (route) => ({
          first: route.GET(paths[0], {}, () => 1),
          last: route.GET(paths[1], {}, () => 2),
          other: route.POST(paths[1], {}, () => 3),
        }),
      }),
    ]);
    if (all) expect(createApp(list).routes()).toHaveLength(3);
    else expect(() => createApp(list)).toThrow("can never answer a request");
  });

  it("keeps routes of other methods, and of other versions, apart", () => {
    const of = (prefix: string) =>
      defineController(prefix, {
        name: `Users${prefix}`,
        routes: (route) => ({ one: route.GET("/:id", {}, () => 1) }),
      });
    const Me = defineController("/v2/users", {
      name: "Me",
      routes: (route) => ({
        change: route.PATCH("/me", {}, () => 2),
        remove: route.DELETE("/me", {}, () => 3),
      }),
    });
    const list = createModule([of("/v1/users"), of("/v2/users"), Me]);
    expect(createApp(list).routes()).toHaveLength(4);
  });

  it("says what helps: another order, or one route less", () => {
    const fixOf = (...paths: Array<string>): unknown => {
      try {
        createApp(
          createModule(
            paths.map((path, index) =>
              defineController("/users", {
                name: `C${index}`,
                routes: (route) => ({ get: route.GET(path, {}, () => 1) }),
              }),
            ),
          ),
        );
      } catch (error) {
        return (error as FrameworkError).details;
      }
      return undefined;
    };
    expect(fixOf("/:id", "/me")).toMatchObject({
      requestedBy: "GET /users/me (C1.get)",
      why: "GET /users/:id (C0.get) is first and takes all of them.",
      fix: "List /users/me first, or change its path.",
    });
    // Each takes all of the other's: listed the other way, one still hides.
    for (const path of ["/:id", "/:key"])
      expect(fixOf("/:id", path)).toMatchObject({
        why: "GET /users/:id (C0.get) is first and takes all of them.",
        fix: "Delete one, or change its path.",
      });
  });

  it("serves a controller once, however often it is listed", () => {
    const Again = createModule([HealthController], { name: "Again" });
    for (const list of [
      [Health, Health],
      [Health, Again],
    ]) {
      expect(createApp(list).describe().routes).toHaveLength(1);
    }
  });

  it("is the module createApp, which one module alone does not need", () => {
    const outline = (app: ReturnType<typeof createApp>) =>
      app
        .describe()
        .modules.map(({ name, controllers, imports }) => [
          name,
          controllers,
          imports,
        ]);
    expect(outline(createApp(AppModule))).toEqual([
      ["AppModule", ["UserController"], []],
    ]);
    expect(outline(createApp([AppModule, Health]))).toEqual([
      ["AppModule", ["UserController"], []],
      ["Health", ["HealthController"], []],
      ["createApp", [], ["AppModule", "Health"]],
    ]);
  });

  class Bare {}
  @onEvent(Bare)
  class BareHandler {
    handle(): void {}
  }
  it.each<[string, unknown, string | undefined]>([
    ["a controller", HealthController, "HealthController"],
    ["a controller from defineController", Version, "VersionController"],
    ["a provider", AuditLog, "AuditLog"],
    ["a class without a decorator", Bare, "Bare"],
    ["an event handler", BareHandler, "BareHandler"],
    ["a value", { provide: API_KEY, useValue: "SECRET-KEY" }, "API_KEY"],
    ["a listener", on(Bare, {}, () => undefined), "on(Bare)"],
    ["what an import cycle leaves", undefined, undefined],
    ["null", null, undefined],
    ["a list in the list", [AppModule], undefined],
  ])("refuses %s, and says where it belongs", (_what, entry, name) => {
    // What has no name is told by its place.
    const roots: Array<[unknown, string]> = [
      [[AppModule, entry], "entry 2"],
      [[entry], "entry 1"],
    ];
    // Alone, a list is only a list.
    if (!Array.isArray(entry)) roots.push([entry, "entry 1"]);
    for (const [root, place] of roots) {
      let error: unknown;
      try {
        createApp(root as never);
      } catch (thrown) {
        error = thrown;
      }
      expect(error).toBeInstanceOf(FrameworkError);
      expect(error).toMatchObject({
        code: "EXP4006",
        details: {
          requestedBy: "createApp()",
          fix:
            entry === undefined
              ? "Move what both need into a third."
              : "List it in a createModule([...]).",
        },
      });
      expect((error as Error).message.split("\n")[0]).toBe(
        `createApp() cannot take ${name ?? place}.`,
      );
      expect((error as Error).message).not.toContain("SECRET-KEY");
    }
  });
});

describe("v4's names and v4's meanings", () => {
  const code = (fn: () => unknown): string | undefined => {
    try {
      fn();
    } catch (error) {
      if (error instanceof FrameworkError)
        return `${error.code}: ${error.message.split("\n")[0]}`;
      throw error;
    }
    return undefined;
  };

  it("finds a @provide() class nobody lists, as v4 binds it, and names a class nobody provides", async () => {
    @provideSingleton()
    class Clock {
      now(): string {
        return "noon";
      }
    }
    class Unmarked {}
    @controller("/time")
    class Time {
      private readonly clock = inject(Clock);
      @GET("/")
      get(): string {
        return this.clock.now();
      }
    }
    const app = createApp(createModule([Time], { name: "Root" }));
    expect(await (await call(app, "/time")).text()).toBe("noon");
    expect(app.describe().providers).toContainEqual({
      token: "Clock",
      kind: "class",
      scope: "application",
      module: "provide",
    });

    @controller("/broken")
    class Broken {
      readonly missing = inject(Unmarked);
      @GET("/")
      get(): void {}
    }
    expect(code(() => createApp(createModule([Broken])))).toBe(
      "EXP1001: Broken needs Unmarked.",
    );
  });

  it("binds a class to another token with @provide(token)", async () => {
    abstract class Repository {
      abstract name(): string;
    }
    @provideSingleton(Repository)
    class MemoryRepository extends Repository {
      name(): string {
        return "memory";
      }
    }
    void MemoryRepository;
    @controller("/repo")
    class Repo {
      private readonly repository = inject(Repository);
      @GET("/")
      get(): string {
        return this.repository.name();
      }
    }
    const app = createApp(createModule([Repo]));
    expect(await (await call(app, "/repo")).text()).toBe("memory");
  });

  it("keeps @provide() per request, as v4 does: a controller that injects one is made per request", async () => {
    let made = 0;
    @provide()
    class CreateNoteUseCase {
      readonly id = ++made;
      execute(): number {
        return this.id;
      }
    }
    @controller("/notes")
    class Notes {
      private readonly createNote = inject(CreateNoteUseCase);
      @POST("/")
      create(): { id: number } {
        return { id: this.createNote.execute() };
      }
    }
    const app = createApp(createModule([Notes]));
    const first = await (await call(app, "/notes", { method: "POST" })).json();
    const second = await (await call(app, "/notes", { method: "POST" })).json();
    expect(second.id).toBe(first.id + 1);
    expect(app.describe().routes[0].scope).toBe("request");
  });

  it("freezes a controller made once per application, so one caller's data cannot reach the next", async () => {
    @controller("/last")
    class Last {
      last: unknown = undefined;
      @POST("/")
      remember({ body }: { body: unknown }): unknown {
        this.last = body;
        return this.last;
      }
    }
    @controller("/own", { scope: "request" })
    class Own {
      last: unknown = undefined;
      @POST("/")
      remember({ body }: { body: unknown }): unknown {
        this.last = body;
        return this.last;
      }
    }
    const errors = jest
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const app = createApp(createModule([Last, Own]));
    expect((await call(app, "/last", post({ a: 1 }))).status).toBe(500);
    errors.mockRestore();
    expect(await (await call(app, "/own", post({ a: 1 }))).json()).toEqual({
      a: 1,
    });
    expect(app.describe().routes.map((route) => route.scope)).toEqual([
      "application",
      "request",
    ]);
  });

  it("stops the start when a shared controller's field holds something a request could change (EXP1010)", () => {
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    for (const [value, refused] of [
      [[], true],
      [{ count: 0 }, true],
      [Object.create(null), true],
      [new Map(), true],
      [new Set(), true],
      // Object.freeze() does not stop Map.set(), nor reach what it holds.
      [Object.freeze(new Map()), true],
      [Object.freeze({ seen: [] }), true],
      [Object.freeze([Object.freeze({ a: 1 })]), false],
      [Object.freeze(cyclic), false],
      ["text", false],
      [null, false],
      [() => 1, false],
      [/x/, false],
      // Keyed by the request itself, so it shares nothing.
      [new WeakMap(), false],
    ] as Array<[unknown, boolean]>) {
      @controller("/field")
      class Shared {
        readonly held = value;
        @GET("/")
        get(): void {}
      }
      @controller("/field", { scope: "request" })
      class PerRequest {
        readonly held = value;
        @GET("/")
        get(): void {}
      }
      expect(code(() => createApp(createModule([Shared])))).toBe(
        refused ? "EXP1010: Shared.held can change." : undefined,
      );
      expect(code(() => createApp(createModule([PerRequest])))).toBeUndefined();
    }
  });

  it("names the field and the fix in EXP1010", () => {
    @controller("/seen")
    class Seen {
      private readonly names: Array<string> = [];
      @POST("/")
      add({ body }: { body: unknown }): Array<string> {
        this.names.push(String(body));
        return this.names;
      }
    }
    let error: unknown;
    try {
      createApp(createModule([Seen]));
    } catch (thrown) {
      error = thrown;
    }
    expect(error).toBeInstanceOf(FrameworkError);
    expect((error as FrameworkError).details).toMatchObject({
      requestedBy: "Seen.names",
      why: "every request shares it.",
      fix: "Use a local variable, a provider, or Object.freeze().",
    });
  });

  it("leaves injected state alone: it belongs to its provider, in both styles", async () => {
    const SETTINGS = token<{ hits: Array<number> }>("SETTINGS");
    const COUNTS = token<Map<string, number>>("COUNTS");
    @controller("/state")
    class Stateful {
      private readonly settings = inject(SETTINGS);
      private readonly counts = inject(COUNTS);
      private readonly audit = inject(AuditLog);
      @GET("/")
      get(): unknown {
        this.settings.hits.push(1);
        this.audit.record("hit");
        return this.settings.hits.length + this.counts.size;
      }
    }
    const Data = defineController("/data", {
      deps: { settings: SETTINGS, counts: COUNTS },
      routes: (route) => ({
        get: route.GET("/", {}, (_, { counts }) => counts.size),
      }),
    });
    const app = createApp(
      createModule([
        Stateful,
        Data,
        { provide: SETTINGS, useValue: { hits: [] } },
        {
          provide: COUNTS,
          useFactory: () => new Map(),
          scope: "application",
        },
      ]),
    );
    expect(await (await call(app, "/state")).json()).toBe(1);
    expect(await (await call(app, "/data")).json()).toBe(0);
  });

  it("names a module from its file: user.module.ts is UserModule", () => {
    expect(moduleNameOf({ file: "src/users/user.module.ts", line: 1 })).toBe(
      "UserModule",
    );
    expect(
      moduleNameOf({ file: "src/admin/audit-log.module.ts", line: 1 }),
    ).toBe("AuditLogModule");
    expect(moduleNameOf({ file: "src/app.ts", line: 1 })).toBe("app");
    expect(moduleNameOf(undefined)).toBe("module");
  });

  it("answers an AppError with its status and message, and takes a StatusCode", async () => {
    @controller("/missing")
    class Missing {
      @GET("/")
      get(): never {
        throw new AppError("No such thing", StatusCode.NotFound);
      }
    }
    const response = await call(createApp(createModule([Missing])), "/missing");
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({
      status: 404,
      detail: "No such thing",
    });
  });
});

describe("what v4's parameter decorators read, from the handler's one object", () => {
  const Tenant = z.object({ "x-tenant": z.string().min(1) });

  // v4: @param("id"), @query("page"), @body(), @headers("x-tenant"),
  // @cookies("session"), @request(). Standard decorators have no parameter
  // decorators, so v5 hands the handler one object with the same names.
  @controller("/v4")
  class Ported {
    @POST("/:id", { headers: Tenant })
    port({
      params,
      query,
      body,
      headers,
      cookies,
      request,
    }: {
      params: Record<string, string>;
      query: Record<string, string | Array<string>>;
      body: unknown;
      headers: { "x-tenant": string };
      cookies: Record<string, string>;
      request: Request;
    }): unknown {
      return {
        id: params.id,
        page: query.page,
        body,
        tenant: headers["x-tenant"],
        session: cookies.session,
        method: request.method,
      };
    }

    @GET("/raw")
    raw({
      headers,
      cookies,
    }: {
      headers: Record<string, string>;
      cookies: Record<string, string>;
    }): unknown {
      return { agent: headers["user-agent"], cookies };
    }
  }

  const app = () => createApp(createModule([Ported]));

  it("gives params, query, body, headers, cookies and the request", async () => {
    const response = await call(app(), "/v4/7?page=2", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-tenant": "acme",
        cookie: "session=abc%20123; theme=dark",
      },
      body: JSON.stringify({ title: "Hi" }),
    });
    expect(await response.json()).toEqual({
      id: "7",
      page: "2",
      body: { title: "Hi" },
      tenant: "acme",
      session: "abc 123",
      method: "POST",
    });
  });

  it("gives one headers object, with no inherited names, however often it is read", async () => {
    const route = defineController("/h", {
      routes: (route) => ({
        read: route.GET("/", {}, (input) => ({
          same: input.headers === input.headers,
          agent: input.headers["x-agent"],
          inherited: "constructor" in input.headers,
        })),
      }),
    });
    const response = await call(createApp(createModule([route])), "/h", {
      headers: { "X-Agent": "a" },
    });
    expect(await response.json()).toEqual({
      same: true,
      agent: "a",
      inherited: false,
    });
  });

  it.each([
    ["at once", (value: unknown) => ({ value })],
    ["later", async (value: unknown) => ({ value })],
  ])(
    "gives what a headers schema makes of them, be it false, 0, empty or nothing: %s",
    async (_name, validate) => {
      for (const made of [false, 0, "", 0n, Number.NaN, null, undefined]) {
        const seen: Array<unknown> = [];
        const route = defineController("/h", {
          routes: (route) => ({
            read: route.GET(
              "/",
              {
                headers: {
                  "~standard": {
                    version: 1 as const,
                    vendor: "test",
                    validate: () => validate(made),
                  },
                },
                interceptors: [
                  {
                    intercept(context, next) {
                      seen.push(context.input.headers);
                      return next();
                    },
                  },
                ],
              },
              (input) => {
                seen.push(input.headers);
                return "done";
              },
            ),
          }),
        });
        expect(
          await (await call(createApp(createModule([route])), "/h")).text(),
        ).toBe("done");
        expect(seen).toEqual([made, made]);
      }
    },
  );

  it("checks headers against the route's schema, and names the part", async () => {
    const response = await call(app(), "/v4/7", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    expect(response.status).toBe(400);
    expect((await response.json()).errors).toEqual([
      expect.objectContaining({ in: "headers", field: "x-tenant" }),
    ]);
    expect(app().describe().routes[0].validates).toEqual(["headers"]);
  });

  it("reads cookies safely: the first of a name wins, quotes go, a bad escape stays as sent", async () => {
    const response = await call(app(), "/v4/raw", {
      headers: {
        "user-agent": "test",
        cookie: `a=1; a=2; b="quoted"; c=%E0%A4%A; d="; e=""; f="x; __proto__=x`,
      },
    });
    const { agent, cookies } = await response.json();
    expect(agent).toBe("test");
    expect(cookies).toEqual({
      a: "1",
      b: "quoted",
      c: "%E0%A4%A",
      d: '"',
      e: "",
      f: '"x',
      ["__proto__"]: "x",
    });
    expect(({} as Record<string, unknown>).x).toBeUndefined();
  });
});

describe("StatusCode", () => {
  it("has v4's names and values, as a plain object", () => {
    const v4 = Object.entries(V4StatusCode).filter(
      ([name]) => Number.isNaN(Number(name)) && name !== "eEarlyHints",
    );
    expect(Object.entries(StatusCode)).toEqual(
      expect.arrayContaining(v4 as Array<[string, number]>),
    );
    expect(Object.keys(StatusCode)).toHaveLength(v4.length + 1);
    expect(StatusCode.EarlyHints).toBe(103);
  });
});
