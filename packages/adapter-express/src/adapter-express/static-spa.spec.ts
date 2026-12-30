// The page of `this.Middleware.static({ spa: true })` over HTTP: it answers what
// neither a file nor a route does, for a client that wants a page.

import "reflect-metadata";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createTestApp,
  CreateModule,
  Logger,
  type StaticConfig,
  type TestAppResult,
} from "@expressots/core";
import type { NextFunction, Request, Response } from "express";
import { AppExpress } from "./application-express";
import { controller, Get, Post } from "./express-utils/decorators";

@controller("/users")
class UsersController {
  @Get("/") list() {
    return "users";
  }
  @Post("/") add() {
    return "added";
  }
}

let folder: string;
let app: TestAppResult | undefined;
const startedIn = process.cwd();

beforeAll(() => {
  folder = mkdtempSync(join(tmpdir(), "static-spa-"));
  for (const site of ["site", "admin"]) {
    mkdirSync(join(folder, site));
    writeFileSync(join(folder, site, "index.html"), `page of ${site}`);
    writeFileSync(join(folder, site, "a.txt"), `file of ${site}`);
  }
  // The folders of static() are relative to it.
  process.chdir(folder);
});
beforeEach(() => {
  jest.spyOn(Logger.prototype, "warn").mockImplementation(() => {});
});
afterEach(async () => {
  await app?.cleanup();
  app = undefined;
  jest.restoreAllMocks();
});
afterAll(() => {
  process.chdir(startedIn);
  rmSync(folder, { recursive: true, force: true });
});

async function start(config: Array<StaticConfig>, prefix?: string): Promise<void> {
  class App extends AppExpress {
    readonly modules = this.configContainer([CreateModule([UsersController])]);
    globalConfiguration(): void {
      if (prefix) this.setGlobalRoutePrefix(prefix);
    }
    async configureServices(): Promise<void> {
      this.Middleware.static(config);
      this.Middleware.add((_: Request, response: Response, next: NextFunction) => {
        response.setHeader("x-after", "1");
        next();
      });
    }
  }
  app = await createTestApp(App, { autoCleanup: false });
}

/** The text of an answer with 200 or 201, or else its status. */
async function ask(path: string, accept = "text/html", method = "GET") {
  const response = await fetch(app!.baseUrl + path, { method, headers: { accept } });
  const text = await response.text();
  return response.ok ? text : response.status;
}

it("leaves the routes, and what asks for no page, alone", async () => {
  await start([{ path: "site", spa: true }]);

  expect(await ask("/users")).toContain("users");
  expect(await ask("/users", "text/html", "POST")).toContain("added");
  expect(await ask("/a.txt")).toBe("file of site");

  expect(await ask("/")).toBe("page of site");
  expect(await ask("/some/page")).toBe("page of site");
  expect(await ask("/some/page", "*/*")).toBe("page of site");
  expect(await ask("/some/page", "text/html", "HEAD")).toBe("");

  for (const method of ["POST", "PUT", "DELETE"]) {
    expect(await ask("/some/page", "text/html", method)).toBe(404);
  }
  expect(await ask("/some/page", "application/json")).toBe(404);
  // What axios sends.
  expect(await ask("/some/page", "application/json, text/plain, */*")).toBe(404);
});

it("comes after the middleware of the application, and says that it depends on Accept", async () => {
  await start([{ path: "site", spa: true }]);

  const { headers } = await fetch(`${app!.baseUrl}/some/page`, {
    headers: { accept: "text/html" },
  });
  expect(headers.get("x-after")).toBe("1");
  expect(headers.get("vary")).toContain("Accept");
});

it("is only below its prefix, which is below the global one", async () => {
  await start([{ path: "site", prefix: "/app", spa: true }], "/api");

  expect(await ask("/api/app/a.txt")).toBe("file of site");
  expect(await ask("/api/app/some/page")).toBe("page of site");
  expect(await ask("/api/users")).toContain("users");
  for (const path of ["/", "/api", "/api/apple", "/app/some/page"]) {
    expect(await ask(path)).toBe(404);
  }
});

it("is everywhere without a prefix, also outside the global one", async () => {
  await start([{ path: "site", spa: true }], "/api");

  expect(await ask("/some/page")).toBe("page of site");
  expect(await ask("/api/users")).toContain("users");
});

it("can be another one below a prefix, in any order", async () => {
  await start([
    { path: "site", spa: true },
    { path: "admin", prefix: "/admin", spa: true },
  ]);

  expect(await ask("/some/page")).toBe("page of site");
  expect(await ask("/admin/some/page")).toBe("page of admin");
});
