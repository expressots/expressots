/**
 * The v5 API from @expressots/core/next, inside workerd: the data style,
 * the decorators (standard ones, as the Worker's compiler emits them), the
 * container, validation and onBootstrap(), with no nodejs_compat.
 */

import { describe, expect, it } from "vitest";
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
