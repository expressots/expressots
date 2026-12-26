// A route's own maxBodySize, over every way a request arrives: a standard
// Request, and Node's server with its light request and with a full one. As
// the other specs here, it runs with legacy and with standard decorators.

import { request as httpRequest, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { Middleware } from "@expressots/micro";
import { serve } from "@expressots/micro/node";
import { FrameworkError } from "../diagnostics/framework-error";
import {
  GET,
  POST,
  controller,
  createApp,
  createModule,
  defineController,
  requireAuth,
  type App,
  type Authenticator,
  type Identity,
} from "./index";

class HeaderAuth implements Authenticator {
  authenticate(request: Request): Identity | undefined {
    return request.headers.has("authorization") ? { details: {} } : undefined;
  }
}

/** Reads the body before a route is matched, as a signature check would. */
const readFirst: Middleware = async (request, ctx) => {
  if (request.headers.has("x-read-first")) await ctx.body();
};
/** The same, and goes on whatever happens. */
const readAnyway: Middleware = async (request, ctx) => {
  if (request.headers.has("x-read-anyway"))
    await ctx.body().catch(() => undefined);
};
const readOnRoute: Middleware = async (_request, ctx) => {
  await ctx.body();
};

@controller("/files")
class Files {
  @POST("/large", { maxBodySize: 200 })
  large({ body }: { body: unknown }): { length: number } {
    return { length: (body as string).length };
  }

  @POST("/large-middleware", { maxBodySize: 200, middleware: [readOnRoute] })
  middleware({ body }: { body: unknown }): { length: number } {
    return { length: (body as string).length };
  }

  @POST("/small", { maxBodySize: 10 })
  small({ body }: { body: unknown }): { length: number } {
    return { length: (body as string).length };
  }

  @POST("/default")
  other({ body }: { body: unknown }): { length: number } {
    return { length: (body as string).length };
  }

  @POST("/guarded", { maxBodySize: 200, guards: [requireAuth()] })
  guarded({ body }: { body: unknown }): { length: number } {
    return { length: (body as string).length };
  }
}

const Data = defineController("/data", {
  name: "Data",
  routes: (route) => ({
    large: route.POST("/large", { maxBodySize: 200 }, ({ body }) => ({
      length: (body as string).length,
    })),
  }),
});

const makeApp = (): App =>
  createApp([createModule([Files, Data])], {
    maxBodySize: 100,
    authenticate: HeaderAuth,
    middleware: [readFirst, readAnyway],
  });

type Send = (path: string, init: RequestInit) => Promise<Response>;
const servers: Array<Server> = [];
const overHttp = (lightweight: boolean): Send => {
  let base: Promise<string> | undefined;
  return async (path, init) => {
    base ??= serve(makeApp(), {
      port: 0,
      hostname: "127.0.0.1",
      lightweight,
    }).then((server) => {
      servers.push(server);
      return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    });
    return fetch((await base) + path, init);
  };
};
const app = makeApp();
const inProcess: Send = (path, init) =>
  app.handler(new Request(`https://api.test${path}`, init));

afterAll(() => {
  for (const server of servers) {
    server.closeAllConnections();
    server.close();
  }
});

describe.each([
  ["a standard request", inProcess],
  ["Node's light request", overHttp(true)],
  ["Node with lightweight: false", overHttp(false)],
])("a route's maxBodySize, on %s", (_, send) => {
  /** The status, or the limit it was refused at, for a body of `size` bytes. */
  const post = async (
    path: string,
    size: number,
    declared: boolean,
    headers: Record<string, string> = {},
  ): Promise<string> => {
    const text = "x".repeat(size);
    const response = await send(path, {
      method: "POST",
      headers: { "content-type": "text/plain", ...headers },
      body: declared
        ? text
        : new ReadableStream<Uint8Array>({
            start(controller) {
              for (let at = 0; at < size; at += 7)
                controller.enqueue(
                  new TextEncoder().encode(text.slice(at, at + 7)),
                );
              controller.close();
            },
          }),
      duplex: "half",
    } as RequestInit);
    const answer = (await response.json()) as {
      length?: number;
      details?: { limit: number };
    };
    return `${response.status} ${answer.details?.limit ?? answer.length}`;
  };

  it.each([
    ["with a declared length", true],
    ["with none", false],
  ])("is the limit of the route that answers, %s", async (__, declared) => {
    for (const path of [
      "/files/large",
      "/files/large-middleware",
      "/data/large",
    ]) {
      expect(await post(path, 200, declared)).toBe("200 200");
      expect(await post(path, 201, declared)).toBe("413 200");
    }
    expect(await post("/files/small", 10, declared)).toBe("200 10");
    expect(await post("/files/small", 11, declared)).toBe("413 10");
    // A neighbour without the option keeps the application's.
    expect(await post("/files/default", 100, declared)).toBe("200 100");
    expect(await post("/files/default", 101, declared)).toBe("413 100");
  });

  it.each([
    ["with a declared length", true],
    ["with none", false],
  ])(
    "after a middleware read the body, %s: the smaller of the two limits",
    async (__, declared) => {
      for (const header of ["x-read-first", "x-read-anyway"]) {
        const headers = { [header]: "1" };
        const at = (path: string, size: number): Promise<string> =>
          post(path, size, declared, headers);
        expect(await at("/files/large", 100)).toBe("200 100");
        expect(await at("/files/large", 101)).toBe("413 100");
        expect(await at("/files/small", 10)).toBe("200 10");
        expect(await at("/files/small", 11)).toBe("413 10");
      }
    },
  );
});

describe("a route's maxBodySize", () => {
  it.each([
    ["over the route's limit", "/files/large", 201, 413],
    ["refused by a guard", "/files/guarded", 150, 401],
  ])(
    "answers a body %s without waiting for a byte of it",
    async (_, path, length, status) => {
      for (const lightweight of [true, false]) {
        const server = await serve(makeApp(), {
          port: 0,
          hostname: "127.0.0.1",
          lightweight,
        });
        servers.push(server);
        const { port } = server.address() as AddressInfo;
        const answered = await new Promise<number | undefined>(
          (resolve, reject) => {
            const sent = httpRequest(
              {
                port,
                host: "127.0.0.1",
                path,
                method: "POST",
                headers: {
                  "content-type": "text/plain",
                  "content-length": length,
                },
              },
              (response) => {
                resolve(response.statusCode);
                sent.destroy();
              },
            );
            sent.on("error", reject);
            // The head alone: the body never comes.
            sent.flushHeaders();
          },
        );
        expect(answered).toBe(status);
      }
    },
  );

  it("leaves the body of a request a guard refuses unread", async () => {
    let pulled = 0;
    const refused = new Request("https://api.test/files/guarded", {
      method: "POST",
      body: new ReadableStream(
        {
          pull(controller) {
            pulled++;
            controller.enqueue(new Uint8Array(10));
          },
        },
        { highWaterMark: 0 },
      ),
      duplex: "half",
    } as RequestInit);
    expect((await app.handler(refused)).status).toBe(401);
    expect(pulled).toBe(0);
    expect(refused.bodyUsed).toBe(false);
  });

  /** What `build` throws, which must read as core's own FrameworkError does. */
  const refusal = (
    build: () => unknown,
    limit: unknown,
    requestedBy: string,
    fix: string,
  ): void => {
    let error: unknown;
    try {
      build();
    } catch (thrown) {
      error = thrown;
    }
    const core = new FrameworkError(
      `${requestedBy} cannot use this ${typeof limit} as maxBodySize.`,
      "EXP4006",
      { requestedBy, why: "it counts bytes.", fix },
    );
    expect(error).toBeInstanceOf(Error);
    expect({
      ...(error as Error),
      message: (error as Error).message,
    }).toEqual({ ...core, message: core.message });
  };

  it.each([0, -1, 1.5, NaN, Infinity, "5mb", null])(
    "stops createApp() when it is %p, naming the route and the fix",
    (maxBodySize) => {
      @controller("/avatars")
      class Avatars {
        @POST("/:id", { maxBodySize: maxBodySize as number })
        upload(): string {
          return "";
        }
      }
      refusal(
        () => createApp([createModule([Avatars])], { prefix: "/api" }),
        maxBodySize,
        "POST /api/avatars/:id (Avatars.upload)",
        "Use a whole number of bytes above 0.",
      );
    },
  );

  it.each([-1, 1.5, NaN, Infinity, "5mb"])(
    "stops createApp() when the application's is %p, with the fix",
    (maxBodySize) => {
      refusal(
        () =>
          createApp([createModule([Files])], {
            authenticate: HeaderAuth,
            maxBodySize: maxBodySize as number,
          }),
        maxBodySize,
        "createApp() or micro()",
        "Use a whole number of bytes, or 0 for no limit.",
      );
    },
  );

  it("may be 0 for the application: any size, but on a route with its own", async () => {
    const open = createApp([createModule([Files])], {
      authenticate: HeaderAuth,
      maxBodySize: 0,
    });
    const status = async (path: string, size: number): Promise<number> =>
      (
        await open.handler(
          new Request(`https://api.test${path}`, {
            method: "POST",
            body: "x".repeat(size),
          }),
        )
      ).status;
    expect(await status("/files/default", 2 * 1024 * 1024)).toBe(200);
    expect(await status("/files/small", 11)).toBe(413);
  });

  it("is in describe() where a route names one, and only there", () => {
    @controller("/")
    class Mixed {
      @GET("/")
      list(): string {
        return "";
      }
      @POST("/", { maxBodySize: 2048 })
      add(): string {
        return "";
      }
    }
    const { routes } = JSON.parse(
      JSON.stringify(createApp([createModule([Mixed])]).describe()),
    );
    expect("maxBodySize" in routes[0]).toBe(false);
    expect(routes[1].maxBodySize).toBe(2048);
  });
});
