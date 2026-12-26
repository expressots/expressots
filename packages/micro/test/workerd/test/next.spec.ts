/**
 * The v5 API from @expressots/core/next, inside workerd: the data style,
 * the decorators (standard ones, as the Worker's compiler emits them), the
 * container, validation and onBootstrap(), with no nodejs_compat.
 */

import { describe, expect, it } from "vitest";
import { cors, secureHeaders } from "@expressots/micro/middleware";
import {
  AppError,
  EventEmitter,
  GET,
  POST,
  controller,
  cookie,
  createApp,
  createModule,
  defineController,
  inject,
  onEvent,
  provideSingleton,
  requireAuth,
  requireRoles,
  token,
  type Authenticator,
  type EventHandler,
  type Identity,
  type Principal,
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

@provideSingleton()
class Greeter {
  private readonly greeting = inject(GREETING);
  started = false;
  bootstrap(): void {
    this.started = true;
  }
  greet(name: string): string {
    return `${this.greeting}, ${name}`;
  }
}

@controller("/decorated")
class Decorated {
  private readonly greeter = inject(Greeter);

  @GET("/:name")
  hello({ params }: { params: Record<string, string> }): { text: string; started: boolean } {
    return { text: this.greeter.greet(params.name), started: this.greeter.started };
  }

  @POST("/", { body: NameBody, status: 201 })
  create({ body }: { body: { name: string } }): { created: string } {
    return { created: body.name };
  }
}

const Data = defineController("/data", {
  name: "Data",
  deps: { greeter: Greeter },
  routes: (route) => ({
    hello: route.GET("/:name", {}, ({ params }, { greeter }) => ({
      text: greeter.greet(params.name),
    })),
  }),
});

const AppModule = createModule([Decorated, Data, { provide: GREETING, useValue: "Hello" }], {
  name: "AppModule",
});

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

  it("does not say why it did not start, with no environment named", async () => {
    @provideSingleton()
    class Database {
      bootstrap(): void {
        throw new Error("cannot connect to postgres://admin:hunter2@db.internal");
      }
    }
    const broken = createApp(createModule([Database], { name: "Broken" }), {
      middleware: [cors({ origin: "*" })],
    });
    const quiet = console.error;
    console.error = () => undefined;
    const response = await broken.handler(new Request("https://worker.test/"));
    console.error = quiet;
    expect(response.status).toBe(503);
    expect(response.headers.get("access-control-allow-origin")).toBe("*");
    const body = await response.text();
    expect(body).toContain("EXP4003");
    expect(body).not.toContain("hunter2");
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

  it("serves a data-style controller from its own module", () => {
    const again = createApp(createModule([Data, { provide: GREETING, useValue: "Hi" }]));
    expect(again.routes()).toEqual([{ method: "GET", path: "/data/:name" }]);
  });
});

describe("@expressots/micro/middleware on workerd", () => {
  it("adds headers to a value, and leaves a WebSocket handshake as it is", async () => {
    const Sockets = defineController("/", {
      name: "Sockets",
      routes: (route) => ({
        value: route.GET("/", {}, () => ({ ok: true })),
        open: route.GET("/socket", {}, () => {
          const { 0: client, 1: server } = new WebSocketPair();
          server.accept();
          return new Response(null, { status: 101, webSocket: client });
        }),
      }),
    });
    const secured = createApp(createModule([Sockets]), {
      middleware: [cors({ origin: "*" }), secureHeaders()],
    });
    const value = await secured.handler(new Request("https://worker.test/"));
    expect(value.headers.get("access-control-allow-origin")).toBe("*");
    expect(value.headers.get("x-frame-options")).toBe("SAMEORIGIN");
    const socket = await secured.handler(new Request("https://worker.test/socket"));
    expect(socket.status).toBe(101);
    expect(socket.webSocket).toBeTruthy();
    expect(socket.headers.has("x-frame-options")).toBe(false);
  });
});

class Ordered {
  constructor(readonly id: number) {}
}

@provideSingleton()
class HeaderAuth implements Authenticator<{ name: string }> {
  authenticate(request: Request): Identity<{ name: string }> | undefined {
    const name = request.headers.get("x-user");
    return name ? { details: { name }, roles: name === "ada" ? ["admin"] : [] } : undefined;
  }
}

@onEvent(Ordered)
class Shipping implements EventHandler<Ordered> {
  shipped: Array<number> = [];
  async handle(event: Ordered): Promise<void> {
    // Still running when the response goes out, as real work would be.
    await new Promise((resolve) => setTimeout(resolve, 10));
    this.shipped.push(event.id);
  }
}

@controller("/orders")
class Orders {
  private readonly events = inject(EventEmitter);
  private readonly shipping = inject(Shipping);

  @POST("/", { guards: [requireRoles<{ name: string }>("admin")] })
  async create({ principal }: { principal: Principal<{ name: string }> }): Promise<{ by: string }> {
    await this.events.emit(new Ordered(1), { defer: true });
    return { by: principal.details.name };
  }

  @GET("/shipped", { guards: [requireAuth()] })
  shipped(): Array<number> {
    return this.shipping.shipped;
  }
}

describe("@expressots/core/next guards and events on workerd", () => {
  const guarded = createApp(createModule([Orders, Shipping], { name: "Guarded" }), {
    authenticate: HeaderAuth,
    environment: "production",
  });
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

  it("answers a 401 that authenticate throws with the same headers", async () => {
    const app = createApp(createModule([Orders, Shipping]), {
      authenticate: class {
        authenticate(): undefined {
          throw new AppError("The session has expired.", 401);
        }
      },
    });
    const answer = await app.handler(new Request("https://worker.test/orders", { method: "POST" }));
    expect(answer.status).toBe(401);
    expect(answer.headers.get("www-authenticate")).toBe("Bearer");
    expect(answer.headers.get("cache-control")).toBe("no-store");
  });

  it("takes no details that are a promise for a caller", async () => {
    const app = createApp(createModule([Orders, Shipping]), {
      authenticate: class {
        authenticate = () => ({ details: Promise.resolve({ name: "ada" }) });
      },
    });
    const answer = await app.handler(new Request("https://worker.test/orders", { method: "POST" }));
    expect(answer.status).toBe(500);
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

describe("maxBodySize and cookie() in a v5 application", () => {
  const Files = defineController("/", {
    name: "Files",
    routes: (route) => ({
      upload: route.POST("/upload", { maxBodySize: 3000 }, ({ body }) => ({
        size: ((body as { file: File }).file as File).size,
      })),
      small: route.POST("/small", { maxBodySize: 10 }, ({ body }) => ({ body })),
      other: route.POST("/other", {}, () => ({ ok: true })),
      set: route.POST(
        "/cookies",
        {},
        () =>
          new Response(null, {
            headers: [
              ["set-cookie", cookie("a", "1; Domain=x")],
              ["set-cookie", cookie("b", "é")],
            ],
          }),
      ),
      read: route.GET("/cookies", {}, ({ cookies }) => cookies),
    }),
  });
  const files = createApp(createModule([Files], { name: "Files" }), { maxBodySize: 1000 });
  const send = (path: string, body?: BodyInit): Promise<Response> =>
    files.handler(
      new Request(`https://worker.test${path}`, {
        method: "POST",
        body,
        ...(body instanceof ReadableStream ? { duplex: "half" } : {}),
      } as RequestInit),
    );
  const form = (size: number): FormData => {
    const data = new FormData();
    data.set("file", new File([new Uint8Array(size)], "a.bin"));
    return data;
  };
  const stream = (size: number): ReadableStream =>
    new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(size));
        controller.close();
      },
    });

  it("reads an upload up to the route's limit, and refuses one past it", async () => {
    expect(await (await send("/upload", form(2000))).json()).toEqual({ size: 2000 });
    for (const [path, body] of [
      ["/upload", form(3000)],
      ["/upload", stream(3001)],
      ["/small", "12345678901"],
      ["/small", stream(11)],
      ["/other", form(1000)],
      ["/other", stream(1001)],
    ] as const)
      expect((await send(path, body)).status).toBe(413);
  });

  it("answers a controller's path in plain letters, and describes it as written", async () => {
    @controller("/café")
    class Cafe {
      @GET("/:id")
      find({ params }: { params: Record<string, string> }) {
        return params;
      }
    }
    const app = createApp(createModule([Cafe]));
    const answer = await app.handler(new Request("https://worker.test/café/7"));
    expect(await answer.json()).toEqual({ id: "7" });
    expect(app.describe().routes[0].path).toBe("/café/:id");
  });

  it("sends two cookies, and reads them back", async () => {
    const sent = (await send("/cookies")).headers.getSetCookie();
    expect(sent).toEqual([
      "a=1%3B%20Domain%3Dx; Path=/; HttpOnly; Secure; SameSite=Lax",
      "b=%C3%A9; Path=/; HttpOnly; Secure; SameSite=Lax",
    ]);
    const back = await files.handler(
      new Request("https://worker.test/cookies", {
        headers: { cookie: sent.map((text) => text.split(";")[0]).join("; ") },
      }),
    );
    expect(await back.json()).toEqual({ a: "1; Domain=x", b: "é" });
  });

  it("reads a cookie's name as it was sent, with any space that is part of it", async () => {
    for (const space of ["\u00a0", "\u2000", "\u3000", "\ufeff"])
      for (const other of [`${space}id`, `id${space}`])
        for (const sent of [`${other}=2; id=1`, `id=1; ${other}=2`]) {
          const request = new Request("https://worker.test/cookies");
          // Set past `Headers`, which takes only U+00A0 of these on every runtime.
          request.headers.get = () => sent;
          const answer = await files.handler(request);
          expect(await answer.json()).toEqual({ id: "1", [other]: "2" });
        }
    const request = new Request("https://worker.test/cookies", {
      headers: { cookie: "\u00a0id=2; id=1" },
    });
    expect(await (await files.handler(request)).json()).toEqual({ id: "1", "\u00a0id": "2" });
  });
});
