/**
 * The v5 API from @expressots/core/next, inside workerd: the data style,
 * the decorators (standard ones, as the Worker's compiler emits them), the
 * container, validation and onBootstrap(), with no nodejs_compat.
 */

import { describe, expect, it } from "vitest";
import {
  Controller,
  EventEmitter,
  Get,
  OnEvent,
  RequireAuth,
  RequireRoles,
  type Authenticator,
  type Identity,
  type Principal,
  Injectable,
  Module,
  Post,
  controller,
  createApp,
  inject,
  module,
  token,
  type StandardSchema,
} from "@expressots/core/next";

/** A tiny Standard Schema, so the test needs no validation library. */
const NameBody: StandardSchema<{ name: string }> = {
  "~standard": {
    version: 1,
    vendor: "test",
    validate: (value) =>
      typeof value === "object" &&
      value !== null &&
      typeof (value as { name?: unknown }).name === "string"
        ? { value: value as { name: string } }
        : { issues: [{ message: "name is required", path: ["name"] }] },
  },
};

const GREETING = token<string>("GREETING");

@Injectable()
class Greeter {
  private readonly greeting = inject(GREETING);
  started = false;
  onBootstrap(): void {
    this.started = true;
  }
  greet(name: string): string {
    return `${this.greeting}, ${name}`;
  }
}

@Controller("/decorated")
class Decorated {
  private readonly greeter = inject(Greeter);

  @Get("/:name")
  hello({ params }: { params: Record<string, string> }): { text: string; started: boolean } {
    return { text: this.greeter.greet(params.name), started: this.greeter.started };
  }

  @Post("/", { body: NameBody, status: 201 })
  create({ body }: { body: { name: string } }): { created: string } {
    return { created: body.name };
  }
}

const Data = controller("/data", {
  name: "Data",
  deps: { greeter: Greeter },
  routes: (route) => ({
    hello: route.get("/:name", {}, ({ params }, { greeter }) => ({
      text: greeter.greet(params.name),
    })),
  }),
});

@Module({
  controllers: [Decorated, Data],
  providers: [Greeter, { provide: GREETING, useValue: "Hello" }],
})
class AppModule {}

const app = createApp(AppModule, { environment: "production" });
const call = (path: string, init?: RequestInit): Promise<Response> =>
  app.handler(new Request(`https://worker.test${path}`, init));

describe("@expressots/core/next on workerd", () => {
  it("serves decorated and data-style routes, starting the app on the first request", async () => {
    expect(await (await call("/decorated/Ada")).json()).toEqual({
      text: "Hello, Ada",
      started: true,
    });
    expect(await (await call("/data/Bo")).json()).toEqual({ text: "Hello, Bo" });
  });

  it("checks a body against its schema and answers with the route's status", async () => {
    const json = { "content-type": "application/json" };
    const created = await call("/decorated", {
      method: "POST",
      headers: json,
      body: JSON.stringify({ name: "Cy" }),
    });
    expect(created.status).toBe(201);
    expect(await created.json()).toEqual({ created: "Cy" });
    const refused = await call("/decorated", { method: "POST", headers: json, body: "{}" });
    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({
      errorCode: "EXP3003",
      errors: [{ in: "body", field: "name", message: "name is required" }],
    });
  });

  it("describes the application as data", () => {
    const { routes, edges } = app.describe();
    expect(routes.map((route) => `${route.method} ${route.path}`)).toEqual([
      "GET /decorated/:name",
      "POST /decorated",
      "GET /data/:name",
    ]);
    expect(edges).toEqual(
      expect.arrayContaining([
        { from: "Decorated", to: "Greeter" },
        { from: "Data", to: "Greeter" },
        { from: "Greeter", to: "GREETING" },
      ]),
    );
  });

  it("builds the same records with module() as with @Module()", () => {
    const again = createApp(
      module({
        name: "Again",
        controllers: [Data],
        providers: [Greeter, { provide: GREETING, useValue: "Hi" }],
      }),
    );
    expect(again.routes()).toEqual([{ method: "GET", path: "/data/:name" }]);
  });
});

class Ordered {
  constructor(readonly id: number) {}
}

@Injectable()
class HeaderAuth implements Authenticator<{ name: string }> {
  authenticate(request: Request): Identity<{ name: string }> | undefined {
    const name = request.headers.get("x-user");
    return name ? { details: { name }, roles: name === "ada" ? ["admin"] : [] } : undefined;
  }
}

@Injectable()
class Shipping {
  shipped: Array<number> = [];
  @OnEvent(Ordered)
  async ship(event: Ordered): Promise<void> {
    // Still running when the response goes out, as real work would be.
    await new Promise((resolve) => setTimeout(resolve, 10));
    this.shipped.push(event.id);
  }
}

@Controller("/orders")
class Orders {
  private readonly events = inject(EventEmitter);
  private readonly shipping = inject(Shipping);

  @Post("/", { guards: [RequireRoles<{ name: string }>("admin")] })
  async create({ principal }: { principal: Principal<{ name: string }> }): Promise<{ by: string }> {
    await this.events.emit(new Ordered(1), { defer: true });
    return { by: principal.details.name };
  }

  @Get("/shipped", { guards: [RequireAuth()] })
  shipped(): Array<number> {
    return this.shipping.shipped;
  }
}

describe("@expressots/core/next guards and events on workerd", () => {
  const guarded = createApp(
    module({ name: "Guarded", controllers: [Orders], providers: [Shipping] }),
    {
      authenticate: HeaderAuth,
      environment: "production",
    },
  );
  const send = (
    path: string,
    user?: string,
    method = "GET",
    waitUntil?: (p: Promise<unknown>) => void,
  ) =>
    guarded.handler(
      new Request(`https://worker.test${path}`, {
        method,
        headers: user ? { "x-user": user } : {},
      }),
      undefined,
      waitUntil ? { waitUntil } : undefined,
    );

  it("refuses with 401 and 403, with the headers a cache and a client need", async () => {
    const anonymous = await send("/orders", undefined, "POST");
    expect(anonymous.status).toBe(401);
    expect(anonymous.headers.get("www-authenticate")).toBe("Bearer");
    expect(anonymous.headers.get("cache-control")).toBe("no-store");
    expect((await send("/orders", "bo", "POST")).status).toBe(403);
  });

  it("runs a deferred listener after the response, through waitUntil", async () => {
    const kept: Array<Promise<unknown>> = [];
    const created = await send("/orders", "ada", "POST", (promise) => kept.push(promise));
    expect(await created.json()).toEqual({ by: "ada" });
    expect(kept.length).toBe(1);
    await Promise.all(kept);
    expect(await (await send("/orders/shipped", "bo")).json()).toEqual([1]);
  });
});
