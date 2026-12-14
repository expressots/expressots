// The v5 core, written once with decorators and run twice: by core's Jest
// config (legacy decorators, as core compiles) and by
// jest.next-standard.config.ts (standard decorators, the taught mode).

import type { AddressInfo } from "node:net";
import { serve } from "@expressots/micro/node";
import { z } from "zod";
import { FrameworkError } from "../diagnostics/framework-error";
import {
  Controller,
  Get,
  Injectable,
  Module,
  Post,
  controller,
  createApp,
  inject,
  module,
  token,
  HttpError,
  type Input,
} from "./index";

const API_KEY = token<string>("API_KEY");
const UserParams = z.object({ id: z.coerce.number().int().positive() });
const CreateUser = z.strictObject({
  name: z.string().min(1),
  email: z.email(),
});
type User = { id: number; name: string; email: string };

@Injectable()
class AuditLog {
  readonly entries: Array<string> = [];
  record(entry: string): void {
    this.entries.push(entry);
  }
}

@Injectable()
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

@Controller("/users")
class UserController {
  private readonly users = inject(UserService);

  @Get("/:id", { params: UserParams })
  get({ params }: { params: { id: number } }): User {
    const user = this.users.find(params.id);
    if (!user) throw new HttpError(404, `No user has id ${params.id}`);
    return user;
  }

  @Post("/", { body: CreateUser, status: 201 })
  create({ body }: { body: { name: string; email: string } }): User {
    return this.users.create(body);
  }
}

@Module({
  controllers: [UserController],
  providers: [
    UserService,
    AuditLog,
    { provide: API_KEY, useValue: "SECRET-KEY" },
  ],
})
class AppModule {}

const DataUsers = controller("/users", {
  name: "UserController",
  deps: { users: UserService },
  routes: (route) => ({
    get: route.get("/:id", { params: UserParams }, ({ params }, { users }) => {
      const user = users.find(params.id);
      if (!user) throw new HttpError(404, `No user has id ${params.id}`);
      return user;
    }),
    create: route.post(
      "/",
      { body: CreateUser, status: 201 },
      ({ body }, { users }) => users.create(body),
    ),
  }),
});

const dataModule = () =>
  module({
    name: "AppModule",
    controllers: [DataUsers],
    providers: [
      UserService,
      AuditLog,
      { provide: API_KEY, useValue: "SECRET-KEY" },
    ],
  });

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
    const root = module({ name: "Root", providers: [UserService, AuditLog] });
    expect(code(() => createApp(root))).toBe(
      "EXP1001: UserService needs API_KEY, but no module provides it.",
    );
  });

  it("stops the start when a singleton injects a request-scoped provider (EXP1003)", () => {
    @Injectable({ scope: "request" })
    class RequestContext {}
    @Injectable()
    class Tracker {
      readonly context = inject(RequestContext);
    }
    const root = module({ name: "Root", providers: [Tracker, RequestContext] });
    expect(code(() => createApp(root))).toBe(
      "EXP1003: Tracker is created once per application but injects RequestContext, which is created per request.",
    );
  });

  it("names a cycle (EXP1004)", () => {
    @Injectable()
    class First {
      readonly next: unknown = inject(Second);
    }
    @Injectable()
    class Second {
      readonly back: unknown = inject(First);
    }
    expect(
      code(() =>
        createApp(module({ name: "Root", providers: [First, Second] })),
      ),
    ).toBe("EXP1004: First needs Second, which needs First.");
  });

  it("refuses inject() outside the application (EXP1005)", () => {
    expect(code(() => inject(AuditLog))).toBe(
      "EXP1005: inject(AuditLog) was called outside the application.",
    );
  });

  it("refuses a token provided twice, and lets a test replace one (EXP1006)", () => {
    const other = module({ name: "Other", providers: [AuditLog] });
    const root = module({
      name: "Root",
      imports: [other],
      providers: [AuditLog],
    });
    expect(code(() => createApp(root))).toBe(
      "EXP1006: AuditLog is provided twice, by Other and Root.",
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

  it("gives undefined for an optional dependency nothing provides", () => {
    @Injectable()
    class Mailer {
      readonly transport = inject(token<string>("SMTP"), { optional: true });
    }
    const app = createApp(module({ name: "Root", providers: [Mailer] }));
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
    @Injectable({ scope: "request" })
    class RequestContext {
      readonly id = ++made;
    }
    @Controller("/who", { scope: "request" })
    class WhoController {
      private readonly context = inject(RequestContext);
      private readonly audit = inject(AuditLog);
      @Get("/")
      who(): { id: number; seen: number } {
        this.audit.record("seen");
        return { id: this.context.id, seen: this.audit.entries.length };
      }
    }
    const app = createApp(
      module({
        name: "Root",
        controllers: [WhoController],
        providers: [RequestContext, AuditLog],
      }),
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
  it("runs onBootstrap() once, dependencies first, on the first request, and onShutdown() in reverse", async () => {
    const steps: Array<string> = [];
    @Injectable()
    class Database {
      onBootstrap() {
        steps.push("database up");
      }
      onShutdown() {
        steps.push("database down");
      }
    }
    @Injectable()
    class Repository {
      readonly db = inject(Database);
      async onBootstrap() {
        steps.push("repository ready");
      }
      onShutdown() {
        steps.push("repository closed");
      }
    }
    @Controller("/")
    class Health {
      readonly repo = inject(Repository);
      @Get("/")
      ok() {
        return { steps: [...steps] };
      }
    }
    // Listed in the "wrong" order: what is needed is still made first.
    const app = createApp(
      module({
        name: "Root",
        controllers: [Health],
        providers: [Repository, Database],
      }),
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
    @Injectable()
    class Database {
      async onBootstrap() {
        await new Promise((resolve) => setTimeout(resolve, 10));
        steps.push("connected");
      }
      onShutdown() {
        steps.push("disconnected");
      }
    }
    @Controller("/")
    class Status {
      readonly db = inject(Database);
      @Get("/")
      status() {
        return { steps: [...steps] };
      }
    }
    const app = createApp(
      module({ name: "Root", controllers: [Status], providers: [Database] }),
    );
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

  it("answers 503 with a problem document while onBootstrap() has failed, and does not retry", async () => {
    let attempts = 0;
    @Injectable()
    class Database {
      onBootstrap() {
        attempts++;
        throw new Error("connection refused at db.internal:5432");
      }
    }
    const errors = jest
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const app = createApp(module({ name: "Root", providers: [Database] }), {
      environment: "production",
    });
    const first = await call(app, "/");
    const second = await call(app, "/");
    errors.mockRestore();
    expect(first.status).toBe(503);
    expect(await first.json()).toMatchObject({
      title: "Service Unavailable",
      detail: "The application did not start.",
      errorCode: "EXP4003",
    });
    expect(second.status).toBe(503);
    expect(attempts).toBe(1);
    await expect(app.start()).rejects.toThrow("connection refused");
  });
});

describe("the v5 data API", () => {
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
    @Controller("/kinds")
    class Kinds {
      @Get("/text")
      text(): string {
        return "<p>hi</p>";
      }
      @Get("/none")
      none(): void {}
      @Get("/own")
      own(): Response {
        return new Response("teapot", { status: 418 });
      }
      @Get("/env")
      env({ env }: Input): unknown {
        return { env };
      }
    }
    const app = createApp(module({ name: "Root", controllers: [Kinds] }));
    expect(await (await call(app, "/kinds/text")).text()).toBe("<p>hi</p>");
    expect((await call(app, "/kinds/none")).status).toBe(204);
    expect((await call(app, "/kinds/own")).status).toBe(418);
    const response = await app.handler(
      new Request("https://app.test/kinds/env"),
      { BUCKET: "b" } as never,
    );
    expect(await response.json()).toEqual({ env: { BUCKET: "b" } });
  });
});
