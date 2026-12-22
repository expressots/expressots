// The same tests against a v4 application and the v5 application that
// replaces it: what `expressots upgrade` relies on when it changes
// `createTestApp(App)` to `createTestApp(app)` and nothing else.

import "reflect-metadata";
import {
  AppError,
  createTestApp,
  CreateModule,
  inject,
  loadTest,
  provideSingleton,
  type IBootstrap,
  type TestAppResult,
} from "@expressots/core";
import * as next from "@expressots/core/next";
import { AppExpress } from "./application-express";
import { body, controller, Get, param, Post, query } from "./express-utils/decorators";

const checkSecret = (): void => {
  if ((process.env.PARITY_SECRET ?? "").length < 8)
    throw new Error("Set PARITY_SECRET to at least 8 characters");
};
const findUser = (id: string): { id: string; name: string } => {
  if (id === "0") throw new AppError("User 0 not found", 404);
  return { id, name: "Ada" };
};

@provideSingleton(UserService)
class UserService implements IBootstrap {
  bootstrap(): void {
    checkSecret();
  }
  find(id: string): { id: string; name: string } {
    return findUser(id);
  }
}

@controller("/users")
class UserController {
  constructor(@inject(UserService) private readonly users: UserService) {}
  @Get("/") list(@query() asked: unknown): unknown {
    return { asked };
  }
  @Get("/:id") one(@param("id") id: string): unknown {
    return this.users.find(id);
  }
  @Post("/") create(@body() given: unknown): unknown {
    return { created: given };
  }
}

class App extends AppExpress {
  private readonly container = this.configContainer([CreateModule([UserController])]);
  globalConfiguration(): void {
    this.setGlobalRoutePrefix("/api");
  }
  async configureServices(): Promise<void> {
    this.Middleware.parse();
    this.Middleware.setErrorHandler({ problemJson: true });
  }
}

@next.provideSingleton()
class NextUserService {
  bootstrap(): void {
    checkSecret();
  }
  find(id: string): { id: string; name: string } {
    if (id === "0") throw new next.AppError("User 0 not found", next.StatusCode.NotFound);
    return findUser(id);
  }
}

@next.controller("/users")
class NextUserController {
  private readonly users = next.inject(NextUserService);
  @next.GET("/") list({ query: asked }: { query: unknown }): unknown {
    return { asked };
  }
  @next.GET("/:id") one({ params }: { params: Record<string, string> }): unknown {
    return this.users.find(params.id);
  }
  @next.POST("/", { status: 201 }) create({ body: given }: { body: unknown }): unknown {
    return { created: given };
  }
}

const app = next.createApp([next.createModule([NextUserController])], { prefix: "/api" });

const env = { PARITY_SECRET: "long enough" };

describe.each([
  { version: "v4", Service: UserService, make: (o: object) => createTestApp(App, o) },
  { version: "v5", Service: NextUserService, make: (o: object) => createTestApp(app, o) },
])("one test file, on $version", ({ Service, make }) => {
  describe("once started", () => {
    let test: TestAppResult;
    beforeAll(async () => {
      test = await make({ env, port: 0, autoCleanup: false });
    });
    afterAll(() => test.cleanup());

    it("reads", async () => {
      await test.request
        .get("/api/users")
        .query({ a: "1" })
        .expectStatus(200)
        .expectContentType(/json/)
        .expectBody({ asked: { a: "1" } })
        .execute();
      const response = await test.request.get("/api/users/7").expectStatus(200).execute();
      expect(response.body).toEqual({ id: "7", name: "Ada" });
      expect(response).toMatchObject({ ok: true, clientError: false, serverError: false });
    });

    it("writes", async () => {
      await test.request
        .post("/api/users")
        .send({ name: "Bo" })
        .expectStatus(201)
        .expectBodyPath("created.name", "Bo")
        .execute();
    });

    it("answers failures", async () => {
      await test.request
        .get("/api/users/0")
        .expectStatus(404)
        .expectBodyPath("detail", "User 0 not found")
        .execute();
      await test.request
        .get("/api/nowhere")
        .expectStatus(404)
        .expectBodyPath("errorCode", "EXP2003")
        .execute();
      await test.request
        .post("/api/users")
        .set("Content-Type", "application/json")
        .send("{")
        .expectStatus(400)
        .execute();
    });

    it("gives its providers", () => {
      expect(test.container.get<UserService>(Service).find("1").name).toBe("Ada");
    });

    it("takes a load test", async () => {
      const quiet = jest.spyOn(console, "log").mockImplementation(() => undefined);
      const results = await loadTest(test.baseUrl, {
        endpoint: "/api/users/1",
        concurrent: 5,
        duration: "100ms",
        warmupRequests: 0,
      });
      quiet.mockRestore();
      expect(results.errorRate).toBe(0);
    });
  });

  it("takes mocks", async () => {
    const test = await make({
      env,
      autoCleanup: false,
      mockProviders: [{ provide: Service, useValue: { find: () => ({ name: "Mock" }) } }],
    });
    await test.request.get("/api/users/1").expectBody({ name: "Mock" }).execute();
    await test.cleanup();
  });
});

// On v5 alone: a v4 start that fails here leaves something open, and Jest
// would not exit. examples/02 and 03 test the same on v4.
it.each(["", "short"])("stops a v5 start when the secret is %p", async (PARITY_SECRET) => {
  await expect(createTestApp(app, { env: { PARITY_SECRET } })).rejects.toThrow(
    "Set PARITY_SECRET to at least 8 characters",
  );
});
