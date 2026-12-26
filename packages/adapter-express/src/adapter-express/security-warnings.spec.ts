// What a start says about a protection the application asked for and does not
// have (EXP4011, EXP4012), about a class that is shared by all requests
// (EXP4013), and about a middleware whose path no route has (EXP4014). It is said in every environment.
//
// Applications are started in their own process, through bootstrap(), from a
// folder that has only the packages a test gives it.

import * as ts from "typescript";
import {
  compileApplication,
  defaultInstalled,
  runApplication,
  type ApplicationResult,
} from "../../test/support/run-application";

const application = `
import { AppExpress, controller, Get } from "@expressots/adapter-express";
import { bootstrap, CreateModule, inject, provide, provideInScope } from "@expressots/core";

@provideInScope(Settings, "tenant")
class Settings {
  readonly id = Math.random();
}

@provideInScope(Prices, "tenant")
class Prices {}

@provide(PerRequest)
class PerRequest {
  readonly id = Math.random();
}

@controller("/")
class HomeController {
  constructor(
    @inject(Settings) private readonly settings: Settings,
    @inject(PerRequest) private readonly perRequest: PerRequest,
  ) {}
  @Get("/") home() { return { settings: this.settings.id, perRequest: this.perRequest.id }; }
}

class App extends AppExpress {
  private readonly container = this.configContainer([
    // The scope of a module has no effect on a controller.
    CreateModule([HomeController], "tenant"),
  ]);
  globalConfiguration() {}
  async configureServices() {
    const { APP_PRESET, APP_SECURITY } = process.env;
    const security = APP_SECURITY && JSON.parse(APP_SECURITY);
    if (APP_PRESET) this.Middleware.applyPreset(APP_PRESET, { compress: false, ...(security && { security }) });
    else if (security) this.Middleware.security(security);
    this.Middleware.add({ path: "/admin", middlewares: [(_req, _res, next) => next()] });
  }
  async postServerInitialization() {}
  async serverShutdown() {}
}

bootstrap(App).then(async (server) => {
  const { port } = (await server.getHttpServer()).address() as { port: number };
  const statuses: number[] = [];
  const limits: Array<string | null> = [];
  const bodies: Array<Record<string, number>> = [];
  for (let request = 0; request < 4; request++) {
    const response = await fetch("http://127.0.0.1:" + port + "/");
    statuses.push(response.status);
    limits.push(response.headers.get("x-ratelimit-limit"));
    if (response.ok) bodies.push(await response.json());
  }
  require("node:fs").writeFileSync("results.json", JSON.stringify({ statuses, bodies, limits }));
  process.exit(0);
});
`;

const files = { "main.cjs": compileApplication(application, ts.ModuleKind.CommonJS) };

interface Start {
  env?: Record<string, string>;
  preset?: string;
  security?: unknown;
  installed?: Array<string>;
}

function start({ env, preset, security, installed = [] }: Start): ApplicationResult {
  return runApplication({
    files,
    command: ["main.cjs"],
    installed: [...defaultInstalled, ...installed],
    collect: ["check.json"],
    env: {
      PORT: "0",
      NO_COLOR: "1",
      // pnpm points this at every package in the repository.
      NODE_PATH: "",
      ...(preset && { APP_PRESET: preset }),
      ...(security ? { APP_SECURITY: JSON.stringify(security) } : {}),
      ...env,
    },
  });
}

const output = (run: ApplicationResult): string => run.stdout + run.stderr;

/** How many times a warning with this code was logged, in either format. */
const times = (run: ApplicationResult, code: string): number =>
  output(run).split(`Code: ${code}`).length - 1;

const statuses = (run: ApplicationResult): Array<number> =>
  (run.results as { statuses: Array<number> }).statuses;

const cors = { origin: ["https://app.example.com"] };
const limited = ["cors", "express-rate-limit"];

describe("the rate limit of a preset", () => {
  it("stays when the overrides have only cors", () => {
    const run = start({
      env: { NODE_ENV: "production" },
      preset: "api",
      security: { cors },
      installed: limited,
    });

    expect(run.results).toMatchObject({ limits: ["100", "100", "100", "100"] });
    expect(times(run, "EXP4010")).toBe(0);
  });

  it("gives way to the limit of the overrides", () => {
    const run = start({
      env: { NODE_ENV: "production" },
      preset: "api",
      security: { cors, rateLimit: { windowMs: 60_000, max: 2 } },
      installed: limited,
    });

    expect(statuses(run)).toEqual([200, 200, 429, 429]);
    expect(times(run, "EXP4010")).toBe(0);
  });
});

describe.each<[string, Record<string, string>]>([
  ["development", { NODE_ENV: "development" }],
  ["development, warnings off", { NODE_ENV: "development", EXPRESSOTS_DEV_WARNINGS: "off" }],
  ["test", { NODE_ENV: "test" }],
  ["staging", { NODE_ENV: "staging" }],
  ["production", { NODE_ENV: "production" }],
])("in %s", (_name, env) => {
  let run: ApplicationResult;

  beforeAll(() => {
    run = start({
      env,
      security: { rateLimit: true, csrf: true },
      installed: ["express-rate-limit"],
    });
  }, 60_000);

  it("starts, and answers every request", () => {
    expect(run.status).toBe(0);
    expect(statuses(run)).toEqual([200, 200, 200, 200]);
  });

  it("says each warning once", () => {
    expect(times(run, "EXP4011")).toBe(1);
    expect(times(run, "EXP4012")).toBe(1);
    expect(times(run, "EXP4013")).toBe(1);
    expect(times(run, "EXP4014")).toBe(1);
  });

  it("names what is missing, and not again after the banner", () => {
    expect(output(run)).toContain("helmet and cors are not installed, so");
    expect(output(run)).toContain("run npm install helmet cors in");
    expect(output(run)).not.toMatch(/(helmet|cors) not installed/);
  });

  it("names every class with a custom scope", () => {
    expect(output(run)).toContain("have one instance each, shared by all requests");
    expect(output(run)).toMatch(/Prices and Settings \(scope \\?"tenant\\?"\)/);
    expect(output(run)).not.toMatch(/PerRequest \(scope|HomeController/);
  });

  it("gives two requests the same instance of a class with a custom scope", () => {
    const { bodies } = run.results as { bodies: Array<Record<string, number>> };

    expect(new Set(bodies.map(({ settings }) => settings)).size).toBe(1);
    expect(new Set(bodies.map(({ perRequest }) => perRequest)).size).toBe(4);
  });
});

it("logs them in production as JSON lines at WARN, which LOG_LEVEL can leave out", () => {
  const asked = { security: { cors: false, csrf: true } };
  const run = start({ ...asked, env: { NODE_ENV: "production" } });

  const lines = output(run)
    .split("\n")
    .filter((line) => line.startsWith("{"))
    .map((line) => JSON.parse(line) as { level: string; code?: string })
    .filter(({ code }) => code);
  expect(lines.map(({ code, level }) => `${level} ${code}`)).toEqual([
    "WARN EXP4011",
    "WARN EXP4012",
    "WARN EXP4013",
    "WARN EXP4014",
  ]);

  const quiet = start({ ...asked, env: { NODE_ENV: "production", LOG_LEVEL: "ERROR" } });
  expect(output(quiet)).not.toContain("EXP401");
});

it("lists them in the outcome of a check, which passes", () => {
  const run = start({
    env: {
      NODE_ENV: "production",
      EXPRESSOTS_CHECK: "1",
      EXPRESSOTS_CHECK_RESULT: "check.json",
    },
    preset: "api",
    security: { cors, csrf: true },
  });

  expect(run.status).toBe(0);
  const check = run.collected["check.json"] as {
    ok: boolean;
    warnings: Array<{ code: string; summary: string; why: string; fix: string }>;
  };
  expect(check.ok).toBe(true);
  expect(check.warnings.map(({ code }) => code).sort()).toEqual([
    "EXP4011",
    "EXP4012",
    "EXP4013",
    "EXP4014",
  ]);
  for (const { summary, why, fix } of check.warnings) {
    expect([summary, why, fix]).not.toContain(undefined);
  }
  expect(check.warnings.find(({ code }) => code === "EXP4013")?.summary).toContain(
    "Prices and Settings",
  );
});
