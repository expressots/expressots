// A route that declares a guard is never served without it.
//
// Each case starts a real application in its own process, through
// bootstrap() as an application's main.ts does, and asks it for its
// routes over HTTP.

import * as ts from "typescript";
import {
  compileApplication,
  runApplication,
  type ApplicationResult,
} from "../../test/support/run-application";

// Above the 60 s that runApplication() gives a process: some tests start two.
jest.setTimeout(150_000);

const application = `
import express from "express";
import { AppExpress, controller, Get, Post, ScopeExtractor, setupAuthorizationForExpress } from "@expressots/adapter-express";
import {
  AuthenticatedGuard, bootstrap, CreateModule, GuardCache, GuardExecutor, injectable, RequireAuthentication,
  RequireRoles, setupAuthorization, UseGuards, UseInterceptors,
} from "@expressots/core";

let handled = 0;
const answer = () => ({ handled: ++handled });
const pass = { intercept: (_context: unknown, next: { handle(): Promise<unknown> }) => next.handle() };
const throws = { canActivate: async () => { throw new Error("guard failed"); } };

@controller("/orders")
class OrderController {
  @Get("/open") open() { return { open: true }; }
  @RequireRoles("admin") @Get("/admin") admin() { return answer(); }
}

@RequireAuthentication()
@controller("/account")
class AccountController {
  @Post("/") update() { return answer(); }
}

@controller("/more")
class MoreController {
  @UseGuards(throws) @Get("/throws") throws() { return answer(); }
  @UseInterceptors(pass) @RequireRoles("admin") @Get("/intercepted") intercepted() { return answer(); }
  @UseGuards(AuthenticatedGuard) @Get("/cached") cached() { return answer(); }
  // An Express application in front of the handler leaves its own
  // prototype on the request.
  @RequireRoles("admin") @Get("/sub-app", express() as never) subApp() { return answer(); }
}

@controller("/plain")
class PlainController {
  @Get("/") plain() { return { open: true }; }
}

@injectable()
class HeaderAuth {
  async getUser(req: { headers: Record<string, string> }) {
    const role = req.headers["x-role"];
    return {
      details: role ? { id: role } : null,
      isAuthenticated: async () => role !== undefined,
      isInRole: async (name: string) => name === role,
      isResourceOwner: async () => false,
    };
  }
}

@injectable()
class OwnScope extends ScopeExtractor {}

class LoudCache extends GuardCache {
  get(): never { throw new Error("nothing calls this"); }
}

const setup = process.env.APP_SETUP;
const controllers = setup === "none-needed" ? [PlainController] : [OrderController, AccountController, MoreController];

class App extends AppExpress {
  private readonly container = this.configContainer([CreateModule(controllers)], { controllers: "listed" });
  globalConfiguration() { this.setGlobalRoutePrefix("/api"); }
  async configureServices() {
    this.Middleware.addMiddleware(((req: any, _res: unknown, next: () => void) => {
      req.id = req.headers["x-request-id"];
      next();
    }) as never);
    const di = this.container.Container;
    if (setup === "core-only") setupAuthorization(di);
    if (setup === "broken") {
      setupAuthorizationForExpress(di, {}, this.Middleware, HeaderAuth as never);
      di.rebind(GuardExecutor).toDynamicValue(() => { throw new Error("no executor"); });
    }
    if (setup === "own-cache") {
      di.bind("IGuardCache").toDynamicValue(() => new LoudCache()).inSingletonScope();
      setupAuthorizationForExpress(di, {}, this.Middleware, HeaderAuth as never);
    }
    const own = () => di.bind("IScopeExtractor").to(OwnScope).inSingletonScope();
    if (setup === "own-before") own();
    if (setup === "full" || setup?.startsWith("own-")) setupAuthorizationForExpress(di, {}, this.Middleware, HeaderAuth as never);
    if (setup === "own-after") own();
  }
  async postServerInitialization() {}
  async serverShutdown() {}
}

export async function run() {
  const server = await bootstrap(App);
  const { port } = (await server.getHttpServer()).address() as { port: number };
  const status = async (path: string, role?: string, method = "GET") => {
    const headers: Record<string, string> = { "x-request-id": "same" };
    if (role) headers["x-role"] = role;
    return (await fetch("http://127.0.0.1:" + port + "/api" + path, { method, headers })).status;
  };
  if (setup === "none-needed") return { plain: await status("/plain") };

  const paths = ["/orders/admin", "/more/throws", "/more/intercepted", "/more/sub-app"];
  const results: Record<string, unknown> = { open: await status("/orders/open") };
  results.admin = {};
  for (const path of paths) (results.admin as any)[path] = await status(path, "admin");
  (results.admin as any)["/account"] = await status("/account", "admin", "POST");
  (results.admin as any)["/more/cached"] = await status("/more/cached", "admin");
  const handledForAdmin = handled;
  results.anonymous = {};
  for (const path of paths) (results.anonymous as any)[path] = await status(path);
  (results.anonymous as any)["/account"] = await status("/account", undefined, "POST");
  (results.anonymous as any)["/more/cached"] = await status("/more/cached");
  results.handledForAnonymous = handled - handledForAdmin;
  return results;
}
`;

const files = {
  "app.cjs": compileApplication(application, ts.ModuleKind.CommonJS),
  "main.cjs": `const fs = require("node:fs");
require("./app.cjs").run().then(
  (results) => {
    fs.writeFileSync("results.json", JSON.stringify(results));
    process.exit(0);
  },
  (error) => {
    console.error(error);
    process.exit(1);
  },
);`,
};

function start(setup: string, env: Record<string, string> = {}): ApplicationResult {
  return runApplication({
    files,
    installed: ["@expressots/core", "class-validator", "class-transformer", "express"],
    command: ["main.cjs"],
    env: { PORT: "0", NO_COLOR: "1", NODE_ENV: "development", APP_SETUP: setup, ...env },
    collect: ["check.json"],
  });
}

const output = (run: ApplicationResult): string => run.stdout + run.stderr;

describe("an application with guarded routes and no authorization set up", () => {
  it.each(["production", "development", "test"])("refuses to start in %s", (environment) => {
    const run = start("none", { NODE_ENV: environment });

    expect(run.status).not.toBe(0);
    expect(run.results).toBeUndefined();
  });

  it("names every guarded route and the call that is missing", () => {
    const text = output(start("none"));

    expect(text).toContain("6 routes declare guards, and authorization is not set up");
    expect(text).toContain("GET /api/orders/admin (OrderController.admin)");
    expect(text).toContain("POST /api/account (AccountController.update)");
    expect(text).not.toContain("OrderController.open");
    expect(text).toContain(
      "setupAuthorizationForExpress(this.container.Container, {}, this.Middleware, YourAuthProvider)",
    );
    expect(text).toContain("Code: EXP4004");
  });

  it("is reported by a check run, with the code", () => {
    const run = start("none", {
      EXPRESSOTS_CHECK: "1",
      EXPRESSOTS_CHECK_RESULT: "check.json",
    });

    expect(JSON.stringify(run.collected["check.json"])).toContain("EXP4004");
  });

  it("refuses when only core's part is set up", () => {
    const run = start("core-only");

    expect(run.status).not.toBe(0);
    expect(output(run)).toContain("GuardContextFactory, GuardMiddleware not bound");
  });

  it("refuses when the guard system cannot be created", () => {
    const run = start("broken");

    expect(run.status).not.toBe(0);
    expect(output(run)).toContain("the guard system could not be created (no executor)");
    expect(output(run)).toContain("Code: EXP4004");
  });

  it("names the fix for a guard cache that a factory makes", () => {
    const run = start("own-cache");

    expect(run.status).not.toBe(0);
    expect(output(run)).toContain("Code: EXP4019");
    expect(output(run)).toContain("Fix: implement IGuardCache; do not extend GuardCache.");
    expect(output(run)).not.toContain("EXP4004");
  });

  it("says where to bind an IScopeExtractor that comes after the setup", () => {
    const run = start("own-after");

    expect(run.status).not.toBe(0);
    expect(output(run)).toContain("IScopeExtractor), so the guards could not run");
    expect(output(run)).toContain("bind your own before you call setupAuthorizationForExpress()");
    expect(output(run)).not.toContain("YourAuthProvider");
    expect(start("own-before").results).toMatchObject({ anonymous: { "/orders/admin": 401 } });
  });

  it("starts when no route declares a guard", () => {
    expect(start("none-needed").results).toEqual({ plain: 200 });
  });
});

describe("an application with authorization set up", () => {
  let results: Record<string, unknown>;

  beforeAll(() => {
    results = start("full").results as Record<string, unknown>;
  });

  it("serves the caller its guards allow", () => {
    expect(results.open).toBe(200);
    expect(results.admin).toEqual({
      "/orders/admin": 200,
      "/account": 201,
      "/more/throws": 403,
      "/more/intercepted": 200,
      "/more/cached": 200,
      "/more/sub-app": 200,
    });
  });

  it("refuses the others, and never runs the handler for them", () => {
    expect(results.anonymous).toEqual({
      "/orders/admin": 401,
      "/account": 401,
      "/more/throws": 403,
      "/more/intercepted": 401,
      // The admin's request before it carried the same request ID.
      "/more/cached": 401,
      "/more/sub-app": 401,
    });
    expect(results.handledForAnonymous).toBe(0);
  });
});
