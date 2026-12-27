// What the framework's guards answer when they refuse: 401 to a caller that is
// not authenticated, 403 to one that is, with each way to handle errors.

import * as ts from "typescript";
import { compileApplication, runApplication } from "../../test/support/run-application";

const application = `
import { writeFileSync } from "node:fs";
import { AppExpress, controller, Get, setupAuthorizationForExpress } from "@expressots/adapter-express";
import {
  bootstrap, CreateModule, injectable, RequirePermission, RequirePolicy, RequireResourceOwner, RequireRoles, UseGuards,
} from "@expressots/core";

@controller("/reports")
class ReportsController {
  @RequireRoles("chief-auditor", "deputy") @Get("/role") role() { return { ok: true }; }
  @UseGuards(RequirePermission("audit:read")) @Get("/permission") permission() { return { ok: true }; }
  @UseGuards(RequireResourceOwner("id")) @Get("/owned/:id") owned() { return { ok: true }; }
  @UseGuards(RequirePolicy(({ user }) => user.id === "deputy")) @Get("/policy") policy() { return { ok: true }; }
  @UseGuards(RequirePolicy(() => { throw new Error("no rule for this"); })) @Get("/throws") throws() { return { ok: true }; }
  // What the guard allows needs no caller that is authenticated.
  @UseGuards(RequirePermission("news:read")) @Get("/open/permission") openPermission() { return { ok: true }; }
  @UseGuards(RequireResourceOwner("id")) @Get("/open/owned/:id") openOwned() { return { ok: true }; }
  @UseGuards(RequirePolicy(() => true)) @Get("/open/policy") openPolicy() { return { ok: true }; }
}
@injectable()
class HeaderAuth {
  async getUser(req: { headers: Record<string, string> }) {
    const role = req.headers["x-role"];
    const hasPermission = async (name: string) => name === "news:read" || role === "deputy";
    return {
      ...(req.headers["x-no-permissions"] ? {} : { hasPermission }),
      details: role ? { id: role } : null,
      isAuthenticated: async () => role !== undefined,
      isInRole: async (name: string) => name === role,
      isResourceOwner: async (id: string) => id === "shared" || role === "deputy",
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
  const answers: Record<string, Record<string, unknown>> = {};
  const ask = async (name: string, path: string, more: Record<string, string> = {}) => {
    answers[name] = {};
    for (const role of ["", "guest", "deputy"]) {
      const response = await fetch("http://127.0.0.1:" + port + "/reports" + path, {
        headers: { ...more, ...(role ? { "x-role": role } : {}) },
      });
      answers[name][role || "anonymous"] = {
        status: response.status,
        scheme: response.headers.get("www-authenticate"),
        cache: response.headers.get("cache-control"),
        all: JSON.stringify([...response.headers]) + (await response.text()),
      };
    }
  };
  await ask("role", "/role");
  await ask("permission", "/permission");
  await ask("owner", "/owned/7");
  await ask("policy", "/policy");
  await ask("policy that throws", "/throws");
  await ask("principal without hasPermission()", "/permission", { "x-no-permissions": "1" });
  await ask("open permission", "/open/permission");
  await ask("open owner", "/open/owned/shared");
  await ask("open policy", "/open/policy");
  writeFileSync("results.json", JSON.stringify(answers));
  process.exit(0);
});
`;

const files = { "main.cjs": compileApplication(application, ts.ModuleKind.CommonJS) };

describe.each([undefined, "development"])(
  "The framework's guards with NODE_ENV %s",
  (environment) => {
    it.each([
      ["no error handler", null],
      ["setErrorHandler()", {}],
      ["problemJson", { problemJson: true }],
      ["exception filters", { enableExceptionFilters: true }],
    ])(
      "tell who has to authenticate from who may not enter, with %s",
      (_name, errors) => {
        const run = runApplication({
          files,
          command: ["main.cjs"],
          // A variable without a value is left out of the process's environment.
          env: { PORT: "0", NODE_ENV: environment as string, APP_ERRORS: JSON.stringify(errors) },
        });
        if (!run.results) throw new Error(run.stdout + run.stderr);
        const unknown = { status: 401, scheme: "Bearer", cache: "no-store" };
        const known = { status: 403, scheme: null, cache: "no-store" };
        const refusing = { anonymous: unknown, guest: known, deputy: { status: 200 } };
        const cannotCheck = { anonymous: unknown, guest: known, deputy: known };
        const open = {
          anonymous: { status: 200 },
          guest: { status: 200 },
          deputy: { status: 200 },
        };
        expect(run.results).toMatchObject({
          role: refusing,
          permission: refusing,
          owner: refusing,
          policy: refusing,
          "policy that throws": cannotCheck,
          "principal without hasPermission()": cannotCheck,
          "open permission": open,
          "open owner": open,
          "open policy": open,
        });
        expect(JSON.stringify(run.results)).not.toMatch(
          /chief-auditor|deputy(?!":)|audit:read|no rule for this/,
        );
        // The log says what was missing, for either caller.
        const log = run.stdout + run.stderr;
        for (const reason of [
          "requires one of: chief-auditor, deputy",
          "missing permission: audit:read",
          "not the owner of the resource in 'id'",
          "the policy did not allow it",
          "the policy threw: Error: no rule for this",
          "cannot check audit:read: the principal has no hasPermission()",
        ]) {
          expect(log).toContain(reason);
        }
      },
      60_000,
    );
  },
);
