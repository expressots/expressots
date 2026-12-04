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
        line: 5,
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
    // Nothing is there and unread, so there is nothing to say.
    expect(report).not.toHaveProperty("notRead");
    expect(formatInspectReport(report)).toBe(
      "0 controllers, 0 routes, 0 services, 0 providers, 0 middleware, 0 modules. Read from ./src; nothing was run.",
    );
  });
});

/**
 * An application as `expressots new` makes it: its one module is written
 * where it is given to the container, and its middleware is set up by
 * calls on the middleware service. Neither is a named module or a
 * middleware class, and the report used to say the project had none of
 * either.
 */
const SCAFFOLDED: Record<string, string> = {
  "src/app.ts": `
import { AppExpress } from "@expressots/adapter-express";
import { AppContainer, CreateModule } from "@expressots/core";
import cors from "cors";
import { AppController } from "./app.controller";
import { RequestIdMiddleware } from "./request-id.middleware";
import { FeatureModule } from "./feature/feature.module";

/**
 * The application.
 *
 * @example
 * this.Middleware.applyPreset("web");
 * this.configContainer([CreateModule([Documented])]);
 */
export class App extends AppExpress {
    private readonly container: AppContainer = this.configContainer([
        CreateModule([
            AppController,
            FeatureModule,
        ]),
    ]);

    globalConfiguration(): void {
        this.setGlobalRoutePrefix("/api");
    }

    async configureServices(): Promise<void> {
        this.Middleware.applyPreset("api");
        // this.Middleware.parse();
        this.Middleware.add(new RequestIdMiddleware());
        this.Middleware.add(cors({ origin: "https://example.com" }));
        this.Middleware.add((req, res, next) => next());
        this.Middleware.register("auth", verifyToken);
        this.Middleware.when(process.env.NODE_ENV !== "production", () =>
            this.Middleware.logger({ implementation: "morgan" }),
        );
        this.Middleware.setErrorHandler({ problemJson: true });
    }
}
`,
  "src/app.controller.ts": `
import { controller, Get } from "@expressots/adapter-express";

@controller("/")
export class AppController {
  @Get("/")
  welcome() {
    return { message: "hello" };
  }
}
`,
  "src/request-id.middleware.ts": `
import { ExpressoMiddleware, provide } from "@expressots/core";

@provide(RequestIdMiddleware)
export class RequestIdMiddleware extends ExpressoMiddleware {
  use(req: unknown, res: unknown, next: () => void): void {
    next();
  }
}
`,
  "src/feature/feature.module.ts": `
import { CreateModule } from "@expressots/core";
import { FeatureController } from "./feature.controller";
import { FeatureService } from "./feature.service";

export const FeatureModule = CreateModule([
  FeatureController,
  FeatureService,
]);
`,
  "src/feature/feature.controller.ts": `
import { controller, Get } from "@expressots/adapter-express";

@controller("/feature")
export class FeatureController {
  @Get("/")
  list() {
    return [];
  }
}
`,
  "src/feature/feature.service.ts": `
import { provide } from "@expressots/core";

@provide(FeatureService)
export class FeatureService {}
`,
};

describe("the inspect report of an application as a template makes it", () => {
  let cwd: string;
  let report: InspectReport;

  beforeAll(async () => {
    cwd = fs.realpathSync(
      fs.mkdtempSync(path.join(os.tmpdir(), "inspect-scaffolded-")),
    );
    for (const [file, source] of Object.entries(SCAFFOLDED)) {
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

  it("counts the module written inside configContainer() and the middleware set up by calls", () => {
    expect(report.summary.modules).toBe(2);
    expect(report.summary.middleware).toBe(7);
  });

  it("lists the module with no name beside the named one, with a named module in its list expanded", () => {
    expect(report.modules).toEqual([
      {
        name: "(inline)",
        file: "src/app.ts",
        line: 18,
        inline: true,
        members: ["AppController", "FeatureController", "FeatureService"],
      },
      {
        name: "FeatureModule",
        file: "src/feature/feature.module.ts",
        line: 6,
        members: ["FeatureController", "FeatureService"],
      },
    ]);
  });

  it("lists what the middleware service is asked to set up, as the calls are written", () => {
    expect(report.middleware.filter((item) => item.call)).toEqual([
      {
        name: "auth",
        file: "src/app.ts",
        dependencies: [],
        scope: "registered",
        appliesTo: [],
        call: 'Middleware.register("auth", verifyToken)',
        line: 34,
      },
      {
        name: "cors",
        file: "src/app.ts",
        dependencies: [],
        scope: "global",
        appliesTo: [],
        call: 'Middleware.add(cors({ origin: "https://example.com" }))',
        line: 32,
      },
      {
        name: "custom",
        file: "src/app.ts",
        dependencies: [],
        scope: "global",
        appliesTo: [],
        call: "Middleware.add((req, res, next) => next())",
        line: 33,
      },
      {
        name: "errorHandler",
        file: "src/app.ts",
        dependencies: [],
        scope: "global",
        appliesTo: [],
        call: "Middleware.setErrorHandler({ problemJson: true })",
        line: 38,
      },
      {
        name: "logger",
        file: "src/app.ts",
        dependencies: [],
        scope: "global",
        appliesTo: [],
        call: 'Middleware.logger({ implementation: "morgan" })',
        line: 36,
      },
      {
        name: "preset api",
        file: "src/app.ts",
        dependencies: [],
        scope: "global",
        appliesTo: [],
        call: 'Middleware.applyPreset("api")',
        line: 29,
      },
    ]);
  });

  it("says a middleware class handed to add() runs for every request, and lists it once", () => {
    expect(
      report.middleware.filter((item) => item.name === "RequestIdMiddleware"),
    ).toEqual([
      {
        name: "RequestIdMiddleware",
        file: "src/request-id.middleware.ts",
        dependencies: [],
        scope: "global",
        appliesTo: [],
      },
    ]);
  });

  it("takes nothing from a comment: not the call that is commented out, not the example in the doc comment", () => {
    const names = report.middleware.map((item) => item.name);
    expect(names).not.toContain("parse");
    expect(names).not.toContain("preset web");
    expect(report.modules.flatMap((module) => module.members)).not.toContain(
      "Documented",
    );
  });

  it("lists a conditional setup once, where the middleware is set up", () => {
    expect(
      report.middleware.filter((item) => item.name === "conditional"),
    ).toEqual([]);
  });

  it("reads the same for a person", () => {
    const text = formatInspectReport(report).split("\n");
    expect(text[0]).toBe(
      "2 controllers, 2 routes, 1 service, 0 providers, 7 middleware, 2 modules. Read from ./src; nothing was run.",
    );
    expect(text.slice(text.indexOf("Middleware"))).toEqual([
      "Middleware",
      "  auth  (registered, src/app.ts:34)",
      "  cors  (global, src/app.ts:32)",
      "  custom  (global, src/app.ts:33)",
      "  errorHandler  (global, src/app.ts:38)",
      "  logger  (global, src/app.ts:36)",
      "  preset api  (global, src/app.ts:29)",
      "  RequestIdMiddleware  (global)",
      "",
      "Modules",
      "  (inline, src/app.ts:18): AppController, FeatureController, FeatureService",
      "  FeatureModule: FeatureController, FeatureService",
    ]);
  });
});

/** Write a project to a throwaway folder, scan it, and build its report. */
async function reportOf(
  project: Record<string, string>,
): Promise<{ report: InspectReport; cwd: string }> {
  const cwd = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "inspect-function-")),
  );
  try {
    for (const [file, source] of Object.entries(project)) {
      fs.mkdirSync(path.dirname(path.join(cwd, file)), { recursive: true });
      fs.writeFileSync(path.join(cwd, file), source);
    }
    const src = path.join(cwd, "src");
    const scanner = new RouteScanner(src);
    const structure = await scanner.scan();
    const globalPrefix = detectGlobalPrefix(src);
    return {
      cwd,
      report: buildInspectReport(structure, {
        src: "./src",
        cwd,
        globalPrefix,
        routes: applyGlobalPrefix(scanner.getRoutes(), globalPrefix),
      }),
    };
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
  }
}

describe("the inspect report of an application built with micro()", () => {
  let report: InspectReport;
  let cwd: string;

  beforeAll(async () => {
    ({ report, cwd } = await reportOf({
      "src/api.ts": `
import { micro, validateBody } from "@expressots/adapter-express";
import { z } from "zod";

const EchoSchema = z.object({ message: z.string() });

export const app = micro({ showBanner: false, globalPrefix: "/api/" });

app.setErrorHandler({ problemJson: true });
app.use(cors());

app.get("/", () => "Hello");
app.get("/health", health);
app.post("/echo", auth, validateBody(EchoSchema), (req) => req.body);
`,
    }));
  });

  it("lists the routes its calls register, at the path they are served on", () => {
    expect(report.routes).toEqual([
      {
        method: "GET",
        path: "/api/",
        app: "app",
        handler: "(inline)",
        file: "src/api.ts",
        line: 12,
      },
      {
        method: "POST",
        path: "/api/echo",
        app: "app",
        handler: "(inline)",
        file: "src/api.ts",
        line: 14,
        middleware: ["auth"],
        body: "EchoSchema",
      },
      {
        method: "GET",
        path: "/api/health",
        app: "app",
        handler: "health",
        file: "src/api.ts",
        line: 13,
      },
    ]);
  });

  it("gives such a route no controller, and counts none", () => {
    expect(report.routes.every((route) => !("controller" in route))).toBe(true);
    expect(report.summary).toMatchObject({
      controllers: 0,
      routes: 3,
      middleware: 2,
    });
    expect(report.controllers).toEqual([]);
  });

  it("takes the prefix the application was built with as the project's", () => {
    expect(report.globalPrefix).toBe("/api");
  });

  it("lists the middleware its calls set up", () => {
    expect(
      report.middleware.map(({ name, scope, call, line }) => ({
        name,
        scope,
        call,
        line,
      })),
    ).toEqual([
      { name: "cors", scope: "global", call: "app.use(cors())", line: 10 },
      {
        name: "errorHandler",
        scope: "global",
        call: "app.setErrorHandler({ problemJson: true })",
        line: 9,
      },
    ]);
  });

  it("says nothing is unread, and holds no path from the machine it ran on", () => {
    expect(report).not.toHaveProperty("notRead");
    expect(JSON.stringify(report)).not.toContain(cwd);
  });

  it("reads the same for a person", () => {
    expect(formatInspectReport(report).split("\n")).toEqual([
      "0 controllers, 3 routes, 0 services, 0 providers, 2 middleware, 0 modules. Read from ./src; nothing was run.",
      "Global prefix: /api",
      "",
      "Routes",
      "  GET   /api/        app -> (inline)",
      "  POST  /api/echo    app -> (inline)  (body EchoSchema; middleware auth)",
      "  GET   /api/health  app -> health",
      "",
      "Middleware",
      "  cors  (global, src/api.ts:10)",
      "  errorHandler  (global, src/api.ts:9)",
    ]);
  });
});

describe("the inspect report of an application built with createMicroAPI()", () => {
  it("serves its routes under the prefix the project sets", async () => {
    const { report } = await reportOf({
      "src/main.ts": `
import { createMicroAPI } from "@expressots/adapter-express";

const app = createMicroAPI();
app.setGlobalRoutePrefix("/v1");
const server = app.build();
server.Middleware.parse();
server.Route.get("users", listUsers, auth);
server.Route.define("post", "/users", createUser);
`,
    });

    expect(report.globalPrefix).toBe("/v1");
    expect(report.routes).toEqual([
      {
        method: "GET",
        path: "/v1/users",
        app: "server.Route",
        handler: "listUsers",
        file: "src/main.ts",
        line: 8,
        middleware: ["auth"],
      },
      {
        method: "POST",
        path: "/v1/users",
        app: "server.Route",
        handler: "createUser",
        file: "src/main.ts",
        line: 9,
      },
    ]);
    expect(report.middleware.map((item) => item.name)).toEqual(["parse"]);
  });
});

describe("the inspect report of a project with controllers and a micro application", () => {
  it("lists both kinds of route together, each saying which it is", async () => {
    const { report } = await reportOf({
      "src/app.controller.ts": `
import { controller, Get } from "@expressots/adapter-express";

@controller("/items")
export class ItemController {
  @Get("/")
  list() {
    return [];
  }
}
`,
      "src/internal.ts": `
import { micro } from "@expressots/adapter-express";
const internal = micro();
internal.get("/metrics", metrics);
`,
    });

    expect(report.summary).toMatchObject({ controllers: 1, routes: 2 });
    expect(
      report.routes.map(({ path, controller, app, handler }) => ({
        path,
        controller,
        app,
        handler,
      })),
    ).toEqual([
      {
        path: "/items",
        controller: "ItemController",
        app: undefined,
        handler: "list",
      },
      {
        path: "/metrics",
        controller: undefined,
        app: "internal",
        handler: "metrics",
      },
    ]);
    expect(formatInspectReport(report).split("\n").slice(2, 5)).toEqual([
      "Routes",
      "  GET  /items    ItemController.list",
      "  GET  /metrics  internal -> metrics",
    ]);
  });
});

describe("what the inspect report says it could not read", () => {
  it("names a route whose path is not written as a string, and still lists the others", async () => {
    const { report } = await reportOf({
      "src/api.ts": `
import { micro } from "@expressots/adapter-express";
const app = micro();
app.get("/fine", fine);
app.get(ROUTES.users, list);
`,
    });

    expect(report.summary.routes).toBe(1);
    expect(report.notRead).toEqual([
      "src/api.ts:5 registers a route whose path is not written as a string, so it is not listed: app.get(ROUTES.users, list)",
    ]);
    expect(formatInspectReport(report).split("\n").slice(-3)).toEqual([
      "",
      "Not in this report",
      "  src/api.ts:5 registers a route whose path is not written as a string, so it is not listed: app.get(ROUTES.users, list)",
    ]);
  });

  it("says so when an application is built and no route is found on it", async () => {
    const { report } = await reportOf({
      "src/api.ts": `
import { micro } from "@expressots/adapter-express";

export function createApp() {
  return micro({ showBanner: false });
}
`,
      "src/routes.ts": `
import { createApp } from "./api";
const server = createApp();
server.get("/hidden", handler);
`,
    });

    expect(report.summary.routes).toBe(0);
    expect(report.notRead).toEqual([
      "src/api.ts:5 builds an application with micro(), and no route registered on it was found. A route registered on it under another name, or in code the scan does not follow, is not in this report.",
    ]);
  });
});
