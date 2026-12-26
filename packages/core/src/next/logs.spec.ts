// What a v5 application logs, and requestLog() in one. As the other specs
// here, it runs twice: with legacy and with standard decorators.

import { requestLog } from "@expressots/micro/middleware";
import {
  EventEmitter,
  GET,
  POST,
  controller,
  createApp,
  createModule,
  inject,
  onEvent,
  provideSingleton,
  requireAuth,
  type Authenticator,
  type EventHandler,
  type Identity,
} from "./index";

class NoOne implements Authenticator {
  authenticate(): Identity | undefined {
    return undefined;
  }
}

class Ordered {}

@onEvent(Ordered)
class Mail implements EventHandler<Ordered> {
  handle(): void {
    throw new Error("smtp down");
  }
}

@controller("/orders")
class Orders {
  private readonly events = inject(EventEmitter);

  @GET("/")
  list(): Array<number> {
    return [];
  }

  @GET("/boom", { public: true })
  boom(): never {
    throw new Error("no rows");
  }

  @POST("/", { public: true, status: 201 })
  async create(): Promise<{ id: number }> {
    await this.events.emit(new Ordered());
    return { id: 1 };
  }
}

type Printed = { level: string; args: Array<unknown> };
let printed: Array<Printed>;

beforeEach(() => {
  printed = [];
  for (const level of ["info", "error"] as const)
    jest
      .spyOn(console, level)
      .mockImplementation((...args) => void printed.push({ level, args }));
});
afterEach(() => jest.restoreAllMocks());

const linesOf = (): Array<Record<string, unknown>> =>
  printed.map(({ args }) => {
    expect(args).toHaveLength(1);
    expect(args[0]).not.toContain("\n");
    return JSON.parse(args[0] as string) as Record<string, unknown>;
  });

const app = (environment: string) =>
  createApp([createModule([Orders, Mail], { name: "Root" })], {
    environment,
    authenticate: NoOne,
    guards: [requireAuth()],
    middleware: [requestLog()],
  });

const call = (
  target: ReturnType<typeof app>,
  path: string,
  method = "GET",
): Promise<Response> =>
  target.handler(
    new Request(`https://api.test${path}?token=s3cret`, { method }),
  );

describe("a v5 application in production", () => {
  it("logs requests, refusals, 404s, errors and failed listeners as JSON", async () => {
    const production = app("production");
    await call(production, "/orders");
    await call(production, "/none");
    await call(production, "/orders/boom");
    await call(production, "/orders", "POST");
    expect(JSON.stringify(printed)).not.toContain("s3cret");
    expect(linesOf()).toMatchObject([
      { level: "info", message: "GET /orders 401", statusCode: 401 },
      { level: "info", message: "GET /none 404", statusCode: 404 },
      {
        level: "error",
        severity: "ERROR",
        method: "GET",
        path: "/orders/boom",
        error: { name: "Error", message: "no rows" },
      },
      { level: "info", message: "GET /orders/boom 500", statusCode: 500 },
      {
        level: "error",
        message: "The listener Mail failed on Ordered; the others still ran",
        error: { message: "smtp down" },
      },
      { level: "info", message: "POST /orders 201", statusCode: 201 },
    ]);
  });

  it("logs a failed bootstrap() once, and each 503", async () => {
    @provideSingleton()
    class Database {
      bootstrap(): void {
        throw Object.assign(new Error("refused"), {
          cause: new Error("ECONNREFUSED"),
        });
      }
    }
    const broken = createApp([createModule([Database], { name: "Root" })], {
      environment: "production",
      middleware: [requestLog()],
    });
    await broken.handler(new Request("https://api.test/"));
    await broken.handler(new Request("https://api.test/"));
    expect(linesOf()).toMatchObject([
      {
        level: "error",
        message: "The application did not start: Database.bootstrap() failed",
        error: { message: "refused", cause: { message: "ECONNREFUSED" } },
      },
      { message: "GET / 503" },
      { message: "GET / 503" },
    ]);
  });
});

it("logs text and the error itself in development", async () => {
  const development = app("development");
  await call(development, "/orders/boom");
  await call(development, "/orders", "POST");
  expect(printed.map(({ args }) => args)).toEqual([
    [
      "[expressots] Unhandled error in GET /orders/boom",
      expect.objectContaining({ message: "no rows" }),
    ],
    [expect.stringMatching(/^GET \/orders\/boom 500 [\d.]+ ms$/)],
    [
      "[expressots] The listener Mail failed on Ordered; the others still ran",
      expect.objectContaining({ message: "smtp down" }),
    ],
    [expect.stringMatching(/^POST \/orders 201 [\d.]+ ms$/)],
  ]);
});
