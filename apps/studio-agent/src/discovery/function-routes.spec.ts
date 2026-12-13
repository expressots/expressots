import { describe, expect, it } from "vitest";
import { scanFunctionApps, type FunctionScan } from "./function-routes.js";
import { blankComments } from "./source-text.js";

/** Read a project given as file contents, as the route scanner hands it over. */
function read(files: Record<string, string>): FunctionScan {
  return scanFunctionApps(
    Object.entries(files).map(([filePath, source]) => ({
      filePath,
      code: blankComments(source),
    })),
  );
}

/** A route without where it was found, for short expectations. */
const brief = (scan: FunctionScan): Array<Record<string, unknown>> =>
  scan.routes.map(
    ({ method, path, app, handler, middleware, body, prefix }) => ({
      method,
      path,
      app,
      handler,
      ...(middleware.length > 0 && { middleware }),
      ...(body && { body }),
      ...(prefix && { prefix }),
    }),
  );

describe("routes registered on an application built with micro()", () => {
  it("reads each call: the method, the path, the handler, and the line", () => {
    const scan = read({
      "src/api.ts": `
import { micro } from "@expressots/adapter-express";

export const app = micro({ showBanner: false });

app.get("/", () => "Hello");
app.post("/users", createUser);
app.put('/users/:id', users.update);
app.patch(\`/users/:id\`, async (req) => req.body);
app.delete("/users/:id", function remove(req) {
  return null;
});
`,
    });

    expect(
      scan.routes.map(
        ({ method, path, handler, line, app, api, filePath }) => ({
          method,
          path,
          handler,
          line,
          app,
          api,
          filePath,
        }),
      ),
    ).toEqual([
      {
        method: "GET",
        path: "/",
        handler: "(inline)",
        line: 6,
        app: "app",
        api: "micro",
        filePath: "src/api.ts",
      },
      {
        method: "POST",
        path: "/users",
        handler: "createUser",
        line: 7,
        app: "app",
        api: "micro",
        filePath: "src/api.ts",
      },
      {
        method: "PUT",
        path: "/users/:id",
        handler: "users.update",
        line: 8,
        app: "app",
        api: "micro",
        filePath: "src/api.ts",
      },
      {
        method: "PATCH",
        path: "/users/:id",
        handler: "(inline)",
        line: 9,
        app: "app",
        api: "micro",
        filePath: "src/api.ts",
      },
      {
        method: "DELETE",
        path: "/users/:id",
        handler: "(inline)",
        line: 10,
        app: "app",
        api: "micro",
        filePath: "src/api.ts",
      },
    ]);
    expect(scan.apps).toEqual([
      { factory: "micro", filePath: "src/api.ts", line: 4 },
    ]);
    expect(scan.unread).toEqual([]);
  });

  it("takes what stands between the path and the handler as middleware, and validateBody() as the body", () => {
    const scan = read({
      "src/api.ts": `
import { micro, validateBody } from "@expressots/adapter-express";
const app = micro();
app.post("/echo", validateBody(EchoSchema), (req) => req.body);
app.get("/admin", auth, requireRole("admin"), (req, res, next) => next(), listAdmins);
app.post("/both", auth, validateBody(schemas.Create), asyncHandler(create));
`,
    });

    expect(brief(scan)).toEqual([
      {
        method: "POST",
        path: "/echo",
        app: "app",
        handler: "(inline)",
        body: "EchoSchema",
      },
      {
        method: "GET",
        path: "/admin",
        app: "app",
        handler: "listAdmins",
        middleware: ["auth", "requireRole", "(inline)"],
      },
      {
        method: "POST",
        path: "/both",
        app: "app",
        // A handler given through a wrapper is named after the wrapper.
        handler: "asyncHandler",
        middleware: ["auth"],
        body: "schemas.Create",
      },
    ]);
  });

  it("follows calls chained on the application, and on the call that builds it", () => {
    const scan = read({
      "src/chained.ts": `
import { micro } from "@expressots/adapter-express";

const app = micro();
app
  .get("/a", a)
  .post("/b", b)
  .use(cors())
  .delete("/c", c);

void micro({ globalPrefix: "/v2" })
  .get("/d", d)
  .listen(3000);
`,
    });

    expect(brief(scan)).toEqual([
      { method: "GET", path: "/a", app: "app", handler: "a" },
      { method: "POST", path: "/b", app: "app", handler: "b" },
      { method: "DELETE", path: "/c", app: "app", handler: "c" },
      {
        method: "GET",
        path: "/d",
        app: "micro()",
        handler: "d",
        prefix: "/v2",
      },
    ]);
    expect(scan.middleware.map((item) => item.name)).toEqual(["cors"]);
  });

  it("keeps the prefix the application was built with", () => {
    const scan = read({
      "src/api.ts": `
import { micro } from "@expressots/adapter-express";
const app = micro({
  showBanner: false,
  globalPrefix: "/api",
});
app.get("/users", list);
`,
    });

    expect(brief(scan)).toEqual([
      {
        method: "GET",
        path: "/users",
        app: "app",
        handler: "list",
        prefix: "/api",
      },
    ]);
  });

  it("reads an application built with micro() from @expressots/micro the same way", () => {
    const scan = read({
      "src/app.ts": `
import { micro, type MicroApp } from "@expressots/micro";
import { serve } from "@expressots/micro/node";

export const app = micro({ globalPrefix: "/api" })
  .get("/users/:id", (request, ctx) => ({ id: ctx.params.id }))
  .post("/users", createUser);
app.use("/admin", requireAdmin);
app.delete("/users/:id", removeUser);

await serve(app, { port: 3000 });
`,
      "src/health.ts": `
import type { MicroApp } from "@expressots/micro";
export function health(app: MicroApp): void {
  app.get("/health", () => ({ ok: true }));
}
`,
    });

    expect(brief(scan)).toEqual([
      // Direct calls are read before the ones chained on micro(), as for adapter-express.
      {
        method: "DELETE",
        path: "/users/:id",
        app: "app",
        handler: "removeUser",
        prefix: "/api",
      },
      {
        method: "GET",
        path: "/users/:id",
        app: "app",
        handler: "(inline)",
        prefix: "/api",
      },
      {
        method: "POST",
        path: "/users",
        app: "app",
        handler: "createUser",
        prefix: "/api",
      },
      {
        method: "GET",
        path: "/health",
        app: "app",
        handler: "(inline)",
        prefix: "/api",
      },
    ]);
    expect(scan.middleware.map((entry) => entry.name)).toContain(
      "requireAdmin",
    );
  });

  it("finds the function under another name, with a type argument, and awaited", () => {
    const scan = read({
      "src/worker.ts": `
import { micro as build, type MicroApp } from "@expressots/adapter-express";

const api: MicroApp<CloudflareRequest<Env>> = build<CloudflareRequest<Env>>({ showBanner: false });
api.get("/kv/:key", readKey);
const later = await build();
later.get("/later", readLater);
`,
    });

    expect(scan.apps).toEqual([
      { factory: "micro", filePath: "src/worker.ts", line: 4 },
      { factory: "micro", filePath: "src/worker.ts", line: 6 },
    ]);
    expect(brief(scan)).toEqual([
      { method: "GET", path: "/kv/:key", app: "api", handler: "readKey" },
      { method: "GET", path: "/later", app: "later", handler: "readLater" },
    ]);
  });
});

describe("routes registered in another file than the one that builds the application", () => {
  it("follows the application where it is imported by its name", () => {
    const scan = read({
      "src/api.ts": `
import { micro } from "@expressots/adapter-express";
export const app = micro({ globalPrefix: "/api" });
`,
      "src/users.routes.ts": `
import { app } from "./api";
app.get("/users", list);
`,
      "src/orders.routes.ts": `
import { app as api } from "./api.js";
api.get("/orders", list);
`,
    });

    expect(brief(scan)).toEqual([
      {
        method: "GET",
        path: "/users",
        app: "app",
        handler: "list",
        prefix: "/api",
      },
      {
        method: "GET",
        path: "/orders",
        app: "api",
        handler: "list",
        prefix: "/api",
      },
    ]);
  });

  it("follows it where it is handed to a function as a MicroApp", () => {
    const scan = read({
      "src/api.ts": `
import { micro } from "@expressots/adapter-express";
import { registerUsers } from "./users";
const app = micro({ globalPrefix: "/api" });
registerUsers(app);
`,
      "src/users.ts": `
import type { MicroApp } from "@expressots/adapter-express";

export function registerUsers(server: MicroApp): void {
  server.get("/users", list);
  server.use(audit);
}
`,
    });

    expect(brief(scan)).toEqual([
      // One application in the project: it is the one that was handed over.
      {
        method: "GET",
        path: "/users",
        app: "server",
        handler: "list",
        prefix: "/api",
      },
    ]);
    expect(scan.middleware.map(({ name, scope }) => [name, scope])).toEqual([
      ["audit", "global"],
    ]);
  });

  it("does not guess a prefix when the project builds more than one application", () => {
    const scan = read({
      "src/apps.ts": `
import { micro } from "@expressots/adapter-express";
export const publicApi = micro({ globalPrefix: "/public" });
export const adminApi = micro({ globalPrefix: "/admin" });
`,
      "src/routes.ts": `
import type { MicroApp } from "@expressots/adapter-express";
export function register(target: MicroApp) {
  target.get("/health", health);
}
`,
    });

    expect(brief(scan)).toEqual([
      { method: "GET", path: "/health", app: "target", handler: "health" },
    ]);
  });
});

describe("what is not a route, and what cannot be read", () => {
  it("does not read an application that is not the framework's", () => {
    const scan = read({
      "src/server.ts": `
import express from "express";
import { micro } from "./helpers";
import { micro as other } from "@expressots/micro-tools";

const app = express();
app.get("/x", handler);
const service = micro("payments");
service.get("/y", handler);
const lookalike = other();
lookalike.get("/z", handler);
`,
    });

    expect(scan).toEqual({ apps: [], routes: [], unread: [], middleware: [] });
  });

  it("does not take a call with one argument for a route", () => {
    const scan = read({
      "src/api.ts": `
import { micro } from "@expressots/adapter-express";
const app = micro();
const env = app.get("env");
app.getApp().set("trust proxy", true);
app.getHttpServer();
`,
    });

    expect(scan.routes).toEqual([]);
    expect(scan.unread).toEqual([]);
  });

  it("reads nothing from a comment", () => {
    const scan = read({
      "src/api.ts": `
import { micro } from "@expressots/adapter-express";
const app = micro();
// app.get("/off", handler);
/**
 * @example
 * app.post("/documented", handler);
 */
app.get("/on", handler);
`,
    });

    expect(scan.routes.map((route) => route.path)).toEqual(["/on"]);
  });

  it("returns a route whose path is not a string as unread, with the call", () => {
    const scan = read({
      "src/api.ts": `
import { micro } from "@expressots/adapter-express";
const app = micro();
app.get(ROUTES.users, list);
app.post(\`/\${version}/users\`, create);
app.get("/fine", fine);
`,
    });

    expect(scan.routes.map((route) => route.path)).toEqual(["/fine"]);
    expect(scan.unread).toEqual([
      { call: "app.get(ROUTES.users, list)", filePath: "src/api.ts", line: 4 },
      {
        call: "app.post(`/${version}/users`, create)",
        filePath: "src/api.ts",
        line: 5,
      },
    ]);
  });

  it("ignores a call that is never closed", () => {
    const scan = read({
      "src/api.ts": `
import { micro } from "@expressots/adapter-express";
const app = micro();
app.get("/open", (req) => {
`,
    });

    expect(scan.routes).toEqual([]);
  });
});

describe("middleware set up on an application built with micro()", () => {
  it("lists what use() is given, one entry each, and where it is mounted", () => {
    const scan = read({
      "src/api.ts": `
import { micro } from "@expressots/adapter-express";
const app = micro();
app.use(cors(), helmet());
app.use("/admin", requireAdmin);
app.use((req, res, next) => next());
app.setErrorHandler({ problemJson: true });
`,
    });

    expect(scan.middleware).toEqual([
      {
        name: "cors",
        call: "app.use(cors(), helmet())",
        filePath: "src/api.ts",
        line: 4,
        scope: "global",
      },
      {
        name: "helmet",
        call: "app.use(cors(), helmet())",
        filePath: "src/api.ts",
        line: 4,
        scope: "global",
      },
      {
        name: "requireAdmin",
        call: 'app.use("/admin", requireAdmin)',
        filePath: "src/api.ts",
        line: 5,
        scope: "path",
      },
      {
        name: "custom",
        call: "app.use((req, res, next) => next())",
        filePath: "src/api.ts",
        line: 6,
        scope: "global",
      },
      {
        name: "errorHandler",
        call: "app.setErrorHandler({ problemJson: true })",
        filePath: "src/api.ts",
        line: 7,
        scope: "global",
      },
    ]);
  });
});

describe("routes registered on an application built with createMicroAPI()", () => {
  it("reads Route.get() and its like, where the handler comes before the middleware", () => {
    const scan = read({
      "src/main.ts": `
import { createMicroAPI } from "@expressots/adapter-express";

const app = createMicroAPI();
app.setGlobalRoutePrefix("/api");
const server = app.build();

server.Route.get("/users", listUsers, auth, audit);
server.Route.post("/users", (req, res) => res.send("ok"));
server.Route.define("delete", "/users/:id", removeUser, auth);
app.build().Route.get("/health", health);
`,
    });

    expect(scan.apps).toEqual([
      { factory: "createMicroAPI", filePath: "src/main.ts", line: 4 },
    ]);
    expect(
      scan.routes.map(
        ({ method, path, app, handler, middleware, api, line }) => ({
          method,
          path,
          app,
          handler,
          middleware,
          api,
          line,
        }),
      ),
    ).toEqual([
      {
        method: "GET",
        path: "/users",
        app: "server.Route",
        handler: "listUsers",
        middleware: ["auth", "audit"],
        api: "createMicroAPI",
        line: 8,
      },
      {
        method: "POST",
        path: "/users",
        app: "server.Route",
        handler: "(inline)",
        middleware: [],
        api: "createMicroAPI",
        line: 9,
      },
      {
        method: "DELETE",
        path: "/users/:id",
        app: "server.Route",
        handler: "removeUser",
        middleware: ["auth"],
        api: "createMicroAPI",
        line: 10,
      },
      {
        method: "GET",
        path: "/health",
        app: "build().Route",
        handler: "health",
        middleware: [],
        api: "createMicroAPI",
        line: 11,
      },
    ]);
  });

  it("returns a define() whose method or path is not a string as unread", () => {
    const scan = read({
      "src/main.ts": `
import { createMicroAPI } from "@expressots/adapter-express";
const server = createMicroAPI().build();
server.Route.define(method, "/users", list);
server.Route.define("options", "/users", list);
`,
    });

    expect(scan.routes).toEqual([]);
    expect(scan.unread.map((item) => item.call)).toEqual([
      'server.Route.define(method, "/users", list)',
      'server.Route.define("options", "/users", list)',
    ]);
  });

  it("does not read a Route member in a project that has no such application", () => {
    const scan = read({
      "src/other.ts": `
import { micro } from "@expressots/adapter-express";
const app = micro();
legacy.Route.get("/old", handler);
`,
    });

    expect(scan.routes).toEqual([]);
  });
});
