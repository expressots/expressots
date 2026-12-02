import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { applyGlobalPrefix } from "../openapi/path-utils.js";
import { detectGlobalPrefix } from "../openapi/detect-prefix.js";
import {
  buildInspectReport,
  formatInspectReport,
  type InspectReport,
} from "./inspect-report.js";
import { RouteScanner } from "./route-scanner.js";

/**
 * The report is built from a real scan of a small project written to a
 * throwaway folder, so what is asserted is what `expressots inspect`
 * prints for source like this, not the builder fed hand-made input.
 */
const PROJECT: Record<string, string> = {
  "src/app.ts": `
import { AppExpress } from "@expressots/adapter-express";
import { UserModule } from "./user/user.module";

export class App extends AppExpress {
  private readonly modules = this.configContainer([UserModule]);
  globalConfiguration(): void {
    this.setGlobalRoutePrefix("/api");
  }
}
`,
  "src/user/user.module.ts": `
import { CreateModule } from "@expressots/core";
import { UserController } from "./user.controller";

export const UserModule = CreateModule([UserController]);
`,
  "src/user/user.controller.ts": `
import { controller, Get, Post, body, param } from "@expressots/adapter-express";
import { inject } from "@expressots/core";
import { UserService } from "./user.service";
import { AuditMiddleware } from "../shared/audit.middleware";

@controller("/users", AuditMiddleware)
export class UserController {
  constructor(@inject(UserService) private readonly users: UserService) {}

  @Get("/")
  list() {
    return this.users.list();
  }

  @Get("/:id")
  find(@param("id") id: string) {
    return this.users.find(id);
  }

  @Post("/")
  create(@body() dto: CreateUserDto) {
    return this.users.create(dto);
  }
}

export class CreateUserDto {
  name!: string;
}
`,
  "src/user/user.service.ts": `
import { inject, provide } from "@expressots/core";
import { UserRepository } from "./user.repository";

@provide(UserService)
export class UserService {
  constructor(@inject(UserRepository) private readonly repository: UserRepository) {}
  list() { return this.repository.all(); }
}
`,
  "src/user/user.repository.ts": `
import { provide } from "@expressots/core";

@provide(UserRepository)
export class UserRepository {
  all() { return []; }
}
`,
  "src/shared/audit.middleware.ts": `
import { ExpressoMiddleware, provide } from "@expressots/core";

@provide(AuditMiddleware)
export class AuditMiddleware extends ExpressoMiddleware {
  use(req: unknown, res: unknown, next: () => void): void {
    next();
  }
}
`,
};

describe("the inspect report", () => {
  let cwd: string;
  let report: InspectReport;

  beforeAll(async () => {
    cwd = fs.realpathSync(
      fs.mkdtempSync(path.join(os.tmpdir(), "inspect-report-")),
    );
    for (const [file, source] of Object.entries(PROJECT)) {
      fs.mkdirSync(path.dirname(path.join(cwd, file)), { recursive: true });
      fs.writeFileSync(path.join(cwd, file), source);
    }
    const src = path.join(cwd, "src");
    const scanner = new RouteScanner(src);
    const structure = await scanner.scan();
    const globalPrefix = detectGlobalPrefix(src);
    report = buildInspectReport(structure, {
      src: "./src",
      cwd,
      globalPrefix,
      routes: applyGlobalPrefix(scanner.getRoutes(), globalPrefix),
    });
  });

  afterAll(() => {
    fs.rmSync(cwd, { recursive: true, force: true });
  });

  it("says what it is and how it was gathered", () => {
    expect(report).toMatchObject({
      schemaVersion: 1,
      source: "static",
      src: "./src",
      globalPrefix: "/api",
    });
  });

  it("counts what it lists", () => {
    expect(report.summary).toEqual({
      controllers: report.controllers.length,
      routes: report.routes.length,
      services: report.services.length,
      providers: report.providers.length,
      middleware: report.middleware.length,
      modules: report.modules.length,
      dependencies: report.dependencies.length,
    });
    expect(report.summary).toMatchObject({
      controllers: 1,
      routes: 3,
      middleware: 1,
      modules: 1,
    });
  });

  it("lists routes as the application serves them, sorted by path then method", () => {
    expect(report.routes).toEqual([
      {
        method: "GET",
        path: "/api/users",
        controller: "UserController",
        handler: "list",
        file: "src/user/user.controller.ts",
        line: expect.any(Number),
      },
      {
        method: "POST",
        path: "/api/users",
        controller: "UserController",
        handler: "create",
        file: "src/user/user.controller.ts",
        line: expect.any(Number),
        body: "CreateUserDto",
      },
      {
        method: "GET",
        path: "/api/users/:id",
        controller: "UserController",
        handler: "find",
        file: "src/user/user.controller.ts",
        line: expect.any(Number),
      },
    ]);
  });

  it("gives each class with the file it is in and what it asks for", () => {
    expect(report.controllers).toEqual([
      {
        name: "UserController",
        file: "src/user/user.controller.ts",
        dependencies: ["UserService"],
        routes: 3,
      },
    ]);
    expect(report.services).toEqual([
      {
        name: "UserRepository",
        file: "src/user/user.repository.ts",
        dependencies: [],
      },
      {
        name: "UserService",
        file: "src/user/user.service.ts",
        dependencies: ["UserRepository"],
      },
    ]);
  });

  it("lists who asks the container for what, and nothing else, as dependencies", () => {
    expect(report.dependencies).toEqual([
      { from: "UserController", to: "UserService", fromKind: "controller" },
      { from: "UserService", to: "UserRepository", fromKind: "service" },
    ]);
  });

  it("reports a middleware with the controllers it is attached to", () => {
    expect(report.middleware).toEqual([
      {
        name: "AuditMiddleware",
        file: "src/shared/audit.middleware.ts",
        dependencies: [],
        scope: "controller",
        appliesTo: ["UserController"],
      },
    ]);
  });

  it("lists modules with their members", () => {
    expect(report.modules).toEqual([
      {
        name: "UserModule",
        file: "src/user/user.module.ts",
        members: ["UserController"],
      },
    ]);
  });

  it("holds no path from the machine it ran on", () => {
    expect(JSON.stringify(report)).not.toContain(cwd);
  });

  it("reads the same for a person", () => {
    expect(formatInspectReport(report).split("\n")).toEqual([
      "1 controller, 3 routes, 2 services, 0 providers, 1 middleware, 1 module. Read from ./src; nothing was run.",
      "Global prefix: /api",
      "",
      "Routes",
      "  GET   /api/users      UserController.list",
      "  POST  /api/users      UserController.create  (body CreateUserDto)",
      "  GET   /api/users/:id  UserController.find",
      "",
      "Dependencies (who asks the container for what)",
      "  UserController -> UserService",
      "  UserService -> UserRepository",
      "",
      "Middleware",
      "  AuditMiddleware  (controller: UserController)",
      "",
      "Modules",
      "  UserModule: UserController",
    ]);
  });
});

describe("the inspect report of an empty project", () => {
  it("is all zeroes and empty lists, with no sections in the text", () => {
    const report = buildInspectReport(
      {
        controllers: [],
        services: [],
        providers: [],
        middleware: [],
        dependencies: [],
        modules: [],
      },
      { src: "./src", cwd: process.cwd(), routes: [] },
    );

    expect(report.summary).toEqual({
      controllers: 0,
      routes: 0,
      services: 0,
      providers: 0,
      middleware: 0,
      modules: 0,
      dependencies: 0,
    });
    expect(report).not.toHaveProperty("globalPrefix");
    expect(formatInspectReport(report)).toBe(
      "0 controllers, 0 routes, 0 services, 0 providers, 0 middleware, 0 modules. Read from ./src; nothing was run.",
    );
  });
});
