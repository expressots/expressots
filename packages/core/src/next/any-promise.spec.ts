// What has a `then` is awaited before it is used, whatever its class: query
// builders and older promise libraries have promises of their own, and some
// tools replace globalThis.Promise or globalThis.Response after the import.

import { request as send } from "node:http";
import type { AddressInfo } from "node:net";
import { serve } from "@expressots/micro/node";
import {
  AppError,
  GET,
  POST,
  controller,
  createApp,
  createModule,
  defineController,
  on,
  requireAuth,
  requireRoles,
  type App,
  type Authenticator,
  type Identity,
  type Principal,
  type StandardSchema,
} from "./index";

const { Promise: NativePromise, Response: NativeResponse } = globalThis;

/** The least a library's promise can be: a `then` that returns nothing, and no `catch`. */
class Later<T> {
  constructor(private readonly settle: () => T) {}
  then(resolve: (value: T) => void, reject: (error: unknown) => void): void {
    setTimeout(() => {
      try {
        resolve(this.settle());
      } catch (error) {
        reject(error);
      }
    }, 1);
  }
}
/** As a library's types have it. */
const later = <T>(settle: () => T) =>
  new Later(settle) as unknown as Promise<T>;

const ran: Array<string> = [];

/** Who a key belongs to, or what goes wrong while it is looked up. */
const lookUp = (key: string | null): Identity | undefined => {
  if (key === "down") throw new Error("the store is down");
  if (key === "busy") throw new AppError("Try again later", 503);
  if (key === "yes") return true as unknown as Identity;
  if (key === "text") return "ada" as unknown as Identity;
  if (key === "ada") return { details: { name: "Ada" }, roles: ["admin"] };
  if (key === "bo") return { details: { name: "Bo" } };
  return undefined;
};
const keyOf = (request: Request) => request.headers.get("x-key");

class ThenableAuth implements Authenticator {
  authenticate(request: Request) {
    return later(() => lookUp(keyOf(request)));
  }
}
class AsyncAuth implements Authenticator {
  async authenticate(request: Request) {
    return lookUp(keyOf(request));
  }
}
class PlainAuth implements Authenticator {
  authenticate(request: Request) {
    return lookUp(keyOf(request));
  }
}

/** A schema whose result comes `later()`: it takes an object with a `name`. */
const named: StandardSchema<{ name: string }> = {
  "~standard": {
    version: 1,
    vendor: "test",
    validate: (value) =>
      later(() => {
        const { name } = (value ?? {}) as { name?: unknown };
        return typeof name === "string"
          ? { value: { name: name.toUpperCase() } }
          : { issues: [{ message: "Required", path: ["name"] }] };
      }),
  },
};

@controller("/")
class Routes {
  @GET("/mine", { guards: [requireAuth()] })
  mine({ principal }: { principal: Principal }) {
    ran.push("mine");
    return principal.details;
  }
  @GET("/admin", { guards: [requireRoles("admin")] })
  admin() {
    ran.push("admin");
    return { admin: true };
  }
  @GET("/open", { public: true })
  open({ principal }: { principal?: Principal }) {
    ran.push("open");
    return { anonymous: principal === undefined };
  }
  @GET("/query", { public: true, query: named })
  query({ query }: { query: { name: string } }) {
    ran.push("query");
    return query;
  }
  @POST("/body", { public: true, body: named, status: 201 })
  body({ body }: { body: { name: string } }) {
    ran.push("body");
    return body;
  }
  @GET("/status", { public: true, status: 202 })
  status() {
    return later(() => ({ queued: true }));
  }
  @GET("/status-response", { public: true, status: 202 })
  statusResponse() {
    return later(() => native());
  }
  @GET("/status-fails", { public: true, status: 202 })
  statusFails() {
    return later(() => {
      throw new AppError("taken", 409);
    });
  }
  @GET("/native", { public: true })
  native() {
    return native();
  }
}
const native = () =>
  new NativeResponse("native", { status: 203, headers: { "x-a": "1" } });

/** A status, the headers a refusal has, and the body. */
interface Answer {
  status: number | undefined;
  scheme: string | null;
  cache: string | null;
  own: string | null;
  body: string;
}
type Ask = (path: string, key?: string, body?: string) => Promise<Answer>;

const overHandler =
  (app: App): Ask =>
  async (path, key, body) => {
    const response = await app.handler(
      new Request(`http://a.test${path}`, {
        method: body === undefined ? "GET" : "POST",
        headers: {
          ...(key && { "x-key": key }),
          ...(body && { "content-type": "application/json" }),
        },
        body,
      }),
    );
    const { status, headers } = response;
    return {
      status,
      scheme: headers.get("www-authenticate"),
      cache: headers.get("cache-control"),
      own: headers.get("x-a"),
      body: await response.text(),
    };
  };

const overServer =
  (port: number): Ask =>
  (path, key, body) =>
    new NativePromise((resolve, reject) => {
      const request = send(
        {
          port,
          path,
          agent: false,
          method: body === undefined ? "GET" : "POST",
          headers: {
            ...(key && { "x-key": key }),
            ...(body && { "content-type": "application/json" }),
          },
        },
        (response) => {
          const { headers, statusCode: status } = response;
          const header = (name: string) => (headers[name] as string) ?? null;
          let text = "";
          response.on("data", (chunk) => (text += chunk));
          response.on("end", () =>
            resolve({
              status,
              scheme: header("www-authenticate"),
              cache: header("cache-control"),
              own: header("x-a"),
              body: text,
            }),
          );
        },
      );
      request.setTimeout(2000, () => request.destroy(new Error("no answer")));
      request.on("error", reject);
      request.end(body);
    });

const replacePromise = () => {
  globalThis.Promise = class<
    T,
  > extends NativePromise<T> {} as PromiseConstructor;
};
const replaceResponse = () => {
  globalThis.Response = class extends NativeResponse {};
};

describe.each(["app.handler", "serve()"])("over %s", (over) => {
  let close: (() => Promise<unknown>) | undefined;
  let logged: Array<jest.SpyInstance>;

  /** An application that has started, and then what a library replaces. */
  const start = async (
    authenticate: new () => Authenticator,
    replace?: () => void,
  ): Promise<Ask> => {
    const app = createApp([createModule([Routes])], {
      authenticate,
      environment: "production",
    });
    await app.start();
    let ask = overHandler(app);
    if (over === "serve()") {
      const server = await serve(app, {
        port: 0,
        hostname: "127.0.0.1",
        studio: false,
      });
      close = () => new NativePromise((resolve) => server.close(resolve));
      ask = overServer((server.address() as AddressInfo).port);
    }
    replace?.();
    return ask;
  };

  beforeEach(() => {
    ran.splice(0);
    logged = (["error", "info"] as const).map((level) =>
      jest.spyOn(console, level).mockImplementation(() => undefined),
    );
  });
  afterEach(async () => {
    globalThis.Promise = NativePromise;
    globalThis.Response = NativeResponse;
    await close?.();
    close = undefined;
    logged.forEach((spy) => spy.mockRestore());
  });

  const refused = { status: 401, scheme: "Bearer", cache: "no-store" };

  describe.each<[string, new () => Authenticator, (() => void) | undefined]>([
    ["a thenable", ThenableAuth, undefined],
    ["a thenable, Promise replaced", ThenableAuth, replacePromise],
    ["a native promise, Promise replaced", AsyncAuth, replacePromise],
    ["a native promise", AsyncAuth, undefined],
    ["the value", PlainAuth, undefined],
  ])("an authenticator that gives %s", (_name, authenticate, replace) => {
    it("names the caller", async () => {
      const ask = await start(authenticate, replace);
      expect(await ask("/mine", "ada")).toMatchObject({
        status: 200,
        body: '{"name":"Ada"}',
      });
      expect(await ask("/admin", "ada")).toMatchObject({
        status: 200,
        body: '{"admin":true}',
      });
    });

    it("refuses with 401 where it gives undefined", async () => {
      const ask = await start(authenticate, replace);
      expect(await ask("/mine")).toMatchObject(refused);
      expect(await ask("/admin")).toMatchObject(refused);
      expect(ran).toEqual([]);
    });

    it("refuses with 403 a caller without the role", async () => {
      const ask = await start(authenticate, replace);
      expect(await ask("/admin", "bo")).toMatchObject({
        status: 403,
        cache: "no-store",
      });
      expect(ran).toEqual([]);
    });

    it("takes nothing but an object for a caller", async () => {
      const ask = await start(authenticate, replace);
      expect(await ask("/mine", "yes")).toMatchObject(refused);
      expect(await ask("/mine", "text")).toMatchObject(refused);
      expect(ran).toEqual([]);
    });

    it("answers what it fails with", async () => {
      const ask = await start(authenticate, replace);
      expect((await ask("/mine", "down")).status).toBe(500);
      const busy = await ask("/mine", "busy");
      expect(busy.status).toBe(503);
      expect(busy.body).toContain("Try again later");
      expect(ran).toEqual([]);
    });

    it("is not asked on a public route", async () => {
      const ask = await start(authenticate, replace);
      expect(await ask("/open", "down")).toMatchObject({
        status: 200,
        body: '{"anonymous":true}',
      });
    });
  });

  describe.each<[string, (() => void) | undefined]>([
    ["with the global Promise", undefined],
    ["with Promise replaced", replacePromise],
  ])("%s", (_name, replace) => {
    it("a schema's thenable result refuses, or gives the value", async () => {
      const ask = await start(PlainAuth, replace);
      for (const answer of [
        await ask("/query"),
        await ask("/body", undefined, '{"name":1}'),
      ]) {
        expect(answer.status).toBe(400);
        expect(JSON.parse(answer.body)).toMatchObject({
          errorCode: "EXP3003",
          errors: [{ field: "name", message: "Required" }],
        });
      }
      expect(ran).toEqual([]);
      expect((await ask("/query?name=ada")).body).toBe('{"name":"ADA"}');
      expect(await ask("/body", undefined, '{"name":"bo"}')).toMatchObject({
        status: 201,
        body: '{"name":"BO"}',
      });
    });

    it("a route with a status answers what the handler's thenable gives", async () => {
      const ask = await start(PlainAuth, replace);
      expect(await ask("/status")).toMatchObject({
        status: 202,
        body: '{"queued":true}',
      });
      expect(await ask("/status-response")).toMatchObject({
        status: 203,
        own: "1",
        body: "native",
      });
      expect((await ask("/status-fails")).status).toBe(409);
    });
  });

  it("a refusal and a native Response are sent as they are with Response replaced", async () => {
    const ask = await start(PlainAuth, replaceResponse);
    const unknown = await ask("/mine");
    expect(unknown).toMatchObject(refused);
    expect(JSON.parse(unknown.body)).toMatchObject({ status: 401 });
    expect(await ask("/admin", "bo")).toMatchObject({
      status: 403,
      cache: "no-store",
    });
    expect(await ask("/native")).toMatchObject({
      status: 203,
      own: "1",
      body: "native",
    });
    expect(ran).toEqual([]);
  });
});

/** A native promise whose own `then` returns nothing. */
const own = <T>(promise: Promise<T>): Promise<T> =>
  Object.assign(promise, {
    then(resolve: (value: T) => void, reject: (error: unknown) => void) {
      void NativePromise.prototype.then.call(promise, resolve as never, reject);
    },
  });

describe("a handler's promise that has its own then", () => {
  class Saved {}
  const gives = () => own(NativePromise.resolve({ ok: true }));
  const fails = () => own(NativePromise.reject(new AppError("Taken", 409)));
  const orders = defineController("/", {
    name: "Orders",
    routes: (route) => ({
      gives: route.GET("/gives", {}, gives),
      fails: route.GET("/fails", {}, fails),
      statusGives: route.GET("/status-gives", { status: 202 }, gives),
      statusFails: route.GET("/status-fails", { status: 202 }, fails),
    }),
  });
  const listener = on(Saved, { name: "log" }, () => undefined);

  describe.each<[string, App]>([
    ["in an application", createApp(orders)],
    [
      "in one with listeners",
      createApp([orders, createModule([listener], { name: "Events" })]),
    ],
  ])("%s", (_name, app) => {
    const check = async (ask: (path: string) => Promise<Response>) => {
      for (const [path, status] of [
        ["/gives", 200],
        ["/status-gives", 202],
      ] as const) {
        const answer = await ask(path);
        expect([path, answer.status]).toEqual([path, status]);
        expect(await answer.json()).toEqual({ ok: true });
      }
      for (const path of ["/fails", "/status-fails"]) {
        const answer = await ask(path);
        expect([path, answer.status]).toEqual([path, 409]);
        expect(await answer.json()).toMatchObject({ detail: "Taken" });
      }
    };

    it("is answered from a web request", () =>
      check(async (path) =>
        app.handler(new Request(`http://app.test${path}`)),
      ));

    it("is answered on Node", async () => {
      const server = await serve(app, { port: 0 });
      try {
        const { port } = server.address() as AddressInfo;
        await check((path) => fetch(`http://127.0.0.1:${port}${path}`));
      } finally {
        await new NativePromise((done) => server.close(done));
      }
    });
  });
});
