// micro's cors() and secureHeaders() in a v5 application. As the other specs
// here, it runs twice: with legacy and with standard decorators.

import { cors, secureHeaders } from "@expressots/micro/middleware";
import {
  AppError,
  GET,
  POST,
  controller,
  createApp,
  createModule,
  provideSingleton,
  requireAuth,
  type Authenticator,
  type Identity,
} from "./index";

const ORIGIN = "https://app.example.com";

class HeaderAuth implements Authenticator {
  authenticate(request: Request): Identity | undefined {
    return request.headers.has("authorization") ? { details: {} } : undefined;
  }
}

@controller("/orders")
class Orders {
  @GET("/", { public: true })
  list(): Array<number> {
    return [1];
  }

  @GET("/none", { public: true })
  none(): never {
    throw new AppError("No such order", 404);
  }

  @POST("/", { status: 201 })
  create(): { id: number } {
    return { id: 2 };
  }
}

const app = createApp([createModule([Orders])], {
  prefix: "/api",
  environment: "production",
  authenticate: HeaderAuth,
  guards: [requireAuth()],
  middleware: [cors({ origin: ORIGIN, credentials: true }), secureHeaders()],
});
const call = (path: string, init?: RequestInit): Promise<Response> =>
  app.handler(new Request(`https://api.test${path}`, init));

describe("cors() and secureHeaders() in createApp()", () => {
  it.each([
    ["a value", "/api/orders", {}, 200],
    [
      "a value with a status",
      "/api/orders",
      { method: "POST", headers: { authorization: "x" } },
      201,
    ],
    ["a guard's refusal", "/api/orders", { method: "POST" }, 401],
    ["an AppError", "/api/orders/none", {}, 404],
    ["a missing route", "/api/nothing", {}, 404],
  ])("cover %s", async (_, path, init, status) => {
    const response = await call(path, init);
    expect(response.status).toBe(status);
    expect(response.headers.get("access-control-allow-origin")).toBe(ORIGIN);
    expect(response.headers.get("access-control-allow-credentials")).toBe(
      "true",
    );
    expect(response.headers.get("vary")).toBe("Origin");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
  });

  it("answer a preflight before the guards, which a browser sends no credentials to", async () => {
    const response = await call("/api/orders", {
      method: "OPTIONS",
      headers: { origin: ORIGIN, "access-control-request-method": "POST" },
    });
    expect(response.status).toBe(204);
    expect(response.headers.get("access-control-allow-methods")).toContain(
      "POST",
    );
  });

  it("cover the 503 of an application that did not start", async () => {
    const errors = jest
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    @provideSingleton()
    class Database {
      bootstrap(): void {
        throw new Error("refused");
      }
    }
    const broken = createApp(createModule([Database], { name: "Root" }), {
      environment: "production",
      middleware: [cors({ origin: ORIGIN }), secureHeaders()],
    });
    for (let index = 0; index < 2; index++) {
      const response = await broken.handler(new Request("https://api.test/"));
      expect(response.status).toBe(503);
      expect(response.headers.get("access-control-allow-origin")).toBe(ORIGIN);
      expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    }
    expect(errors).toHaveBeenCalledTimes(1);
    errors.mockRestore();
  });

  it("let a middleware of the application's own see an error's response", async () => {
    const seen: Array<number> = [];
    const own = createApp([createModule([Orders])], {
      environment: "production",
      authenticate: HeaderAuth,
      guards: [requireAuth()],
      middleware: [
        async (_request, _ctx, next) => {
          const response = await next();
          seen.push(response.status);
          response.headers.set("x-request-id", "r1");
          return response;
        },
      ],
    });
    for (const [path, method] of [
      ["/orders/none", "GET"],
      ["/orders", "POST"],
      ["/nothing", "GET"],
    ]) {
      const response = await own.handler(
        new Request(`https://api.test${path}`, { method }),
      );
      expect(response.headers.get("x-request-id")).toBe("r1");
    }
    expect(seen).toEqual([404, 401, 404]);
  });

  it("have names in describe()", () => {
    expect(app.describe().middleware).toEqual(["cors", "secureHeaders"]);
  });

  it("stop the start when an option is wrong", () => {
    expect(() =>
      createApp([createModule([Orders])], {
        middleware: [cors({ origin: "*", credentials: true })],
      }),
    ).toThrow("Code: EXP4006");
  });
});
