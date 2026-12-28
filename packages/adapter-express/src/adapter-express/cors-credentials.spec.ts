// An application whose CORS settings allow credentials for any origin does
// not start. It runs in its own process, through bootstrap(), and does not
// have the optional `cors` package installed: the settings are refused all
// the same. What the package answers is tested in core.

import * as ts from "typescript";
import {
  compileApplication,
  runApplication,
  type ApplicationResult,
} from "../../test/support/run-application";

// Above the 60 s that runApplication() gives a process.
jest.setTimeout(90_000);

const application = `
import { AppExpress, controller, Get } from "@expressots/adapter-express";
import { bootstrap, CreateModule } from "@expressots/core";

@controller("/")
class HomeController {
  @Get("/") home() { return { ok: true }; }
}

class App extends AppExpress {
  private readonly container = this.configContainer([CreateModule([HomeController])]);
  globalConfiguration() {}
  async configureServices() {
    const origin = process.env.APP_ORIGIN;
    this.Middleware.applyPreset(
      "api",
      origin ? { security: { cors: { origin: JSON.parse(origin), credentials: true } } } : undefined,
    );
  }
  async postServerInitialization() {}
  async serverShutdown() {}
}

bootstrap(App).then(
  async (server) => {
    const { port } = (await server.getHttpServer()).address() as { port: number };
    const response = await fetch("http://127.0.0.1:" + port + "/", { headers: { origin: "https://other.example.net" } });
    require("node:fs").writeFileSync("results.json", JSON.stringify({
      status: response.status,
      origin: response.headers.get("access-control-allow-origin"),
      credentials: response.headers.get("access-control-allow-credentials"),
    }));
    process.exit(0);
  },
  (error) => {
    console.error(error);
    process.exit(1);
  },
);
`;

function start(origin: unknown, environment: string): ApplicationResult {
  return runApplication({
    files: { "main.cjs": compileApplication(application, ts.ModuleKind.CommonJS) },
    command: ["main.cjs"],
    env: {
      PORT: "0",
      NO_COLOR: "1",
      // pnpm points this at every package in the repository, cors included.
      NODE_PATH: "",
      NODE_ENV: environment,
      ...(origin === undefined ? {} : { APP_ORIGIN: JSON.stringify(origin) }),
    },
  });
}

describe("an application that allows CORS credentials", () => {
  it.each([
    [true, "production"],
    [true, "development"],
    ["*", "production"],
  ])("refuses to start with origin %j in %s", (origin, environment) => {
    const run = start(origin, environment);

    expect(run.status).not.toBe(0);
    expect(run.results).toBeUndefined();
    expect(run.stdout + run.stderr).toContain("EXP4005");
    expect(run.stdout + run.stderr).toContain("list the allowed origins");
  });

  it.each([
    ["the origins are listed", ["https://app.example.com"]],
    ["the preset is used as it is", undefined],
  ])("starts when %s", (_case, origin) => {
    expect(start(origin, "production").results).toEqual({
      status: 200,
      origin: null,
      credentials: null,
    });
  });
});
