// What @RequireRoles() answers: 401 to a caller that is not authenticated, 403
// to one that is and lacks the role, with each way to handle errors.

import * as ts from "typescript";
import { compileApplication, runApplication } from "../../test/support/run-application";

const application = `
import { writeFileSync } from "node:fs";
import { AppExpress, controller, Get, setupAuthorizationForExpress } from "@expressots/adapter-express";
import { bootstrap, CreateModule, injectable, RequireRoles } from "@expressots/core";

@controller("/reports")
class ReportsController {
  @RequireRoles("chief-auditor", "deputy") @Get("/") all() { return { reports: 1 }; }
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
class App extends AppExpress {
  private readonly modules = this.configContainer([CreateModule([ReportsController])]);
  globalConfiguration() {}
  async configureServices() {
    setupAuthorizationForExpress(this.modules.Container, {}, this.Middleware, HeaderAuth as never);
    const errors = JSON.parse(process.env.APP_ERRORS!);
    if (errors) this.Middleware.setErrorHandler(errors);
  }
}
bootstrap(App).then(async (server) => {
  const { port } = (await server.getHttpServer()).address() as { port: number };
  const answers: Record<string, unknown> = {};
  for (const role of ["", "guest", "deputy"]) {
    const response = await fetch("http://127.0.0.1:" + port + "/reports", {
      headers: role ? { "x-role": role } : {},
    });
    answers[role || "anonymous"] = {
      status: response.status,
      scheme: response.headers.get("www-authenticate"),
      cache: response.headers.get("cache-control"),
      all: JSON.stringify([...response.headers]) + (await response.text()),
    };
  }
  writeFileSync("results.json", JSON.stringify(answers));
  process.exit(0);
});
`;

const files = { "main.cjs": compileApplication(application, ts.ModuleKind.CommonJS) };

describe.each([undefined, "development"])("@RequireRoles() with NODE_ENV %s", (environment) => {
  it.each([
    ["no error handler", null],
    ["setErrorHandler()", {}],
    ["problemJson", { problemJson: true }],
    ["exception filters", { enableExceptionFilters: true }],
  ])(
    "tells who has to authenticate from who lacks the role, with %s",
    (_name, errors) => {
      const run = runApplication({
        files,
        command: ["main.cjs"],
        // A variable without a value is left out of the process's environment.
        env: { PORT: "0", NODE_ENV: environment as string, APP_ERRORS: JSON.stringify(errors) },
      });
      if (!run.results) throw new Error(run.stdout + run.stderr);
      expect(run.results).toMatchObject({
        anonymous: { status: 401, scheme: "Bearer", cache: "no-store" },
        guest: { status: 403, scheme: null, cache: "no-store" },
        deputy: { status: 200 },
      });
      expect(JSON.stringify(run.results)).not.toMatch(/chief-auditor|deputy(?!":)/);
      // The log says what was missing.
      expect(run.stdout + run.stderr).toContain("requires one of: chief-auditor, deputy");
    },
    60_000,
  );
});
