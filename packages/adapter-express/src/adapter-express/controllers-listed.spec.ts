// Which controllers an application serves.
//
// An application serves the controllers its modules list. Until 4.3 it
// served every controller that was loaded, listed or not, so each case
// starts a real application in its own process, through bootstrap() as an
// application's main.ts does, and asks it for its routes over HTTP.

import * as ts from "typescript";
import {
  compileApplication,
  runApplication,
  type ApplicationResult,
} from "../../test/support/run-application";

// Above the 60 s that runApplication() gives a process.
jest.setTimeout(90_000);

/**
 * An application with three controllers. Which of them its modules list,
 * and what it passes to configContainer(), come from the environment.
 */
const application = `
import { AppExpress, controller, Get } from "@expressots/adapter-express";
import { bootstrap, combineModules, CreateModule } from "@expressots/core";

@controller("/orders")
class OrderController {
  @Get("/") list() { return { from: "orders" }; }
}

@controller("/users")
class UserController {
  @Get("/") list() { return { from: "users" }; }
}

@controller("/reports")
class ReportController {
  @Get("/") list() { return { from: "reports" }; }
}

const byName: Record<string, new () => unknown> = { OrderController, UserController, ReportController };
const listed = (process.env.APP_LISTED || "").split(",").filter(Boolean).map((name) => byName[name]);
const controllers = process.env.APP_CONTROLLERS as "listed" | "discovered" | undefined;

// One module, or one module per controller wrapped in a combined module.
const modules =
  process.env.APP_COMBINED === "1"
    ? [combineModules(...listed.map((item) => CreateModule([item])))]
    : [CreateModule(listed)];

class App extends AppExpress {
  private readonly container = this.configContainer(modules, controllers ? { controllers } : undefined);
  globalConfiguration() {}
  async configureServices() {}
  async postServerInitialization() {}
  async serverShutdown() {}
}

export async function run() {
  const server = await bootstrap(App);
  const address = (await server.getHttpServer()).address();
  const baseUrl = "http://127.0.0.1:" + (address as { port: number }).port;
  const status = async (path: string) => (await fetch(baseUrl + path)).status;
  return {
    orders: await status("/orders"),
    users: await status("/users"),
    reports: await status("/reports"),
  };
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

function start(env: Record<string, string>): ApplicationResult {
  return runApplication({
    files,
    command: ["main.cjs"],
    env: { PORT: "0", NO_COLOR: "1", NODE_ENV: "production", ...env },
    collect: ["check.json"],
  });
}

const output = (run: ApplicationResult): string => run.stdout + run.stderr;

describe("an application whose modules list every loaded controller", () => {
  it("serves them all", () => {
    const run = start({ APP_LISTED: "OrderController,UserController,ReportController" });

    expect(run.results).toEqual({ orders: 200, users: 200, reports: 200 });
    expect(output(run)).not.toContain("EXP4002");
  });

  it("serves them all when the modules are combined into one", () => {
    const run = start({
      APP_LISTED: "OrderController,UserController,ReportController",
      APP_COMBINED: "1",
    });

    expect(run.results).toEqual({ orders: 200, users: 200, reports: 200 });
  });
});

describe("an application with a loaded controller that no module lists", () => {
  it.each(["production", "development", "test"])("refuses to start in %s", (environment) => {
    const run = start({ APP_LISTED: "OrderController,UserController", NODE_ENV: environment });

    expect(run.status).not.toBe(0);
    expect(run.results).toBeUndefined();
  });

  it("names the controller, says why, and gives the three ways out", () => {
    // In development, where the message is printed as text. Production
    // prints the same message inside a JSON log line.
    const run = start({ APP_LISTED: "OrderController,UserController", NODE_ENV: "development" });
    const text = output(run);

    expect(text).toContain(
      "ReportController is decorated with @controller, and no module given to configContainer() lists it.",
    );
    expect(text).toContain("Until 4.3 every controller that was loaded was served");
    expect(text).toContain("CreateModule([ReportController])");
    expect(text).toContain('{ controllers: "listed" }');
    expect(text).toContain('{ controllers: "discovered" }');
    expect(text).toContain("Code: EXP4002");
  });

  it("names every such controller when there are several", () => {
    const run = start({ APP_LISTED: "OrderController", NODE_ENV: "development" });
    const text = output(run);

    expect(run.status).not.toBe(0);
    expect(text).toContain("2 classes are decorated with @controller");
    expect(text).toContain("UserController");
    expect(text).toContain("ReportController");
    expect(text).not.toContain("OrderController is decorated");
  });

  it("is reported by a check run, with the code", () => {
    const run = start({
      APP_LISTED: "OrderController,UserController",
      EXPRESSOTS_CHECK: "1",
      EXPRESSOTS_CHECK_RESULT: "check.json",
    });

    expect(run.collected["check.json"]).toMatchObject({
      ok: false,
      error: { code: "EXP4002" },
    });
  });
});

describe('with { controllers: "listed" }', () => {
  it("serves the listed controllers and leaves the other out, without complaint", () => {
    const run = start({ APP_LISTED: "OrderController,UserController", APP_CONTROLLERS: "listed" });

    expect(run.results).toEqual({ orders: 200, users: 200, reports: 404 });
    expect(output(run)).not.toContain("EXP4002");
  });

  it("counts only what it serves in a check run", () => {
    const run = start({
      APP_LISTED: "OrderController",
      APP_CONTROLLERS: "listed",
      EXPRESSOTS_CHECK: "1",
      EXPRESSOTS_CHECK_RESULT: "check.json",
    });

    expect(run.collected["check.json"]).toMatchObject({ ok: true, controllers: 1, routes: 1 });
  });
});

describe('with { controllers: "discovered" }', () => {
  it("serves every loaded controller, listed or not, as 4.3 did", () => {
    const run = start({ APP_LISTED: "OrderController", APP_CONTROLLERS: "discovered" });

    expect(run.results).toEqual({ orders: 200, users: 200, reports: 200 });
    expect(output(run)).not.toContain("EXP4002");
  });

  it("serves them with no module at all", () => {
    const run = start({ APP_LISTED: "", APP_CONTROLLERS: "discovered" });

    expect(run.results).toEqual({ orders: 200, users: 200, reports: 200 });
  });
});
