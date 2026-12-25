/**
 * createTestApp() with an application from v5's createApp(). Runs in both
 * decorator modes: jest.config.ts and jest.next-standard.config.ts.
 */

import { inspect } from "node:util";
import type { Middleware } from "@expressots/micro";
import { clientAddress, rateLimit } from "@expressots/micro/node";
import {
  AppError,
  EventEmitter,
  GET,
  POST,
  controller,
  createApp,
  createModule,
  inject,
  onEvent,
  provide,
  provideSingleton,
  requireAuth,
  token,
  type Authenticator,
  type Identity,
} from "../../../core/src/next/index";
import {
  cleanupAllTestApps,
  createTestApp,
  getActiveTestAppCount,
  loadTest,
  request as requestTo,
  setupExpressoTSMatchers,
  snapshotRequest,
  type TestAppResult,
} from "./index";

setupExpressoTSMatchers();

const GREETING = token<string>("GREETING");
const log: Array<string> = [];

@provideSingleton()
class Database {
  readonly secretOnMaking = process.env.V5_TEST_SECRET;
  rows: Array<string> = [];
  bootstrap(): void {
    if (process.env.V5_TEST_SECRET === "short")
      throw new Error("Set V5_TEST_SECRET to at least 32 bytes");
    log.push("bootstrap");
  }
  shutdown(): void {
    log.push("shutdown");
  }
}

@provideSingleton()
class UserService {
  readonly database = inject(Database);
  find(id: string): { id: string; name: string } {
    if (id === "0") throw new AppError("User 0 not found", 404);
    return { id, name: "Ada" };
  }
}

@provide()
class PerRequest {
  readonly id = Math.random();
}

@provideSingleton()
class KeyAuth implements Authenticator {
  authenticate(request: Request): Identity | undefined {
    return request.headers.get("authorization") === "Bearer good"
      ? { details: {}, roles: [] }
      : undefined;
  }
}

class Sent {}

@onEvent(Sent)
class SentHandler {
  async handle(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, 20));
    log.push("handled");
  }
}

@controller("/users")
class UserController {
  private readonly users = inject(UserService);
  private readonly database = inject(Database);
  private readonly greeting = inject(GREETING);
  private readonly events = inject(EventEmitter);

  @GET("/")
  list({ query }: { query: Record<string, unknown> }): unknown {
    return { greeting: this.greeting, query, rows: this.database.rows.length };
  }

  @GET("/env")
  env({ env, request }: { env: unknown; request: Request }): unknown {
    return {
      type: request.headers.get("content-type"),
      made: this.database.secretOnMaking ?? null,
      env: env === undefined,
    };
  }

  @GET("/slow")
  async slow(): Promise<string> {
    await new Promise((resolve) => setTimeout(resolve, 200));
    return "late";
  }

  @GET("/old")
  old(): Response {
    return new Response(null, { status: 302, headers: { location: "7" } });
  }

  @GET("/loop")
  loop(): Response {
    return new Response(null, {
      status: 302,
      headers: { location: "/api/users/loop" },
    });
  }

  @GET("/mine", { guards: [requireAuth()] })
  mine(): unknown {
    return { ok: true };
  }

  @GET("/:id")
  one({ params }: { params: Record<string, string> }): unknown {
    return this.users.find(params.id);
  }

  @POST("/", { status: 201 })
  create({ body }: { body: unknown }): unknown {
    this.database.rows.push("row");
    return { created: body };
  }

  @POST("/form", { status: 201 })
  form(): Response {
    return new Response(null, {
      status: 303,
      headers: { location: "/api/users/env" },
    });
  }

  @POST("/send", { status: 202 })
  async send(): Promise<unknown> {
    await this.events.emit(new Sent(), { defer: true });
    return { queued: true };
  }
}

const app = createApp(
  [
    createModule([
      UserController,
      SentHandler,
      { provide: GREETING, useValue: "hello-from-the-module" },
    ]),
  ],
  { prefix: "/api", authenticate: KeyAuth },
);

const open = (
  options: Parameters<typeof createTestApp>[1] = {},
): Promise<TestAppResult> => createTestApp(app, options);

beforeEach(() => {
  log.length = 0;
});

describe("with no options, inside beforeAll", () => {
  let test: TestAppResult;
  beforeAll(async () => {
    test = await createTestApp(app);
  });
  afterAll(() => test.cleanup());

  it("starts", () => expect(test.port).toBe(0));
});

describe("requests to a v5 application", () => {
  afterEach(cleanupAllTestApps);
  let test: TestAppResult;
  beforeEach(async () => {
    test = await open();
  });

  it("answers through the fluent request, with no port", async () => {
    const response = await test.request
      .get("/api/users")
      .query({ a: 1 })
      .expectStatus(200)
      .expectContentType("application/json")
      .expectBody({ greeting: "hello-from-the-module" })
      .expectBodyPath("query.a", "1")
      .expectTime({ lessThan: 1000 })
      .execute();
    expect(response.ok).toBe(true);
    expect(test.port).toBe(0);
    (
      expect(response) as unknown as { toHaveStatus(n: number): void }
    ).toHaveStatus(200);
  });

  it("sends a body, headers and a token", async () => {
    await test.request
      .post("/api/users")
      .send({ name: "Bo" })
      .expectStatus(201)
      .expectBody({ created: { name: "Bo" } })
      .execute();
    await test.request
      .get("/api/users/mine")
      .auth("good")
      .expectStatus(200)
      .execute();
  });

  it("gives v5's problem documents for a refusal, a thrown error and no route", async () => {
    await test.request
      .get("/api/users/mine")
      .expectStatus(401)
      .expectHeader("www-authenticate", "Bearer")
      .expectBodyPath("errorCode", "EXP2005")
      .execute();
    await test.request
      .get("/api/users/0")
      .expectStatus(404)
      .expectBodyPath("detail", "User 0 not found")
      .execute();
    await test.request.get("/nowhere").expectStatus(404).execute();
  });

  it("answers HEAD without a body", async () => {
    const response = await test.request
      .head("/api/users")
      .expectStatus(200)
      .execute();
    expect(response.text).toBe("");
  });

  it("fails an assertion with the same words as over HTTP", async () => {
    await expect(
      test.request.get("/api/users").expectStatus(201).execute(),
    ).rejects.toThrow("Expected status 201, but got 200");
  });

  it("follows redirects as fetch() does", async () => {
    await test.request
      .get("/api/users/old")
      .expectStatus(200)
      .expectBody({ id: "7" })
      .execute();
    // 303 turns a POST into a GET, without the body or its headers.
    await test.request
      .post("/api/users/form")
      .send({ a: 1 })
      .expectStatus(200)
      .expectBodyPath("type", null)
      .execute();
    await expect(test.request.get("/api/users/loop").execute()).rejects.toThrow(
      "redirects more than 20 times",
    );
  });

  it("times out", async () => {
    await expect(
      test.request.get("/api/users/slow").timeout(10).execute(),
    ).rejects.toThrow("Request timed out after 10ms");
  });

  it("is reached by request(), snapshotRequest() and loadTest()", async () => {
    await requestTo(test).get("/api/users/1").expectStatus(200).execute();
    await snapshotRequest(test).get("/api/users/1").expectStatus(200).execute();
    const quiet = jest
      .spyOn(console, "log")
      .mockImplementation(() => undefined);
    const results = await loadTest(test.baseUrl, {
      endpoint: "/api/users/1",
      concurrent: 5,
      duration: "50ms",
    });
    quiet.mockRestore();
    expect(results.errorRate).toBe(0);
    expect(results.totalRequests).toBeGreaterThan(0);
  });

  it("gives handlers no env, as serve() does", async () => {
    await test.request
      .get("/api/users/env")
      .expectBodyPath("env", true)
      .execute();
  });
});

describe("the client address of a v5 test application", () => {
  const report: Middleware = async (_request, ctx, next) => {
    const response = await next();
    response.headers.set("x-in-middleware", `${ctx.clientAddress}`);
    return response;
  };
  /** An application with a limiter of its own. */
  const limited = (): ReturnType<typeof createApp> => {
    @controller("/limited")
    class Limited {
      @GET("/", { middleware: [rateLimit({ max: 2 })] })
      read(): string {
        return "ok";
      }

      @GET("/address", { middleware: [report] })
      address({ request }: { request: Request }): unknown {
        return { address: clientAddress(request) ?? null };
      }

      @GET("/moved")
      moved(): Response {
        return new Response(null, {
          status: 302,
          headers: { location: "/limited/address" },
        });
      }
    }
    return createApp([createModule([Limited])]);
  };
  const statuses = async (test: TestAppResult): Promise<Array<number>> => {
    const seen: Array<number> = [];
    for (let count = 0; count < 3; count++)
      seen.push((await test.request.get("/limited").execute()).status);
    return seen;
  };

  it("is 127.0.0.1 in a handler and in middleware, after a redirect too", async () => {
    const test = await createTestApp(limited());
    for (const path of ["/limited/address", "/limited/moved"]) {
      const { body, headers } = await test.request.get(path).execute();
      expect(body).toEqual({ address: "127.0.0.1" });
      expect(headers["x-in-middleware"]).toBe("127.0.0.1");
    }
    await test.cleanup();
  });

  it("lets rateLimit() count all requests together, without a warning", async () => {
    const warn = jest.spyOn(console, "warn").mockImplementation();
    const app = limited();
    const first = await createTestApp(app);
    expect(await statuses(first)).toEqual([200, 200, 429]);

    // A limiter of its own starts fresh; the same one keeps its count.
    const second = await createTestApp(limited());
    expect(await statuses(second)).toEqual([200, 200, 429]);
    const again = await createTestApp(app);
    expect(await statuses(again)).toEqual([429, 429, 429]);

    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
    await Promise.all([first, second, again].map((test) => test.cleanup()));
  });
});

describe("the life of a v5 test application", () => {
  afterEach(cleanupAllTestApps);
  it("starts before the first request and stops once", async () => {
    const test = await open();
    expect(log).toEqual(["bootstrap"]);
    expect(getActiveTestAppCount()).toBe(1);
    await test.cleanup();
    await test.cleanup();
    await test.app.close();
    expect(log).toEqual(["bootstrap", "shutdown"]);
    expect(getActiveTestAppCount()).toBe(0);
    await expect(
      test.request.get("/api/users").execute(),
    ).rejects.toMatchObject({
      code: "EXP4007",
    });
  });

  it("registers cleanup in afterAll only when asked to, and once it has started", async () => {
    const hook = jest
      .spyOn(globalThis, "afterAll")
      .mockImplementation(() => undefined);
    try {
      await (await createTestApp(app)).cleanup();
      expect(hook).not.toHaveBeenCalled();
      log.length = 0;
      const failing = {
        env: { V5_TEST_SECRET: "short" },
        autoCleanup: true,
      };
      await expect(createTestApp(app, failing)).rejects.toThrow();
      expect(hook).not.toHaveBeenCalled();
      await createTestApp(app, { autoCleanup: true });
      expect(hook).toHaveBeenCalledTimes(1);
      await (hook.mock.calls[0][0] as () => Promise<void>)();
      expect(log).toEqual(["bootstrap", "shutdown"]);
    } finally {
      hook.mockRestore();
    }
  });

  it("waits for deferred work before it stops", async () => {
    const test = await open();
    await test.request.post("/api/users/send").expectStatus(202).execute();
    await test.cleanup();
    expect(log).toEqual(["bootstrap", "handled", "shutdown"]);
  });

  it("has its own instances, whatever other tests did", async () => {
    const first = await open();
    await first.request.post("/api/users").send({}).expectStatus(201).execute();
    const second = await open();
    await first.request.get("/api/users").expectBodyPath("rows", 1).execute();
    await second.request.get("/api/users").expectBodyPath("rows", 0).execute();
  });

  it("rejects with bootstrap()'s error, and the next one starts", async () => {
    await expect(open({ env: { V5_TEST_SECRET: "short" } })).rejects.toThrow(
      "Set V5_TEST_SECRET to at least 32 bytes",
    );
    expect(process.env.V5_TEST_SECRET).toBeUndefined();
    expect(getActiveTestAppCount()).toBe(0);
    const test = await open();
    await test.request.get("/api/users").expectStatus(200).execute();
  });

  it("shuts down what a failed start left, with `shutdown: true`", async () => {
    @provideSingleton()
    class Pool {
      shutdown(): void {
        log.push("pool closed");
      }
    }
    @provideSingleton()
    class Migrations {
      readonly pool = inject(Pool);
      bootstrap(): void {
        throw new Error("The migration failed");
      }
      shutdown(): void {
        log.push("never started, never stopped");
      }
    }
    const failing = createApp(createModule([Migrations], { name: "Failing" }));
    await expect(createTestApp(failing)).rejects.toThrow("migration failed");
    expect(log).toEqual([]);
    await expect(createTestApp(failing, { shutdown: true })).rejects.toThrow(
      "migration failed",
    );
    expect(log).toEqual(["pool closed"]);
  });

  it("rejects its cleanup with the providers that did not stop, once all were asked", async () => {
    @provideSingleton()
    class Pool {
      shutdown(): void {
        log.push("pool closed");
      }
    }
    @provideSingleton()
    class Cache {
      readonly pool = inject(Pool);
      shutdown(): void {
        throw new Error("busy");
      }
    }
    const test = await createTestApp(
      createApp(createModule([Cache], { name: "Root" })),
    );
    await expect(test.cleanup()).rejects.toThrow("shutdown() failed: Cache.");
    expect(log).toEqual(["pool closed"]);
  });

  it("sets env before the providers are made, and puts it back", async () => {
    const test = await open({ env: { V5_TEST_SECRET: "given" } });
    await test.request
      .get("/api/users/env")
      .expectBodyPath("made", "given")
      .execute();
    await test.cleanup();
    expect(process.env.V5_TEST_SECRET).toBeUndefined();
  });
});

describe("the providers of a v5 test application", () => {
  afterEach(cleanupAllTestApps);
  it("reads them by class and by token", async () => {
    const test = await open();
    expect(test.app.get(UserService).find("1").name).toBe("Ada");
    expect(test.container.get(UserService)).toBe(test.app.get(UserService));
    const greeting: string = test.app.get(GREETING);
    expect(greeting).toBe("hello-from-the-module");
    expect(test.app.get(PerRequest)).not.toBe(test.app.get(PerRequest));
    expect(test.app.isBound(UserService)).toBe(true);
    // Marked, listed by no module, injected by nothing.
    expect(test.app.isBound(PerRequest)).toBe(true);
    expect(test.app.isBound(class Unknown {})).toBe(false);
    expect(test.app.isBound("UserService")).toBe(false);
  });

  it("replaces them with mocks, under singletons too", async () => {
    class FakeDatabase {
      rows = ["a", "b"];
    }
    const test = await open({
      mockProviders: [
        {
          provide: UserService,
          useValue: { find: () => ({ id: "m", name: "Mock" }) },
        },
        { provide: Database, useClass: FakeDatabase as never },
        { provide: GREETING, useFactory: () => "mocked" },
      ],
    });
    await test.request
      .get("/api/users/0")
      .expectStatus(200)
      .expectBody({ name: "Mock" })
      .execute();
    await test.request
      .get("/api/users")
      .expectBody({ greeting: "mocked", rows: 2 })
      .execute();
    const other = await open();
    await other.request.get("/api/users/0").expectStatus(404).execute();
  });

  it("asks a plain authenticate function, or the mock given for it", async () => {
    const byKey = (request: Request): Identity | undefined =>
      request.headers.get("x-key") === "good" ? { details: {} } : undefined;
    const keyed = createApp([createModule([UserController, SentHandler])], {
      authenticate: byKey,
      overrides: [{ provide: GREETING, useValue: "overridden" }],
    });
    const test = await createTestApp(keyed);
    await test.request
      .get("/users")
      .expectBody({ greeting: "overridden" })
      .execute();
    await test.request.get("/users/mine").expectStatus(401).execute();
    await test.request
      .get("/users/mine")
      .set("x-key", "good")
      .expectStatus(200)
      .execute();
    const mocked = await createTestApp(keyed, {
      mockProviders: [
        {
          provide: byKey as never,
          useValue: { authenticate: () => ({ details: {} }) },
        },
      ],
    });
    await mocked.request.get("/users/mine").expectStatus(200).execute();
    await test.request.get("/users/mine").expectStatus(401).execute();
  });

  it.each([
    [
      "overrideProvider",
      (test: TestAppResult) => test.app.overrideProvider(UserService, {}),
    ],
    [
      "container.rebind",
      (test: TestAppResult) => test.container.rebind(UserService),
    ],
    ["getHttpServer", (test: TestAppResult) => test.app.getHttpServer()],
    ["a string token", (test: TestAppResult) => test.app.get("UserService")],
  ])("says what to do instead of %s", async (_name, call) => {
    const test = await open();
    let error: { code?: string; details?: { fix?: string } } = {};
    try {
      call(test);
    } catch (thrown) {
      error = thrown as typeof error;
    }
    expect(error.code).toBe("EXP4007");
    expect(error.details?.fix).toBeTruthy();
  });

  it.each([{ provide: UserService }, { provide: "UserService", useValue: {} }])(
    "refuses a mock that would replace nothing: %p",
    async (mock) => {
      const before = process.env.NODE_ENV;
      await expect(open({ mockProviders: [mock] })).rejects.toMatchObject({
        code: "EXP4007",
      });
      expect(process.env.NODE_ENV).toBe(before);
    },
  );
});

it("takes an application with a controller in its list", async () => {
  @controller("/loose")
  class Loose {
    private readonly users = inject(UserService);
    @GET("/")
    first(): unknown {
      return this.users.find("1");
    }
  }
  const test = await createTestApp(createApp([Loose]), {
    mockProviders: [
      { provide: UserService, useValue: { find: () => ({ name: "Mock" }) } },
    ],
  });
  await test.request
    .get("/loose")
    .expectStatus(200)
    .expectBody({ name: "Mock" })
    .execute();
});

it("leaves no provider's value where printing an application shows it", () => {
  expect(inspect(app, { depth: 10, showHidden: true })).not.toContain(
    "hello-from-the-module",
  );
  expect(JSON.stringify(app)).toBe("{}");
});
